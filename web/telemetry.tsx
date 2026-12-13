import { useMemo, useState } from 'react';
import { Bell, WarningCircle } from '@phosphor-icons/react';
import type { Job, Sample } from '../src/types';
import { comparisons, type Point } from '../src/evidence';
import { ComparisonNote, signals, pct } from './monitor-evidence';
import type { Locale } from './locale';

export { seriesByAccount, type Point } from '../src/evidence';
const lang = (l: Locale) => (cn: string, tw: string, en: string) =>
  l === 'en' ? en : l === 'zh-Hant' ? tw : cn;
export const statusOf = (p: Point) => p.verdict.override?.status ?? p.verdict.automatic;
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
          score(p),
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
          {tr('指纹趋势', '指紋趨勢', 'Fingerprint trend')} · {data.length}{' '}
          {tr('次检测', '次檢測', 'checks')} · {anomalies.length}{' '}
          {tr('次疑似降智', '次疑似降智', 'suspected')}
        </strong>
        <div className="lab-ranges">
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
                  '目标型号库内概率 · 点选柱条查看当次样本',
                  '目標型號庫內機率 · 點選柱條查看當次樣本',
                  'Target probability · select a bar to inspect that run',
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
              · {tr('目标概率', '目標機率', 'Target')} {score(selected)}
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
}: {
  jobs: Job[];
  locale: Locale;
  onRead: (id: string) => Promise<void>;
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
  const peers = useMemo(() => comparisons(jobs), [jobs]);
  const label = tr('状态变化', '狀態變化', 'Status changes');
  const names = {
    ...signals(locale),
    normal: tr('正常', '正常', 'Normal'),
    pending: tr('待确认', '待確認', 'Inconclusive'),
    degraded: tr('疑似降智', '疑似降智', 'Suspected degradation'),
    failed: tr('检测失败', '檢測失敗', 'Failed'),
  };
  if (!alerts.length) return null;
  return (
    <details className="lab-alerts">
      <summary>
        <span role="status">
          <Bell size={15} /> {label} · {alerts.length}
        </span>
      </summary>
      <div>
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
              <div>
                <strong>
                  {new Date(first.finishedAt || first.createdAt).toLocaleString(locale)}
                </strong>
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
                        const recovered = change?.to === 'normal';
                        return (
                          <p key={r.id} className={recovered ? 'recovered' : ''}>
                            {!recovered && <WarningCircle size={14} />}{' '}
                            {r.target.accountName || r.target.account} · {r.target.model} ·{' '}
                            {change?.from && names[change.from] + ' → '}
                            {recovered
                              ? tr('已恢复正常', '已恢復正常', 'Recovered')
                              : names[change?.to ?? r.verdict!.automatic]}
                            {r.verdict?.override &&
                              tr('（已人工改判）', '（已人工改判）', ' (overridden)')}
                          </p>
                        );
                      })}
                    {j.error && <p>{j.error}</p>}
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="secondary-button"
                onClick={async () => {
                  for (const job of batches) await onRead(job.id);
                }}
              >
                {tr('标为已读', '標為已讀', 'Mark read')}
              </button>
            </div>
          );
        })}
      </div>
    </details>
  );
}
