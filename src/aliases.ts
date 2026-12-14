import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { markFor as badgeMarkFor } from './badges';
import type { Account, AccountVerdict, Job, TargetResult } from './types';

const run = promisify(execFile);
type Mark = NonNullable<AccountVerdict['aliasLabel']>;
const priority: Mark[] = ['恢复', '降智', '限流降智'];
const ALIAS_PREFIX = /^(?:🔴限流降智|🟠降智|限流降智|降智)(?: · |$)/u;

export function markFor(r: TargetResult): Mark | undefined {
  const badge = badgeMarkFor(r);
  if (badge === 'limited') return '限流降智';
  if (badge === 'degraded') return '降智';
  if (badge === 'normal') return '恢复';
}

export function nextAlias(current: string, mark: Mark) {
  const base = current.replace(ALIAS_PREFIX, '');
  const tag = mark === '降智' ? '🟠降智' : mark === '限流降智' ? '🔴限流降智' : '';
  return tag ? tag + (base ? ' · ' + base : '') : base;
}

export async function cliAlias(id: string, value?: string) {
  const exe = process.platform === 'win32' ? 'magpie.com' : 'magpie';
  const args = ['accounts', 'alias', 'codex', id];
  if (value !== undefined) args.push(value || '--clear');
  const { stdout } = await run(exe, args, { timeout: 5000, windowsHide: true, encoding: 'utf8' });
  const s = stdout.trimEnd();
  return s.startsWith(id + ' has no name of its own') ? '' : s;
}

export type PoolEntry = {
  user: string;
  on?: boolean;
  active?: boolean;
  paused?: boolean;
  offUntil?: string | null;
  alias?: string;
};

export function orderRank(alias?: string, badge?: Account['badge']): number {
  if (badge === 'limited') return 2;
  if (badge === 'degraded') return 1;
  if (badge === 'normal') return 0;
  const tag = (alias ?? '').split(' · ')[0];
  if (tag === '🔴限流降智' || tag === '限流降智') return 2;
  if (tag === '🟠降智' || tag === '降智') return 1;
  return 0;
}

export function sortCodexPool(entries: PoolEntry[], accounts: Account[]): string[] | undefined {
  if (entries.some((e) => e.offUntil)) return;
  const enabled = entries.filter((e) => (e.on && !e.paused) || (e.active && !e.paused));
  if (enabled.length < 2) return;
  if (enabled.some((e) => !e.user || e.user.includes(',') || /[\r\n\0]/.test(e.user))) return;
  const badges = new Map(
    accounts.filter((a) => a.provider === 'codex').map((a) => [a.id.toLowerCase(), a.badge]),
  );
  const sorted = enabled
    .map((e, index) => ({
      user: e.user,
      rank: orderRank(e.alias, badges.get(e.user.toLowerCase())),
      index,
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.user);
  const current = enabled.map((e) => e.user);
  if (sorted.every((u, i) => u === current[i])) return;
  return sorted;
}

export async function cliPoolList(): Promise<PoolEntry[]> {
  const exe = process.platform === 'win32' ? 'magpie.com' : 'magpie';
  const { stdout } = await run(exe, ['accounts', 'codex', '--json'], {
    timeout: 8000,
    windowsHide: true,
    encoding: 'utf8',
  });
  const parsed = JSON.parse(stdout);
  return Array.isArray(parsed) ? parsed : [];
}

export async function cliPoolOrder(users: string[]): Promise<void> {
  const exe = process.platform === 'win32' ? 'magpie.com' : 'magpie';
  await run(exe, ['provider', 'pool', 'codex', '--accounts', users.join(',')], {
    timeout: 8000,
    windowsHide: true,
    encoding: 'utf8',
  });
}

export async function syncCodexOrder(
  accounts: Account[],
  listPool = cliPoolList,
  setOrder = cliPoolOrder,
): Promise<boolean> {
  try {
    const entries = await listPool();
    const next = sortCodexPool(entries, accounts);
    if (!next) return false;
    await setOrder(next);
    return true;
  } catch {
    return false;
  }
}

export async function syncAliases(job: Job, accounts: Account[], prior: Job[], command = cliAlias) {
  if (job.demo || job.state === 'cancelled' || job.state === 'interrupted') return;
  const groups = new Map<string, AccountVerdict[]>();
  for (const r of job.results) {
    const id = r.target.account;
    const mark = markFor(r);
    if (!id || !r.target.model.startsWith('codex/') || !mark || !r.verdict) continue;
    r.verdict.aliasLabel = mark;
    const group = groups.get(id) ?? [];
    group.push(r.verdict);
    groups.set(id, group);
  }
  for (const [id, group] of groups) {
    const email = id.split(' · ')[0].toLowerCase();
    const matches = accounts.filter(
      (a) => a.provider === 'codex' && a.id.split(' · ')[0].toLowerCase() === email,
    );
    const peers = job.roundId
      ? prior
          .filter((j) => j.roundId === job.roundId)
          .flatMap((j) => j.results)
          .filter((r) => r.target.account === id && r.target.model.startsWith('codex/'))
          .map((r) => r.verdict?.aliasLabel)
      : [];
    const marks = [...peers, ...group.map((v) => v.aliasLabel)];
    const mark = priority.filter((m) => marks.includes(m)).at(-1)!;
    if (
      !/^[^\s@-][^\s@]*@[^\s@]+$/.test(email) ||
      /[\r\n\0]/.test(id) ||
      matches.length !== 1 ||
      matches[0].id !== id ||
      (mark === '限流降智' && matches[0].quota?.state === 'empty')
    ) {
      for (const v of group) v.aliasSync = 'ambiguous';
      continue;
    }
    try {
      const current = await command(id);
      if (/[\r\n\0]/.test(current) || current.startsWith('-') || current.length > 256)
        throw Error();
      const next = nextAlias(current, mark);
      if (next !== current) {
        await command(id, next);
        if ((await command(id)) !== next) throw Error();
      }
      matches[0].name = next || id;
      for (const v of group) v.aliasSync = 'ok';
    } catch {
      for (const v of group) v.aliasSync = 'error';
    }
  }
}
