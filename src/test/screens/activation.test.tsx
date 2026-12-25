import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { nav, router, api, activation, advance, refetch } = vi.hoisted(() => ({
  nav: { segments: [] as string[], params: {} as Record<string, string> },
  router: { replace: vi.fn(), push: vi.fn(), dismissTo: vi.fn() },
  api: { submitConsent: vi.fn(), grantAiConsent: vi.fn() },
  activation: { data: {} as Record<string, unknown> },
  advance: vi.fn(async () => {}),
  refetch: vi.fn(),
}));
vi.mock('@/src/components/Skeleton', () => ({
  DetailSkeleton: () => null,
  Skeleton: () => null,
  SkeletonScreen: () => null,
}));
vi.mock('expo-router', () => ({
  useRouter: () => router,
  useSegments: () => nav.segments,
  useGlobalSearchParams: () => nav.params,
  useFocusEffect: () => {},
  Redirect: ({ href }: { href: string }) => <>{`to ${href}`}</>,
  Stack: Object.assign(() => <>step</>, { Screen: () => null }),
}));
vi.mock('@/src/auth/AuthContext', () => ({
  useAuth: () => ({
    status: 'authenticated',
    instanceUrl: 'https://coachwatts.com',
    user: { sub: 'a' },
    signOut: vi.fn(),
  }),
}));
vi.mock('@/src/storage/secureStorage', () => import('@/src/test/mocks/secure-storage'));
vi.mock('@/src/features/account/openInstanceWeb', () => ({ openInstanceWeb: vi.fn() }));
vi.mock('@/src/features/account/openLegalPage', () => ({ openLegalPage: vi.fn() }));
vi.mock('@/src/features/account/confirmAccountDeletion', () => ({
  confirmAccountDeletion: vi.fn(),
}));
vi.mock('@/src/features/activation/analytics', () => ({ trackActivationEvent: vi.fn() }));
vi.mock('@/src/features/activation/ActivationConnectivityNotice', () => ({
  ActivationConnectivityNotice: () => null,
}));
vi.mock('@/src/features/activation/api', () => ({
  POLICY_VERSIONS: { terms: '1', privacy: '1' },
  submitConsent: api.submitConsent,
}));
vi.mock('@/src/features/activation/useActivationStatus', () => ({
  useActivationStatus: () => ({ data: activation.data, refetch }),
  useAdvanceActivationStatus: () => advance,
  activationHrefForStatus: (status: { mobileActivationStep: string }) =>
    `/(activation)/${status.mobileActivationStep}`,
}));
vi.mock('@/src/features/ai-consent/aiConsent', () => ({ grantAiConsent: api.grantAiConsent }));
vi.mock('@/src/features/ai-consent/useAiConsent', () => ({
  useAiConsent: () => ({ identity: 'https://coachwatts.com|a', state: 'granted' }),
}));

import ActivationLayout from '@/app/(activation)/_layout';
import ActivationConnectScreen from '@/app/(activation)/connect';
import ActivationConsentScreen from '@/app/(activation)/consent';
import { bumpAuthSessionGeneration } from '@/src/auth/authSessionGeneration';
import { peekPendingReturnPath, setPendingReturnPath } from '@/src/linking/pendingReturnPath';
import { PendingReturnPathCleanup } from '@/src/linking/PendingReturnPathCleanup';

beforeEach(() => {
  nav.params = {};
  activation.data = { supportsActivation: true, mobileActivationStep: 'plan' };
});

describe('the consent step', () => {
  async function agree(meanwhile: () => void) {
    let submitted!: () => void;
    api.submitConsent.mockReturnValue(new Promise<void>((resolve) => (submitted = resolve)));
    render(<ActivationConsentScreen />);
    for (const box of screen.getAllByRole('switch')) fireEvent.click(box);
    fireEvent.click(screen.getByText('Continue'));
    meanwhile();
    await act(async () => submitted());
  }

  it('saves the AI permission and goes on', async () => {
    await agree(() => {});
    expect(api.grantAiConsent).toHaveBeenCalledWith('https://coachwatts.com|a');
    expect(router.replace).toHaveBeenCalledWith('/(activation)/goal');
  });

  it('does nothing more once the athlete has signed out', async () => {
    await agree(() => void bumpAuthSessionGeneration());
    expect(api.grantAiConsent).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

describe('the goal step behind the plan step', () => {
  it('is left again when the wizard resumes', () => {
    nav.segments = ['(activation)', 'goal'];
    render(<ActivationLayout />);
    expect(screen.getByText('to /(activation)/plan')).toBeTruthy();
  });

  it('opens for another goal', () => {
    nav.segments = ['(activation)', 'goal'];
    nav.params = { another: '1' };
    render(<ActivationLayout />);
    expect(screen.queryByText(/^to /)).toBeNull();
  });
});

it('leaves the connect step without waiting for the status', async () => {
  refetch.mockReturnValue(new Promise(() => {}));
  render(<ActivationConnectScreen />);
  fireEvent.click(screen.getByText('Connected Apps'));
  fireEvent.click(screen.getByText('Continue to Today'));
  await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(app)/(tabs)/today'));
});

describe('a link opened before setup is done', () => {
  const link = '/(app)/activity/42';

  it('is where the wizard ends, also after a visit to Connected Apps', async () => {
    await setPendingReturnPath(link);
    nav.segments = ['(activation)', 'connect'];
    activation.data = { supportsActivation: true, softActivated: true };
    render(<ActivationLayout />);
    render(<PendingReturnPathCleanup />);
    render(<ActivationConnectScreen />);
    fireEvent.click(screen.getByText('Skip for now'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(link));
  });

  it('is where a wizard ends that has nothing left to ask', async () => {
    await setPendingReturnPath(link);
    nav.segments = ['(activation)', 'consent'];
    activation.data = { supportsActivation: true, fullyActivated: true };
    render(<ActivationLayout />);
    expect(await screen.findByText(`to ${link}`)).toBeTruthy();
  });

  it('is forgotten once the app shows it', async () => {
    await setPendingReturnPath(link);
    render(<PendingReturnPathCleanup />);
    await waitFor(() => expect(peekPendingReturnPath()).toBeNull());
  });
});
