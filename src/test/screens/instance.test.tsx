import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { auth, router } = vi.hoisted(() => ({
  auth: {
    defaultInstanceUrl: 'https://coachwatts.com',
    saveInstance: vi.fn(async (_url: string) => {}),
    clearError: vi.fn(),
    error: null,
  },
  router: { replace: vi.fn() },
}));
vi.mock('expo-router', () => ({ router }));
vi.mock('@/src/auth/AuthContext', () => ({ useAuth: () => auth }));

import InstanceScreen from '@/app/(auth)/instance';

describe('instance screen', () => {
  it('saves the typed address and goes on to the login', async () => {
    render(<InstanceScreen />);
    fireEvent.change(screen.getByPlaceholderText('https://coachwatts.com'), {
      target: { value: 'https://coach.example.com' },
    });
    fireEvent.click(screen.getByText('Continue'));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/(auth)/login'));
    expect(auth.saveInstance).toHaveBeenCalledWith('https://coach.example.com');
  });

  it('stays and shows why an address was rejected', async () => {
    auth.saveInstance.mockRejectedValueOnce(new Error('offline'));
    render(<InstanceScreen />);
    fireEvent.click(screen.getByText('Continue'));

    expect(await screen.findByText(/Could not save instance|offline/)).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
