import { test, expect } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { demoHistory, demoModels, demoAccounts } from '../src/demo';
import { addAccountVerdicts } from '../src/verdict';
import { quotaSnapshot, QUOTA_TTL } from '../src/quota';
import { accountHealth, performanceByResult } from '../src/health';
import { seriesByAccount } from '../src/evidence';
import { AccountVerdicts } from '../web/account-verdict';
import { HealthDetails } from '../web/health';
import { createJob } from '../src/detector';
import { Gateway } from '../src/gateway';
import type { QuotaSnapshot, Job } from '../src/types';

const now = Date.now();
const report = {
  provider: 'codex',
  user: 'demo-a',
  readAt: new Date(now - 5000).toISOString(),
  windows: ['5 hours', '7 days'].map((name) => ({
    name,
    remaining: 75,
    used: 25,
    resetsAt: new Date(now + 3600000).toISOString(),
  })),
};
test('quota evidence requires a fresh trusted cache with valid windows and no stale resets', () => {
  const fresh = quotaSnapshot(report, now)!;
  expect(fresh.state).toBe('available');
  expect(
    quotaSnapshot(
      {
        ...report,
        windows: [report.windows[0], { ...report.windows[1], remaining: 0, used: 100 }],
      },
      now,
    )?.state,
  ).toBe('empty');
  expect(quotaSnapshot(report, now + QUOTA_TTL)).toBeUndefined();
  expect(
    quotaSnapshot({ ...report, windows: [{ ...report.windows[0], resetsAt: report.readAt }] }, now),
  ).toBeUndefined();
  for (const bad of [
    { readAt: '' },
    { provider: 'other' },
    { error: 'offline' },
    { windows: [] },
    { windows: [{ ...report.windows[0], remaining: 0 }] },
    { windows: [{ ...report.windows[0], name: 'extra credits' }] },
  ])
    expect(quotaSnapshot({ ...report, ...bad }, now)).toBeUndefined();
});

test('only minimal quota evidence is associated with a pinned target and survives JSON history', async () => {
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (req) =>
      Response.json({
        data: req.url.endsWith('/v1/models')
          ? [{ id: 'codex/model' }]
          : [
              { ...report, secret: 'hidden' },
              {
                ...report,
                user: 'other',
                windows: [{ ...report.windows[0], used: 100, remaining: 0 }],
              },
            ],
      }),
  });
  try {
    const { accounts, models } = await new Gateway('http://127.0.0.1:' + server.port).catalog();
    expect(JSON.stringify(accounts)).not.toMatch(/hidden|remaining|windows/);
    const job = createJob(
      {
        ...demoHistory().config,
        targets: ['other', 'demo-a'].map((account) => ({ account, model: 'codex/model' })),
      },
      models,
      '',
      accounts,
    );
    expect(JSON.parse(JSON.stringify(job)).results.map((r: any) => r.quota.state)).toEqual([
      'empty',
      'available',
    ]);
  } finally {
    server.stop(true);
  }
});

let serial = 0;
function run(error = '', quota?: QuotaSnapshot['state'], age = 0) {
  const job = demoHistory();
  job.id = 'run' + serial++;
  job.createdAt = new Date(now - age).toISOString();
  job.results.length = 1;
  const r = job.results[0];
  if (quota) r.quota = { state: quota, readAt: now - age - 1000, validUntil: now - age + 10000 };
  if (error) {
    r.state = job.state = 'failed';
    r.error = error;
    for (const s of r.samples) {
      s.state = 'failed';
      s.error = error;
    }
  }
  addAccountVerdicts(job);
  return job;
}
const points = (jobs: Job[]) => [...seriesByAccount(jobs).values()][0].get(demoModels[0].id)!;
const assess = (jobs: Job[]) => accountHealth(points(jobs), performanceByResult(jobs), now);
test('empty, unknown, available and conflicting 429 are kept separate per historical round', () => {
  const unknown = run('HTTP 429'),
    empty = run('HTTP 429', 'empty'),
    conflict = run('HTTP 429: usage_limit_reached', 'available');
  const good = run('HTTP 429', 'available');
  expect([unknown, empty, conflict, good].map((j) => j.results[0].verdict?.failure)).toEqual([
    'limited',
    'quota',
    'quota',
    'available429',
  ]);
  const jobs = [
    good,
    unknown,
    empty,
    conflict,
    run('', 'available'),
    run('HTTP 429', 'available', 8 * 86400000),
  ];
  expect(assess(jobs)).toMatchObject({
    excluded: 2,
    unverified: 1,
    total: 3,
    known: 2,
    limited: 1,
    frequent429: false,
    failed: 2,
  });
  expect(assess(jobs).last?.verdict.automatic).toBe('normal');
  expect(assess([good, good, good])).toMatchObject({ limited: 1, frequent429: false });
  expect(assess([run('rate_limit_exceeded', 'available')]).limited).toBe(0);
  expect(assess([run('HTTP 429: Too Many Requests', 'empty')])).toMatchObject({
    total: 0,
    known: 0,
    excluded: 1,
    limited: 0,
  });
  expect(assess([run('HTTP 503: at capacity', 'empty')])).toMatchObject({
    total: 1,
    loads: 1,
    excluded: 0,
  });
  expect(assess([run('HTTP 429: server_is_overloaded', 'available')])).toMatchObject({
    limited: 0,
    loads: 1,
  });
});

test('frequency needs at least three distinct rounds and half of known available rounds', () => {
  const jobs = Array.from({ length: 6 }, (_, i) =>
    run(i < 3 ? 'HTTP 429: rate_limit_exceeded' : '', 'available'),
  );
  expect(assess(jobs)).toMatchObject({ limited: 3, frequent429: true, known: 6 });
  expect(assess([...jobs, run('', 'available')]).frequent429).toBe(false);
  expect(assess(jobs.slice(0, 2)).frequent429).toBe(false);
  expect(assess([...Array.from({ length: 10 }, () => run('', 'available')), ...jobs]).limited).toBe(
    0,
  );
  const html = renderToStaticMarkup(
    <AccountVerdicts
      provider="anthropic"
      onProviderChange={() => {}}
      availableModels={demoModels}
      accounts={demoAccounts}
      jobs={jobs}
      monitoredModels={[]}
      locale="zh-Hans"
      onChange={async () => {}}
      renderDetails={() => null}
    />,
  );
  expect(html).toContain('高频 429 · 1');
  expect(html).toContain('上次');
  const series = points(jobs);
  const details = renderToStaticMarkup(
    <HealthDetails
      entry={series[0]}
      account={demoAccounts[0]}
      locale="zh-Hans"
      health={assess(jobs)}
    />,
  );
  expect(details).toContain('3/6 · 50%');
});

test('live quota filters current accounts and excludes them from bulk retries without changing old 429 results', () => {
  const job = run('HTTP 429');
  const render = (until: number) =>
    renderToStaticMarkup(
      <AccountVerdicts
        provider="anthropic"
        onProviderChange={() => {}}
        availableModels={demoModels}
        accounts={[
          { ...demoAccounts[0], quota: { state: 'empty', readAt: now - 1000, validUntil: until } },
        ]}
        jobs={[job]}
        monitoredModels={[]}
        locale="zh-Hans"
        onChange={async () => {}}
        renderDetails={() => null}
        onTest={() => {}}
      />,
    );
  const html = render(now + 60000);
  expect(html).toContain('当前无额度 · 1');
  expect(html).toContain('限制待查 · 1');
  expect(html).toContain('复测异常 · 0');
  expect(html).not.toContain('额度耗尽 · 1');
  expect(render(now - 1)).toContain('复测异常 · 1');
  expect(render(now - 1)).not.toContain('当前无额度 · 1');
});

test('capacity is distinct from generic 503 and never creates a degradation verdict', () => {
  const jobs = [
    run('HTTP 503'),
    run('at capacity'),
    run('server_overloaded'),
    run('模型满载'),
    run('usage_limit_reached'),
  ];
  jobs[2].targeted = true;
  expect(assess(jobs)).toMatchObject({
    total: 4,
    loads: 3,
    persistentLoad: true,
    unavailable: 1,
    retests: 1,
  });
  expect(jobs.every((j) => j.results[0].verdict?.automatic === 'failed')).toBe(true);
});

test('speed is based on distinct non-targeted matching peers and complete samples', () => {
  const job = run();
  const r = job.results[0];
  for (let i = 0; i < 3; i++) {
    const peer = structuredClone(r);
    peer.target.account = 'account' + i;
    for (const p of peer.provenance) p.numbersPerSecond = 100;
    job.results.push(peer);
  }
  for (const p of r.provenance) p.numbersPerSecond = 45;
  expect(performanceByResult([job]).get(r)).toMatchObject({ slow: true, peer: { speed: 100 } });
  for (const p of r.provenance) p.numbersPerSecond = 90;
  expect(performanceByResult([job]).get(r)?.slow).toBe(false);
  for (const s of r.samples) s.first_byte_ms = 4000;
  expect(performanceByResult([job]).get(r)?.slow).toBe(true);
  job.results[1].api = 'responses';
  expect(performanceByResult([job]).get(r)?.slow).toBeUndefined();
  job.results[1].api = r.api;
  job.targeted = true;
  expect(performanceByResult([job]).get(r)?.slow).toBeUndefined();
});
