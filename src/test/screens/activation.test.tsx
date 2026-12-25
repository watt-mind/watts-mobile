import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { nav, router, api, auth, activation, advance, refetch, upcoming } = vi.hoisted(() => ({
  auth: { user: { sub: 'a' } as { sub: string } | null },
  upcoming: vi.fn(),
  nav: { segments: [] as string[], params: {} as Record<string, string> },
  router: { replace: vi.fn(), push: vi.fn(), dismissTo: vi.fn() },
  api: { submitConsent: vi.fn(), grantAiConsent: vi.fn() },
  activation: {
    data: {} as Record<string, unknown> | undefined,
    isLoading: false,
    isError: false,
  },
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
    user: auth.user,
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
  markFirstInsightViewed: vi.fn(),
}));
vi.mock('@/src/features/plans/api', () => ({ fetchUpcomingPlanned: upcoming }));
vi.mock('@/src/features/activation/useActivationStatus', () => ({
  useActivationStatus: () => ({ ...activation, refetch }),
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
import ActivationInsightScreen from '@/app/(activation)/insight';
import { bumpAuthSessionGeneration } from '@/src/auth/authSessionGeneration';
import { ActivationGate } from '@/src/features/activation/ActivationGate';
import { peekPendingReturnPath, setPendingReturnPath } from '@/src/linking/pendingReturnPath';
import { PendingReturnPathCleanup } from '@/src/linking/PendingReturnPathCleanup';

beforeEach(() => {
  nav.params = {};
  auth.user = { sub: 'a' };
  activation.data = { supportsActivation: true, mobileActivationStep: 'plan' };
  activation.isLoading = false;
  activation.isError = false;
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

describe('the activation status', () => {
  it('keeps the setup step open when a refresh fails', () => {
    nav.segments = ['(activation)', 'plan'];
    activation.isError = true;
    render(<ActivationLayout />);
    expect(screen.getByText('step')).toBeTruthy();
  });

  it('blocks setup when it was never loaded', () => {
    nav.segments = ['(activation)', 'plan'];
    activation.data = undefined;
    activation.isError = true;
    render(<ActivationLayout />);
    expect(screen.getByText('Mobile activation unavailable')).toBeTruthy();
  });

  it('leaves the app open that started offline, until it says otherwise', () => {
    auth.user = null;
    activation.data = undefined;
    const app = (
      <ActivationGate>
        <input aria-label="Notes" />
      </ActivationGate>
    );
    const { rerender } = render(app);
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Slept badly' } });

    auth.user = { sub: 'a' };
    activation.isLoading = true;
    rerender(<ActivationGate>{app.props.children}</ActivationGate>);
    expect(screen.getByLabelText<HTMLInputElement>('Notes').value).toBe('Slept badly');

    activation.isLoading = false;
    activation.data = { supportsActivation: true, mobileActivationStep: 'goal' };
    rerender(<ActivationGate>{app.props.children}</ActivationGate>);
    expect(screen.getByText('to /(activation)/goal')).toBeTruthy();
  });
});

it('shows the days of the first week as dates', async () => {
  upcoming.mockResolvedValue([{ id: 'w', title: 'Easy run', date: '2026-08-10T00:00:00.000Z' }]);
  render(<ActivationInsightScreen />);
  expect(await screen.findByText('Easy run')).toBeTruthy();
  expect(screen.queryByText(/T00:00/)).toBeNull();
  expect(screen.getByText(/10/)).toBeTruthy();
});
