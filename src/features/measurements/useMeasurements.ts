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

export function useCreateBodyMeasurement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateBodyMeasurementPayload) => createBodyMeasurement(payload),
    onSuccess: (created) => {
      void confirmSave(queryClient, [BODY_MEASUREMENTS_KEY], () => {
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
      void confirmSave(queryClient, [BODY_MEASUREMENTS_KEY], () =>
        queryClient.setQueryData<BodyMeasurementsSnapshot>(
          BODY_MEASUREMENTS_KEY,
          (cached) => cached && withoutMeasurement(cached, id),
        ),
      );
    },
  });
}
