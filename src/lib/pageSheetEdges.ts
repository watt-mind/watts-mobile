import { Platform } from 'react-native';

/**
 * Safe-area edges for the content of a Modal with presentationStyle="pageSheet". On iOS the
 * sheet starts below the status bar, so a top inset would pad twice. Android shows the same
 * Modal full screen, under the status bar.
 */
export const PAGE_SHEET_EDGES =
  Platform.OS === 'ios'
    ? (['bottom', 'left', 'right'] as const)
    : (['top', 'bottom', 'left', 'right'] as const);
