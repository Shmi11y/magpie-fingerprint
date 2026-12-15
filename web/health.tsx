import type { Health } from '../src/health';
import type { Locale } from './locale';
import type { Point } from '../src/evidence';
import type { Account } from '../src/types';

const lang = (l: Locale) => (a: string, b: string, c: string) =>
  l === 'en' ? c : l === 'zh-Hant' ? b : a;
export function healthLabels(locale: Locale) {
  const tr = lang(locale);
  return {
    frequent429: tr('高频 429', '高頻 429', 'Frequent 429'),
    persistentLoad: tr('持续过载', '持續過載', 'Frequent overload'),
    slow: tr('疑似降速', '疑似降速', 'Slow'),
  };
}
const fraction = (n: number, d: number) => (d ? n + '/' + d : '—');
const percent = (n: number, d: number) => (d ? Math.round((n * 100) / d) + '%' : '—');
const seconds = (ms?: number) => (ms ? (ms / 1000).toFixed(2) + ' s' : '—');
const date = (iso: string | number, locale: Locale) =>
  new Date(iso).toLocaleString(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

export function HealthCells({ health: h, locale }: { health?: Health; locale: Locale }) {
  const tr = lang(locale),
    labels = healthLabels(locale);
  const speed = h?.perf?.slow == null ? '—' : h.perf.slow ? labels.slow : tr('正常', '正常', 'OK');
  const rate = h?.frequent429 ? labels.frequent429 : h ? fraction(h.limited, h.known) : '—';
  const load = h?.persistentLoad ? labels.persistentLoad : h ? fraction(h.loads, h.total) : '—';
  return (
    <>
      <span
        className={'health-cell ' + (h?.perf?.slow ? 'slow' : '')}
        data-label={tr('速度', '速度', 'Speed')}
        title={tr('首字节', '首位元組', 'First byte') + ' · ' + seconds(h?.perf?.first)}
      >
        {speed}
      </span>
      <span
        className={'health-cell ' + (h?.frequent429 ? 'frequent429' : '')}
        data-label={tr('有额 429', '有額 429', '429')}
        title={
          tr(
            '有额度且出现 429 的轮数 / 有额度轮数',
            '有額度且出現 429 的輪數 / 有額度輪數',
            '429 rounds with quota / rounds with quota',
          ) +
          ' · ' +
          fraction(h?.limited ?? 0, h?.known ?? 0)
        }
      >
        {rate}
      </span>
      <span
        className={'health-cell ' + (h?.persistentLoad ? 'persistentLoad' : '')}
        data-label={tr('过载', '過載', 'Load')}
        title={
          tr('过载轮数 / 有效轮数', '過載輪數 / 有效輪數', 'Overload rounds / eligible rounds') +
          ' · ' +
          fraction(h?.loads ?? 0, h?.total ?? 0)
        }
      >
        {load}
      </span>
    </>
  );
}

export function HealthDetails({
  health: h,
  entry,
  locale,
  account,
}: {
  health: Health;
  entry: Point;
  locale: Locale;
  account: Account;
}) {
  const tr = lang(locale);
  const { perf, last } = h;
  const quota = entry.result.quota;
  const current =
    account.quota && account.quota.validUntil > Date.now() ? account.quota : undefined;
  const state = (q: Account['quota']) =>
    q
      ? (q.state === 'available'
          ? tr('有额度', '有額度', 'Available')
          : tr('已用尽', '已用盡', 'Exhausted')) +
        ' · ' +
        date(q.readAt, locale)
      : tr('未知', '未知', 'Unknown');
  const speed = (v?: number) => (v ? v.toFixed(1) + ' ' + tr('数/秒', '數/秒', 'numbers/s') : '—');
  return (
    <section className="health-details">
      <strong>
        {tr('近期健康记录', '近期健康紀錄', 'Recent health')} ·{' '}
        {tr('7 天内最近 10 轮', '7 天內最近 10 輪', 'Last 10 runs in 7 days')}
      </strong>
      {h.total > 0 && (
        <div className="health-profile-bar">
          <span>
            {tr('7 天正常率', '7 天正常率', '7d healthy rate')}{' '}
            <strong>{h.healthyRate != null ? `${h.healthyRate}%` : '—'}</strong>
          </span>
          <span>
            {tr('正常', '正常', 'OK')} <strong>{h.healthyCount}</strong>
          </span>
          <span>
            {tr('降智', '降智', 'Degraded')} <strong>{h.degradedCount}</strong>
          </span>
          <span>
            {tr('失败', '失敗', 'Failed')} <strong>{h.failed}</strong>
          </span>
        </div>
      )}
      <dl>
        <dt>{tr('当前额度缓存', '目前額度快取', 'Current cache')}</dt>
        <dd>{state(current)}</dd>
        <dt>{tr('检测时额度缓存', '檢測時額度快取', 'Cache at test')}</dt>
        <dd>{state(quota)}</dd>
        <dt>{tr('有额度时 429', '有額度時 429', '429 with quota')}</dt>
        <dd className={h.frequent429 ? 'frequent429' : ''}>
          {fraction(h.limited, h.known)} · {percent(h.limited, h.known)}
        </dd>
        <dt>{tr('额度未知的 429', '額度未知的 429', '429, quota unknown')}</dt>
        <dd>{h.unverified}</dd>
        <dt>
          {tr('明确限流 / 过载 / 503', '明確限流 / 過載 / 503', 'Throttled / overload / 503')}
        </dt>
        <dd>
          {h.rate} / {h.loads} / {h.unavailable}
        </dd>
        <dt>
          {tr('失败率（排除无额度）', '失敗率（排除無額度）', 'Failure rate, quota excluded')}
        </dt>
        <dd>
          {fraction(h.failed, h.total)} · {percent(h.failed, h.total)}
        </dd>
        <dt>{tr('无额度排除 / 复测', '無額度排除 / 複測', 'Excluded / retested')}</dt>
        <dd>
          {h.excluded} / {h.retests}
        </dd>
      </dl>
      {last && last !== entry && (
        <p>
          {tr('上次有效指纹', '上次有效指紋', 'Last valid fingerprint')} ·{' '}
          {date(last.job.createdAt, locale)} ·{' '}
          {last.verdict.automatic === 'normal'
            ? tr('正常', '正常', 'Normal')
            : last.verdict.automatic === 'degraded'
              ? tr('疑似降智', '疑似降智', 'Suspected')
              : tr('待确认', '待確認', 'Inconclusive')}{' '}
          · {Math.round(last.verdict.expected!.probability * 100)}%
        </p>
      )}
      {perf && (
        <>
          <strong>
            {tr(
              '本轮速度 · 本账号 / 同组中位数',
              '本輪速度 · 本帳號 / 同組中位數',
              'Performance · account / peers',
            )}
          </strong>
          <dl>
            <dt>{tr('首字节', '首位元組', 'First byte')}</dt>
            <dd>
              {seconds(perf.first)} / {seconds(perf.peer.first)}
            </dd>
            <dt>{tr('数字输出', '數字輸出', 'Number output')}</dt>
            <dd>
              {speed(perf.speed)} / {speed(perf.peer.speed)}
            </dd>
            {(perf.reasoning != null || perf.peer.reasoning != null) && (
              <>
                <dt>{tr('思考深度（推理 Token）', '思考深度（推理 Token）', 'Reasoning tokens')}</dt>
                <dd className={perf.thinReasoning ? 'frequent429' : ''}>
                  {perf.reasoning != null ? Math.round(perf.reasoning) : '—'} /{' '}
                  {perf.peer.reasoning != null ? Math.round(perf.peer.reasoning) : '—'}
                  {perf.thinReasoning
                    ? ' · ' + tr('思考偏浅', '思考偏淺', 'Shallow reasoning')
                    : ''}
                </dd>
              </>
            )}
          </dl>
        </>
      )}
      {(h.turnStateBytes != null || h.safetyBuffering) && (
        <dl className="codex-header-diag">
          {h.turnStateBytes != null && (
            <>
              <dt>x-codex-turn-state</dt>
              <dd>{h.turnStateBytes} B</dd>
            </>
          )}
          {h.safetyBuffering && (
            <>
              <dt>safety-buffering</dt>
              <dd className="frequent429">{h.safetyBuffering}</dd>
            </>
          )}
        </dl>
      )}
    </section>
  );
}

export function HealthRules({ locale }: { locale: Locale }) {
  return (
    <p className="muted-line">
      {lang(locale)(
        '按账号和模型统计近 7 天最近 10 轮，同轮多次采样只计一次。仅用检测时 30 分钟内且未跨重置时间的 Codex 额度缓存，明确的额度错误优先。高频 429 需有额度时至少 3 轮出现 429 且占比 ≥50%。持续过载按相同门槛统计过载或满载提示。无额度失败不计入异常率，单独的 503 不算确认过载。复测统计插件发起的定向复测。速度对比要求同轮同参数至少 3 个其他账号，首字节 ≥3 秒且 ≥3 倍同组中位数，或数字输出速率 ≤ 同组中位数的一半，标为疑似降速。— 表示数据不足。服务异常不能证明模型降智。',
        '依帳號和模型統計近 7 天最近 10 輪。檢測時 30 分鐘內且未跨重置的 Codex 快取顯示有額度時，至少 3 輪 429 且佔比 ≥50% 為高頻。持續過載使用相同門檻，不含單獨的 503。排除無額度失敗。速度需同輪同參數至少 3 個其他帳號，首位元組 ≥3 秒且 ≥3 倍中位數或數字輸出速率 ≤ 中位數一半時提示降速。— 代表資料不足。服務異常不能證明降智。',
        'Last 10 rounds in 7 days per account and model. Frequent 429 requires at least 3 rounds and ≥50% of rounds with available Codex quota cached within 30 minutes before testing and before reset. Explicit quota errors take precedence. Same threshold for overload, excluding generic 503. Quota failures are excluded. Speed compares at least 3 matching peers in the same round. Slow means first byte ≥3 s and ≥3× median or number throughput ≤ half the median. A dash means insufficient data. Service errors do not establish degradation.',
      )}
    </p>
  );
}
