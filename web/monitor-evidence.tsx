import { MIN_BASELINE, DROP, summarize, type Point, type Comparison } from '../src/evidence';
import type { Locale } from './locale';
import { failureCauses } from '../src/failure';
import type { FailureKind } from '../src/types';

const lang = (locale: Locale) => (cn: string, tw: string, en: string) =>
  locale === 'en' ? en : locale === 'zh-Hant' ? tw : cn;
export const pct = (p: number) =>
  p > 0 && p < 0.01 ? '<1%' : p > 0.99 && p < 1 ? '>99%' : Math.round(p * 100) + '%';

export function failureLabels(locale: Locale): Record<FailureKind, string> {
  const tr = lang(locale);
  return {
    quota: tr('额度耗尽', '額度耗盡', 'Quota exhausted'),
    available429: tr('有额 429', '有額 429', '429 with quota'),
    rate: tr('请求限流', '請求限流', 'Rate limited'),
    overload: tr('服务过载', '服務過載', 'Overloaded'),
    unavailable503: tr('服务 503', '服務 503', 'HTTP 503'),
    timeout: tr('响应超时', '回應逾時', 'Timed out'),
    blocked: tr('请求被拒', '請求被拒', 'Request blocked'),
    limited: tr('限制待查', '限制待查', 'Unclear limit'),
    mixed: tr('多种原因', '多種原因', 'Multiple causes'),
  };
}

export function failureHints(locale: Locale): Record<FailureKind, string> {
  const tr = lang(locale);
  return {
    unavailable503: tr(
      'HTTP 503 服务暂不可用，可能过载或正在维护。',
      'HTTP 503 服務暫不可用，可能過載或正在維護。',
      'HTTP 503. The service may be overloaded or under maintenance.',
    ),
    available429: tr(
      '收到 429，检测时缓存显示仍有额度，具体限制原因未知。',
      '收到 429，檢測時快取顯示仍有額度，具體限制原因未知。',
      '429 with quota left in the cached report. Exact cause unknown.',
    ),
    quota: tr(
      '账号用量已达上限，额度恢复后再测。',
      '帳號用量已達上限，額度恢復後再測。',
      'Usage limit reached. Retest after quota resets.',
    ),
    rate: tr(
      '请求触发速率限制，请降低并发或稍后复测。',
      '請求觸發速率限制，請降低並行數或稍後複測。',
      'Rate limited. Reduce concurrency or retry later.',
    ),
    overload: tr(
      '上游服务过载，请稍后复测。',
      '上游服務過載，請稍後複測。',
      'Upstream overloaded. Retry later.',
    ),
    timeout: tr(
      '请求超时，无法判断模型能力。',
      '請求逾時，無法判斷模型能力。',
      'Request timed out. Model quality is unknown.',
    ),
    blocked: tr(
      '上游策略拒绝了采样请求。',
      '上游政策拒絕了取樣請求。',
      'Upstream policy blocked the sample.',
    ),
    limited: tr(
      '仅收到 HTTP 429，无法区分额度耗尽与临时限流。',
      '僅收到 HTTP 429，無法區分額度耗盡與暫時限流。',
      'HTTP 429 alone cannot distinguish quota exhaustion from throttling.',
    ),
    mixed: tr(
      '本轮采样有多种失败原因。',
      '本輪取樣有多種失敗原因。',
      'Samples failed for different reasons.',
    ),
  };
}

export function signals(locale: Locale) {
  const tr = lang(locale);
  return {
    ...failureLabels(locale),
    passed: tr('测试通过', '測試通過', 'Passed'),
    missed: tr('未通过', '未通過', 'Missed'),
    visual: tr('人工判断', '人工判斷', 'Manual review'),
    high: tr('高度疑似', '高度疑似', 'Strong signal'),
    volatile: tr('模型波动', '模型波動', 'Unstable'),
    recovering: tr('恢复中', '恢復中', 'Recovering'),
    drift: tr('偏离基线', '偏離基線', 'Below baseline'),
    broad: tr('群体偏移', '群體偏移', 'Group shift'),
  };
}

export function ComparisonNote({ group, locale }: { group: Comparison; locale: Locale }) {
  const tr = lang(locale);
  return (
    <span>
      {tr('同轮可比账号', '同輪可比帳號', 'Comparable accounts')} · {group.deviations}/{group.total}{' '}
      {tr('指纹偏离', '指紋偏離', 'deviated')}
      {group.common && (
        <>
          {' '}
          · {group.count} {tr('个指向', '個指向', 'closest to')} {group.common}
        </>
      )}
      {group.broad && (
        <>
          {' '}
          ·{' '}
          {tr(
            '请先排查路由、模型或参考库更新',
            '請先排查路由、模型或參考庫更新',
            'Check routing, model and reference updates first',
          )}
        </>
      )}
    </span>
  );
}

export function EvidencePanel({
  points,
  group,
  locale,
}: {
  points: Point[];
  group?: Comparison;
  locale: Locale;
}) {
  const tr = lang(locale);
  const s = summarize(points);
  const v = points[0].verdict;
  const date = (iso?: string) =>
    iso
      ? new Date(iso).toLocaleString(locale, {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        })
      : '—';
  const range = (b: typeof s.week) =>
    b.median === undefined
      ? b.n + '/' + MIN_BASELINE + ' ' + tr('次正常', '次正常', 'normal')
      : pct(b.median) +
        ' · ' +
        b.n +
        tr(' 次', ' 次', ' runs') +
        ' (' +
        pct(b.min) +
        '–' +
        pct(b.max) +
        ')';
  const explanation = {
    ...signals(locale),
    ...failureHints(locale),
    high: tr(
      '连续两轮以上指向同一替代模型',
      '連續兩輪以上指向同一替代模型',
      'Repeated matches to the same alternative',
    ),
    volatile: tr(
      '异常候选不一致，或恢复期间再次出现偏差',
      '異常候選不一致，或恢復期間再次出現偏差',
      'Different alternatives or a new deviation during recovery',
    ),
    recovering: tr(
      '已正常 1 次，再正常 1 次确认恢复',
      '已正常 1 次，再正常 1 次確認恢復',
      'One normal result. One more needed for recovery.',
    ),
    drift: tr(
      '低于正常基线，建议复核',
      '低於正常基線，建議複核',
      'Below baseline. Retest recommended.',
    ),
    degraded: tr(
      '本轮指纹偏差明显，建议复核',
      '本輪指紋偏差明顯，建議複核',
      'Large fingerprint deviation. Retest recommended.',
    ),
    normal: s.recovered
      ? tr(
          '连续两次正常，已恢复',
          '連續兩次正常，已恢復',
          'Recovered after two consecutive matches',
        )
      : tr('指纹符合目标模型', '指紋符合目標模型', 'Matches target fingerprint'),
    failed: tr(
      '检测失败，未计入基线',
      '檢測失敗，未計入基線',
      'Test failed. Excluded from baseline.',
    ),
    pending: tr('证据不足，暂不判定', '證據不足，暫不判定', 'Inconclusive evidence'),
  };
  return (
    <section className="monitor-evidence">
      <strong>
        {v.override
          ? tr('本轮已人工标记', '本輪已人工標記', 'Manual label for this run')
          : group?.broad && v.automatic === 'degraded'
            ? signals(locale).broad
            : explanation[s.status]}
      </strong>
      {v.failure === 'mixed' && (
        <div>
          {failureCauses(points[0].result)
            .map((k) => failureLabels(locale)[k])
            .join(' · ')}
        </div>
      )}
      {v.best && (
        <div>
          {tr('最相似', '最相似', 'Closest')} · {v.best.model} {pct(v.best.probability)}{' '}
          {s.delta !== undefined && Math.round(s.delta * 100) > 0 && (
            <>
              {' '}
              · {tr('较基线下降', '較基線下降', 'Below baseline by')} {Math.round(s.delta * 100)}{' '}
              {tr('个百分点', '個百分點', 'pp')}
            </>
          )}
        </div>
      )}
      {group && <ComparisonNote group={group} locale={locale} />}
      <div className="baseline-grid">
        <div>
          <small>{tr('7 天正常中位数', '7 天正常中位數', '7-day normal median')}</small>
          {range(s.week)}
        </div>
        <div>
          <small>{tr('30 天正常中位数', '30 天正常中位數', '30-day normal median')}</small>
          {range(s.month)}
        </div>
        <div>
          <small>{tr('上次正常', '上次正常', 'Last normal')}</small>
          {date(s.lastNormal)}
        </div>
        <div>
          <small>{tr('连续偏离', '連續偏離', 'Consecutive deviations')}</small>
          {s.streak}
          {s.streak > 0 && ' · ' + tr('自 ', '自 ', 'since ') + date(s.since)}
        </div>
      </div>
    </section>
  );
}

export function EvidenceRules({ locale }: { locale: Locale }) {
  const tr = lang(locale);
  return (
    <p className="muted-line">
      {tr(
        '综合判定只比较近 30 天相同账号、模型、参考库和检测参数的结果。连续两次指向同一替代模型为高度疑似，连续两次正常确认恢复。人工标记仅对该轮生效。正常基线至少需要 ' +
          MIN_BASELINE +
          ' 次历史正常记录，优先用 7 天中位数，不足时用 30 天。本轮待确认且低于基线至少 ' +
          Math.round(DROP * 100) +
          ' 个百分点时建议复核。同轮至少 3 个账号偏离且占可比账号的三分之二以上时提示群体偏移。指纹差异不能证明能力下降。',
        '只比較近 30 天相同帳號、模型、參考庫和檢測參數的結果。連續兩次指向同一替代模型為高度疑似，連續兩次正常確認恢復。正常基線取至少 5 次正常紀錄的 7 天或 30 天中位數，待確認且下降至少 30 個百分點時建議複核。同輪至少 3 個帳號偏離且佔可比帳號三分之二以上時提示群體偏移。指紋差異不能證明能力下降。',
        'Compare 30 days of matching accounts, models, reference banks and settings. Two consistent alternatives strengthen suspicion. Two consecutive matches confirm recovery. A baseline uses 5 or more normal runs over 7 days, falling back to 30 days. An inconclusive result 30 percentage points below baseline warrants a retest. Group shift requires at least 3 deviations and two thirds of comparable accounts. Fingerprints do not measure capability.',
      )}
    </p>
  );
}
