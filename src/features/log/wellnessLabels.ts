import { t } from '@/src/i18n';

/** Labels match coach-wattz `app/utils/wellness.ts` (Daily Logs & Subjective Metrics). */

export function normalizeStressScore(score: number | null | undefined): number | null {
  if (score == null || !Number.isFinite(score)) return null;
  if (score > 10) return Math.max(0, Math.min(10, Math.round(score) / 10));
  return score;
}

export function getMoodLabel(score: number): string {
  if (score >= 8) return t('Great');
  if (score >= 6) return t('Good');
  if (score >= 4) return 'OK';
  return t('Grumpy');
}

export function getStressLabel(score: number): string {
  const normalized = normalizeStressScore(score) ?? 0;
  if (normalized >= 8) return t('Extreme');
  if (normalized >= 6) return t('High');
  if (normalized >= 4) return t('Average');
  return t('Low');
}

export function getFatigueHelp(score: number): string {
  return score > 7 ? t('Feeling very tired') : t('Normal fatigue');
}

export function getSorenessHelp(score: number): string {
  return score > 7 ? t('Significant muscle pain') : t('Normal recovery');
}

export function clampSubjectiveScore(score: number): number {
  return Math.max(1, Math.min(10, Math.round(score)));
}
