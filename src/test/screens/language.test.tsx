import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { changeLanguagePreference, saveLanguage, profile } = vi.hoisted(() => ({
  changeLanguagePreference: vi.fn(async () => {}),
  saveLanguage: vi.fn(async () => {}),
  profile: { data: undefined as { language?: string | null } | undefined },
}));
vi.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
vi.mock('@/src/i18n/device', () => ({
  changeLanguagePreference,
  deviceLanguageTag: () => 'en-US',
  readLanguagePreference: () => null,
}));
vi.mock('@/src/features/profile/useProfile', () => ({
  useAthleteProfileQuery: () => profile,
  usePatchCoachLanguage: () => ({ mutateAsync: saveLanguage, isPending: false }),
}));
vi.mock('@/src/hooks/useTabScrollPadding', () => ({ useTabScrollPadding: () => 0 }));

import LanguageSettingsScreen from '@/app/(app)/(tabs)/more/settings/language';
import { activateLocale } from '@/src/i18n';
import { tRich } from '@/src/i18n/rich';

afterEach(() => {
  profile.data = undefined;
  activateLocale('en', 'en-US');
});

describe('language settings', () => {
  it('restarts only for another language', () => {
    render(<LanguageSettingsScreen />);
    const phone = screen.getByRole('radio', { name: 'Same as this phone' });
    fireEvent.click(phone);
    expect(changeLanguagePreference).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('radio', { name: 'Magyar' }));
    expect(changeLanguagePreference).toHaveBeenCalledWith('hu');
  });

  it('saves the language of the coach to the account', async () => {
    profile.data = { language: 'Hungarian' };
    render(<LanguageSettingsScreen />);
    fireEvent.click(screen.getByText('Change…'));
    const german = screen.getAllByRole('radio', { name: /Deutsch|German/ }).at(-1);
    fireEvent.click(german as HTMLElement);
    await waitFor(() => expect(saveLanguage).toHaveBeenCalledWith('German'));
    await screen.findByText('Change…');
  });

  it('hides the coach’s language when the server doesn’t send it', () => {
    render(<LanguageSettingsScreen />);
    expect(screen.queryByText('Coach’s language')).toBeNull();
  });
});

describe('sentences with links', () => {
  it('keeps the links where the translation puts them', () => {
    activateLocale('hu', 'hu-HU');
    const { container } = render(
      <p>
        {tRich('I accept the <terms>Terms</terms> and <privacy>Privacy Policy</privacy>.', {
          terms: (text) => <a href="#terms">{text}</a>,
          privacy: (text) => <a href="#privacy">{text}</a>,
        })}
      </p>,
    );
    expect(container.textContent).toBe(
      'Elfogadom a Felhasználási feltételeket és az Adatvédelmi tájékoztatót.',
    );
    expect(container.querySelectorAll('a')).toHaveLength(2);
  });
});
