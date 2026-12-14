import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { failureCauses } from './failure';
import type { Account, AccountVerdict, Job, TargetResult } from './types';

const run = promisify(execFile);
type Mark = NonNullable<AccountVerdict['aliasLabel']>;
const priority: Mark[] = ['恢复', '降智', '限流降智'];

export function markFor(r: TargetResult): Mark | undefined {
  const v = r.verdict;
  if (
    !v ||
    r.skip ||
    r.state === 'cancelled' ||
    r.quota?.state === 'empty' ||
    v.failure === 'quota' ||
    failureCauses(r).includes('quota') ||
    !r.provenance.some((p) => p?.sentAt)
  )
    return;
  if (v.automatic === 'failed' || r.state === 'failed') return '限流降智';
  if (v.automatic === 'degraded') return '降智';
  // A quick greeting or question alone cannot clear a prior fingerprint warning.
  if (v.automatic === 'normal' && v.sampleLeaders?.length === 3 && v.sampleLeaders.every(Boolean))
    return '恢复';
}

export function nextAlias(current: string, mark: Mark) {
  const base = current.replace(/^(?:限流降智|降智)(?: · |$)/u, '');
  return mark === '恢复' ? base : mark + (base ? ' · ' + base : '');
}

export async function cliAlias(id: string, value?: string) {
  const exe = process.platform === 'win32' ? 'magpie.com' : 'magpie';
  const args = ['accounts', 'alias', 'codex', id];
  if (value !== undefined) args.push(value || '--clear');
  const { stdout } = await run(exe, args, { timeout: 5000, windowsHide: true, encoding: 'utf8' });
  const s = stdout.trimEnd();
  return s.startsWith(id + ' has no name of its own') ? '' : s;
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
    if (
      !/^[^\s@-][^\s@]*@[^\s@]+$/.test(email) ||
      /[\r\n\0]/.test(id) ||
      matches.length !== 1 ||
      matches[0].id !== id ||
      matches[0].quota?.state === 'empty'
    ) {
      for (const v of group) v.aliasSync = 'ambiguous';
      continue;
    }
    const peers = job.roundId
      ? prior
          .filter((j) => j.roundId === job.roundId)
          .flatMap((j) => j.results)
          .filter((r) => r.target.account === id && r.target.model.startsWith('codex/'))
          .map((r) => r.verdict?.aliasLabel)
      : [];
    const marks = [...peers, ...group.map((v) => v.aliasLabel)];
    const mark = priority.filter((m) => marks.includes(m)).at(-1)!;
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
