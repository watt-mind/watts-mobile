import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { useUnreadNotificationsCount } from '@/src/features/notifications/useNotifications';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

function moreBadgeLabel(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? '9+' : String(count);
}

export default function TabsLayout() {
  const unreadCount = useUnreadNotificationsCount();
  const moreBadge = moreBadgeLabel(unreadCount);
  const theme = useThemeColors();
  const tabContentStyle = { backgroundColor: theme.surface };

  return (
    <NativeTabs
      tintColor={theme.brandOnSurface}
      backgroundColor={theme.surface}
      iconColor={{ default: theme.textMuted, selected: theme.brandOnSurface }}
      labelStyle={{
        default: { color: theme.textMuted },
        selected: { color: theme.brandOnSurface },
      }}
      // Material 3 defaults to selected-only labels (icons misalign). Match iOS: always labeled.
      labelVisibilityMode="labeled"
      minimizeBehavior="onScrollDown"
    >
      <NativeTabs.Trigger name="today" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon sf={{ default: 'sun.max', selected: 'sun.max.fill' }} md="sunny" />
        <NativeTabs.Trigger.Label>{t('Today')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="plan" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'calendar', selected: 'calendar' }}
          md="calendar_month"
        />
        <NativeTabs.Trigger.Label>{t('Plan')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="log" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'square.and.pencil', selected: 'square.and.pencil' }}
          md="edit_note"
        />
        <NativeTabs.Trigger.Label>{t('Log')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="coach" disableAutomaticContentInsets contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon
          sf={{
            default: 'bubble.left.and.bubble.right',
            selected: 'bubble.left.and.bubble.right.fill',
          }}
          md="forum"
        />
        <NativeTabs.Trigger.Label>{t('Coach')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more" role="more" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'ellipsis.circle', selected: 'ellipsis.circle.fill' }}
          md="more_horiz"
        />
        <NativeTabs.Trigger.Label>{t('More')}</NativeTabs.Trigger.Label>
        {moreBadge ? <NativeTabs.Trigger.Badge>{moreBadge}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
