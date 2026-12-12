import { defaults, usedToday, permittedTime, type MonitorPolicy } from '../src/monitor-policy';
import { useState } from 'react';
import { MAX_INTERVAL_MINUTES, type Account, type Model, type Preset } from '../src/types';
import { monitorTargets, accountKey } from '../src/account-monitor';
import type { MonitorDraft } from '../src/types';
import type { Locale } from './locale';
import { ModelPicker, ProviderPicker, resolveProvider } from './provider-picker';

export type MonitorAction =
  | { action: 'save'; models: string[]; intervalMinutes: number; policy: MonitorPolicy }
  | { action: 'pause' | 'resume' | 'run' };

export function MonitorSettings({
  initialDraft,
  onDraft,
  accounts,
  models,
  monitor,
  running,
  ready,
  locale,
  onAction,
}: {
  accounts: Account[];
  models: Model[];
  monitor?: Preset;
  running: boolean;
  ready: boolean;
  locale: Locale;
  onAction: (action: MonitorAction) => Promise<boolean>;
  initialDraft?: MonitorDraft;
  onDraft?: (draft: MonitorDraft) => Promise<void>;
}) {
  const tr = (hans: string, hant: string, en: string) =>
    locale === 'en' ? en : locale === 'zh-Hant' ? hant : hans;
  const base = monitor?.savedAt ?? 0;
  const [draft, updateDraft] = useState<MonitorDraft | undefined>(
    initialDraft?.base === base ? initialDraft : undefined,
  );
  const [draftError, setDraftError] = useState(false);
  const policy = draft?.policy ?? monitor?.policy ?? defaults;
  const saved = monitor?.policy ?? defaults;
  const used = monitor ? usedToday(monitor, Date.now()) : 0;
  const blocked = monitor && saved.dailyLimit > 0 && used >= saved.dailyLimit;
  const next = monitor ? permittedTime(monitor, Date.now()) : 0;
  const outside = next > Date.now();
  const [busy, setBusy] = useState(false);
  const [selectedProvider, setProvider] = useState('');
  const provider = resolveProvider(accounts, selectedProvider);
  const selected = (draft?.ids ?? monitor?.monitorModels ?? []).flatMap(
    (id) => models.find((m) => m.id === id) ?? [],
  );
  const selectedIds = selected.map((m) => m.id);
  const providerModels = models.filter((m) => m.provider === provider);
  const minutes = draft?.minutes ?? String(monitor?.intervalMinutes ?? 60);
  const targets = monitorTargets(selectedIds, models, accounts, policy.excluded);
  const savedTargets = monitorTargets(
    monitor?.monitorModels ?? [],
    models,
    accounts,
    saved.excluded,
  );
  const savedAccounts = new Set(
    savedTargets.map((t) => JSON.stringify([t.model.split('/')[0], t.account])),
  ).size;
  const setDraft = (d: { ids: string[]; minutes: string }, limits = policy) => {
    const next = { ...d, base, policy: limits };
    updateDraft(next);
    void onDraft?.(next).then(
      () => setDraftError(false),
      () => setDraftError(true),
    );
  };
  const setLimits = (limits: MonitorPolicy) => setDraft({ ids: selectedIds, minutes }, limits);
  const excluded = policy.excluded ?? [];
  const eligible = accounts.filter((a) => selected.some((m) => m.provider === a.provider));
  const covered = new Set(
    targets.map(({ model, account }) => JSON.stringify([model.split('/')[0], account])),
  );
  const enabled = monitor?.nextRunAt != null;
  const perform = async (action: MonitorAction) => {
    setBusy(true);
    try {
      if ((await onAction(action)) && action.action === 'save') {
        updateDraft(undefined);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="list monitor-settings">
      <header className="monitor-header">
        <div>
          <h2>{tr('检测计划', '檢測計畫', 'Test schedule')}</h2>
          {monitor && (
            <div className="saved-plan">
              <strong>
                {monitor.monitorModels
                  ?.map((id) => {
                    const m = models.find((m) => m.id === id);
                    return m ? m.provider + ' · ' + m.name : id;
                  })
                  .join('  /  ')}
              </strong>
              <span>
                {savedAccounts} {tr('个账号', '個帳號', 'accounts')} ·{' '}
                {tr('每轮约', '每輪約', 'About')} {savedTargets.length * 3}{' '}
                {tr('次请求', '次請求', 'requests per round')}
              </span>
            </div>
          )}
          <p role="status">
            {monitor?.lastAttemptAt ? (
              <>
                {tr('上次检测', '上次檢測', 'Last run')} ·{' '}
                {new Date(monitor.lastAttemptAt).toLocaleString(locale)}　
              </>
            ) : null}
            {running
              ? tr('正在检测', '正在檢測', 'Running')
              : enabled
                ? `${tr('下次检测', '下次檢測', 'Next run')} · ${new Date(monitor!.nextRunAt!).toLocaleString(locale)}`
                : monitor
                  ? tr('已暂停', '已暫停', 'Paused')
                  : tr('尚未开启', '尚未開啟', 'Not enabled')}
          </p>
          {monitor?.recheck && (
            <p>
              {tr('异常复核', '異常複核', 'Recheck')} ·{' '}
              {new Date(monitor.recheck.at).toLocaleString(locale)} ·{' '}
              {monitor.recheck.targets.length} {tr('个组合', '個組合', 'pairs')}
            </p>
          )}
          {monitor && (
            <small className="lab-meta">
              {monitor.intervalMinutes} {tr('分钟', '分鐘', 'min')} ·{' '}
              {saved.start === saved.end
                ? tr('全天', '全天', 'All day')
                : saved.start + ' – ' + saved.end}{' '}
              · {tr('今日', '今日', 'Today')} {used}/{saved.dailyLimit || '∞'}{' '}
              {tr('轮', '輪', 'rounds')}
              {blocked
                ? ' · ' + tr('已达上限', '已達上限', 'Limit reached')
                : outside
                  ? ' · ' + tr('非活动时段', '非活動時段', 'Outside window')
                  : ''}
            </small>
          )}
        </div>
        {monitor && (
          <div className="monitor-actions">
            {enabled && (
              <button
                type="button"
                className="secondary-button"
                disabled={busy || running || blocked || outside}
                onClick={() => void perform({ action: 'run' })}
              >
                {tr('立即复测', '立即複測', 'Run now')}
              </button>
            )}
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => void perform({ action: enabled ? 'pause' : 'resume' })}
            >
              {enabled ? tr('暂停', '暫停', 'Pause') : tr('继续监测', '繼續監測', 'Resume')}
            </button>
          </div>
        )}
      </header>
      {monitor?.error && (
        <p className="preset-error" role="alert">
          {monitor.error}
        </p>
      )}
      {ready && (
        <details className="monitor-setup" open={!monitor || undefined}>
          <summary>
            {monitor
              ? tr('修改监测设置', '修改監測設定', 'Edit monitoring settings')
              : tr('首次设置', '首次設定', 'Set up monitoring')}
            {draft && (
              <span className="lab-meta">
                {' '}
                ·{' '}
                {draftError
                  ? tr('草稿保存失败', '草稿儲存失敗', 'Draft save failed')
                  : tr('草稿未生效', '草稿未生效', 'Draft not applied')}
              </span>
            )}
          </summary>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void perform({
                action: 'save',
                models: selectedIds,
                intervalMinutes: Number(minutes),
                policy,
              });
            }}
          >
            <p className="muted-line">
              {tr(
                '新账号下轮自动加入，可单独排除。选择会记为草稿，保存后生效。',
                '新帳號下輪自動加入，可單獨排除。選擇會記為草稿，儲存後生效。',
                'New accounts join next round unless excluded. Draft changes take effect only after saving.',
              )}
            </p>
            <div className="monitor-models">
              <ProviderPicker
                accounts={accounts}
                locale={locale}
                value={provider}
                onChange={setProvider}
              />
              {provider && (
                <ModelPicker
                  models={providerModels}
                  locale={locale}
                  label={tr('监测模型', '監測模型', 'Models')}
                  selected={(id) => selectedIds.includes(id)}
                  onAdd={(id) => setDraft({ ids: [...selectedIds, id], minutes })}
                />
              )}
            </div>
            {selected.length > 0 && (
              <div
                className="monitor-selected"
                aria-label={tr('已选模型', '已選模型', 'Selected models')}
                role="group"
              >
                {selected.map((model) => (
                  <button
                    key={model.id}
                    type="button"
                    title={model.id}
                    aria-label={
                      tr('移除', '移除', 'Remove') + ' ' + model.provider + ' · ' + model.name
                    }
                    onClick={() =>
                      setDraft({ ids: selectedIds.filter((id) => id !== model.id), minutes })
                    }
                  >
                    <span>
                      {model.provider} · {model.name}
                    </span>
                    <span aria-hidden="true">×</span>
                  </button>
                ))}
              </div>
            )}
            {eligible.length > 0 && (
              <details className="exclude-list">
                <summary>
                  {tr('排除账号', '排除帳號', 'Exclude accounts')} ·{' '}
                  {eligible.filter((a) => excluded.includes(accountKey(a))).length} /{' '}
                  {eligible.length}
                </summary>
                <div>
                  {eligible.map((a) => {
                    const key = accountKey(a);
                    return (
                      <label key={key} className="policy-alert">
                        <input
                          type="checkbox"
                          checked={excluded.includes(key)}
                          onChange={(e) =>
                            setLimits({
                              ...policy,
                              excluded: e.target.checked
                                ? [...excluded, key]
                                : excluded.filter((id) => id !== key),
                            })
                          }
                        />
                        {a.provider} · {a.name || a.id}
                      </label>
                    );
                  })}
                </div>
              </details>
            )}
            <details className="monitor-advanced">
              <summary>
                {tr('检测时段、额度与提醒', '檢測時段、額度與提醒', 'Timing, limits & alerts')}{' '}
                <span className="lab-meta">
                  ·{' '}
                  {policy.start === policy.end
                    ? tr('全天', '全天', 'All day')
                    : policy.start + ' – ' + policy.end}{' '}
                  ·{' '}
                  {policy.dailyLimit
                    ? policy.dailyLimit + tr(' 轮/天', ' 輪/天', ' rounds/day')
                    : tr('不限轮数', '不限輪數', 'Unlimited rounds')}
                  {policy.recheck
                    ? ' · ' + tr('自动复核已开启', '自動複核已開啟', 'Rechecks on')
                    : ''}
                </span>
              </summary>
              <div className="policy-grid">
                <label>
                  {tr('结果有效期（小时）', '結果有效期（小時）', 'Validity (hours)')}
                  <input
                    type="number"
                    required
                    min={0}
                    max={8760}
                    value={policy.maxAgeHours ?? 0}
                    onChange={(e) => setLimits({ ...policy, maxAgeHours: Number(e.target.value) })}
                  />
                </label>
                <label>
                  {tr('每日上限（轮）', '每日上限（輪）', 'Rounds per day')}
                  <input
                    type="number"
                    required
                    min={0}
                    max={1440}
                    value={policy.dailyLimit}
                    onChange={(e) => setLimits({ ...policy, dailyLimit: Number(e.target.value) })}
                  />
                </label>
                <label>
                  {tr('随机延迟（%）', '隨機延遲（%）', 'Random delay (%)')}
                  <input
                    type="number"
                    required
                    min={0}
                    max={50}
                    value={policy.jitter}
                    onChange={(e) => setLimits({ ...policy, jitter: Number(e.target.value) })}
                  />
                </label>
                <label>
                  {tr('开始时间', '開始時間', 'Start time')}
                  <input
                    type="time"
                    required
                    value={policy.start}
                    onChange={(e) => setLimits({ ...policy, start: e.target.value })}
                  />
                </label>
                <label>
                  {tr('结束时间', '結束時間', 'End time')}
                  <input
                    type="time"
                    required
                    value={policy.end}
                    onChange={(e) => setLimits({ ...policy, end: e.target.value })}
                  />
                </label>
              </div>
              <div className="lab-meta">
                {tr(
                  '按本机时间，可跨夜，起止相同表示全天。有效期和每日上限填 0 表示不限。立即复测计入轮数，随机延迟按间隔比例追加。',
                  '按本機時間，可跨夜，起止相同表示全天。有效期和每日上限填 0 表示不限。立即複測計入輪數，隨機延遲按間隔比例追加。',
                  'Local time. Equal times mean all day. Overnight windows allowed. Zero means no expiry or limit. Run now counts as one round. Delay adds up to the selected percentage.',
                )}
              </div>
              <label className="policy-alert">
                <input
                  type="checkbox"
                  checked={policy.alerts}
                  onChange={(e) => setLimits({ ...policy, alerts: e.target.checked })}
                />
                {tr(
                  '状态变化时在插件内提醒（疑似降智、检测失败、恢复正常）',
                  '狀態變化時在外掛內提醒（疑似降智、檢測失敗、恢復正常）',
                  'Show in-app alerts for new issues, failures and recoveries',
                )}
              </label>
              <label className="policy-alert">
                <input
                  type="checkbox"
                  checked={!!policy.recheck}
                  onChange={(e) => setLimits({ ...policy, recheck: e.target.checked })}
                />
                {tr(
                  '首次疑似降智，5 分钟后自动复核一次（计入每日上限，常规检测更早时跳过）',
                  '首次疑似降智，5 分鐘後自動複核一次（計入每日上限，常規檢測更早時跳過）',
                  'Recheck new suspected degradation once after 5 min. Counts toward daily limit. Skipped if a regular run is due sooner.',
                )}
              </label>
            </details>
            <div className="monitor-submit">
              <label>
                {tr('间隔（分钟）', '間隔（分鐘）', 'Interval (minutes)')}
                <input
                  type="number"
                  required
                  min={1}
                  max={MAX_INTERVAL_MINUTES}
                  step={1}
                  value={minutes}
                  onChange={(event) => setDraft({ ids: selectedIds, minutes: event.target.value })}
                />
              </label>
              <span>
                {tr(
                  `覆盖 ${covered.size}/${accounts.length} 个账号 · 每轮 ${targets.length * 3} 次请求`,
                  `涵蓋 ${covered.size}/${accounts.length} 個帳號 · 每輪 ${targets.length * 3} 次請求`,
                  `${covered.size}/${accounts.length} accounts covered · ${targets.length * 3} requests per round`,
                )}
              </span>
              <button
                className="primary-button"
                type="submit"
                disabled={busy || running || !targets.length}
              >
                {enabled
                  ? tr('保存设置', '儲存設定', 'Save settings')
                  : blocked || outside || policy.start !== policy.end
                    ? tr('保存并按计划运行', '儲存並按計畫執行', 'Save and schedule')
                    : tr('保存并开始首轮', '儲存並開始首輪', 'Save and start first round')}
              </button>
            </div>
          </form>
        </details>
      )}
    </section>
  );
}
