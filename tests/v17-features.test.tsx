import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { demoAccounts, demoHistory, demoModels } from '../src/demo';
import { poolStabilityReport } from '../src/health';
import { readPolicy } from '../src/monitor-policy';
import type { Account, Job } from '../src/types';
import { addAccountVerdicts } from '../src/verdict';
import { AccountVerdicts } from '../web/account-verdict';
import { MonitorSettings } from '../web/monitor-settings';

test('readPolicy validates quotaRecheck flag with backward-compatible false default', () => {
  expect(readPolicy({}).quotaRecheck).toBe(false);
  expect(readPolicy({ quotaRecheck: true }).quotaRecheck).toBe(true);
  expect(() => readPolicy({ quotaRecheck: 'yes' })).toThrow();
});

test('poolStabilityReport ranks accounts by healthy rate and identifies 24h peak degradation hour', () => {
  const now = new Date(2026, 11, 17, 14, 0, 0).getTime();
  const makeJob = (id: string, hourOffsetMs: number, statuses: Record<string, 'normal' | 'degraded' | 'failed'>): Job => {
    const job = demoHistory();
    job.id = id;
    job.demo = false;
    job.createdAt = new Date(now - hourOffsetMs).toISOString();
    job.results = Object.entries(statuses).map(([acc, st], idx) => ({
      ...structuredClone(job.results[0]),
      id: `${id}-r${idx}`,
      target: { model: 'codex/gpt-6.3-astra', account: acc, accountName: acc },
      state: st === 'failed' ? 'failed' : 'completed',
      verdict: { automatic: st, reason: st === 'normal' ? 'match' : 'different' },
    }));
    return job;
  };

  // Place degraded events at local hour 21 (17 hours before 14:00 -> 21:00 previous day)
  const at21 = new Date(2026, 11, 16, 21, 15, 0).getTime();
  const j1 = makeJob('j1', now - at21, { 'a@x.com': 'normal', 'b@x.com': 'degraded' });
  const j2 = makeJob('j2', now - (at21 + 60_000), { 'a@x.com': 'normal', 'b@x.com': 'failed' });
  const old = makeJob('old', 20 * 86400_000, { 'a@x.com': 'degraded' });

  const accs: Account[] = [
    { id: 'a@x.com', name: 'a@x.com', provider: 'codex' },
    { id: 'b@x.com', name: '🟠降智', provider: 'codex' },
  ];

  const r7 = poolStabilityReport([j1, j2, old], accs, 'codex', 7, now);
  expect(r7.ranking.map((x) => [x.id, x.rate])).toEqual([
    ['a@x.com', 100],
    ['b@x.com', 0],
  ]);
  expect(r7.peakHour).toBe(21);
  expect(r7.peakCount).toBe(2);
  expect(r7.totalIssues).toBe(2);

  // 30-day window includes the older degraded run for a@x.com (2/3 = 67%).
  const r30 = poolStabilityReport([j1, j2, old], accs, 'codex', 30, now);
  expect(r30.ranking[0]).toMatchObject({ id: 'a@x.com', healthy: 2, total: 3, rate: 67 });
});

test('Overview cards include quick copy-email, quick verdict toggle, and Stability toggle; MonitorSettings shows quotaRecheck', () => {
  const job = demoHistory();
  addAccountVerdicts(job);
  const html = renderToStaticMarkup(
    <AccountVerdicts
      provider={demoAccounts[0].provider}
      onProviderChange={() => {}}
      jobs={[job]}
      accounts={demoAccounts}
      availableModels={demoModels}
      monitoredModels={[]}
      locale="zh-Hans"
      onChange={async () => {}}
      renderDetails={() => null}
    />,
  );
  expect(html).toContain('稳定度');
  expect(html).toContain('复制账号邮箱');
  expect(html).toContain('card-quick-ops');

  const msHtml = renderToStaticMarkup(
    <MonitorSettings
      accounts={demoAccounts}
      models={demoModels}
      running={false}
      ready
      locale="zh-Hans"
      onAction={async () => true}
    />,
  );
  expect(msHtml).toContain('额度恢复或隔离到期后自动补测一次');
});
