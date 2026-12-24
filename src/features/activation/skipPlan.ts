/**
 * Accounts that may use the app without a plan until the next start: creating one is
 * required during setup, but the weekly allowance can make that impossible for days.
 */
const skipped = new Set<string>();

export function skipPlanForNow(identity: string): void {
  skipped.add(identity);
}

export function isPlanSkipped(identity: string | null): boolean {
  return identity !== null && skipped.has(identity);
}
