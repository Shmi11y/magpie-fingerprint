import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { renderToStaticMarkup } from 'react-dom/server';
import { nextAlias, syncAliases } from '../src/aliases';
import { Badges, markFor, stripLegacyLabel } from '../src/badges';
import { RequestBudget } from '../src/budget';
import { createJob, runJob } from '../src/detector';
import { startServer } from '../src/server';
import { combined, executeStrategy } from '../src/strategy';
import type { Account, Job } from '../src/types';
import { addAccountVerdicts } from '../src/verdict';
import { StatusBadge } from '../web/badge';
import { StatusPanel } from '../web/panel';

const id = 'demo@example.invalid · Team';
const accounts: Account[] = [{ id, name: id, provider: 'codex' }];
const model = {
  id: 'codex/wanted',
  name: 'wanted',
  provider: 'codex',
  efforts: ['default'],
  nativeEndpoints: ['/v1/responses'],
};

async function check(replies: string[], strict = false, targetAccount = id) {
  const job = createJob(
    {
      targets: [{ model: model.id, account: targetAccount }],
      api: 'auto',
      effort: 'default',
      serviceTier: 'default',
      strict,
      targetParallel: 1,
      sampleParallel: 1,
      deadlineSeconds: 30,
    },
    [model],
    'test',
    accounts,
  );
  let i = 0;
  await runJob(job, {
    detector: {
      analyze: (xs: { text: string }[]) => {
        const leader = xs.length > 1 ? 'wanted' : xs[0].text;
        return {
          decision: 'partial',
          used_outputs: xs.length,
          results:
            leader === 'invalid'
              ? []
              : [{ model: leader }, { model: leader === 'wanted' ? 'other' : 'wanted' }],
        };
      },
    } as never,
    signal: new AbortController().signal,
    sampleEndpoint: () => ({ baseUrl: 'https://test.invalid', apiKey: 'test' }),
    sample: async (_, c) => {
      const text = replies[i++];
      return {
        state: text ? 'complete' : 'failed',
        text,
        raw_text: text,
        count: 300,
        expected_count: c.expected_count,
        first_byte_ms: 1,
        response_model: 'wanted',
        response_id: 'test',
        error: text ? null : 'HTTP 503',
      };
    },
    onUpdate: () => {},
  });
  job.results[0].provenance.forEach((p) => (p.sentAt = 1));
  addAccountVerdicts(job);
  return job;
}

test('one disagreement beats the aggregate and survives a smart check', async () => {
  const j = await check(['wanted', 'other', 'wanted']);
  const r = j.results[0];
  expect(r.verdict?.automatic).toBe('degraded');
  expect(r.sampleLeaders).toEqual(['wanted', 'other', 'wanted']);
  expect(markFor(r)).toBe('degraded');
  expect(
    combined(
      {
        ...r,
        steps: [{ method: 'fingerprint', start: 0, count: 3, state: r.state, verdict: r.verdict }],
      },
      true,
    ).automatic,
  ).toBe('degraded');
});

test('incomplete fingerprints, including strict mode and no results, trigger limited except quota', async () => {
  for (const answers of [
    ['other', 'wanted', ''],
    ['other', '', ''],
    ['', '', ''],
    ['wanted', 'invalid', 'wanted'],
  ]) {
    const j = await check(answers, true);
    const r = j.results[0];
    expect(markFor(r)).toBe('limited');
    if (answers[0] === 'other') expect(r.sampleLeaders?.[0]).toBe('other');
    r.provenance[0].failure = 'quota';
    expect(markFor(r)).toBeUndefined();
  }
});

test('Badges persists status independently, supports legacy alias fallback, same-round priority and recovery', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-badges-'));
  try {
    const storePath = join(dir, 'account-badges.json');
    const badges = new Badges(storePath);
    await badges.load();
    expect(badges.error).toBe(false);

    // Legacy alias acts as initial fallback without modifying account.name.
    const legacyAccount: Account = { id, name: '降智 · 工作主力', provider: 'codex' };
    badges.decorate([legacyAccount]);
    expect(legacyAccount.badge).toBe('degraded');
    expect(stripLegacyLabel(legacyAccount.name)).toBe('工作主力');
    expect(stripLegacyLabel('降智研究')).toBe('降智研究');

    // Three matching fingerprints recover to normal and override legacy fallback.
    const ok = await check(['wanted', 'wanted', 'wanted']);
    await badges.record(ok, [legacyAccount]);
    expect(legacyAccount.badge).toBe('normal');

    // Persisted status survives reload even when legacy alias is still present.
    const reloaded = new Badges(storePath);
    await reloaded.load();
    const afterReload: Account = { id, name: '降智 · 工作主力', provider: 'codex' };
    reloaded.decorate([afterReload]);
    expect(afterReload.badge).toBe('normal');

    // Within one round, limited takes precedence over normal.
    const mixedRound = await check(['', '', '']);
    mixedRound.roundId = 'round-1';
    mixedRound.results.push(ok.results[0]);
    await reloaded.record(mixedRound, [afterReload]);
    expect(afterReload.badge).toBe('limited');

    // A new round with three matching fingerprints clears limited back to normal.
    const nextRound = await check(['wanted', 'wanted', 'wanted']);
    nextRound.roundId = 'round-2';
    await reloaded.record(nextRound, [afterReload]);
    expect(afterReload.badge).toBe('normal');

    // Skipped, cancelled, demo, unpinned or ambiguous accounts never overwrite saved state.
    const deg = await check(['other', 'wanted', 'wanted']);
    await reloaded.record({ ...deg, demo: true }, [afterReload]);
    await reloaded.record({ ...deg, state: 'cancelled' }, [afterReload]);
    await reloaded.record(deg, [afterReload, afterReload]);
    await reloaded.record(
      { ...deg, results: [{ ...deg.results[0], target: { model: model.id } }] },
      [afterReload],
    );
    expect(afterReload.badge).toBe('normal');
    expect(markFor({ ...deg.results[0], skip: 'budget' })).toBeUndefined();
    expect(markFor({ ...deg.results[0], state: 'cancelled' })).toBeUndefined();

    // Corrupted badge file sets error=true and refuses to clobber disk contents.
    const corruptPath = join(dir, 'corrupt.json');
    await writeFile(corruptPath, '{not-valid', 'utf8');
    const broken = new Badges(corruptPath);
    await broken.load();
    expect(broken.error).toBe(true);
    await broken.record(deg, [afterReload]);
    expect(await readFile(corruptPath, 'utf8')).toBe('{not-valid');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('smart check forces flagged accounts straight to 3 fingerprint samples and recovers on 3 matches', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-smart-recheck-'));
  try {
    const flaggedAcc: Account = {
      id: 'flagged',
      name: '降智 · flagged',
      provider: 'codex',
      badge: 'degraded',
    };
    const cleanAcc: Account = { id: 'clean', name: 'clean', provider: 'codex', badge: 'normal' };
    const emptyAcc: Account = {
      id: 'empty',
      name: '降智 · empty',
      provider: 'codex',
      badge: 'degraded',
      quota: { state: 'empty', readAt: Date.now(), validUntil: Date.now() + 60000 },
    };
    const allAccounts = [flaggedAcc, cleanAcc, emptyAcc];
    const job = createJob(
      {
        method: 'smart',
        auditPercent: 0,
        targets: allAccounts.map((a) => ({ model: model.id, account: a.id })),
        api: 'auto',
        effort: 'default',
        serviceTier: 'default',
        strict: false,
        targetParallel: 1,
        sampleParallel: 1,
        deadlineSeconds: 30,
      },
      [model],
      'test',
      allAccounts,
    );
    const executedMethods: Record<string, string[]> = { flagged: [], clean: [], empty: [] };
    const budget = new RequestBudget(join(dir, 'budget.json'));
    await budget.load();

    job.state = await executeStrategy(job, {
      models: [model],
      accounts: allAccounts,
      budget,
      signal: new AbortController().signal,
      update: async () => {},
      bank: async () => ({ builtAt: '2026-12-15' }) as never,
      run: async (part) => {
        for (const r of part.results) {
          const acc = r.target.account!;
          const method = part.config.method ?? 'fingerprint';
          executedMethods[acc].push(method);
          r.state = 'completed';
          r.referenceFound = true;
          if (method === 'ciallo') {
            r.samples = [
              {
                state: 'complete',
                text: 'Ciallo～(∠・ω< )⌒☆',
                raw_text: 'Ciallo～(∠・ω< )⌒☆',
                count: 1,
                expected_count: 1,
                first_byte_ms: 1,
                response_model: 'wanted',
                response_id: 'r1',
                error: null,
              },
            ];
            r.provenance = [
              {
                session: 's1',
                requestedModel: model.id,
                sentAt: Date.now(),
              },
            ];
          } else if (method === 'fingerprint') {
            r.sampleLeaders = ['wanted', 'wanted', 'wanted'];
            r.samples = Array.from({ length: 3 }, () => ({
              state: 'complete' as const,
              text: '1, 2, 3',
              raw_text: '1, 2, 3',
              count: 300,
              expected_count: 300,
              first_byte_ms: 1,
              response_model: 'wanted',
              response_id: 'fp',
              error: null,
            }));
            r.provenance = Array.from({ length: 3 }, (_, idx) => ({
              session: 'fp-' + idx,
              requestedModel: model.id,
              sentAt: Date.now(),
            }));
          }
        }
      },
    });

    // Flagged account runs ciallo + fingerprint directly (skips reasoning questions).
    expect(executedMethods.flagged).toEqual(['ciallo', 'fingerprint']);
    expect(executedMethods.clean).toEqual(['ciallo']);
    expect(executedMethods.empty).toEqual([]);

    const [flaggedRes, cleanRes, emptyRes] = job.results;
    expect(flaggedRes.recheck).toBe(true);
    expect(flaggedRes.verdict?.automatic).toBe('normal');
    expect(markFor(flaggedRes)).toBe('normal');
    expect(cleanRes.recheck).toBeUndefined();
    expect(emptyRes.skip).toBe('quota');
    expect(emptyRes.recheck).toBeUndefined();
    expect(markFor(emptyRes)).toBeUndefined();

    const badges = new Badges(join(dir, 'badges.json'));
    await badges.record(job, allAccounts);
    expect(flaggedAcc.badge).toBe('normal');
    expect(emptyAcc.badge).toBe('degraded');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('/api/account-status filters provider, cleans legacy prefix, and StatusPanel renders badges', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'fp-status-api-'));
  const reset = new Date(Date.now() + 600000).toISOString();
  const gateway = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === '/v1/models')
        return Response.json({ data: [{ id: 'codex/gpt-5', native_endpoints: ['/v1/responses'] }] });
      if (path === '/v1/magpie/quotas')
        return Response.json({
          data: [
            {
              provider: 'codex',
              kind: 'subscription',
              user: 'a@example.invalid',
              alias: '降智 · 工作主力',
              readAt: new Date(Date.now() - 1000).toISOString(),
              windows: [{ name: '5 hours', remaining: 100, resetsAt: reset }],
            },
            {
              provider: 'codex',
              kind: 'subscription',
              user: 'b@example.invalid',
              alias: 'b@example.invalid',
              readAt: new Date(Date.now() - 1000).toISOString(),
              windows: [{ name: '5 hours', remaining: 0, resetsAt: reset }],
            },
            {
              provider: 'claude',
              kind: 'subscription',
              user: 'c@example.invalid',
              alias: 'Claude Main',
              readAt: new Date(Date.now() - 1000).toISOString(),
              windows: [{ name: '5 hours', remaining: 80, resetsAt: reset }],
            },
          ],
        });
      return Response.json({});
    },
  });
  let service: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    const uiDir = join(dir, 'ui');
    await mkdir(uiDir);
    await writeFile(join(uiDir, 'index.html'), '<head></head>');
    service = await startServer({
      port: 0,
      dataDir: dir,
      uiDir,
      gateway: 'http://127.0.0.1:' + gateway.port,
      bankSource: 'http://127.0.0.1:9/',
    });
    const base = 'http://127.0.0.1:' + service.port;
    const token = JSON.parse(
      (await (await fetch(base)).text()).match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1],
    ).token;
    const res = await fetch(base + '/api/account-status?provider=codex', {
      headers: { authorization: 'Bearer ' + token },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      error: boolean;
      accounts: { id: string; name?: string; badge?: string; empty?: boolean }[];
    };
    expect(body.error).toBe(false);
    expect(body.accounts).toEqual([
      { id: 'a@example.invalid', name: '工作主力', badge: 'degraded', empty: false },
      { id: 'b@example.invalid', empty: true },
    ]);

    const html = renderToStaticMarkup(
      <>
        <StatusBadge badge="normal" locale="zh-Hans" />
        <StatusBadge badge="degraded" locale="zh-Hans" />
        <StatusBadge badge="limited" locale="zh-Hans" />
        <StatusBadge badge="empty" locale="zh-Hans" />
        <StatusBadge badge="unknown" locale="en" />
        <StatusPanel initialLocale="zh-Hans" get={async () => ({ accounts: [], error: false })} />
      </>,
    );
    for (const text of ['正常', '降智', '限流降智', '无额度', 'Unverified', '仅异常', '刷新'])
      expect(html).toContain(text);
  } finally {
    await service?.close();
    gateway.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
});

test('page/status.js redirects local Magpie provider panel with uiOrigin, provider and panel=status', async () => {
  const source = await readFile(new URL('../page/status.js', import.meta.url), 'utf8');
  let destination: URL | undefined;
  const hint = { textContent: '' };
  const document = {
    documentElement: { lang: 'en' },
    getElementById: () => hint,
  };
  await runInNewContext(source, {
    URL,
    document,
    window: {
      magpie: {
        ready: Promise.resolve({ dark: true, lang: 'zh-CN' }),
        context: { provider: { id: 'codex' } },
        options: { get: async () => ({ port: 4399 }) },
      },
    },
    location: {
      hostname: 'wails.localhost',
      replace: (url: string) => {
        destination = new URL(url);
      },
    },
  });
  expect(destination?.origin).toBe('http://127.0.0.1:4399');
  expect(destination?.searchParams.get('uiOrigin')).toBe('http://127.0.0.1:4399');
  expect(destination?.searchParams.get('provider')).toBe('codex');
  expect(destination?.searchParams.get('panel')).toBe('status');
  expect(destination?.searchParams.get('theme')).toBe('dark');
  expect(destination?.searchParams.get('lang')).toBe('zh-CN');

  // Remote host stays on hint instead of redirecting to localhost.
  let remoteDest: string | undefined;
  const remoteHint = { textContent: '' };
  await runInNewContext(source, {
    URL,
    document: { documentElement: { lang: 'en' }, getElementById: () => remoteHint },
    window: {
      magpie: {
        ready: Promise.resolve({ dark: false, lang: 'en' }),
        context: { provider: { id: 'codex' } },
        options: { get: async () => ({ port: 4388 }) },
      },
    },
    location: {
      hostname: 'magpie.example',
      replace: (url: string) => {
        remoteDest = url;
      },
    },
  });
  expect(remoteDest).toBeUndefined();
  expect(remoteHint.textContent).toContain('local Magpie');
});

test('syncAliases writes colored-dot prefixes, upgrades legacy labels, preserves custom remarks and recovers cleanly', async () => {
  let alias = '降智';
  const command = async (key: string, value?: string) => {
    expect(key).toBe(id);
    if (value !== undefined) alias = value;
    return alias;
  };
  const ok = await check(['wanted', 'wanted', 'wanted']);
  const accCopy: Account[] = [{ id, name: '降智', provider: 'codex' }];
  await syncAliases(ok, accCopy, [], command);
  expect(alias).toBe('');
  expect(ok.results[0].verdict?.aliasSync).toBe('ok');

  alias = '工作 · A';
  const deg = await check(['wanted', 'other', 'wanted']);
  await syncAliases(deg, accCopy, [], command);
  expect(alias).toBe('🟠降智 · 工作 · A');

  const fail = await check(['', '', '']);
  fail.results.push(ok.results[0]);
  await syncAliases(fail, accCopy, [], command);
  expect(alias).toBe('🔴限流降智 · 工作 · A');

  await syncAliases(ok, accCopy, [], command);
  expect(alias).toBe('工作 · A');

  expect(nextAlias('降智', '降智')).toBe('🟠降智');
  expect(nextAlias('🟠降智', '降智')).toBe('🟠降智');
  expect(nextAlias('🟠降智', '恢复')).toBe('');
  expect(nextAlias('🔴限流降智 · 主力', '恢复')).toBe('主力');
  expect(nextAlias('降智研究', '恢复')).toBe('降智研究');

  // Ambiguous, demo, cancelled, unpinned or empty-quota failure do not invoke CLI; CLI errors are isolated.
  let calls = 0;
  const brokenCmd = async () => {
    calls++;
    throw Error('no cli');
  };
  const r = deg.results[0];
  await syncAliases(deg, [...accounts, ...accounts], [], brokenCmd);
  await syncAliases({ ...deg, demo: true }, accounts, [], brokenCmd);
  await syncAliases({ ...deg, state: 'cancelled' }, accounts, [], brokenCmd);
  await syncAliases(
    fail,
    [{ ...accounts[0], quota: { state: 'empty', readAt: 0, validUntil: Date.now() + 60000 } }],
    [],
    brokenCmd,
  );
  await syncAliases(
    { ...deg, results: [{ ...r, target: { model: model.id } }] },
    accounts,
    [],
    brokenCmd,
  );
  expect(calls).toBe(0);
  await syncAliases(deg, accounts, [], brokenCmd);
  expect(calls).toBe(1);
  expect(r.verdict?.aliasSync).toBe('error');
});
