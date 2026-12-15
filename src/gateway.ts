import type { Account, Model, Provenance, QuotaMeter } from './types';
import { boundedText } from './http';
import { quotaSnapshot } from './quota';

function shortWindowLabel(name: string): string | undefined {
  const n = name.trim().toLowerCase();
  if (/extra|bonus|overage/.test(n)) return;
  if (/^5\s*(?:h|hr|hrs|hour|hours)$/.test(n) || n === '5 小时') return '5h';
  if (/^7\s*(?:d|day|days)$/.test(n) || n === '7 天') return '7d';
  if (/^1\s*(?:d|day)$/.test(n) || n === '24 hours') return '24h';
  if (/month|30\s*d/.test(n)) return '30d';
  return name.trim().slice(0, 10) || undefined;
}

function extractMeters(item: any): QuotaMeter[] {
  if (!Array.isArray(item?.windows) || item.error) return [];
  const meters: QuotaMeter[] = [];
  for (const w of item.windows) {
    if (!w || typeof w.name !== 'string') continue;
    const label = shortWindowLabel(w.name);
    if (!label) continue;
    const rem =
      typeof w.remaining === 'number' && Number.isFinite(w.remaining)
        ? Math.max(0, Math.min(100, Math.round(w.remaining)))
        : typeof w.used === 'number' && Number.isFinite(w.used)
          ? Math.max(0, Math.min(100, Math.round(100 - w.used)))
          : undefined;
    if (rem === undefined) continue;
    meters.push({
      label,
      remaining: rem,
      ...(typeof w.resetsAt === 'string' && w.resetsAt ? { resetsAt: w.resetsAt } : {}),
    });
  }
  return meters.slice(0, 2);
}
/**
 * X-Magpie-Account's value for an account. A header value is ASCII on the
 * wire and fetch refuses to send any other, so a name that isn't (北冥,
 * plugins#615) goes percent-encoded, which Magpie reads back decoded. An
 * ASCII name goes as it is, as every Magpie before that reads it.
 */
export function accountHeader(account: string) {
  return /^[\x20-\x7e]*$/.test(account) ? account : encodeURIComponent(account);
}
export class Gateway {
  liveMeters: Record<string, QuotaMeter[]> = {};
  constructor(
    readonly url: string,
    private key = '',
  ) {}
  headers(extra: Record<string, string> = {}) {
    return {
      'content-type': 'application/json',
      ...(this.key ? { authorization: `Bearer ${this.key}` } : {}),
      ...extra,
    };
  }
  redact(message: unknown) {
    return String(message instanceof Error ? message.message : message)
      .replaceAll(this.key || '\u0000', '[redacted]')
      .slice(0, 500);
  }
  async catalog(): Promise<{ models: Model[]; accounts: Account[] }> {
    const res = await fetch(`${this.url}/v1/models`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Magpie model catalog returned HTTP ${res.status}.`);
    }
    const data = JSON.parse(await boundedText(res, 4 * 1024 * 1024)) as {
      data?: Record<string, any>[];
    };
    const models = (data.data || [])
      .filter((m) => {
        if (typeof m.id !== 'string' || !m.id.includes('/') || m.id.startsWith('group/'))
          return false;
        if (/^(embedding|image|audio)(_|$)/.test(m.type || '')) return false;
        if (Array.isArray(m.modalities?.output) && !m.modalities.output.includes('text'))
          return false;
        const native = Array.isArray(m.native_endpoints) ? m.native_endpoints : [];
        return (
          !native.length ||
          !native.every(
            (endpoint: unknown) =>
              typeof endpoint === 'string' && /\/(images|embeddings|audio)\b/.test(endpoint),
          )
        );
      })
      .map((m) => ({
        id: m.id,
        name: String(m.display_name || m.name || m.id),
        provider: m.id.split('/')[0],
        efforts: [
          ...new Set<string>(
            [m.reasoning_levels, m.supported_reasoning_levels].flatMap((levels) =>
              Array.isArray(levels)
                ? levels
                    .map((item) => (typeof item === 'string' ? item : item?.effort))
                    .filter(
                      (value): value is string =>
                        typeof value === 'string' && !!value && value.length <= 64,
                    )
                : [],
            ),
          ),
        ],
        nativeEndpoints: Array.isArray(m.native_endpoints)
          ? m.native_endpoints.filter((v: unknown) => typeof v === 'string')
          : [],
      }));
    return { models, accounts: await this.cachedAccounts() };
  }
  async cachedAccounts() {
    // kept=1 reads Magpie's cached report; opening this page must never probe
    // upstream accounts just to populate a selector.
    const accounts: Account[] = [];
    const nextMeters: Record<string, QuotaMeter[]> = {};
    try {
      const quotas = await fetch(`${this.url}/v1/magpie/quotas?kept=1`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(2500),
        redirect: 'error',
      });
      if (quotas.ok) {
        const report = JSON.parse(await boundedText(quotas, 1024 * 1024));
        for (const item of report.data || [])
          if (
            typeof item.provider === 'string' &&
            typeof item.user === 'string' &&
            item.user &&
            (!item.kind || item.kind === 'subscription')
          ) {
            const existing = accounts.find(
              (a) => a.provider === item.provider && a.id === item.user,
            );
            const meterKey = JSON.stringify([item.provider, item.user]);
            if (existing) {
              delete existing.quota;
              delete nextMeters[meterKey];
            } else {
              const quota = quotaSnapshot(item);
              const meters = extractMeters(item);
              if (meters.length) nextMeters[meterKey] = meters;
              // name is the provider's (WorkBuddy); alias is the account's own
              accounts.push({
                id: item.user,
                name: String(item.alias || item.user),
                provider: item.provider,
                ...(quota ? { quota } : {}),
              });
            }
          }
      } else {
        await quotas.body?.cancel();
      }
    } catch {
      /* Account enumeration is optional and may be denied by a scoped key. */
    }
    this.liveMeters = nextMeters;
    return accounts;
  }
  async route(provenance: Provenance) {
    try {
      const res = await fetch(
        `${this.url}/v1/magpie/route?session=${encodeURIComponent(provenance.session)}`,
        { headers: this.headers(), signal: AbortSignal.timeout(2500), redirect: 'error' },
      );
      if (!res.ok) {
        await res.body?.cancel();
        throw new Error(`Route metadata HTTP ${res.status}`);
      }
      provenance.route = JSON.parse(await boundedText(res, 256 * 1024));
      const route = (provenance.route as any)?.route ?? (provenance.route as any);
      if (route?.model && typeof route.model === 'string') {
        provenance.model ??= route.model;
        if (route.model !== provenance.requestedModel) provenance.mismatch = true;
      }
    } catch (e) {
      provenance.routeError = this.redact(e);
    }
  }
}
