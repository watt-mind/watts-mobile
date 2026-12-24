import { Text, View } from 'react-native';

import { AI_CONSENT_PURPOSE, AI_SHARED_DATA } from './copy';

export function AiConsentDetails() {
  return (
    <View className="gap-1.5">
      {AI_SHARED_DATA.map((label) => (
        <Text key={label} className="text-sm leading-5 text-text-muted">
          {'•'} {label}
        </Text>
      ))}
      <Text className="mt-1 text-sm leading-5 text-text-muted">{AI_CONSENT_PURPOSE}</Text>
    </View>
  );
}
