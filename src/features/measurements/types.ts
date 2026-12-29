export type CanonicalUnit = 'kg' | 'cm' | 'pct';

export type MetricCategory = 'mass' | 'length' | 'percent' | 'height';

export type MeasurementMetricOption = {
  key: string;
  label: string;
  unit: CanonicalUnit;
  category: MetricCategory;
};

export type BodyMeasurementEntry = {
  id: string;
  metricKey: string;
  displayName: string | null;
  value: number;
  unit: CanonicalUnit;
  recordedAt: string;
  source: string;
  /** What the value was taken from; 'wellness' values belong to a day, not to a moment. */
  sourceRefId?: string;
  sourceRefType?: string | null;
  notes: string | null;
};

export type BodyMeasurementsSnapshot = {
  items: BodyMeasurementEntry[];
  latestByMetric: BodyMeasurementEntry[];
};

export type MeasurementFormValues = {
  metricKey: string;
  customName: string;
  customUnit: CanonicalUnit;
  value: string;
  notes: string;
};

export type CreateBodyMeasurementPayload = {
  entryId?: string;
  recordedAt: string;
  metricKey: string;
  displayName?: string | null;
  value: number;
  unit: CanonicalUnit;
  notes?: string | null;
};
