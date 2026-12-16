import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { planCodexPool, syncManualAlias } from '../src/aliases';
import { Badges } from '../src/badges';
import { demoAccounts, demoHistory, demoModels } from '../src/demo';
import { Gateway } from '../src/gateway';
import { accountHealth, performanceByResult } from '../src/health';
import { isValidWebhookUrl, readPolicy } from '../src/monitor-policy';
import { buildChangeNotification, detectWebhookFormat, sendWebhook } from '../src/notify';
import type { Account } from '../src/types';
import { addAccountVerdicts } from '../src/verdict';
import { AccountVerdicts } from '../web/account-verdict';
import { HealthDetails } from '../web/health';
import { AlertCenter } from '../web/telemetry';
import { startServer } from '../src/server';

test('Gateway extracts live 5h/7d quota meters without leaking them into Account records', async () => {
  const now = Date.now();
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (req) =>
      Response.json({
        data: req.url.endsWith('/v1/models')
          ? [{ id: 'codex/gpt-5.4' }]
          : [
              {
                provider: 'codex',
                user: 'alpha@example.com · Team',
                readAt: new Date(now - 2000).toISOString(),
                windows: [
                  { name: '5 hours', remaining: 92, used: 8, resetsAt: new Date(now + 3600000).toISOString() },
                  { name: '7 days', remaining: 41, used: 59, resetsAt: new Date(now + 86400000).toISOString() },
                ],
              },
            ],
      }),
  });
  try {
    const gw = new Gateway('http://127.0.0.1:' + server.port);
    const { accounts } = await gw.catalog();
    expect(JSON.stringify(accounts)).not.toMatch(/remaining|windows/);
    const key = JSON.stringify(['codex', 'alpha@example.com · Team']);
    expect(gw.liveMeters[key]).toEqual([
      { label: '5h', remaining: 92, resetsAt: expect.any(String) },
      { label: '7d', remaining: 41, resetsAt: expect.any(String) },
    ]);
    const html = renderToStaticMarkup(
      <AccountVerdicts
        provider="codex"
        onProviderChange={() => {}}
        availableModels={[{ ...demoModels[0], id: 'codex/gpt-5.4', provider: 'codex' }]}
        accounts={accounts}
        jobs={[]}
        monitoredModels={[]}
        liveMeters={gw.liveMeters}
        locale="zh-Hans"
        onChange={async () => {}}
        renderDetails={() => null}
      />,
    );
    expect(html).toContain('card-meters');
    expect(html).toContain('92%');
    expect(html).toContain('41%');
    expect(html).toContain('排序：异常优先');
  } finally {
    server.stop(true);
  }
});

test('manual badge & alias sync clears abnormal prefix on normal and marks 🟠降智 on degraded', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-manual-sync-'));
  try {
    const id = 'user@example.com · Team';
    const accs: Account[] = [{ id, name: '🟠降智 · 主力', provider: 'codex', badge: 'degraded' }];
    const badges = new Badges(join(dir, 'badges.json'));
    let alias = '🟠降智 · 主力';
    const cmd = async (_id: string, val?: string) => {
      if (val !== undefined) alias = val;
      return alias;
    };
    await badges.setManual({ provider: 'codex', id }, 'normal', accs);
    expect(accs[0].badge).toBe('normal');
    expect(await syncManualAlias(id, 'normal', accs, cmd)).toBe('ok');
    expect(alias).toBe('主力');

    await badges.setManual({ provider: 'codex', id }, 'degraded', accs);
    expect(accs[0].badge).toBe('degraded');
    expect(await syncManualAlias(id, 'degraded', accs, cmd)).toBe('ok');
    expect(alias).toBe('🟠降智 · 主力');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('planCodexPool auto-quarantines abnormal accounts, keeps at least 1 healthy account, and restores recovered ones', () => {
  const entries = [
    { user: 'lim@x.com · Team', on: true, alias: '🔴限流降智' },
    { user: 'deg@x.com · Team', on: true, alias: '🟠降智' },
    { user: 'ok@x.com · Team', on: true },
    { user: 'recovered@x.com · Team', on: false, offUntil: '2026-12-16T00:00:00Z' },
  ];
  const accs: Account[] = [
    { id: 'lim@x.com · Team', name: 'lim', provider: 'codex', badge: 'limited' },
    { id: 'deg@x.com · Team', name: 'deg', provider: 'codex', badge: 'degraded' },
    { id: 'ok@x.com · Team', name: 'ok', provider: 'codex', badge: 'normal' },
    { id: 'recovered@x.com · Team', name: 'recovered', provider: 'codex', badge: 'normal' },
  ];
  expect(planCodexPool(entries, accs, { quarantine: 'limited', quarantineHours: 8 })).toEqual({
    accounts: ['ok@x.com · Team', 'recovered@x.com · Team', 'deg@x.com · Team'],
    forHours: 8,
  });
  expect(planCodexPool(entries, accs, { quarantine: 'abnormal', quarantineHours: 6 })).toEqual({
    accounts: ['ok@x.com · Team', 'recovered@x.com · Team'],
    forHours: 6,
  });
  // Safety guard: if ALL accounts are degraded/limited, do NOT quarantine everyone; fall back to pure sort.
  const allBad = entries.slice(0, 2);
  expect(planCodexPool(allBad, accs, { quarantine: 'abnormal', quarantineHours: 6 })).toEqual({
    accounts: ['deg@x.com · Team', 'lim@x.com · Team'],
  });
});

test('policy validation and webhook notifier support Bark, ntfy, Feishu, WeCom, DingTalk, Discord, and generic URLs', async () => {
  expect(isValidWebhookUrl('')).toBe(true);
  expect(isValidWebhookUrl('https://api.day.app/mykey')).toBe(true);
  expect(isValidWebhookUrl('http://127.0.0.1:8080/hook')).toBe(true);
  expect(isValidWebhookUrl('http://example.com/insecure')).toBe(false);
  expect(isValidWebhookUrl('javascript:alert(1)')).toBe(false);

  const policy = readPolicy({
    quarantine: 'limited',
    quarantineHours: 12,
    webhookUrl: 'https://ntfy.sh/magpie-test',
  });
  expect(policy.quarantine).toBe('limited');
  expect(policy.quarantineHours).toBe(12);
  expect(policy.webhookUrl).toBe('https://ntfy.sh/magpie-test');

  expect(detectWebhookFormat('https://api.day.app/abc')).toBe('bark');
  expect(detectWebhookFormat('https://ntfy.sh/topic')).toBe('ntfy');
  expect(detectWebhookFormat('https://open.feishu.cn/open-apis/bot/v2/hook/123')).toBe('feishu');
  expect(detectWebhookFormat('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=1')).toBe('wecom');
  expect(detectWebhookFormat('https://oapi.dingtalk.com/robot/send?access_token=1')).toBe('dingtalk');
  expect(detectWebhookFormat('https://discord.com/api/webhooks/1/2')).toBe('discord');
  expect(detectWebhookFormat('https://hooks.example.com/notify')).toBe('generic');

  const sent: { url: string; body: any; ct: string | null }[] = [];
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    sent.push({
      url: String(url),
      body: init?.body,
      ct: new Headers(init?.headers).get('content-type'),
    });
    return new Response('ok', { status: 200 });
  }) as unknown as typeof fetch;

  const job = demoHistory();
  addAccountVerdicts(job);
  job.changes = [{ resultId: job.results[0].id, from: 'normal', to: 'degraded' }];
  const payload = buildChangeNotification(job);
  expect(payload.title).toContain('1 个账号状态变化');
  expect(payload.body).toContain('正常 → 疑似降智');

  expect((await sendWebhook('https://api.day.app/testkey', payload, fakeFetch)).ok).toBe(true);
  expect(JSON.parse(sent[0].body)).toMatchObject({ group: 'Magpie Fingerprint' });
  expect((await sendWebhook('https://ntfy.sh/mytopic', payload, fakeFetch)).ok).toBe(true);
  expect(sent[1].ct).toContain('text/plain');
});

test('health engine detects shallow reasoning depth and surfaces 7-day profile and Codex headers in HealthDetails', () => {
  const job = demoHistory();
  addAccountVerdicts(job);
  const r0 = job.results[0];
  r0.provenance[0].usage = { input: 100, output: 200, reasoning: 10, total: 310 };
  r0.provenance[0].turnStateBytes = 412;
  r0.provenance[0].safetyBuffering = 'routed';
  for (let i = 1; i <= 3; i++) {
    const peer = structuredClone(r0);
    peer.id = 'peer-' + i;
    peer.target.account = 'peer-' + i;
    peer.provenance.forEach((p) => {
      p.usage = { input: 100, output: 200, reasoning: 300, total: 600 };
    });
    job.results.push(peer);
  }
  const metrics = performanceByResult([job]);
  expect(metrics.get(r0)?.thinReasoning).toBe(true);
  const points = [{ job, result: r0, verdict: r0.verdict! }];
  const health = accountHealth(points, metrics);
  expect(health.healthyRate).toBe(100);
  expect(health.turnStateBytes).toBe(412);
  expect(health.safetyBuffering).toBe('routed');

  const html = renderToStaticMarkup(
    <HealthDetails account={demoAccounts[0]} entry={points[0]} health={health} locale="zh-Hans" />,
  );
  expect(html).toContain('7 天正常率');
  expect(html).toContain('思考偏浅');
  expect(html).toContain('412 B');
  expect(html).toContain('safety-buffering');
});

test('AlertCenter renders Mark all read button when unread alerts exist and strips legacy remark tags from account name', () => {
  const job = demoHistory();
  addAccountVerdicts(job);
  job.alert = 'unread';
  job.results[0].target.account = 'alice@example.com · Team';
  job.results[0].target.accountName = '🟠降智';
  job.changes = [{ resultId: job.results[0].id, to: 'degraded' }];

  const unreadHtml = renderToStaticMarkup(
    <AlertCenter jobs={[job]} locale="zh-Hans" onRead={async () => {}} onReadAll={async () => {}} />,
  );
  expect(unreadHtml).toContain('全部已读');
  expect(unreadHtml).toContain('alice@example.com · Team');
  expect(unreadHtml).not.toContain('<strong>🟠降智</strong>');

  const readJob = { ...job, alert: 'read' as const };
  const readHtml = renderToStaticMarkup(
    <AlertCenter jobs={[readJob]} locale="zh-Hans" onRead={async () => {}} />,
  );
  expect(readHtml).not.toContain('全部已读');
});

test('POST /api/jobs/ack-all marks all unread jobs as read in one request', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-ack-all-'));
  const uiDir = join(dir, 'ui');
  await mkdir(uiDir);
  await writeFile(join(uiDir, 'index.html'), '<head></head>');
  const jobsDir = join(dir, 'demo-jobs');
  await mkdir(jobsDir);
  const first = demoHistory();
  first.id = 'job-ack-1';
  first.alert = 'unread';
  const second = demoHistory();
  second.id = 'job-ack-2';
  second.alert = 'unread';
  await writeFile(join(jobsDir, `${first.id}.json`), JSON.stringify(first));
  await writeFile(join(jobsDir, `${second.id}.json`), JSON.stringify(second));

  const app = await startServer({ demo: true, dataDir: dir, uiDir, port: 0 });
  try {
    const origin = `http://127.0.0.1:${app.port}`;
    const page = await (await fetch(origin)).text();
    const { token } = JSON.parse(page.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1]);
    const headers = { authorization: `Bearer ${token}` };

    const res = await fetch(`${origin}/api/jobs/ack-all`, { method: 'POST', headers });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; count: number };
    expect(body.ok).toBe(true);
    expect(body.count).toBeGreaterThanOrEqual(2);

    const boot = (await (await fetch(`${origin}/api/bootstrap`, { headers })).json()) as {
      jobs: { id: string; alert?: string }[];
    };
    expect(boot.jobs.find((j) => j.id === 'job-ack-1')?.alert).toBe('read');
    expect(boot.jobs.find((j) => j.id === 'job-ack-2')?.alert).toBe('read');
  } finally {
    await app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
