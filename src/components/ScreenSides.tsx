import type { ReactElement } from 'react';
import { SafeAreaView } from 'react-native-screens/experimental';

/**
 * `screenLayout` for a `Stack`: keeps every screen clear of what the system draws on the left
 * and right edge. On iPhone Duo the status bar, back button and tabs move into a column on one
 * of those edges, and in Split View that can be the left one. Elsewhere both insets are 0.
 *
 * Insets are applied once per screen, so screens inside such a stack must not add their own
 * left and right edges. `Modal` content is outside the stack: use `SheetBody` or
 * `PAGE_SHEET_EDGES` there.
 */
export function screenSides({ children }: { children: ReactElement }) {
  return <SafeAreaView edges={{ left: true, right: true }}>{children}</SafeAreaView>;
}

/**
 * The same for a stack that also holds other navigators or see-through screens. Those reach
 * the edges themselves: a navigator needs the full width to place its bars.
 */
export function screenSidesExcept(...routeNames: string[]) {
  return function screenLayout({
    route,
    children,
  }: {
    route: { name: string };
    children: ReactElement;
  }) {
    return routeNames.includes(route.name) ? children : screenSides({ children });
  };
}
