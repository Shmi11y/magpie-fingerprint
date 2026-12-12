import { seriesByAccount, Timeline, Trend, score } from './telemetry';
import { MagnifyingGlass, ChartBar, Users } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import type {
  Account,
  AccountVerdict,
  Model,
  Job,
  ManualVerdict,
  TargetResult,
  VerdictStatus,
} from '../src/types';
import {
  DEVIATION_MAX_EXPECTED,
  DEVIATION_MIN_ALTERNATIVE,
  MANUAL_VERDICTS,
  NORMAL_MIN,
} from '../src/verdict';
import { AppMenu } from './AppMenu';
import type { Locale } from './locale';

type VerdictChange = (
  jobId: string,
  resultId: string,
  status: ManualVerdict | null,
) => Promise<void>;

const translate = (locale: Locale, hans: string, hant: string, en: string) =>
  locale === 'en' ? en : locale === 'zh-Hant' ? hant : hans;

function statusLabel(locale: Locale, status: VerdictStatus) {
  const labels = {
    normal: ['正常', '正常', 'Normal'],
    degraded: ['疑似降智', '疑似降智', 'Suspected degradation'],
    pending: ['待确认', '待確認', 'Inconclusive'],
    failed: ['检测失败', '檢測失敗', 'Detection failed'],
  } as const;
  const [hans, hant, en] = labels[status];
  return translate(locale, hans, hant, en);
}

const pct = (value: number) => `${Math.round(value * 100)}%`;

function reasonLabel(locale: Locale, verdict: AccountVerdict) {
  const reasons = {
    match: [
      '目标型号排名第一，且达到匹配阈值。',
      '目標型號排名第一，且達到符合門檻。',
      'The target model ranked first and reached the match threshold.',
    ],
    different: [
      '目标型号概率很低，且另一个候选明显领先。',
      '目標型號機率很低，且另一個候選明顯領先。',
      'The target scored low and another candidate had a strong lead.',
    ],
    uncertain: [
      '库内候选差距不足以判定。',
      '庫內候選差距不足以判定。',
      'The candidate scores do not support a verdict.',
    ],
    'missing-reference': [
      '参考库中没有可唯一匹配的目标型号。',
      '參考庫中沒有可唯一符合的目標型號。',
      'No unique reference matches the target model.',
    ],
    insufficient: [
      '需要 3 条有效样本及校准概率。',
      '需要 3 條有效樣本及校準機率。',
      'Three valid samples and calibrated probabilities are required.',
    ],
    'route-mismatch': [
      '网关报告的实际路由与所选目标不符。',
      '閘道回報的實際路由與所選目標不符。',
      'The gateway reported a different route.',
    ],
    'run-failed': [
      '采样失败，请查看该轮的错误详情。',
      '取樣失敗，請查看該輪的錯誤詳情。',
      'Sampling failed. Check the run for details.',
    ],
    cancelled: [
      '本轮检测已取消或中断。',
      '本輪檢測已取消或中斷。',
      'The run was cancelled or interrupted.',
    ],
  } as const;
  const [hans, hant, en] = reasons[verdict.reason];
  return translate(locale, hans, hant, en);
}

export function VerdictBadge({ verdict, locale }: { verdict: AccountVerdict; locale: Locale }) {
  const status = verdict.override?.status ?? verdict.automatic;
  return (
    <span className={`verdict-badge ${status}`}>
      {statusLabel(locale, status)}
      {verdict.override && <small>{translate(locale, '人工', '人工', 'Manual')}</small>}
    </span>
  );
}

export function VerdictEditor({
  locale,
  verdict,
  onChange,
}: {
  locale: Locale;
  verdict: AccountVerdict;
  onChange: (status: ManualVerdict | null) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const automatic = translate(locale, '自动判定', '自動判定', 'Automatic');
  return (
    <AppMenu
      label={translate(locale, '修改标记', '修改標記', 'Change verdict')}
      value={verdict.override?.status ?? ''}
      disabled={busy}
      options={[
        { value: '', label: `${automatic} · ${statusLabel(locale, verdict.automatic)}` },
        ...MANUAL_VERDICTS.filter((status) => status !== verdict.automatic).map((status) => ({
          value: status,
          label: `${translate(locale, '标为', '標為', 'Mark as')} ${statusLabel(locale, status)}`,
        })),
      ]}
      onChange={async (value) => {
        setBusy(true);
        try {
          await onChange((value as ManualVerdict) || null);
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}

export function VerdictEvidence({ verdict, locale }: { verdict: AccountVerdict; locale: Locale }) {
  return (
    <div className="verdict-evidence">
      <p>{reasonLabel(locale, verdict)}</p>
      {verdict.expected && verdict.best && (
        <p>
          {translate(locale, '库内概率', '庫內機率', 'Within-bank probability')} ·{' '}
          {translate(locale, '目标型号', '目標型號', 'Target')} {pct(verdict.expected.probability)}
          {' · '}
          {translate(locale, '首选候选', '首選候選', 'Top candidate')} {verdict.best.model}{' '}
          {pct(verdict.best.probability)}
        </p>
      )}
    </div>
  );
}

export function AccountVerdicts({
  jobs,
  accounts,
  availableModels,
  monitoredModels,
  locale,
  onChange,
  renderDetails,
}: {
  jobs: Job[];
  accounts: Account[];
  availableModels: Model[];
  monitoredModels: string[];
  locale: Locale;
  onChange: VerdictChange;
  renderDetails: (
    result: TargetResult,
    demo: boolean | undefined,
    close: () => void,
  ) => React.ReactNode;
}) {
  const latest = useMemo(() => seriesByAccount(jobs), [jobs]);
  const tr = (a: string, b: string, c: string) => translate(locale, a, b, c);
  const [search, setSearch] = useState('');
  const [provider, setProvider] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const available = new Set(availableModels.map((model) => model.id));
  const providers = new Set(availableModels.map((model) => model.provider));
  const unavailable = translate(locale, '暂无可用模型', '暫無可用模型', 'Model unavailable');
  const unconfigured = translate(locale, '未配置监测模型', '未設定監測型號', 'No monitored model');
  const priority = ['degraded', 'failed', 'pending', 'unavailable', 'untested', 'normal'] as const;
  const [filter, setFilter] = useState<(typeof priority)[number]>();
  const [detail, setDetail] = useState<string>();
  const rows = accounts
    .map((account) => {
      const key = JSON.stringify([account.provider, account.id]);
      const results = latest.get(key);
      const monitored = monitoredModels.filter((id) => id.split('/')[0] === account.provider);
      const models = monitoredModels.length ? monitored : [...(results?.keys() ?? [])];

      const statuses = models.map((model) => {
        if (!available.has(model)) return 'unavailable';
        const v = results?.get(model)?.[0]?.verdict;
        return v?.override?.status ?? v?.automatic ?? 'untested';
      });
      const status =
        priority.find((s) => statuses.includes(s)) ??
        (providers.has(account.provider) ? 'untested' : 'unavailable');
      return { key, account, results, models, status };
    })
    .sort((a, b) => priority.indexOf(a.status) - priority.indexOf(b.status));
  const activeFilter = rows.some((row) => row.status === filter) ? filter : undefined;
  const query = search.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!activeFilter || row.status === activeFilter) &&
      (!onlyIssues || ['degraded', 'failed'].includes(row.status)) &&
      (!provider || row.account.provider === provider) &&
      [row.account.id, row.account.name, row.account.provider, ...row.models]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  const groups = [...new Set(visible.map((row) => row.account.provider))];
  const labels = {
    normal: tr('正常', '正常', 'Normal'),
    degraded: tr('疑似降智', '疑似降智', 'Suspected'),
    failed: tr('检测失败', '檢測失敗', 'Failed'),
    pending: tr('待确认', '待確認', 'Inconclusive'),
    untested: tr('未检测', '未檢測', 'Not tested'),
    unavailable,
  };
  return (
    <div className="account-verdicts">
      <div className="lab-stats">
        <button
          type="button"
          aria-pressed={!activeFilter && !onlyIssues}
          onClick={() => {
            setFilter(undefined);
            setOnlyIssues(false);
            setSearch('');
            setProvider('');
          }}
        >
          <strong>{accounts.length}</strong>
          {tr('全部账号', '全部帳號', 'All accounts')}
        </button>
        {(['normal', 'degraded', 'pending', 'failed', 'untested', 'unavailable'] as const).map(
          (status) => {
            const count = rows.filter((row) => row.status === status).length;
            if (!count && status === 'unavailable') return null;
            return (
              <button
                type="button"
                key={status}
                className={status}
                disabled={!count}
                aria-pressed={activeFilter === status}
                aria-label={labels[status] + ' · ' + count}
                onClick={() => {
                  setFilter(activeFilter === status ? undefined : status);
                  setOnlyIssues(false);
                }}
              >
                <strong>{count}</strong>
                {labels[status]}
              </button>
            );
          },
        )}
      </div>
      <div className="lab-filters">
        <button
          type="button"
          className="secondary-button"
          aria-pressed={onlyIssues}
          onClick={() => {
            setOnlyIssues(!onlyIssues);
            setFilter(undefined);
          }}
        >
          {tr('仅看异常', '僅看異常', 'Issues only')}
        </button>
        <select
          aria-label={tr('提供商', '提供商', 'Provider')}
          value={provider}
          onChange={(e) => setProvider(e.target.value)}
        >
          <option value="">{tr('全部提供商', '全部提供商', 'All providers')}</option>
          {[...new Set(accounts.map((a) => a.provider))].map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <label>
          <MagnifyingGlass size={15} />
          <input
            type="search"
            placeholder={tr('搜索账号或模型', '搜尋帳號或模型', 'Search accounts or models')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <small>
          {visible.length} / {accounts.length}
        </small>
      </div>
      {!visible.length && (
        <p className="list verdict-record">
          {accounts.length
            ? tr('没有符合条件的账号', '沒有符合條件的帳號', 'No matching accounts')
            : tr(
                'Magpie 暂无可识别的订阅账号。',
                'Magpie 暫無可識別的訂閱帳號。',
                'No discoverable subscription accounts.',
              )}
        </p>
      )}
      {groups.map((name) => {
        const members = visible.filter((row) => row.account.provider === name);
        const issues = members.filter((row) => ['degraded', 'failed'].includes(row.status)).length;
        return (
          <details key={name} className="lab-group" open>
            <summary>
              <Users size={15} /> {name} <small>· {members.length}</small>{' '}
              {issues > 0 && (
                <small className="lab-danger">
                  {issues} {tr('个异常', '個異常', 'issues')}
                </small>
              )}
            </summary>
            <div className="lab-grid">
              {members.map(({ key, account, models, results }) => {
                const expanded = models.some(
                  (model) => detail && results?.get(model)?.[0].result.id === detail,
                );
                return (
                  <article key={key} className={expanded ? 'lab-card wide' : 'lab-card'}>
                    <header title={account.id}>{account.name || account.id}</header>
                    {account.name && account.name !== account.id && (
                      <small className="lab-id">{account.id}</small>
                    )}
                    {!models.length && (
                      <p className="lab-meta">
                        {providers.has(account.provider) ? unconfigured : unavailable}
                      </p>
                    )}
                    {models.map((model) => {
                      const points = results?.get(model) ?? [];
                      const entry = points[0];
                      const open = entry && detail === entry.result.id;
                      return (
                        <div className="lab-model" key={model}>
                          <div className="lab-flex">
                            <strong title={model}>{model.slice(name.length + 1)}</strong>
                            {!available.has(model) ? (
                              <small>{unavailable}</small>
                            ) : entry ? (
                              <VerdictBadge verdict={entry.verdict} locale={locale} />
                            ) : (
                              <small>{labels.untested}</small>
                            )}
                          </div>
                          {entry && (
                            <>
                              <Timeline points={points.slice(0, 24)} locale={locale} />
                              <div className="lab-flex">
                                <small>
                                  {tr('目标概率', '目標機率', 'Target')} <b>{score(entry)}</b>
                                </small>
                                <small>
                                  {new Date(entry.job.createdAt).toLocaleString(locale, {
                                    day: '2-digit',
                                    month: 'short',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                  })}
                                </small>
                              </div>
                              <div className="lab-card-controls">
                                <button
                                  type="button"
                                  className="ghost-button"
                                  aria-expanded={!!open}
                                  onClick={() => setDetail(open ? undefined : entry.result.id)}
                                >
                                  <ChartBar size={15} />
                                  {open
                                    ? tr('收起详情', '收起詳情', 'Close')
                                    : tr('趋势与详情', '趨勢與詳情', 'Trend & details')}{' '}
                                  · {points.length}
                                </button>
                                <VerdictEditor
                                  locale={locale}
                                  verdict={entry.verdict}
                                  onChange={(s) => onChange(entry.job.id, entry.result.id, s)}
                                />
                              </div>
                              {open && (
                                <Trend
                                  points={points}
                                  locale={locale}
                                  render={(p) =>
                                    renderDetails(p.result, p.job.demo, () => setDetail(undefined))
                                  }
                                />
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </article>
                );
              })}
            </div>
          </details>
        );
      })}
      <details className="verdict-rules">
        <summary>{translate(locale, '自动判定规则', '自動判定規則', 'Automatic rules')}</summary>
        <p className="muted-line">
          {translate(
            locale,
            `目标排名第一且库内概率至少 ${pct(NORMAL_MIN)}，标为正常。目标概率不超过 ${pct(DEVIATION_MAX_EXPECTED)} 且其他首选候选达到 ${pct(DEVIATION_MIN_ALTERNATIVE)}，标为疑似降智。两条规则都要求 3 个有效样本和匹配的参考型号。`,
            `目標排名第一且庫內機率至少 ${pct(NORMAL_MIN)}，標為正常。目標機率不超過 ${pct(DEVIATION_MAX_EXPECTED)} 且其他首選候選達到 ${pct(DEVIATION_MIN_ALTERNATIVE)}，標為疑似降智。兩條規則都需要 3 個有效樣本和符合的參考型號。`,
            `Normal requires the target to rank first at ${pct(NORMAL_MIN)} or higher. Suspected degradation requires a target probability of ${pct(DEVIATION_MAX_EXPECTED)} or lower and another lead candidate at ${pct(DEVIATION_MIN_ALTERNATIVE)} or higher. Both rules require three valid samples and a matching reference model.`,
          )}
        </p>
      </details>
    </div>
  );
}
