import { defaults, usedToday, permittedTime, type MonitorPolicy } from '../src/monitor-policy';
import { useState } from 'react';
import { MAX_INTERVAL_MINUTES, type Account, type Model, type Preset } from '../src/types';
import { monitorTargets } from '../src/account-monitor';
import type { Locale } from './locale';

export type MonitorAction =
  | { action: 'save'; models: string[]; intervalMinutes: number; policy: MonitorPolicy }
  | { action: 'pause' | 'resume' | 'run' };

export function MonitorSettings({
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
}) {
  const tr = (hans: string, hant: string, en: string) =>
    locale === 'en' ? en : locale === 'zh-Hant' ? hant : hans;
  const [draft, setDraft] = useState<{ ids: string[]; minutes: string }>();
  const [limits, setLimits] = useState<MonitorPolicy>();
  const policy = limits ?? monitor?.policy ?? defaults;
  const saved = monitor?.policy ?? defaults;
  const used = monitor ? usedToday(monitor, Date.now()) : 0;
  const blocked = monitor && saved.dailyLimit > 0 && used >= saved.dailyLimit;
  const next = monitor ? permittedTime(monitor, Date.now()) : 0;
  const outside = next > Date.now();
  const [busy, setBusy] = useState(false);
  const providers = [...new Set(accounts.map(({ provider }) => provider))];
  const defaultIds = providers.flatMap(
    (provider) => models.find((model) => model.provider === provider)?.id ?? [],
  );
  const selectedIds = (draft?.ids ?? monitor?.monitorModels ?? defaultIds).filter((id) =>
    models.some((model) => model.id === id),
  );
  const minutes = draft?.minutes ?? String(monitor?.intervalMinutes ?? 60);
  const targets = monitorTargets(selectedIds, models, accounts);
  const covered = new Set(
    targets.map(({ model, account }) => JSON.stringify([model.split('/')[0], account])),
  );
  const enabled = monitor?.nextRunAt != null;
  const perform = async (action: MonitorAction) => {
    setBusy(true);
    try {
      if ((await onAction(action)) && action.action === 'save') {
        setDraft(undefined);
        setLimits(undefined);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="list monitor-settings">
      <header className="monitor-header">
        <div>
          <h2>{tr('自动监测', '自動監測', 'Automatic monitoring')}</h2>
          <p role="status">
            {running
              ? tr('正在检测', '正在檢測', 'Running')
              : enabled
                ? `${tr('下次检测', '下次檢測', 'Next run')} · ${new Date(monitor!.nextRunAt!).toLocaleString(locale)}`
                : monitor
                  ? tr('已暂停', '已暫停', 'Paused')
                  : tr('尚未开启', '尚未開啟', 'Not enabled')}
          </p>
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
                '插件服务运行时，每轮会检测所选模型对应提供商的全部可识别账号。新加入的账号会在下一轮自动纳入。',
                '外掛服務執行時，每輪會檢測所選模型對應提供者的全部可識別帳號。新加入的帳號會在下一輪自動納入。',
                'While the service runs, each round checks all discoverable accounts for the selected models. New accounts join on the next round.',
              )}
            </p>
            <div className="monitor-models">
              {providers.map((provider) => {
                const options = models.filter((model) => model.provider === provider);
                const count = accounts.filter((account) => account.provider === provider).length;
                return (
                  <details key={provider} className="monitor-provider" open={!monitor || undefined}>
                    <summary>
                      {provider} · {count}{' '}
                      {tr('个账号', '個帳號', count === 1 ? 'account' : 'accounts')}
                    </summary>
                    {options.length ? (
                      options.map((model) => (
                        <label key={model.id}>
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(model.id)}
                            onChange={(event) =>
                              setDraft({
                                ids: event.target.checked
                                  ? [...selectedIds, model.id]
                                  : selectedIds.filter((id) => id !== model.id),
                                minutes,
                              })
                            }
                          />
                          <span title={model.id}>{model.name}</span>
                        </label>
                      ))
                    ) : (
                      <p className="muted-line">
                        {tr('暂无可检测模型', '暫無可檢測模型', 'No available models')}
                      </p>
                    )}
                  </details>
                );
              })}
            </div>
            <div className="policy-grid">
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
                '按本机时间，可跨夜，起止相同表示全天。上限 0 表示不限，按整轮计，含立即复测。随机延迟按间隔的 0 至设定百分比追加。',
                '按本機時間，可跨夜，起止相同表示全天。上限 0 表示不限，按整輪計，含立即複測。隨機延遲依間隔的 0 至設定百分比追加。',
                'Local time. Equal times mean all day. Overnight windows allowed. Zero means unlimited. Run now counts as one round. Delay adds up to the selected percentage.',
              )}
            </div>
            <label className="policy-alert">
              <input
                type="checkbox"
                checked={policy.alerts}
                onChange={(e) => setLimits({ ...policy, alerts: e.target.checked })}
              />
              {tr(
                '疑似降智或检测失败时，在插件内提醒',
                '疑似降智或檢測失敗時，在外掛內提醒',
                'Notify in the plugin about degradation or failed checks',
              )}
            </label>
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
