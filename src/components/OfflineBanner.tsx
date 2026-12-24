import { useAnnounce } from '@/src/hooks/useAnnounce';
import { Text, View } from 'react-native';
import { dateLocale, t } from '@/src/i18n';

type OfflineBannerProps = {
  /** True when showing stale cache because the network request failed. */
  visible: boolean;
  lastUpdatedLabel?: string | null;
};

export function OfflineBanner({ visible, lastUpdatedLabel }: OfflineBannerProps) {
  const message = t('You’re offline — showing last saved data');
  useAnnounce(visible ? message : null);

  if (!visible) return null;

  return (
    <View
      accessibilityLiveRegion="polite"
      className="mb-3 rounded-lg border border-modify/40 bg-modify/10 px-3 py-2"
    >
      <Text className="text-sm text-modify">
        {message}
        {lastUpdatedLabel ? ` · ${t('updated {time}', { time: lastUpdatedLabel })}` : ''}
      </Text>
    </View>
  );
}

export function formatLastUpdated(date: Date | number | null | undefined): string | null {
  if (date == null) return null;
  const d = typeof date === 'number' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString(dateLocale(), { hour: 'numeric', minute: '2-digit' });
}
