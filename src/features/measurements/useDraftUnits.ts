import { useState } from 'react';

import type { DistanceUnits, WeightUnits } from '@/src/features/profile/types';

type MeasurementUnits = { weightUnits: WeightUnits; distanceUnits: DistanceUnits };

/**
 * Units for a value being typed. They follow the profile only while the field is empty:
 * a profile that loads or changes later must not give a typed number another meaning.
 */
export function useDraftUnits(value: string, profileUnits: MeasurementUnits): MeasurementUnits {
  const [units, setUnits] = useState(profileUnits);
  const isStale =
    units.weightUnits !== profileUnits.weightUnits ||
    units.distanceUnits !== profileUnits.distanceUnits;
  if (!isStale || value.trim()) return units;
  setUnits(profileUnits);
  return profileUnits;
}
