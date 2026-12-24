import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch, alert, openURL } = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  alert: vi.fn(),
  openURL: vi.fn(async () => true),
}));

vi.mock('react-native', () => ({ Alert: { alert }, Linking: { openURL } }));
vi.mock('@/src/api/client', () => ({ apiFetch }));

const { askToReportAnswer } = await import('../reportAnswer');

type AlertButton = { text: string; onPress?: () => void };

/** Presses a button of the alert shown last. */
async function press(text: string) {
  const buttons = alert.mock.lastCall?.[2] as AlertButton[];
  buttons.find((button) => button.text === text)?.onPress?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('askToReportAnswer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the chosen reason and confirms', async () => {
    apiFetch.mockResolvedValue({ ok: true });
    askToReportAnswer('message/1');
    await press('Wrong or unsafe advice');

    expect(apiFetch).toHaveBeenCalledWith(
      '/api/chat/messages/message%2F1/report',
      expect.objectContaining({ method: 'POST', body: '{"reason":"unsafe_advice"}' }),
    );
    expect(alert).toHaveBeenLastCalledWith('Thanks for telling us', expect.any(String));
  });

  it('sends nothing when the athlete cancels', async () => {
    askToReportAnswer('m1');
    await press('Cancel');
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it.each([
    ['the server has no such endpoint', () => apiFetch.mockResolvedValue({ ok: false })],
    ['the network is down', () => apiFetch.mockRejectedValue(new TypeError('offline'))],
  ])('offers email and another try when %s', async (_label, arrange) => {
    arrange();
    askToReportAnswer('m1');
    await press('Harmful or offensive');
    expect(alert.mock.lastCall?.[0]).toBe('Could not send the report');

    await press('Email us');
    expect(openURL).toHaveBeenCalledWith(expect.stringContaining('mailto:support@coachwatts.com'));

    await press('Try again');
    expect(apiFetch).toHaveBeenCalledTimes(2);
  });
});
