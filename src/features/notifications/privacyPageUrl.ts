import { PRIVACY_POLICY_URL } from '@/src/features/account/paths';

/** The privacy policy is a page of the website, so the app has no screen for a link to it. */
export function privacyPageUrl(link: string | null | undefined): string | null {
  const [, section] = link?.match(/^\/privacy(#[\w-]+)?$/) ?? [null, null];
  return section === null ? null : `${PRIVACY_POLICY_URL}${section ?? ''}`;
}
