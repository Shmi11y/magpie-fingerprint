import type { Account } from '../src/types';
import { AppMenu } from './AppMenu';
import type { Locale } from './locale';

export function ProviderPicker({
  accounts,
  locale,
  value,
  onChange,
}: {
  accounts: Account[];
  locale: Locale;
  value: string;
  onChange: (provider: string) => void;
}) {
  const tr = (hans: string, hant: string, en: string) =>
    locale === 'en' ? en : locale === 'zh-Hant' ? hant : hans;
  const label = tr('模型供应商', '模型供應商', 'Provider');
  const counts = new Map<string, number>();
  for (const { provider } of accounts) counts.set(provider, (counts.get(provider) ?? 0) + 1);
  const options = [...counts]
    .sort(([a], [b]) => Number(b.toLowerCase() === 'codex') - Number(a.toLowerCase() === 'codex'))
    .map(([name, count]) => ({
      value: name,
      label:
        name + ' · ' + count + ' ' + tr('个账号', '個帳號', count === 1 ? 'account' : 'accounts'),
    }));
  return (
    <div className="catalog-field provider-picker">
      <span>{label}</span>
      <AppMenu
        label={label}
        value={value}
        placeholder={
          options.length
            ? tr('请选择供应商', '請選擇供應商', 'Choose a provider')
            : tr('暂无可用账号', '暫無可用帳號', 'No available accounts')
        }
        disabled={!options.length}
        options={options}
        onChange={onChange}
      />
    </div>
  );
}
