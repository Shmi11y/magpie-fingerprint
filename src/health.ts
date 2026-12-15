import { observed, profile, type Point } from './evidence';
import { failureCauses, saw429 } from './failure';
import type { Job, TargetResult } from './types';

export const healthFlags = ['frequent429', 'persistentLoad', 'slow'] as const;
export type HealthFlag = (typeof healthFlags)[number];
const day = 86400000;
function median(values: number[], min = 2) {
  if (values.length < min) return;
  values.sort((a, b) => a - b);
  const i = Math.floor(values.length / 2);
  return (values[i] + values[values.length - 1 - i]) / 2;
}
function timing(r: TargetResult) {
  const first: number[] = [],
    speed: number[] = [],
    reasoning: number[] = [];
  r.samples.forEach((s, i) => {
    if (s?.state !== 'complete') return;
    if (s.first_byte_ms != null && s.first_byte_ms > 0) first.push(s.first_byte_ms);
    const rate = r.provenance[i]?.numbersPerSecond;
    if (rate && rate > 0 && Number.isFinite(rate)) speed.push(rate);
    const think = r.provenance[i]?.usage?.reasoning;
    if (typeof think === 'number' && Number.isFinite(think) && think >= 0) reasoning.push(think);
  });
  return {
    first: median(first),
    speed: median(speed),
    reasoning: median(reasoning, 1),
  };
}
type Timing = ReturnType<typeof timing>;
export type Performance = Timing & { peer: Timing; slow?: boolean; thinReasoning?: boolean };

// Each other account contributes one median. Targeted retries are a biased sample.
export function performanceByResult(jobs: Job[]) {
  const groups = new Map<string, Map<string, TargetResult>>();
  const metrics = new Map<TargetResult, Performance>();
  for (const job of jobs) {
    if (!observed(job)) continue;
    for (const result of job.results) {
      const account = result.target.account,
        verdict = result.verdict;
      if (
        !account ||
        result.skip ||
        result.state !== 'completed' ||
        !verdict ||
        verdict.automatic === 'failed'
      )
        continue;
      metrics.set(result, {
        ...timing(result),
        peer: { first: undefined, speed: undefined, reasoning: undefined },
      });
      if (job.targeted) continue;
      const key = JSON.stringify([
        job.roundId ?? job.id,
        profile({ job, result, verdict }),
        result.steps?.map((step) => step.method),
        job.config.sampleParallel,
        job.config.targetParallel,
      ]);
      const group = groups.get(key) ?? new Map<string, TargetResult>();
      group.set(account, result);
      groups.set(key, group);
    }
  }
  for (const group of groups.values()) {
    if (group.size < 4) continue;
    const members = [...group.values()].map((r) => metrics.get(r)!);
    for (const m of members) {
      const others = members.filter((o) => o !== m);
      m.peer.first = median(
        others.flatMap((o) => o.first ?? []),
        3,
      );
      m.peer.speed = median(
        others.flatMap((o) => o.speed ?? []),
        3,
      );
      m.peer.reasoning = median(
        others.flatMap((o) => (o.reasoning != null ? [o.reasoning] : [])),
        3,
      );
      if (m.first && m.peer.first) m.slow = m.first >= Math.max(3000, 3 * m.peer.first);
      if (m.speed && m.peer.speed) m.slow = !!m.slow || m.speed <= m.peer.speed / 2;
      if (m.peer.reasoning != null && m.peer.reasoning >= 120 && m.reasoning != null) {
        m.thinReasoning = m.reasoning <= m.peer.reasoning * 0.2;
      }
    }
  }
  return metrics;
}

function observation(p: Point) {
  const r = p.result;
  const causes = new Set(failureCauses(r));
  if (p.verdict.failure) causes.add(p.verdict.failure);
  const raw429 = saw429(r);
  const empty = causes.has('quota');
  const available = !empty && r.quota?.state === 'available';
  const load = causes.has('overload');
  const http503 =
    r.provenance.some((x) => x?.httpStatus === 503) ||
    causes.has('unavailable503') ||
    [r.error, ...r.samples.map((s) => s?.error)].some((e) => /http 503\b/i.test(e ?? ''));
  const rate429 =
    raw429 && (causes.has('rate') || causes.has('available429') || causes.has('limited'));
  return {
    empty,
    available,
    raw429,
    rate429,
    load,
    http503,
    rate: causes.has('rate'),
    failed: r.state === 'failed',
    healthy:
      r.state === 'completed' &&
      ((p.verdict.override?.status ?? p.verdict.automatic) === 'normal' ||
        (!p.verdict.override && p.verdict.probe === 'passed')),
    degraded:
      (p.verdict.override?.status ?? p.verdict.automatic) === 'degraded' ||
      (!p.verdict.override && p.verdict.probe === 'missed'),
    retest: !!p.job.targeted,
  };
}

// Input is newest first for one account and model. Keep quota evidence tied to its own run.
export function accountHealth(
  points: Point[],
  metrics: Map<TargetResult, Performance>,
  now = Date.now(),
) {
  const latest = points[0];
  const seen = new Set<string>();
  const recent = points
    .filter((p) => {
      const key = p.job.roundId ?? p.job.id;
      if (
        p.job.demo !== latest.job.demo ||
        !observed(p.job) ||
        !!p.result.skip ||
        p.result.state === 'cancelled' ||
        p.verdict.reason === 'route-mismatch' ||
        Date.parse(p.job.createdAt) < now - 7 * day ||
        seen.has(key)
      )
        return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10)
    .map(observation);
  const usable = recent.filter((r) => !r.empty);
  const confirmed = usable.filter((r) => r.available);
  const limited = confirmed.filter((r) => r.rate429).length;
  const loads = usable.filter((r) => r.load).length;
  const frequent429 = limited >= 3 && limited * 2 >= confirmed.length;
  const persistentLoad = loads >= 3 && loads * 2 >= usable.length;
  const perf = metrics.get(latest.result);
  const flags: HealthFlag[] = [];
  if (frequent429) flags.push('frequent429');
  if (persistentLoad) flags.push('persistentLoad');
  if (perf?.slow) flags.push('slow');
  const last = points.find(
    (p) => p.job.demo === latest.job.demo && p.result.state === 'completed' && p.verdict.expected,
  );
  const healthyCount = usable.filter((r) => r.healthy).length;
  const degradedCount = usable.filter((r) => r.degraded).length;
  const latestProv = latest.result.provenance.find(
    (p) => p?.turnStateBytes != null || p?.safetyBuffering,
  );
  return {
    flags,
    perf,
    last,
    frequent429,
    persistentLoad,
    limited,
    known: confirmed.length,
    loads,
    total: usable.length,
    excluded: recent.length - usable.length,
    failed: usable.filter((r) => r.failed).length,
    rate: usable.filter((r) => r.rate).length,
    unverified: usable.filter((r) => r.raw429 && !r.available).length,
    unavailable: usable.filter((r) => r.http503).length,
    retests: recent.filter((r) => r.retest).length,
    healthyCount,
    degradedCount,
    healthyRate: usable.length ? Math.round((healthyCount * 100) / usable.length) : undefined,
    turnStateBytes: latestProv?.turnStateBytes,
    safetyBuffering: latestProv?.safetyBuffering,
  };
}
export type Health = ReturnType<typeof accountHealth>;
