import { ActivityIndicator, Text } from 'react-native';

import { AnimatedPressable } from '@/src/components/AnimatedPressable';
import { hapticLight } from '@/src/lib/haptics';
import { Spinner } from '@/src/components/Spinner';
import { Themes } from '@/src/theme/colors';

type ButtonVariant = 'primary' | 'secondary' | 'danger';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  /** Light impact on press. Defaults to true. */
  haptic?: boolean;
  className?: string;
  testID?: string;
};

const containerByVariant: Record<ButtonVariant, string> = {
  primary: 'bg-brand-action',
  secondary: 'border border-border-strong',
  danger: 'border border-danger/40',
};

const labelByVariant: Record<ButtonVariant, string> = {
  primary: 'text-on-brand',
  secondary: 'text-text-primary',
  danger: 'text-danger',
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  haptic = true,
  className = '',
  testID,
}: ButtonProps) {
  const blocked = disabled || loading;
  return (
    <AnimatedPressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: blocked, busy: loading }}
      className={`flex-row items-center justify-center gap-2 rounded-xl px-4 py-3.5 ${
        containerByVariant[variant]
      } ${disabled && !loading ? 'opacity-50' : ''} ${loading ? 'opacity-80' : ''} ${className}`}
      onPress={() => {
        if (haptic) hapticLight();
        onPress();
      }}
      disabled={blocked}
    >
      {/* Keep the label while busy: a spinner-only button reads as "the button
disappeared" when work stalls, which is how an onboarding step became
an unlabelled pill with no way forward. */}
      {loading && variant === 'primary' ? (
        // White on the brand fill, which is the same in both themes.
        <ActivityIndicator accessible={false} size="small" color={Themes.light.onBrand} />
      ) : null}
      {loading && variant !== 'primary' ? (
        <Spinner tone={variant === 'danger' ? 'danger' : 'brand'} />
      ) : null}
      <Text
        className={`shrink text-center text-base font-semibold ${labelByVariant[variant]}`}
        numberOfLines={2}
      >
        {label}
      </Text>
    </AnimatedPressable>
  );
}
