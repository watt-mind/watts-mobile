import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SyncLedgerItem } from '@/src/features/health/types';

const ledger = vi.hoisted(() => ({ items: [] as unknown[] }));
const retryLedgerItem = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
vi.mock('@/src/components/Spinner', () => ({ Spinner: () => null }));
vi.mock('@/src/features/health/useSyncLedger', () => ({ useSyncLedger: () => ledger.items }));
vi.mock('@/src/features/health/useSyncDiagnostic', () => ({ useSyncDiagnostic: () => null }));
vi.mock('@/src/features/health/syncDiagnostics', () => ({}));
vi.mock('@/src/features/health/orchestrator', () => ({
  retryLedgerItem,
  runHealthSyncPass: vi.fn(),
}));

import HealthSyncHistoryScreen from '@/app/(app)/health-history';

const rows = (count: number): SyncLedgerItem[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `item-${index}`,
    kind: 'wellness',
    platform: 'health_connect',
    title: `Day ${index}`,
    status: index === 1 ? 'failed' : 'synced',
    attemptCount: 1,
  }));

describe('health sync history', () => {
  beforeEach(() => {
    ledger.items = rows(190);
  });

  it('renders the first rows of a long history, not all of them', () => {
    render(<HealthSyncHistoryScreen />);
    expect(screen.getByText('Day 0')).toBeTruthy();
    expect(screen.getAllByText(/^Day /).length).toBeLessThan(60);
  });

  it('filters and retries', async () => {
    render(<HealthSyncHistoryScreen />);
    fireEvent.click(screen.getAllByText('Failed')[0]!);
    expect(screen.getAllByText(/^Day /).map((row) => row.textContent)).toEqual(['Day 1']);
    fireEvent.click(screen.getByText('Retry'));
    await waitFor(() => expect(retryLedgerItem).toHaveBeenCalledWith('item-1'));
    expect(await screen.findByText('Retry')).toBeTruthy();
  });

  it('explains an empty history', () => {
    ledger.items = [];
    render(<HealthSyncHistoryScreen />);
    expect(screen.getByText('No sync history yet')).toBeTruthy();
  });
});
