import { afterEach, describe, expect, it, vi } from 'vitest';

import { activateLocale } from '@/src/i18n';

import {
  emptyMeasurementForm,
  formatRecordedAt,
  fromDisplayValue,
  measurementFormHasContent,
  measurementRangeError,
  parseBodyMeasurementsResponse,
  toCreatePayload,
  toDisplayValue,
  selectMetric,
  withoutMeasurement,
  formatMeasurement,
  parseMeasurementEntry,
} from '../mapMeasurements';
import { metricsInCategory, slugifyCustomMetric } from '../catalog';
import { CRITICAL_TIME_ZONES, withTimeZone } from '@/src/test/timezone';

describe('mapMeasurements', () => {
  it('requires a numeric value (and custom name when custom)', () => {
    expect(measurementFormHasContent(emptyMeasurementForm())).toBe(false);
    expect(measurementFormHasContent({ ...emptyMeasurementForm(), value: '72.5' })).toBe(true);
    expect(
      measurementFormHasContent({
        ...emptyMeasurementForm('custom'),
        value: '30',
        customName: '',
      }),
    ).toBe(false);
    expect(
      measurementFormHasContent({
        ...emptyMeasurementForm('custom'),
        value: '30',
        customName: 'Flexed bicep',
      }),
    ).toBe(true);
  });

  it('rejects negative or zero values instead of building a payload', () => {
    expect(
      toCreatePayload(
        { ...emptyMeasurementForm('weight'), value: '-165' },
        { weightUnits: 'Pounds', distanceUnits: 'Miles' },
      ),
    ).toBeNull();
    expect(
      toCreatePayload(
        { ...emptyMeasurementForm('waist'), value: '0' },
        { weightUnits: 'Kilograms', distanceUnits: 'Kilometers' },
      ),
    ).toBeNull();
  });

  it('converts lbs display to kg for create payload', () => {
    const payload = toCreatePayload(
      { ...emptyMeasurementForm('weight'), value: '165' },
      { weightUnits: 'Pounds', distanceUnits: 'Miles' },
    );
    expect(payload?.unit).toBe('kg');
    expect(payload?.value).toBeCloseTo(74.84, 1);
    expect(payload?.metricKey).toBe('weight');
  });

  it('converts inches display to cm for length metrics', () => {
    const payload = toCreatePayload(
      { ...emptyMeasurementForm('waist'), value: '32' },
      { weightUnits: 'Pounds', distanceUnits: 'Miles' },
    );
    expect(payload?.unit).toBe('cm');
    expect(payload?.value).toBeCloseTo(81.28, 1);
  });

  it('builds custom metric keys', () => {
    const payload = toCreatePayload(
      {
        ...emptyMeasurementForm('custom'),
        customName: 'Left Bicep!',
        customUnit: 'cm',
        value: '35',
      },
      { weightUnits: 'Kilograms', distanceUnits: 'Kilometers' },
    );
    expect(payload?.metricKey).toBe('custom:left_bicep');
    expect(payload?.displayName).toBe('Left Bicep!');
    expect(payload?.value).toBe(35);
  });

  it('parses list + latest map from API response', () => {
    const snap = parseBodyMeasurementsResponse({
      items: [
        {
          id: '1',
          metricKey: 'waist',
          displayName: null,
          value: 80,
          unit: 'cm',
          recordedAt: '2026-07-20T08:00:00.000Z',
          source: 'manual_measurement',
          notes: null,
        },
      ],
      latestByMetric: {
        waist: {
          id: '1',
          metricKey: 'waist',
          displayName: null,
          value: 80,
          unit: 'cm',
          recordedAt: '2026-07-20T08:00:00.000Z',
          source: 'manual_measurement',
          notes: null,
        },
      },
    });
    expect(snap.items).toHaveLength(1);
    expect(snap.latestByMetric).toHaveLength(1);
    expect(snap.latestByMetric[0]?.metricKey).toBe('waist');
  });

  it('round-trips display conversion for mass', () => {
    const display = toDisplayValue(70, 'weight', 'kg', {
      weightUnits: 'Pounds',
      distanceUnits: 'Miles',
    });
    const back = fromDisplayValue(display, 'weight', 'kg', {
      weightUnits: 'Pounds',
      distanceUnits: 'Miles',
    });
    expect(back).toBeCloseTo(70, 1);
  });
});

/**
 * CW-555: on a comma-decimal device the decimal-pad's only separator key emits
 * `,`. Raw `Number('72,5')` is `NaN`, so `measurementFormHasContent` reported
 * "no content" and the Save button silently greyed out with no error shown.
 */
describe('mapMeasurements comma-decimal input (CW-555)', () => {
  const metricOpts = { weightUnits: 'Kilograms', distanceUnits: 'Kilometers' } as const;

  it('reports content for a comma decimal so Save stays enabled', () => {
    expect(measurementFormHasContent({ ...emptyMeasurementForm('weight'), value: '72,5' })).toBe(
      true,
    );
  });

  it('reports content for grouped input', () => {
    for (const value of ['1 234,5', '1.234,56', '1,234.56', '1,234,567']) {
      expect(measurementFormHasContent({ ...emptyMeasurementForm('waist'), value })).toBe(true);
    }
  });

  it('still reports no content for genuinely invalid input so Save stays disabled', () => {
    for (const value of ['', '   ', 'abc', '1,2,3.4', '1e5', 'NaN', 'Infinity']) {
      expect(measurementFormHasContent({ ...emptyMeasurementForm('waist'), value })).toBe(false);
    }
  });

  it('still requires a custom name alongside a comma decimal', () => {
    expect(
      measurementFormHasContent({
        ...emptyMeasurementForm('custom'),
        value: '35,5',
        customName: '',
      }),
    ).toBe(false);
    expect(
      measurementFormHasContent({
        ...emptyMeasurementForm('custom'),
        value: '35,5',
        customName: 'Left bicep',
      }),
    ).toBe(true);
  });

  it('builds a payload from a comma decimal', () => {
    const payload = toCreatePayload(
      { ...emptyMeasurementForm('weight'), value: '72,5' },
      metricOpts,
    );
    expect(payload?.unit).toBe('kg');
    expect(payload?.value).toBeCloseTo(72.5, 2);
  });

  it('builds the same payload for comma and period decimals', () => {
    // toCreatePayload stamps `recordedAt` from the wall clock, so two calls that
    // straddle a millisecond boundary produce payloads differing only by 1 ms
    // and this equality fails at random (CW-575). Freeze the clock rather than
    // excluding the field — the point of the assertion is that *nothing* but the
    // decimal separator differs.
    vi.useFakeTimers();
    try {
      const comma = toCreatePayload(
        { ...emptyMeasurementForm('waist'), value: '81,3' },
        metricOpts,
      );
      const period = toCreatePayload(
        { ...emptyMeasurementForm('waist'), value: '81.3' },
        metricOpts,
      );
      expect(comma).toEqual(period);
      expect(comma?.value).toBeCloseTo(81.3, 2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('builds a payload from grouped input', () => {
    expect(
      toCreatePayload({ ...emptyMeasurementForm('waist'), value: '1 234,5' }, metricOpts)?.value,
    ).toBeCloseTo(1234.5, 2);
    expect(
      toCreatePayload({ ...emptyMeasurementForm('waist'), value: '1.234,56' }, metricOpts)?.value,
    ).toBeCloseTo(1234.56, 2);
  });

  it('returns null instead of a payload for unparseable input', () => {
    for (const value of ['abc', '', '1,2,3.4', '-72,5']) {
      expect(toCreatePayload({ ...emptyMeasurementForm('waist'), value }, metricOpts)).toBeNull();
    }
  });
});

describe('readings of zero', () => {
  const entry = (id: string, value: number, recordedAt: string) => ({
    id,
    metricKey: 'body_fat_pct',
    value,
    unit: 'pct',
    recordedAt,
    source: 'connected',
  });

  it('drops them and shows the newest real value instead', () => {
    const zero = entry('zero', 0, '2026-05-30T00:00:00Z');
    const older = entry('older', 19, '2026-05-01T00:00:00Z');
    const newer = entry('newer', 18, '2026-05-20T00:00:00Z');
    const parsed = parseBodyMeasurementsResponse({
      items: [zero, older, newer],
      latestByMetric: { body_fat_pct: zero, waist: { ...zero, id: 'w', metricKey: 'waist' } },
    });
    expect(parsed.items.map((item) => item.id)).toEqual(['older', 'newer']);
    expect(parsed.latestByMetric.map((item) => item.id)).toEqual(['newer']);
  });
});

describe('metric categories', () => {
  const keys = (category: 'body' | 'dimensions', selected = 'waist') =>
    metricsInCategory(category, selected).map((m) => m.key);

  it('shows body composition and dimensions apart, with custom in both', () => {
    expect(keys('body', 'weight')).toEqual([
      'weight',
      'body_fat_pct',
      'muscle_mass_kg',
      'bone_mass_kg',
      'custom',
    ]);
    expect(keys('dimensions')).toEqual(expect.arrayContaining(['height', 'waist', 'custom']));
    expect(keys('dimensions')).not.toContain('weight');
  });

  it('keeps the selected metric in the list', () => {
    expect(keys('body', 'waist')).toContain('waist');
  });
});

describe('slugifyCustomMetric', () => {
  it.each([
    ['Left bicep (flexed)', 'left_bicep_flexed'],
    ['Größe', 'größe'],
    ['Бицепс левый', 'бицепс_левый'],
    ['左上腕・力', '左上腕_力'],
    ['VO2 тест', 'vo2_тест'],
    ['!!!', ''],
  ])('%s becomes %s', (name, slug) => {
    expect(slugifyCustomMetric(name)).toBe(slug);
  });
});

describe('formatRecordedAt', () => {
  it('shows the stored day of a wellness value, without a time', () => {
    for (const tz of CRITICAL_TIME_ZONES) {
      withTimeZone(tz, () => {
        const recordedAt = '2026-07-20T00:00:00.000Z';
        expect(formatRecordedAt({ recordedAt, sourceRefType: 'wellness' })).toBe('Jul 20');
        expect(formatRecordedAt({ recordedAt })).toMatch(/:/);
      });
    }
  });
});

describe('selectMetric', () => {
  const draft = { ...emptyMeasurementForm('waist'), value: '81', notes: 'After breakfast' };

  it('keeps the draft when its own metric is tapped again', () => {
    expect(selectMetric(draft, 'waist')).toEqual(draft);
  });

  it('starts a new draft with the same notes for another metric', () => {
    expect(selectMetric(draft, 'weight')).toMatchObject({
      metricKey: 'weight',
      value: '',
      notes: 'After breakfast',
    });
  });
});

describe('withoutMeasurement', () => {
  it('makes the entry before a deleted one the latest', () => {
    const entry = (id: string, recordedAt: string) => ({
      id,
      metricKey: 'waist',
      displayName: null,
      value: 80,
      unit: 'cm',
      recordedAt,
      source: 'manual_measurement',
      notes: null,
    });
    const items = [
      entry('new', '2026-07-20T08:00:00.000Z'),
      entry('old', '2026-07-10T08:00:00.000Z'),
    ];
    const snapshot = parseBodyMeasurementsResponse({
      items,
      latestByMetric: { waist: items[0] },
    });
    const once = withoutMeasurement(snapshot, 'new');
    expect(once.latestByMetric.map((e) => e.id)).toEqual(['old']);
    expect(withoutMeasurement(once, 'old')).toEqual({ items: [], latestByMetric: [] });
  });
});

describe('formatMeasurement', () => {
  afterEach(() => activateLocale('en', 'en-US'));

  it('writes the value in the current language', () => {
    activateLocale('de', 'de-DE');
    expect(
      formatMeasurement(
        { value: 80.5, metricKey: 'waist', unit: 'cm' },
        { weightUnits: 'Kilograms', distanceUnits: 'Kilometers' },
      ).value,
    ).toBe('80,5');
  });
});

describe('measurementRangeError', () => {
  const metric = { weightUnits: 'Kilograms', distanceUnits: 'Kilometers' } as const;
  const imperial = { weightUnits: 'Pounds', distanceUnits: 'Miles' } as const;
  const weight = (value: string) => ({ ...emptyMeasurementForm(), metricKey: 'weight', value });

  it('names the limits in the unit of the athlete', () => {
    expect(measurementRangeError(weight('720'), metric)).toContain('from 20 to 350 kg');
    expect(measurementRangeError(weight('400'), imperial)).toBeNull();
    expect(measurementRangeError(weight('900'), imperial)).toMatch(/to 771\.6 lbs?/);
  });

  it('leaves own measurements alone', () => {
    const own = { ...emptyMeasurementForm(), metricKey: 'custom', value: '99999' };
    expect(measurementRangeError(own, metric)).toBeNull();
  });
});

it('preserves custom zero and follows existing names when slugs collide', () => {
  const form = { ...emptyMeasurementForm('custom'), customName: 'Arm-L', value: '0' };
  const opts = { weightUnits: 'Pounds', distanceUnits: 'Miles' } as const;
  const latest = [{ metricKey: 'custom:arm_l', displayName: 'Arm L' }];
  const entry = toCreatePayload(form, opts, latest);
  expect(entry?.metricKey).toBe('custom:arm_l_2');
  expect(parseMeasurementEntry({ ...entry, id: '1' })?.value).toBe(0);
  expect(toCreatePayload({ ...form, customName: 'ARM L' }, opts, latest)?.metricKey).toBe(
    'custom:arm_l',
  );
});
