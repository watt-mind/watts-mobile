import { usePreventRemove } from 'expo-router/react-navigation';

/** Blocks the back button and the back swipe of this screen while `active`. */
export function KeepScreenOpen({ active }: { active: boolean }) {
  usePreventRemove(active, () => {});
  return null;
}
