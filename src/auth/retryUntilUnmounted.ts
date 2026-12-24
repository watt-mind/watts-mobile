import { focusManager, onlineManager } from '@tanstack/react-query';

const RETRY_INTERVAL_MS = 15_000;

/**
 * Calls `attempt` when the connection returns, when the app comes to the
 * foreground, and every 15 seconds in between. Returns the cleanup.
 */
export function retryUntilUnmounted(attempt: () => void): () => void {
  const attemptIfPossible = () => {
    if (onlineManager.isOnline() && focusManager.isFocused()) attempt();
  };
  const unsubscribeOnline = onlineManager.subscribe(attemptIfPossible);
  const unsubscribeFocus = focusManager.subscribe(attemptIfPossible);
  const timer = setInterval(attemptIfPossible, RETRY_INTERVAL_MS);
  return () => {
    unsubscribeOnline();
    unsubscribeFocus();
    clearInterval(timer);
  };
}
