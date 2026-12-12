import type { Account, Model, Target, Job, TargetResult, VerdictStatus } from './types';

export const accountKey = (a: Account) => JSON.stringify([a.provider, a.id]);
export const pairKey = (t: Target) => JSON.stringify([t.model, t.account]);
export const issue = (s?: VerdictStatus) => s === 'degraded' || s === 'failed';

export function latestChecks(history: Job[]) {
  const latest = new Map<string, TargetResult>();
  for (const job of history) {
    if (['running', 'queued', 'cancelled', 'interrupted'].includes(job.state)) continue;
    for (const r of job.results) {
      if (!r.target.account || !r.verdict || r.state === 'cancelled') continue;
      const key = pairKey(r.target);
      if (!latest.has(key)) latest.set(key, r);
    }
  }
  return latest;
}

// Compare automatic results per pinned pair. A manual label is not a new observation.
export function changesFor(job: Job, previous: Map<string, TargetResult>) {
  const changes: NonNullable<Job['changes']> = [];
  if (job.state === 'cancelled' || job.state === 'interrupted') return changes;
  for (const r of job.results) {
    if (!r.target.account || !r.verdict || r.state === 'cancelled') continue;
    const from = previous.get(pairKey(r.target))?.verdict?.automatic;
    const to = r.verdict.automatic;
    if (from !== to && (issue(to) || (issue(from) && to === 'normal')))
      changes.push({ resultId: r.id, from, to });
  }
  return changes;
}

export function monitorTargets(
  modelIds: string[],
  models: Model[],
  accounts: Account[],
  excluded: string[] = [],
): Target[] {
  const skip = new Set(excluded);
  const visible = new Map(models.map((model) => [model.id, model]));
  return modelIds.flatMap((id) => {
    const model = visible.get(id);
    if (!model) return [];
    return accounts
      .filter((account) => account.provider === model.provider && !skip.has(accountKey(account)))
      .map((account) => ({ model: id, account: account.id, accountName: account.name }));
  });
}
