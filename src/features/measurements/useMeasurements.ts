import { entryRetry } from '@/src/lib/entryRetry';
import { useState } from 'react';
import { GOALS_LIST_KEY } from '../goals/goalCache';
import { ATHLETE_PROFILE_KEY } from '../profile/useProfile';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { confirmSave } from '@/src/query/refreshQueries';

import { createBodyMeasurement, fetchBodyMeasurements, softDeleteBodyMeasurement } from './api';
import { withMeasurement, withoutMeasurement } from './mapMeasurements';
import type { BodyMeasurementsSnapshot, CreateBodyMeasurementPayload } from './types';

export const BODY_MEASUREMENTS_KEY = ['body-measurements'] as const;

export function useBodyMeasurementsQuery(options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: BODY_MEASUREMENTS_KEY,
    queryFn: () => fetchBodyMeasurements(),
    enabled: options?.enabled ?? true,
  });
}

const dependentKeys = [
  BODY_MEASUREMENTS_KEY,
  GOALS_LIST_KEY,
  ATHLETE_PROFILE_KEY,
  ['nutrition'],
  ['today'],
];
export function useCreateBodyMeasurement() {
  const [submit] = useState(() => entryRetry<CreateBodyMeasurementPayload>());
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ recordedAt, ...entry }: CreateBodyMeasurementPayload) =>
      submit(entry, (entryId) => ({ ...entry, recordedAt, entryId }), createBodyMeasurement),
    onSuccess: (created) => {
      void confirmSave(queryClient, dependentKeys, () => {
        if (!created) return;
        queryClient.setQueryData<BodyMeasurementsSnapshot>(
          BODY_MEASUREMENTS_KEY,
          (cached) => cached && withMeasurement(cached, created),
        );
      });
    },
  });
}

export function useSoftDeleteBodyMeasurement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => softDeleteBodyMeasurement(id),
    onSuccess: (_result, id) => {
      void confirmSave(queryClient, dependentKeys, () =>
        queryClient.setQueryData<BodyMeasurementsSnapshot>(
          BODY_MEASUREMENTS_KEY,
          (cached) => cached && withoutMeasurement(cached, id),
        ),
      );
    },
  });
}
