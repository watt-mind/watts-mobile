import { NativeTabs } from 'expo-router/unstable-native-tabs';

import { useUnreadNotificationsCount } from '@/src/features/notifications/useNotifications';
import { useThemeColors } from '@/src/theme/useThemeColors';
import { t } from '@/src/i18n';

function moreBadgeLabel(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? '9+' : String(count);
}

/** Phosphor icons as template images, filled for the open tab. Made by scripts/build-icons.mjs. */
const TAB_ICONS = {
  today: {
    default: require('@/assets/images/tabs/today.png'),
    selected: require('@/assets/images/tabs/today-active.png'),
  },
  plan: {
    default: require('@/assets/images/tabs/plan.png'),
    selected: require('@/assets/images/tabs/plan-active.png'),
  },
  log: {
    default: require('@/assets/images/tabs/log.png'),
    selected: require('@/assets/images/tabs/log-active.png'),
  },
  coach: {
    default: require('@/assets/images/tabs/coach.png'),
    selected: require('@/assets/images/tabs/coach-active.png'),
  },
  more: {
    default: require('@/assets/images/tabs/more.png'),
    selected: require('@/assets/images/tabs/more-active.png'),
  },
};

export default function TabsLayout() {
  const unreadCount = useUnreadNotificationsCount();
  const moreBadge = moreBadgeLabel(unreadCount);
  const theme = useThemeColors();
  const tabContentStyle = { backgroundColor: theme.surface };

  return (
    <NativeTabs
      tintColor={theme.brandOnSurface}
      backgroundColor={theme.card}
      iconColor={{ default: theme.textMuted, selected: theme.brandOnSurface }}
      // Android's pill behind the open tab; without a color it takes Material's lilac.
      indicatorColor={theme.tintSuccess}
      labelStyle={{
        default: { color: theme.textMuted },
        selected: { color: theme.brandOnSurface },
      }}
      // Material 3 defaults to selected-only labels (icons misalign). Match iOS: always labeled.
      labelVisibilityMode="labeled"
      minimizeBehavior="onScrollDown"
    >
      <NativeTabs.Trigger name="today" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.today} />
        <NativeTabs.Trigger.Label>{t('Today')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="plan" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.plan} />
        <NativeTabs.Trigger.Label>{t('Plan')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="log" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.log} />
        <NativeTabs.Trigger.Label>{t('Log')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="coach" disableAutomaticContentInsets contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.coach} />
        <NativeTabs.Trigger.Label>{t('Coach')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more" role="more" contentStyle={tabContentStyle}>
        <NativeTabs.Trigger.Icon src={TAB_ICONS.more} />
        <NativeTabs.Trigger.Label>{t('More')}</NativeTabs.Trigger.Label>
        {moreBadge ? <NativeTabs.Trigger.Badge>{moreBadge}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
