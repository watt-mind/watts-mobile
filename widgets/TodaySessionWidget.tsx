import { Text, VStack } from '@expo/ui/swift-ui';
import { font, foregroundStyle, padding } from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

export type TodaySessionWidgetProps = {
  heading: string;
  actionLabel: string;
  sessionTitle: string;
  metaLine: string;
};

/** Widget colors follow the OS appearance via SwiftUI semantic styles where possible. */
const TodaySessionWidget = (props: TodaySessionWidgetProps, env: WidgetEnvironment) => {
  'widget';
  const dark = env.colorScheme !== 'light';
  const muted = dark ? '#a9bab1' : '#52525b';
  const primary = dark ? '#f4f9f6' : '#09090b';
  const brand = dark ? '#4fcf94' : '#006b39';

  return (
    <VStack modifiers={[padding({ all: 12 })]}>
      <Text modifiers={[font({ size: 11, weight: 'semibold' }), foregroundStyle(muted)]}>
        {props.heading || 'TODAY'}
      </Text>
      <Text modifiers={[font({ size: 16, weight: 'bold' }), foregroundStyle(brand)]}>
        {props.actionLabel || 'Open Coach Watts'}
      </Text>
      <Text modifiers={[font({ size: 14, weight: 'medium' }), foregroundStyle(primary)]}>
        {props.sessionTitle || 'No session loaded'}
      </Text>
      {props.metaLine ? (
        <Text modifiers={[font({ size: 12 }), foregroundStyle(muted)]}>{props.metaLine}</Text>
      ) : null}
    </VStack>
  );
};

export default createWidget('TodaySessionWidget', TodaySessionWidget);
