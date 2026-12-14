import type { Badge } from '../src/types';
import type { Locale } from './locale';

const LEGACY_PREFIX = /^(?:🔴限流降智|🟠降智|限流降智|降智)(?: · |$)/u;

export function stripLegacyLabel(name: string): string {
  return name.replace(LEGACY_PREFIX, '').trim();
}

export type Row = {
  id: string;
  name?: string;
  badge?: Badge;
  empty?: boolean;
};

export function StatusBadge({
  badge,
  locale,
}: {
  badge: Badge | 'empty' | 'unknown';
  locale: Locale;
}) {
  const labels: Record<Badge | 'empty' | 'unknown', [string, string, string]> = {
    normal: ['正常', '正常', 'Normal'],
    degraded: ['降智', '降智', 'Degraded'],
    limited: ['限流降智', '限流降智', 'Limited'],
    empty: ['无额度', '無額度', 'No quota'],
    unknown: ['未确认', '未確認', 'Unverified'],
  };
  return (
    <span className={'fp-mark fp-' + badge}>
      {labels[badge][locale === 'en' ? 2 : locale === 'zh-Hant' ? 1 : 0]}
    </span>
  );
}
