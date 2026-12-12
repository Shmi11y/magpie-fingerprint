import { useState } from 'react';
import { MAX_INTERVAL_MINUTES, type Account, type Model, type Preset } from '../src/types';
import { monitorTargets } from '../src/account-monitor';
import type { Locale } from './locale';

export type MonitorAction =
  | { action: 'save'; models: string[]; intervalMinutes: number }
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
      if ((await onAction(action)) && action.action === 'save') setDraft(undefined);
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
        </div>
        {monitor && (
          <div className="monitor-actions">
            {enabled && (
              <button
                type="button"
                className="secondary-button"
                disabled={busy || running}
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
                  : tr('保存并开始首轮', '儲存並開始首輪', 'Save and start first round')}
              </button>
            </div>
          </form>
        </details>
      )}
    </section>
  );
}
