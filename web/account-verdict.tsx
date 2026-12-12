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

function latestVerdicts(jobs: Job[]) {
  const latest = new Map<
    string,
    Map<string, { job: Job; result: TargetResult; verdict: AccountVerdict }>
  >();
  for (const job of [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
    if (job.state === 'queued' || job.state === 'running') continue;
    for (const result of job.results) {
      if (!result.verdict || !result.target.account) continue;
      const key = JSON.stringify([result.target.model.split('/')[0], result.target.account]);
      const models = latest.get(key) ?? new Map();
      if (!models.has(result.target.model))
        models.set(result.target.model, { job, result, verdict: result.verdict });
      latest.set(key, models);
    }
  }
  return latest;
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
  const latest = useMemo(() => latestVerdicts(jobs), [jobs]);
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
        const v = results?.get(model)?.verdict;
        return v?.override?.status ?? v?.automatic ?? 'untested';
      });
      const status =
        priority.find((s) => statuses.includes(s)) ??
        (providers.has(account.provider) ? 'untested' : 'unavailable');
      return { key, account, results, models, status };
    })
    .sort((a, b) => priority.indexOf(a.status) - priority.indexOf(b.status));
  const activeFilter = rows.some((row) => row.status === filter) ? filter : undefined;
  const visible = activeFilter ? rows.filter((row) => row.status === activeFilter) : rows;
  return (
    <div className="account-verdicts">
      <header className="view-heading">
        <h2>
          {translate(locale, '账号指纹状态', '帳號指紋狀態', 'Account fingerprint status')}{' '}
          <span className="monitor-account-count">{accounts.length}</span>
        </h2>
        <div className="monitor-actions">
          {priority.map((status) => {
            const count = rows.filter((row) => row.status === status).length;
            return (
              count > 0 && (
                <button
                  type="button"
                  key={status}
                  aria-pressed={activeFilter === status}
                  onClick={() => setFilter(activeFilter === status ? undefined : status)}
                  className={'verdict-badge ' + status}
                >
                  {status === 'unavailable'
                    ? unavailable
                    : status === 'untested'
                      ? translate(locale, '未检测', '未檢測', 'Not tested')
                      : statusLabel(locale, status)}{' '}
                  · {count}
                </button>
              )
            );
          })}
        </div>
      </header>
      {accounts.length ? (
        <ul className="list verdict-list">
          {visible.map(({ key, account, results, models }) => {
            return (
              <li key={key} className="monitor-account">
                <div className="verdict-target">
                  <strong>
                    {account.name !== account.id ? `${account.name} (${account.id})` : account.id}
                  </strong>
                  <span>{account.provider}</span>
                </div>
                {models.length ? (
                  models.map((model) => {
                    const entry = available.has(model) ? results?.get(model) : undefined;
                    const open = !!entry && detail === entry.result.id;
                    return (
                      <div className="monitor-model" key={model}>
                        <div className="verdict-target">
                          <strong>{model}</strong>
                          {entry && (
                            <span>{new Date(entry.job.createdAt).toLocaleString(locale)}</span>
                          )}
                        </div>
                        {entry ? (
                          <div className="verdict-actions">
                            <VerdictBadge verdict={entry.verdict} locale={locale} />
                            <button
                              type="button"
                              className="ghost-button"
                              aria-expanded={open}
                              onClick={() => setDetail(open ? undefined : entry.result.id)}
                            >
                              {open
                                ? translate(locale, '收起详情', '收起詳情', 'Close details')
                                : translate(locale, '指纹详情', '指紋詳情', 'Fingerprint details')}
                            </button>
                            <VerdictEditor
                              locale={locale}
                              verdict={entry.verdict}
                              onChange={(status) => onChange(entry.job.id, entry.result.id, status)}
                            />
                          </div>
                        ) : (
                          <span className="verdict-badge">
                            {!available.has(model)
                              ? unavailable
                              : translate(locale, '未检测', '未檢測', 'Not tested')}
                          </span>
                        )}
                        {open && entry && (
                          <div className="monitor-details">
                            {renderDetails(entry.result, entry.job.demo, () =>
                              setDetail(undefined),
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                ) : (
                  <span className="verdict-badge">
                    {providers.has(account.provider) ? unconfigured : unavailable}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="list verdict-record">
          {translate(
            locale,
            'Magpie 暂无可识别的订阅账号。',
            'Magpie 暫無可識別的訂閱帳號。',
            'Magpie has no discoverable subscription accounts.',
          )}
        </p>
      )}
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
