import { Platform } from 'react-native';

import {
  bucketHealthConnectSleep,
  bucketHealthKitSleep,
  clipHcSleepSessionToWindow,
  clipHealthKitSleepToWindow,
  type HcSleepSession,
  type SleepStageBucket,
} from '@/src/features/health/readers/sleepShared';

import { lastNightSleepWindow } from './sleepIntervals';
import type { HealthPrefill } from './healthPrefillTypes';

export type { HealthPrefill } from './healthPrefillTypes';
export { applyHealthPrefill } from './applyHealthPrefill';

function addLocalDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

function sleepHoursText(bucket: SleepStageBucket | null): string | undefined {
  return bucket ? String(Math.round((bucket.sleepSecs / 3600) * 10) / 10) : undefined;
}

async function prefillFromHealthKit(): Promise<HealthPrefill | null> {
  const HK = await import('@kingstinct/react-native-healthkit');
  const available = HK.isHealthDataAvailable();
  if (!available) return null;

  await HK.requestAuthorization({
    toRead: ['HKQuantityTypeIdentifierBodyMass', 'HKCategoryTypeIdentifierSleepAnalysis'],
  });

  const result: HealthPrefill = { source: 'healthkit' };

  const weight = await HK.getMostRecentQuantitySample('HKQuantityTypeIdentifierBodyMass', 'kg');
  if (weight?.quantity != null && Number.isFinite(weight.quantity)) {
    result.weightKg = String(Math.round(weight.quantity * 10) / 10);
  }

  const { from, to: now } = lastNightSleepWindow();
  const samples = await HK.queryCategorySamples('HKCategoryTypeIdentifierSleepAnalysis', {
    // All of them: a watch writes a sample per stage segment, easily a hundred a night.
    limit: 0,
    ascending: false,
    filter: {
      date: {
        startDate: from,
        endDate: now,
      },
    },
  });

  const parsed = samples.map((sample) => ({
    value: typeof sample.value === 'number' ? sample.value : Number(sample.value),
    start: new Date(sample.startDate).getTime(),
    end: new Date(sample.endDate).getTime(),
  }));
  result.sleepHours = sleepHoursText(
    bucketHealthKitSleep(clipHealthKitSleepToWindow(parsed, from.getTime(), now.getTime())),
  );

  if (!result.sleepHours && !result.weightKg) return null;
  return result;
}

async function prefillFromHealthConnect(): Promise<HealthPrefill | null> {
  const HC = await import('react-native-health-connect');
  const status = await HC.getSdkStatus();
  // 3 = SDK_AVAILABLE
  if (status !== 3) return null;

  await HC.initialize();
  const granted = await HC.requestPermission([
    { accessType: 'read', recordType: 'SleepSession' },
    { accessType: 'read', recordType: 'Weight' },
  ]);
  const canRead = (recordType: string) =>
    granted.some((permission) => permission.recordType === recordType);

  const result: HealthPrefill = { source: 'health_connect' };
  const { from, to: now } = lastNightSleepWindow();

  const weightRes = canRead('Weight')
    ? await HC.readRecords('Weight', {
        timeRangeFilter: {
          operator: 'between',
          startTime: addLocalDays(from, -30).toISOString(),
          endTime: now.toISOString(),
        },
        ascendingOrder: false,
        pageSize: 1,
      })
    : null;
  const weightRecord = weightRes?.records?.[0] as { weight?: { inKilograms?: number } } | undefined;
  const kg = weightRecord?.weight?.inKilograms;
  if (kg != null && Number.isFinite(kg)) {
    result.weightKg = String(Math.round(kg * 10) / 10);
  }

  const sleepRes = canRead('SleepSession')
    ? await HC.readRecords('SleepSession', {
        timeRangeFilter: {
          operator: 'between',
          startTime: from.toISOString(),
          endTime: now.toISOString(),
        },
        ascendingOrder: false,
        pageSize: 100,
      })
    : null;
  const sessions = (sleepRes?.records ?? [])
    .map((rec) => {
      const r = rec as { startTime?: string; endTime?: string; stages?: HcSleepSession['stages'] };
      if (!r.startTime || !r.endTime) return null;
      return clipHcSleepSessionToWindow(
        {
          start: new Date(r.startTime).getTime(),
          end: new Date(r.endTime).getTime(),
          stages: r.stages,
        },
        from.getTime(),
        now.getTime(),
      );
    })
    .filter((session) => session != null);
  result.sleepHours = sleepHoursText(bucketHealthConnectSleep(sessions));

  if (!result.sleepHours && !result.weightKg) return null;
  return result;
}

/**
 * Read last night's sleep + latest weight for Log prefill.
 * Never throws into analytics — caller handles errors with friendly copy.
 * Health values stay on-device until the athlete saves the check-in.
 */
export async function fetchHealthPrefill(): Promise<HealthPrefill | null> {
  try {
    if (Platform.OS === 'ios') return await prefillFromHealthKit();
    if (Platform.OS === 'android') return await prefillFromHealthConnect();
    return null;
  } catch {
    return null;
  }
}
