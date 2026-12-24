import { defineHealthSyncBackgroundTask } from '@/src/features/health/backgroundTask';
import { initSentry } from '@/src/sentry';

/**
 * Runs before any screen. Android starts the app without a user interface for background
 * work, so a task defined inside a screen module would not exist then.
 */
initSentry();
defineHealthSyncBackgroundTask();
