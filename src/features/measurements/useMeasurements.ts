import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { uncertainEntry, useEntryWithId } from '@/src/hooks/useEntryWithId';
import { localDateYmd } from '@/src/lib/date';
import { dependentKeys } from '@/src/query/dependencies';
import { confirmSave, refreshOnUncertainSave } from '@/src/query/refreshQueries';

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

export function useCreateBodyMeasurement(formId?: number) {
  const submit = useEntryWithId(
    'measurement',
    (entry: CreateBodyMeasurementPayload, id) => createBodyMeasurement({ ...entry, entryId: id }),
    {
      staysOpen: true,
      formId,
      key: ({ recordedAt, ...entry }) => [localDateYmd(new Date(recordedAt ?? Date.now())), entry],
      related: (a, b) => a.metricKey === b.metricKey,
      async resolve(id, [original], input, check) {
        const { items } = await fetchBodyMeasurements(500);
        check();
        const saved = items.find((item) => item.sourceRefId === id);
        if (!saved) {
          if (items.length >= 500) throw uncertainEntry();
          return;
        }
        if (saved.metricKey !== input.metricKey) throw uncertainEntry();
        return createBodyMeasurement(
          { ...input, recordedAt: original?.recordedAt ?? input.recordedAt },
          saved.id,
        );
      },
    },
  );
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: submit,
    onSuccess: (created) => {
      void confirmSave(queryClient, dependentKeys('weight'), () => {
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
    onError: refreshOnUncertainSave(queryClient, ...dependentKeys('weight')),
    mutationFn: (id: string) => softDeleteBodyMeasurement(id),
    onSuccess: (_result, id) => {
      void confirmSave(queryClient, dependentKeys('weight'), () =>
        queryClient.setQueryData<BodyMeasurementsSnapshot>(
          BODY_MEASUREMENTS_KEY,
          (cached) => cached && withoutMeasurement(cached, id),
        ),
      );
    },
  });
}
