import { seriesByAccount, Trend, score } from './telemetry';
import { MagnifyingGlass, CaretDown } from '@phosphor-icons/react';
import { useMemo, useState, useEffect, useRef } from 'react';
import type { MonitorPolicy } from '../src/monitor-policy';
import { accountKey } from '../src/account-monitor';
import { summarize, comparisons, needsReview, type Comparison } from '../src/evidence';
import { signals, ComparisonNote, EvidencePanel, EvidenceRules, pct } from './monitor-evidence';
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
  const automatic = translate(locale, '本轮自动', '本輪自動', 'This run');
  return (
    <AppMenu
      label={translate(locale, '修改标记', '修改標記', 'Change verdict')}
      value={verdict.override?.status ?? ''}
      disabled={busy}
      options={[
        { value: '', label: `${automatic} · ${statusLabel(locale, verdict.automatic)}` },
        ...MANUAL_VERDICTS.map((status) => ({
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

function AccountPanel({
  title,
  children,
  close,
  label,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = ref.current!;
    const narrow = window.matchMedia('(max-width: 1219px)');
    const sync = () => {
      panel.close();
      if (narrow.matches) panel.showModal();
      else panel.show();
    };
    sync();
    narrow.addEventListener('change', sync);
    return () => {
      narrow.removeEventListener('change', sync);
      panel.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="account-panel"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          close();
        }
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const b = ref.current!.getBoundingClientRect();
          if (e.clientX < b.left || e.clientY < b.top) close();
        }
      }}
    >
      <header>
        <strong>{title}</strong>
        <button className="icon icon-button" aria-label={label} onClick={close}>
          ×
        </button>
      </header>
      <div className="status-details">{children}</div>
    </dialog>
  );
}
export function AccountVerdicts({
  alerts,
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
  alerts?: React.ReactNode;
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
  const peers = useMemo(() => comparisons(jobs), [jobs]);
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
  const priority = [
    'high',
    'degraded',
    'volatile',
    'drift',
    'broad',
    'recovering',
    'failed',
    'pending',
    'unavailable',
    'untested',
    'normal',
  ] as const;
  const displayOrder = [
    'high',
    'degraded',
    'volatile',
    'review',
    'recovering',
    'failed',
    'pending',
    'normal',
    'untested',
    'unavailable',
  ];
  const [filter, setFilter] = useState<(typeof priority)[number] | 'review'>();
  const [detail, setDetail] = useState<string>();
  const [detailModel, setDetailModel] = useState<string>();
  const [modelFilter, setModelFilter] = useState('');
  const monitored = monitoredModels.filter((id) => id.split('/')[0] === provider);
  const choices = monitored.length
    ? monitored
    : [...new Set([...latest.values()].flatMap((results) => [...results.keys()]))];
  const selectedModel = choices.length > 1 && choices.includes(modelFilter) ? modelFilter : '';
  const rows = members
    .map((account) => {
      const key = accountKey(account);
      const results = latest.get(key);
      const models = selectedModel
        ? [selectedModel]
        : monitored.length
          ? monitored
          : [...(results?.keys() ?? [])];

      const recovered = new Set<string>();
      const statuses = models.map((model) => {
        if (!available.has(model)) return 'unavailable';
        const series = results?.get(model);
        if (!series?.length) return 'untested';
        const point = series[0];
        if (point.verdict.automatic === 'degraded' && peers.get(point.result)?.broad)
          return 'broad';
        const assessment = summarize(series);
        if (assessment.recovered) recovered.add(model);
        return assessment.status;
      });
      const status =
        priority.find((s) => statuses.includes(s)) ??
        (providers.has(account.provider) ? 'untested' : 'unavailable');
      const primary = models[statuses.indexOf(status)];
      const issues = models
        .filter((_, i) => needsReview(statuses[i]) || statuses[i] === 'broad')
        .map((model) => ({ model, account: account.id, accountName: account.name }));
      return {
        key,
        account,
        results,
        models,
        status: status === 'drift' || status === 'broad' ? ('review' as const) : status,
        primary,
        issues,
        statuses,
        recovered: recovered.has(primary),
      };
    })
    .sort((a, b) => displayOrder.indexOf(a.status) - displayOrder.indexOf(b.status));
  const activeFilter = rows.some((row) => row.status === filter) ? filter : undefined;
  const query = search.trim().toLowerCase();
  const visible = rows.filter(
    (row) =>
      (!activeFilter || row.status === activeFilter) &&
      (!onlyIssues || row.issues.length > 0) &&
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
  const currentRow = visible.find((row) => row.key === detail && row.models.length);
  const warnings = new Set<Comparison>();
  for (const row of visible)
    for (const model of row.models) {
      const current = row.results?.get(model)?.[0];
      const group = current && peers.get(current.result);
      if (group?.broad && current?.verdict.automatic === 'degraded') warnings.add(group);
    }
  const labels = {
    ...signals(locale),
    review: tr('待复核', '待複核', 'Review'),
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
        {alerts}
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
        {choices.length > 1 && (
          <div className="comparison-filter">
            <AppMenu
              label={tr('按模型筛选', '按模型篩選', 'Filter by model')}
              value={selectedModel}
              options={[
                { value: '', label: tr('全部模型', '全部模型', 'All models') },
                ...choices.map((id) => ({
                  value: id,
                  label:
                    availableModels.find((m) => m.id === id)?.name ?? id.slice(provider.length + 1),
                })),
              ]}
              onChange={(value) => {
                setModelFilter(value);
                setDetail(undefined);
                setDetailModel(undefined);
                setFilter(undefined);
                setConfirmBatch('');
              }}
            />
          </div>
        )}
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
        {(
          [
            'normal',
            'high',
            'degraded',
            'volatile',
            'review',
            'recovering',
            'pending',
            'failed',
            'untested',
            'unavailable',
          ] as const
        ).map((status) => {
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
        })}
      </div>
      <div className="overview-content">
        <div className="overview-table">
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
                <span className="spark">{tr('近期趋势', '近期趨勢', 'Trend')}</span>
                <span className="status-time">{tr('最近检测', '最近檢測', 'Last test')}</span>
              </div>
              {visible.map(
                ({ key, account, models, results, status, primary, statuses, recovered }) => {
                  const summary = results?.get(primary)?.[0];
                  const expanded = detail === key;
                  const name = account.name || account.id;
                  const modelName = (id: string) => id.slice(account.provider.length + 1);
                  const caption = tr('趋势与详情', '趨勢與詳情', 'Trend & details');
                  const timestamp = summary && new Date(summary.job.createdAt);
                  const stale = !!(
                    timestamp &&
                    policy?.maxAgeHours &&
                    Date.now() - timestamp.getTime() > policy.maxAgeHours * 3600000
                  );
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
                              <small className="skip-tag">
                                {tr('已排除', '已排除', 'Excluded')}
                              </small>
                            )}
                            {name}
                          </span>
                          <span className="status-mark">
                            {recovered ? (
                              <span className="verdict-badge normal">
                                {tr('已恢复', '已恢復', 'Recovered')}
                              </span>
                            ) : summary &&
                              status !== 'unavailable' &&
                              status !== summary.verdict.automatic &&
                              !summary.verdict.override ? (
                              <span
                                className={'verdict-badge ' + status}
                                title={labels[statuses[models.indexOf(primary)]]}
                              >
                                {labels[status]}
                              </span>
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
                            {stale
                              ? tr('已过期', '已過期', 'Stale')
                              : summary
                                ? score(summary)
                                : '—'}
                          </span>
                          <span className="spark" aria-hidden="true">
                            {(results?.get(primary)?.length ?? 0) < 2
                              ? '—'
                              : results
                                  ?.get(primary)
                                  ?.slice(0, 10)
                                  .reverse()
                                  .map((p) => (
                                    <i
                                      key={p.job.id}
                                      className={p.verdict.override?.status ?? p.verdict.automatic}
                                      title={score(p)}
                                      style={{
                                        height:
                                          (p.verdict.expected
                                            ? Math.max(
                                                3,
                                                Math.round(p.verdict.expected.probability * 20),
                                              )
                                            : 2) + 'px',
                                      }}
                                    />
                                  ))}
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
                              name +
                              ' · ' +
                              (testModel ?? tr('选择模型', '選擇模型', 'Choose model'))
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
                    </article>
                  );
                },
              )}
            </div>
          )}
        </div>
        <aside className="overview-side">
          {currentRow
            ? (() => {
                const { account, models, results, primary, statuses } = currentRow;
                const name = account.name || account.id;
                const model = detailModel && models.includes(detailModel) ? detailModel : primary;
                const modelName = (id: string) => id.slice(account.provider.length + 1);
                const points = results?.get(model) ?? [];
                const entry = points[0];
                return (
                  <AccountPanel
                    key={currentRow.key}
                    title={name}
                    close={() => setDetail(undefined)}
                    label={tr('关闭详情', '關閉詳情', 'Close details')}
                  >
                    <strong className={'verdict-badge ' + statuses[models.indexOf(model)]}>
                      {labels[statuses[models.indexOf(model)]]}
                    </strong>
                    {name !== account.id && <small className="lab-meta">{account.id}</small>}
                    <div className="lab-flex status-controls">
                      {models.length > 1 ? (
                        <AppMenu
                          label={tr('查看模型', '查看模型', 'View model')}
                          value={model}
                          options={models.map((id, i) => {
                            const state = labels[statuses[i]];
                            return { value: id, label: modelName(id) + ' · ' + state };
                          })}
                          onChange={setDetailModel}
                        />
                      ) : (
                        <strong>{modelName(model)}</strong>
                      )}
                      {onTest && (
                        <button
                          className="secondary-button"
                          disabled={busy || !available.has(model)}
                          onClick={() =>
                            onTest?.([{ model, account: account.id, accountName: account.name }])
                          }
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
                      <EvidencePanel
                        points={points}
                        group={peers.get(entry.result)}
                        locale={locale}
                      />
                    )}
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
                  </AccountPanel>
                );
              })()
            : null}
          <div className="overview-summary" hidden={!!currentRow}>
            <section className="list attention">
              <header>
                <strong>{tr('需要关注', '需要關注', 'Needs attention')}</strong>
                <span>
                  {affected.size} / {visible.length}
                </span>
              </header>
              {!affected.size ? (
                <p className="lab-meta">
                  {tr('当前列表暂无异常', '目前清單暫無異常', 'No issues in this list')}
                </p>
              ) : (
                visible
                  .filter((r) => affected.has(r.account.id))
                  .slice(0, 5)
                  .map((r) => (
                    <button
                      type="button"
                      key={r.key}
                      onClick={() => {
                        setDetailModel(undefined);
                        setDetail(r.key);
                      }}
                    >
                      <span>{r.account.name || r.account.id}</span>
                      <small className={'verdict-badge ' + r.status}>{labels[r.status]}</small>
                    </button>
                  ))
              )}
              {affected.size > 5 && (
                <button
                  type="button"
                  className="text"
                  onClick={() => {
                    setFilter(undefined);
                    setOnlyIssues(true);
                  }}
                >
                  {tr('查看全部异常', '查看全部異常', 'View all issues')} ›
                </button>
              )}
            </section>
            {warnings.size > 0 && (
              <details className="group-summary">
                <summary>
                  {tr('群体偏移', '群體偏移', 'Group shifts')} · {warnings.size}
                </summary>
                {[...warnings].map((group, i) => (
                  <div role="status" className="group-shift" key={i}>
                    <strong>{group.model}</strong> ·{' '}
                    <ComparisonNote group={group} locale={locale} />
                  </div>
                ))}
              </details>
            )}
            {alerts}
          </div>
        </aside>
      </div>
      <details className="verdict-rules">
        <summary>{translate(locale, '自动判定规则', '自動判定規則', 'Automatic rules')}</summary>
        <EvidenceRules locale={locale} />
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
