import { seriesByAccount, Trend, score } from './telemetry';
import { MagnifyingGlass, CaretDown } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import type { MonitorPolicy } from '../src/monitor-policy';
import { accountKey } from '../src/account-monitor';
import type {
  Account,
  AccountVerdict,
  Model,
  Job,
  ManualVerdict,
  TargetResult,
  Target,
  VerdictStatus,
} from '../src/types';
import {
  DEVIATION_MAX_EXPECTED,
  DEVIATION_MIN_ALTERNATIVE,
  MANUAL_VERDICTS,
  NORMAL_MIN,
} from '../src/verdict';
import { AppMenu } from './AppMenu';
import { ProviderPicker, resolveProvider } from './provider-picker';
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
  busy,
  onTest,
  policy,
  provider: selectedProvider,
  onProviderChange,
  jobs,
  accounts,
  availableModels,
  monitoredModels,
  locale,
  onChange,
  renderDetails,
}: {
  provider: string;
  busy?: boolean;
  onTest?: (targets: Target[]) => void;
  policy?: MonitorPolicy;
  onProviderChange: (provider: string) => void;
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
  const provider = resolveProvider(accounts, selectedProvider);
  const members = provider ? accounts.filter((account) => account.provider === provider) : [];
  const latest = useMemo(() => seriesByAccount(jobs, provider), [jobs, provider]);
  const tr = (a: string, b: string, c: string) => translate(locale, a, b, c);
  const [search, setSearch] = useState('');
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [confirmBatch, setConfirmBatch] = useState('');
  const [choosing, setChoosing] = useState('');
  const [chosen, setChosen] = useState('');
  const providerModels = availableModels.filter((m) => m.provider === provider);
  const available = new Set(availableModels.map((model) => model.id));
  const providers = new Set(availableModels.map((model) => model.provider));
  const unavailable = translate(locale, '暂无可用模型', '暫無可用模型', 'Model unavailable');
  const priority = ['degraded', 'failed', 'pending', 'unavailable', 'untested', 'normal'] as const;
  const displayOrder = ['degraded', 'failed', 'pending', 'normal', 'untested', 'unavailable'];
  const [filter, setFilter] = useState<(typeof priority)[number]>();
  const [detail, setDetail] = useState<string>();
  const [detailModel, setDetailModel] = useState<string>();
  const rows = members
    .map((account) => {
      const key = accountKey(account);
      const results = latest.get(key);
      const monitored = monitoredModels.filter((id) => id.split('/')[0] === account.provider);
      const models = monitored.length ? monitored : [...(results?.keys() ?? [])];

      const statuses = models.map((model) => {
        if (!available.has(model)) return 'unavailable';
        const v = results?.get(model)?.[0]?.verdict;
        return v?.override?.status ?? v?.automatic ?? 'untested';
      });
      const status =
        priority.find((s) => statuses.includes(s)) ??
        (providers.has(account.provider) ? 'untested' : 'unavailable');
      const primary = models[statuses.indexOf(status)];
      const issues = models
        .filter((_, i) => statuses[i] === 'degraded' || statuses[i] === 'failed')
        .map((model) => ({ model, account: account.id, accountName: account.name }));
      return { key, account, results, models, status, primary, issues };
    })
    .sort((a, b) => displayOrder.indexOf(a.status) - displayOrder.indexOf(b.status));
  const activeFilter = rows.some((row) => row.status === filter) ? filter : undefined;
  const query = search.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!activeFilter || row.status === activeFilter) &&
      (!onlyIssues || ['degraded', 'failed'].includes(row.status)) &&
      [row.account.id, row.account.name, row.account.provider, ...row.models]
        .join(' ')
        .toLowerCase()
        .includes(query),
  );
  const retests = visible.flatMap(({ account, issues }) => {
    const matchesAccount = [account.id, account.name, provider].some((value) =>
      value?.toLowerCase().includes(query),
    );
    return issues.filter((t) => matchesAccount || t.model.toLowerCase().includes(query));
  });
  const affected = new Set(retests.map((t) => t.account));
  const signature = JSON.stringify(retests);
  const labels = {
    normal: tr('正常', '正常', 'Normal'),
    degraded: tr('疑似降智', '疑似降智', 'Suspected'),
    failed: tr('检测失败', '檢測失敗', 'Failed'),
    pending: tr('待确认', '待確認', 'Inconclusive'),
    untested: tr('未检测', '未檢測', 'Not tested'),
    unavailable,
  };
  const picker = (
    <ProviderPicker
      accounts={accounts}
      locale={locale}
      value={provider}
      onChange={onProviderChange}
    />
  );
  if (!members.length) {
    return (
      <div className="list account-picker">
        {picker}
        <p className="muted-line">
          {!accounts.length
            ? tr(
                'Magpie 暂无可识别的订阅账号。',
                'Magpie 暫無可識別的訂閱帳號。',
                'No discoverable subscription accounts.',
              )
            : tr(
                '选择供应商后，可查看账号状态、历史趋势和人工标记。',
                '選擇供應商後，可查看帳號狀態、歷史趨勢和人工標記。',
                'Choose a provider to view account status, trends and manual verdicts.',
              )}
        </p>
      </div>
    );
  }
  return (
    <div className="account-verdicts">
      <div className="lab-filters">
        {picker}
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
        <label>
          <MagnifyingGlass size={15} />
          <input
            type="search"
            placeholder={tr('搜索账号或模型', '搜尋帳號或模型', 'Search accounts or models')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {visible.length !== members.length && (
          <small>
            {visible.length} / {members.length}
          </small>
        )}
        {onTest && (
          <button
            type="button"
            className="secondary-button retry-issues"
            disabled={busy || !affected.size}
            onClick={() => setConfirmBatch(signature)}
          >
            {tr('复测异常', '複測異常', 'Retest issues')} · {affected.size}
          </button>
        )}
      </div>
      {onTest && retests.length > 0 && signature === confirmBatch && (
        <div className="lab-flex quick-progress">
          <span>
            {provider} · {affected.size} {tr('个账号', '個帳號', 'accounts')} · {retests.length}{' '}
            {tr('个异常组合', '個異常組合', 'affected pairs')} · {tr('预计', '預計', 'Est.')}{' '}
            {retests.length * 3} {tr('次请求', '次請求', 'requests')}
          </span>
          <div className="lab-flex">
            <button type="button" className="secondary-button" onClick={() => setConfirmBatch('')}>
              {tr('取消', '取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="primary-button"
              disabled={busy}
              onClick={() => {
                setConfirmBatch('');
                onTest(retests);
              }}
            >
              {tr('开始复测', '開始複測', 'Retest')}
            </button>
          </div>
        </div>
      )}
      <div className="lab-stats">
        <button
          type="button"
          aria-pressed={!activeFilter && !onlyIssues}
          onClick={() => {
            setFilter(undefined);
            setOnlyIssues(false);
            setSearch('');
          }}
        >
          {tr('全部', '全部', 'All')} <strong>{members.length}</strong>
        </button>
        {(['normal', 'degraded', 'pending', 'failed', 'untested', 'unavailable'] as const).map(
          (status) => {
            const count = rows.filter((row) => row.status === status).length;
            if (!count) return null;
            return (
              <button
                type="button"
                key={status}
                className={status}
                aria-pressed={activeFilter === status}
                aria-label={labels[status] + ' · ' + count}
                onClick={() => {
                  setFilter(activeFilter === status ? undefined : status);
                  setOnlyIssues(false);
                }}
              >
                {labels[status]} <strong>{count}</strong>
              </button>
            );
          },
        )}
      </div>
      {!visible.length ? (
        <p className="list verdict-record">
          {tr('没有符合条件的账号', '沒有符合條件的帳號', 'No matching accounts')}
        </p>
      ) : (
        <div className="list status-list">
          <div
            className={'status-columns status-head' + (onTest ? ' has-actions' : '')}
            aria-hidden="true"
          >
            <span>{tr('账号', '帳號', 'Account')}</span>
            <span>{tr('状态', '狀態', 'Status')}</span>
            <span>{tr('模型', '模型', 'Model')}</span>
            <span>{tr('目标概率', '目標機率', 'Target')}</span>
            <span>{tr('最近检测', '最近檢測', 'Last test')}</span>
          </div>
          {visible.map(({ key, account, models, results, status, primary }) => {
            const summary = results?.get(primary)?.[0];
            const expanded = detail === key;
            const model =
              expanded && detailModel && models.includes(detailModel) ? detailModel : primary;
            const points = results?.get(model) ?? [];
            const entry = points[0];
            const name = account.name || account.id;
            const modelName = (id: string) => id.slice(account.provider.length + 1);
            const caption = tr('趋势与详情', '趨勢與詳情', 'Trend & details');
            const timestamp = summary && new Date(summary.job.createdAt);
            const stale = !!(
              timestamp &&
              policy?.maxAgeHours &&
              Date.now() - timestamp.getTime() > policy.maxAgeHours * 3600000
            );
            const previous = results?.get(primary)?.[1]?.verdict;
            const repeated =
              status === 'degraded' &&
              !summary?.verdict.override &&
              previous?.automatic === 'degraded' &&
              !previous.override;
            const excluded = policy?.excluded?.includes(key);
            const testModel = available.has(primary) ? primary : undefined;
            const run = (id: string) => {
              setChoosing('');
              setConfirmBatch('');
              onTest?.([{ model: id, account: account.id, accountName: account.name }]);
            };
            const Row = models.length ? 'button' : 'div';
            return (
              <article className="status-item" key={key}>
                <div className={onTest ? 'status-actions' : ''}>
                  <Row
                    className="status-columns status-row"
                    {...(models.length
                      ? {
                          type: 'button' as const,
                          'aria-expanded': expanded,
                          title: caption,
                          onClick: () => {
                            setDetail(expanded ? undefined : key);
                            setDetailModel(undefined);
                          },
                        }
                      : {})}
                  >
                    <span
                      className="status-name"
                      title={name === account.id ? name : name + ' · ' + account.id}
                    >
                      {excluded && (
                        <small className="skip-tag">{tr('已排除', '已排除', 'Excluded')}</small>
                      )}
                      {name}
                    </span>
                    <span className="status-mark">
                      {repeated ? (
                        <span className="repeated">{tr('连续异常', '連續異常', 'Repeated')}</span>
                      ) : summary && status !== 'unavailable' ? (
                        <VerdictBadge verdict={summary.verdict} locale={locale} />
                      ) : (
                        <span className="lab-meta">{labels[status]}</span>
                      )}
                    </span>
                    <span
                      className="status-model"
                      title={
                        primary ??
                        (status === 'untested'
                          ? tr('未配置监测模型', '未設定監測型號', 'No monitored model')
                          : unavailable)
                      }
                    >
                      <span>{primary ? modelName(primary) : '—'}</span>
                      {models.length > 1 && <small>+{models.length - 1}</small>}
                    </span>
                    <span className="status-score">
                      {stale ? tr('已过期', '已過期', 'Stale') : summary ? score(summary) : '—'}
                    </span>
                    <span className="status-time" title={timestamp?.toLocaleString(locale)}>
                      {timestamp
                        ? timestamp.toLocaleString(locale, {
                            month: '2-digit',
                            day: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: false,
                          })
                        : '—'}
                    </span>
                    {models.length > 0 && (
                      <CaretDown size={14} aria-hidden="true" className="status-caret" />
                    )}
                  </Row>
                  {onTest && (
                    <button
                      type="button"
                      className="row-test"
                      disabled={busy || !providerModels.length}
                      title={
                        name + ' · ' + (testModel ?? tr('选择模型', '選擇模型', 'Choose model'))
                      }
                      onClick={() => {
                        if (testModel) run(testModel);
                        else {
                          setChoosing(choosing === key ? '' : key);
                          setChosen('');
                        }
                      }}
                    >
                      {summary && testModel
                        ? tr('复测', '複測', 'Retest')
                        : tr('检测', '檢測', 'Test')}
                    </button>
                  )}
                </div>
                {choosing === key && !testModel && (
                  <div className="choose-test">
                    <AppMenu
                      label={tr('检测模型', '檢測模型', 'Test model')}
                      placeholder={tr('选择模型', '選擇模型', 'Choose model')}
                      value={chosen}
                      options={providerModels.map((m) => ({ label: m.name, value: m.id }))}
                      onChange={setChosen}
                    />
                    <button
                      className="secondary-button"
                      disabled={busy || !available.has(chosen)}
                      onClick={() => run(chosen)}
                    >
                      {tr('开始检测', '開始檢測', 'Test now')}
                    </button>
                  </div>
                )}
                {expanded && (
                  <div className="status-details">
                    {name !== account.id && <small className="lab-meta">{account.id}</small>}
                    <div className="lab-flex status-controls">
                      {models.length > 1 ? (
                        <AppMenu
                          label={tr('查看模型', '查看模型', 'View model')}
                          value={model}
                          options={models.map((id) => {
                            const verdict = results?.get(id)?.[0]?.verdict;
                            const state = !available.has(id)
                              ? unavailable
                              : verdict
                                ? statusLabel(locale, verdict.override?.status ?? verdict.automatic)
                                : labels.untested;
                            return { value: id, label: modelName(id) + ' · ' + state };
                          })}
                          onChange={setDetailModel}
                        />
                      ) : (
                        <strong>{modelName(model)}</strong>
                      )}
                      {onTest && models.length > 1 && (
                        <button
                          className="secondary-button"
                          disabled={busy || !available.has(model)}
                          onClick={() => run(model)}
                        >
                          {tr('复测此模型', '複測此模型', 'Retest model')}
                        </button>
                      )}
                      {entry ? (
                        <VerdictEditor
                          locale={locale}
                          verdict={entry.verdict}
                          onChange={(s) => onChange(entry.job.id, entry.result.id, s)}
                        />
                      ) : (
                        <span className="lab-meta">
                          {available.has(model) ? labels.untested : unavailable}
                        </span>
                      )}
                    </div>
                    {entry && (
                      <Trend
                        key={model}
                        points={points}
                        locale={locale}
                        render={(p) =>
                          renderDetails(p.result, p.job.demo, () => setDetail(undefined))
                        }
                      />
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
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
