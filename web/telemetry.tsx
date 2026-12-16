import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CheckCircle, WarningCircle, X } from '@phosphor-icons/react';
import type { Job, Sample } from '../src/types';
import { comparisons, type Point } from '../src/evidence';
import { ComparisonNote, signals, pct } from './monitor-evidence';
import type { Locale } from './locale';
import { methodLabel } from './method';
import { stripLegacyLabel } from './badge';
import { useSlidingThumb } from './motion';

export { seriesByAccount, type Point } from '../src/evidence';
const lang = (l: Locale) => (cn: string, tw: string, en: string) =>
  l === 'en' ? en : l === 'zh-Hant' ? tw : cn;
export const statusOf = (p: Point) =>
  p.verdict.override?.status ?? p.verdict.failure ?? p.verdict.probe ?? p.verdict.automatic;
export const score = (p: Point) => (p.verdict.expected ? pct(p.verdict.expected.probability) : '—');

export function Timeline({
  points,
  locale,
  onPick,
  selected,
}: {
  points: Point[];
  locale: Locale;
  onPick?: (p: Point) => void;
  selected?: string;
}) {
  const tr = lang(locale);
  const labels = {
    ...signals(locale),
    normal: tr('正常', '正常', 'Normal'),
    degraded: tr('疑似降智', '疑似降智', 'Suspected'),
    failed: tr('失败', '失敗', 'Failed'),
    pending: tr('待确认', '待確認', 'Inconclusive'),
  };
  return (
    <div className={onPick ? 'lab-bars interactive' : 'lab-bars'}>
      {[...points].reverse().map((p) => {
        const status = statusOf(p);
        const title = [
          new Date(p.job.createdAt).toLocaleString(locale),
          labels[status],
          (p.result.strategy ?? p.result.probeMethod)
            ? methodLabel(p.result.strategy ?? p.result.probeMethod!, locale)
            : score(p),
        ].join(' · ');
        const bar = (
          <i
            className={status}
            style={{
              height: p.verdict.expected
                ? Math.max(6, 100 * p.verdict.expected.probability) + '%'
                : '4px',
            }}
          />
        );
        return onPick ? (
          <button
            key={p.result.id}
            type="button"
            aria-label={title}
            title={title}
            aria-pressed={selected === p.result.id}
            onClick={() => onPick(p)}
          >
            {bar}
          </button>
        ) : (
          <span key={p.result.id} title={title}>
            {bar}
          </span>
        );
      })}
    </div>
  );
}

export function Trend({
  points,
  locale,
  render,
}: {
  points: Point[];
  locale: Locale;
  render: (p: Point) => React.ReactNode;
}) {
  const [days, setDays] = useState(0);
  const [picked, setPicked] = useState<string>();
  const rangeThumb = useSlidingThumb<HTMLDivElement>('button[aria-pressed="true"]', [days, locale]);
  const tr = lang(locale);
  const cutoff = Date.now() - days * 86400000;
  const data = points.filter((p) => !days || Date.parse(p.job.createdAt) >= cutoff);
  const selected = data.find((p) => p.result.id === picked) ?? data[0];
  const hourly = Array<number>(24).fill(0);
  const anomalies = data.filter((p) => statusOf(p) === 'degraded');
  for (const p of anomalies) hourly[new Date(p.job.createdAt).getHours()]++;
  const max = Math.max(...hourly, 1);
  return (
    <section className="lab-trend">
      <div className="lab-flex">
        <strong>
          {tr('检测趋势', '檢測趨勢', 'Test history')} · {data.length}{' '}
          {tr('次检测', '次檢測', 'checks')} · {anomalies.length}{' '}
          {tr('次疑似降智', '次疑似降智', 'suspected')}
        </strong>
        <div
          ref={rangeThumb.ref}
          className={'lab-ranges' + (rangeThumb.hasThumb ? ' has-thumb' : '')}
        >
          {rangeThumb.style && (
            <span className="seg-thumb" style={rangeThumb.style} aria-hidden="true" />
          )}
          {[1, 7, 30, 0].map((n) => (
            <button type="button" key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
              {n ? (n === 1 ? '24 h' : n + tr(' 天', ' 天', ' d')) : tr('全部', '全部', 'All')}
            </button>
          ))}
        </div>
      </div>
      {selected ? (
        <>
          <div className="lab-plots">
            <div>
              <small>
                {tr(
                  '点选查看回答 · 仅指纹检测显示目标概率',
                  '點選查看回覆 · 僅指紋檢測顯示目標機率',
                  'Select a reply · only fingerprints show target probabilities',
                )}
              </small>
              <div className="plot-scroll">
                <Timeline
                  points={data}
                  locale={locale}
                  selected={selected.result.id}
                  onPick={(p) => setPicked(p.result.id)}
                />
              </div>
              <div className="lab-flex">
                <small>
                  {new Date(data[data.length - 1].job.createdAt).toLocaleDateString(locale)}
                </small>
                <small>{new Date(data[0].job.createdAt).toLocaleDateString(locale)}</small>
              </div>
            </div>
            <div>
              <small>
                {tr('疑似降智的时段分布', '疑似降智的時段分佈', 'Suspected degradation by hour')}
              </small>
              <div className="lab-bars hourly">
                {hourly.map((count, i) => (
                  <span key={i} title={i + ':00 · ' + count}>
                    <i className="degraded" style={{ height: (100 * count) / max + '%' }} />
                  </span>
                ))}
              </div>
              <div className="lab-flex">
                <small>00</small>
                <small>06</small>
                <small>12</small>
                <small>18</small>
                <small>23</small>
              </div>
            </div>
          </div>
          <div className="lab-flex">
            <strong>{new Date(selected.job.createdAt).toLocaleString(locale)}</strong>
            <small>
              {selected.job.preset
                ? tr('定时检测', '定時檢測', 'Scheduled')
                : tr('手动检测', '手動檢測', 'Manual')}{' '}
              ·{' '}
              {(selected.result.strategy ?? selected.result.probeMethod)
                ? methodLabel(selected.result.strategy ?? selected.result.probeMethod!, locale)
                : tr('目标概率', '目標機率', 'Target') + ' ' + score(selected)}
            </small>
          </div>
          {render(selected)}
        </>
      ) : (
        <p>{tr('此时段没有记录', '此時段沒有記錄', 'No records in this period')}</p>
      )}
    </section>
  );
}

export function distribution(sample: Sample) {
  const numbers = ((sample.text || sample.raw_text || '').match(/\d+/g) ?? [])
    .slice(0, sample.expected_count)
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0);
  const max = Math.max(1, ...numbers);
  const bins = Array<number>(Math.min(40, max)).fill(0);
  for (const n of numbers) bins[Math.floor(((n - 1) / max) * bins.length)]++;
  return { bins, max, count: numbers.length };
}
export function SamplePlot({ sample, locale }: { sample: Sample; locale: Locale }) {
  const tr = lang(locale);
  const { bins, max, count } = distribution(sample);
  const peak = Math.max(1, ...bins);
  return (
    <div className="lab-sample">
      <div
        className="lab-bars"
        role="img"
        aria-label={tr('样本数字分布', '樣本數字分佈', 'Sample distribution') + ' · ' + count}
      >
        {bins.map((n, i) => (
          <span
            key={i}
            title={
              Math.ceil((i * max) / bins.length) +
              1 +
              '–' +
              Math.ceil(((i + 1) * max) / bins.length) +
              ' · ' +
              n
            }
          >
            <i style={{ height: (n / peak) * 100 + '%' }} />
          </span>
        ))}
      </div>
      <div className="lab-flex">
        <small>{count ? '1' : '—'}</small>
        <small>{tr('数字分布', '數字分佈', 'Distribution')}</small>
        <small>{count ? max : '—'}</small>
      </div>
    </div>
  );
}

export function AlertCenter({
  jobs,
  locale,
  onRead,
  onReadAll,
  onSelect,
}: {
  jobs: Job[];
  locale: Locale;
  onRead: (id: string) => Promise<void>;
  onReadAll?: () => Promise<void>;
  onSelect?: (account: string, model: string) => void;
}) {
  const tr = lang(locale);
  const rounds = new Map<string, Job[]>();
  for (const job of jobs) {
    if (job.alert !== 'unread') continue;
    const id = job.roundId ?? job.id;
    const batches = rounds.get(id) ?? [];
    batches.push(job);
    rounds.set(id, batches);
  }
  const alerts = [...rounds.values()];
  const hasUnread = alerts.length > 0;
  const peers = useMemo(() => comparisons(hasUnread ? jobs : []), [jobs, hasUnread]);
  const root = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const dismiss = () => {
    if (root.current) root.current.open = false;
    trigger.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const element = root.current;
      if (element && !event.composedPath().includes(element)) element.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && root.current?.open) {
        event.preventDefault();
        dismiss();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const label = tr('状态变化', '狀態變化', 'Status changes');
  const unread = tr('未读', '未讀', 'Unread') + ' ' + alerts.length;
  const names = {
    ...signals(locale),
    normal: tr('正常', '正常', 'Normal'),
    pending: tr('待确认', '待確認', 'Inconclusive'),
    degraded: tr('疑似降智', '疑似降智', 'Suspected degradation'),
    failed: tr('检测失败', '檢測失敗', 'Failed'),
  };
  return (
    <details
      ref={root}
      className="lab-alerts"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary ref={trigger} title={label} aria-label={label + ' · ' + unread}>
        <Bell size={18} aria-hidden="true" />
        {hasUnread && (
          <span className="unread-count" aria-hidden="true">
            {alerts.length > 99 ? '99+' : alerts.length}
          </span>
        )}
      </summary>
      <section className="alert-panel" aria-label={label}>
        <header>
          <strong>{label}</strong>
          {hasUnread && <span>{unread}</span>}
          {hasUnread && (
            <button
              type="button"
              className="alert-read-all"
              disabled={reading}
              onClick={async () => {
                closeButton.current?.focus({ preventScroll: true });
                setReading(true);
                try {
                  if (onReadAll) {
                    await onReadAll();
                  } else {
                    for (const batches of alerts) {
                      for (const job of batches) await onRead(job.id);
                    }
                  }
                } finally {
                  setReading(false);
                }
              }}
            >
              {tr('全部已读', '全部已讀', 'Mark all read')}
            </button>
          )}
          <button
            ref={closeButton}
            type="button"
            aria-label={tr('关闭通知', '關閉通知', 'Close notifications')}
            onClick={dismiss}
          >
            <X size={15} />
          </button>
        </header>
        <div className="alert-list">
          {!hasUnread && (
            <p className="alert-empty" role="status">
              {tr('暂无未读通知', '暫無未讀通知', 'No unread notifications')}
            </p>
          )}
          {alerts.map((batches) => {
            const [first] = batches;
            const groups = new Set(
              batches.flatMap((j) =>
                j.results.flatMap((r) => {
                  const group = peers.get(r);
                  return group?.broad &&
                    r.verdict?.automatic === 'degraded' &&
                    (!j.changes || j.changes.some((c) => c.resultId === r.id))
                    ? [group]
                    : [];
                }),
              ),
            );
            return (
              <div className="alert-row" key={first.roundId ?? first.id}>
                <header>
                  <time dateTime={first.finishedAt || first.createdAt}>
                    {new Date(first.finishedAt || first.createdAt).toLocaleString(locale, {
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                  <button
                    type="button"
                    disabled={reading}
                    onClick={async () => {
                      closeButton.current?.focus({ preventScroll: true });
                      setReading(true);
                      try {
                        for (const job of batches) await onRead(job.id);
                      } finally {
                        setReading(false);
                      }
                    }}
                  >
                    {tr('标为已读', '標為已讀', 'Mark read')}
                  </button>
                </header>
                {[...groups].map((g, i) => (
                  <p key={i}>
                    {g.model} · <ComparisonNote group={g} locale={locale} />
                  </p>
                ))}
                {batches.map((j) => (
                  <div key={j.id}>
                    {j.results
                      .filter((r) => !(r.verdict?.automatic === 'degraded' && peers.get(r)?.broad))
                      .filter((r) =>
                        j.changes
                          ? j.changes.some((c) => c.resultId === r.id)
                          : ['degraded', 'failed'].includes(r.verdict?.automatic ?? ''),
                      )
                      .map((r) => {
                        const change = j.changes?.find((c) => c.resultId === r.id);
                        const recovered = change?.to === 'normal' || change?.to === 'passed';
                        const to = change?.to ?? r.verdict!.automatic;
                        const content = (
                          <>
                            {recovered ? (
                              <CheckCircle size={16} className="recovered" />
                            ) : (
                              <WarningCircle size={16} />
                            )}
                            <div>
                              <strong>
                                {stripLegacyLabel(r.target.accountName || '') || r.target.account}
                              </strong>
                              <span>
                                {r.target.model} ·{' '}
                                {methodLabel(r.strategy ?? r.probeMethod, locale)}
                              </span>
                              <span className={recovered ? 'recovered' : 'alert-outcome'}>
                                {change?.from && names[change.from] + ' → '}
                                {change?.to === 'normal'
                                  ? tr('已恢复正常', '已恢復正常', 'Recovered')
                                  : names[to === 'failed' ? (r.verdict?.failure ?? to) : to]}
                                {r.verdict?.override &&
                                  tr('（已人工改判）', '（已人工改判）', ' (overridden)')}
                              </span>
                            </div>
                          </>
                        );
                        return onSelect && r.target.account ? (
                          <button
                            key={r.id}
                            type="button"
                            className="alert-event alert-event-btn"
                            title={tr('查看该账号详情', '查看該帳號詳情', 'Open account details')}
                            onClick={() => {
                              dismiss();
                              onSelect(r.target.account!, r.target.model);
                            }}
                          >
                            {content}
                          </button>
                        ) : (
                          <div key={r.id} className="alert-event">
                            {content}
                          </div>
                        );
                      })}
                    {j.error && <p>{j.error}</p>}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </section>
    </details>
  );
}
