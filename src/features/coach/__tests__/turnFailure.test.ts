import { expect, it } from 'vitest';

import { quotaResetLine } from '@/src/features/subscriptions/quota';

import { applyTurnStatus } from '../mapMessages';
import { describeTurnFailure } from '../turnFailure';
import type { StoredChatMessage } from '../types';

const now = new Date('2026-12-26T12:00:00.000Z');

it('says when the chat allowance is back, if the server tells', () => {
  const sent = { id: 'm1', metadata: { turnId: 't1', turnStatus: 'RUNNING' } };
  const [failed] = applyTurnStatus([sent as unknown as StoredChatMessage], 't1', 'FAILED', {
    quotaExceeded: true,
    quota: { feature: 'coach_chat', limit: 10, used: 10, resetsAt: '2026-12-26T14:00:00.000Z' },
  });
  const { quota } = describeTurnFailure(failed!.metadata!);
  expect(quota).toMatchObject({ feature: 'COACH_CHAT', limit: 10 });
  expect(quotaResetLine(quota!, now)).toMatch(/in about 2 hours/);
});

it('still names the limit without that data', () => {
  const { quota } = describeTurnFailure({ turnFailureReason: 'Quota exceeded for chat.' });
  expect(quota?.feature).toBe('COACH_CHAT');
  expect(quotaResetLine(quota!, now)).toBeNull();
});
