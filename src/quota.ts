import type { QuotaSnapshot } from './types';

// Magpie caches these windows. Never project raw usage, billing or routing data.
export const QUOTA_TTL = 30 * 60_000;
type Levels = Array<{ name: string; level: number; reset: number }>;
const levels = new WeakMap<QuotaSnapshot, Levels>();
export function quotaChange(
  before: QuotaSnapshot | undefined,
  after: QuotaSnapshot | undefined,
  started: number,
) {
  if (
    !before ||
    !after ||
    after.readAt <= started ||
    before.readAt > started ||
    before.validUntil <= after.readAt ||
    after.validUntil <= Date.now()
  )
    return;
  const a = levels.get(before),
    b = levels.get(after);
  if (!a || !b || a.length !== b.length) return;
  const change = [];
  for (const w of a) {
    const next = b.find((x) => x.name === w.name && x.reset === w.reset);
    if (!next || next.level > w.level) return;
    change.push({ name: w.name, points: Math.round((w.level - next.level) * 100) / 100 });
  }
  return change;
}
export function quotaSnapshot(
  item: Record<string, unknown>,
  now = Date.now(),
): QuotaSnapshot | undefined {
  if (
    item.provider !== 'codex' ||
    item.error ||
    !Array.isArray(item.windows) ||
    !item.windows.length
  )
    return;
  const readAt = typeof item.readAt === 'string' ? Date.parse(item.readAt) : NaN;
  if (!Number.isFinite(readAt) || readAt > now || now - readAt >= QUOTA_TTL) return;
  let validUntil = readAt + QUOTA_TTL;
  let empty = false;
  const values: Levels = [];
  const names = new Set<string>();
  for (const w of item.windows) {
    const name = typeof w?.name === 'string' ? w.name.trim().toLowerCase() : '';
    if (!/^(5 hours|7 days|30 days|monthly|weekly)$/.test(name) || names.has(name)) return;
    names.add(name);
    const reset = Date.parse(w.resetsAt);
    if (
      !Number.isFinite(reset) ||
      reset <= now ||
      !Number.isFinite(w.remaining) ||
      w.remaining < 0 ||
      w.remaining > 100
    )
      return;
    if (w.used != null && (!Number.isFinite(w.used) || Math.abs(w.remaining + w.used - 100) > 0.01))
      return;
    validUntil = Math.min(validUntil, reset);
    values.push({ name, level: w.remaining, reset });
    empty ||= w.remaining === 0;
  }
  const q: QuotaSnapshot = { state: empty ? 'empty' : 'available', readAt, validUntil };
  levels.set(q, values);
  return q;
}
