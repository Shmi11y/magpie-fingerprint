import { useEffect, useState } from 'react';
import { StatusBadge, type Row } from './badge';
import { localeFor, type Locale } from './locale';
import { subscribeTheme } from './magpie';

export function StatusPanel({
  get,
  initialLocale,
}: {
  get: () => Promise<{ accounts: Row[]; error: boolean }>;
  initialLocale?: Locale;
}) {
  const [locale, setLocale] = useState<Locale>(
    initialLocale ??
      localeFor(typeof window === 'undefined' ? undefined : window.__FINGERPRINT__?.lang),
  );
  const [data, setData] = useState<Row[]>();
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [only, setOnly] = useState(false);
  const [tick, refresh] = useState(0);
  const t = (a: string, b: string, c: string) =>
    locale === 'en' ? c : locale === 'zh-Hant' ? b : a;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(
    () =>
      subscribeTheme((theme) => {
        setLocale(localeFor(theme.lang));
        document.documentElement.dataset.theme = theme.dark ? 'dark' : 'light';
      }),
    [],
  );

  useEffect(() => {
    let disposed = false;
    let timer: number | undefined;
    const poll = async () => {
      try {
        const result = await get();
        if (!disposed) {
          setData(result.accounts);
          setError(result.error);
        }
      } catch {
        if (!disposed) setError(true);
      }
      if (!disposed) timer = window.setTimeout(poll, 15000);
    };
    void poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [get, tick]);

  const issue = (a: Row) => a.badge === 'degraded' || a.badge === 'limited';
  const needle = query.trim().toLowerCase();
  const rows = (data || []).filter(
    (r) =>
      (!only || issue(r)) &&
      (!needle ||
        r.id.toLowerCase().includes(needle) ||
        (r.name ? r.name.toLowerCase().includes(needle) : false)),
  );
  const flaggedCount = (data || []).filter(issue).length;

  return (
    <section className="fp-panel">
      <div className="fp-tools">
        <span>
          {data?.length ?? 0} {t('个账号', '個帳號', 'accounts')} · {flaggedCount}{' '}
          {t('个异常', '個異常', 'flagged')}
        </span>
        <input
          type="search"
          placeholder={t('搜索账号', '搜尋帳號', 'Search accounts')}
          aria-label={t('搜索账号', '搜尋帳號', 'Search accounts')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="button" aria-pressed={only} onClick={() => setOnly(!only)}>
          {t('仅异常', '僅異常', 'Flagged')}
        </button>
        <button type="button" onClick={() => refresh(tick + 1)}>
          {t('刷新', '重新整理', 'Refresh')}
        </button>
      </div>
      {error && (
        <div className="fp-alert" role="alert">
          {t(
            '读取或保存失败，状态可能未更新。',
            '讀取或儲存失敗，狀態可能未更新。',
            'Status unavailable or not saved.',
          )}
        </div>
      )}
      <div className="fp-list">
        {rows.map((r) => (
          <div className="fp-row" key={r.id}>
            <span className="fp-who" title={r.name ? `${r.name} · ${r.id}` : r.id}>
              {r.name ? (
                <>
                  <strong>{r.name}</strong> <span className="fp-id">{r.id}</span>
                </>
              ) : (
                r.id
              )}
            </span>
            {r.empty && <StatusBadge badge="empty" locale={locale} />}
            {(r.badge || !r.empty) && <StatusBadge badge={r.badge || 'unknown'} locale={locale} />}
          </div>
        ))}
        {!rows.length && (
          <div className="fp-row fp-empty-row">
            {!data
              ? t('正在读取…', '正在讀取…', 'Loading…')
              : !data.length
                ? t('暂无可用账号缓存', '暫無可用帳號快取', 'No cached accounts')
                : t('没有匹配的账号', '沒有符合的帳號', 'No matches')}
          </div>
        )}
      </div>
    </section>
  );
}
