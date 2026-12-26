import { describe, expect, it } from 'vitest';

import {
  buildSportSettingsUpsertPayload,
  convertPaceText,
  editedThresholds,
  findSportProfile,
  formFromSportProfile,
  isSwimSportProfile,
  paceUnitForSport,
  parseSportProfilesFromProfileResponse,
  sportThresholdErrors,
  thresholdPaceFieldLabel,
  thresholdPaceHelperText,
  thresholdSummary,
} from '../mapSports';
import type { SportProfile } from '../types';

const sample: SportProfile = {
  id: 'sp-1',
  name: 'Cycling',
  isDefault: true,
  types: ['Ride', 'VirtualRide'],
  ftp: 250,
  lthr: 165,
  maxHr: 185,
  thresholdPace: null,
  raw: {
    id: 'sp-1',
    name: 'Cycling',
    isDefault: true,
    types: ['Ride', 'VirtualRide'],
    ftp: 250,
    lthr: 165,
    maxHr: 185,
    indoorFtp: 240,
    powerZones: [{ zone: 1 }],
  },
};

describe('parseSportProfilesFromProfileResponse', () => {
  it('parses nested profile.sportSettings', () => {
    const profiles = parseSportProfilesFromProfileResponse({
      connected: true,
      profile: {
        sportSettings: [
          sample.raw,
          {
            id: 'sp-2',
            name: 'Run',
            isDefault: false,
            types: ['Run'],
            ftp: null,
            lthr: 170,
            maxHr: 190,
            thresholdPace: 4.5,
          },
        ],
      },
    });
    expect(profiles).toHaveLength(2);
    expect(profiles[0]?.isDefault).toBe(true);
    expect(profiles[1]?.thresholdPace).toBe(4.5);
  });

  it('drops junk rows', () => {
    const profiles = parseSportProfilesFromProfileResponse({
      profile: { sportSettings: [{ nope: true }, sample.raw] },
    });
    expect(profiles).toHaveLength(1);
  });
});

describe('buildSportSettingsUpsertPayload', () => {
  it('round-trips raw advanced fields while overriding lite thresholds', () => {
    const payload = buildSportSettingsUpsertPayload(sample, {
      ftp: 260,
      lthr: 166,
      maxHr: 186,
    });
    expect(payload).toHaveLength(1);
    expect(payload[0]?.ftp).toBe(260);
    expect(payload[0]?.indoorFtp).toBe(240);
    expect(payload[0]?.powerZones).toEqual([{ zone: 1 }]);
  });

  it('leaves out empty fields the server refuses, but still clears a threshold', () => {
    const payload = buildSportSettingsUpsertPayload(
      { ...sample, raw: { ...sample.raw, externalId: null } },
      { ftp: null, lthr: 166, maxHr: 186 },
    );
    expect(payload[0]).not.toHaveProperty('externalId');
    expect(payload[0]?.ftp).toBeNull();
  });
});

describe('editedThresholds', () => {
  const form = formFromSportProfile({ ...sample, thresholdPace: 1000 / 300.4 });

  it('has only what the athlete changed', () => {
    const profile = { ...sample, thresholdPace: 1000 / 300.4 };
    expect(editedThresholds(profile, form)).toEqual({});
    expect(editedThresholds(profile, { ...form, ftp: '255' })).toEqual({ ftp: 255 });
    expect(editedThresholds(profile, { ...form, thresholdPace: '' })).toEqual({
      thresholdPace: null,
    });
  });

  it('converts an mm:ss threshold pace to m/s', () => {
    // 5:15 min/km == 1000m / 315s
    expect(editedThresholds(sample, { ...form, thresholdPace: '5:15' }).thresholdPace).toBeCloseTo(
      1000 / 315,
      5,
    );
  });
});

describe('sportThresholdErrors', () => {
  const form = formFromSportProfile(sample);
  const run = { ...sample, isDefault: false, types: ['Run'] };

  it('says what a threshold can be', () => {
    expect(sportThresholdErrors(sample, form)).toEqual({});
    expect(sportThresholdErrors(sample, { ...form, ftp: '' })).toEqual({});
    expect(sportThresholdErrors(sample, { ...form, ftp: '9999', maxHr: 'x' })).toEqual({
      ftp: 'FTP: enter a value from 20 to 700 W.',
      maxHr: 'Max HR: enter a value from 60 to 250 bpm.',
    });
  });

  it('refuses a threshold heart rate above the maximum, at the changed field', () => {
    const message = "LTHR can't be higher than max HR.";
    expect(sportThresholdErrors(sample, { ...form, lthr: '190' })).toEqual({ lthr: message });
    expect(sportThresholdErrors(sample, { ...form, maxHr: '160' })).toEqual({ maxHr: message });
  });

  it('does not stop at an odd value that was stored before', () => {
    const odd = { ...sample, ftp: 5000, lthr: 200 };
    const values = formFromSportProfile(odd);
    expect(sportThresholdErrors(odd, { ...values, thresholdPace: '5:00' })).toEqual({});
  });

  it('refuses paces that are impossible in the sport', () => {
    expect(sportThresholdErrors(run, { ...form, thresholdPace: '530' })).toEqual({});
    for (const thresholdPace of ['0:30', '2:10', '99:00', '5,25', 'nope']) {
      expect(sportThresholdErrors(run, { ...form, thresholdPace }).thresholdPace).toMatch(
        /2:23 to 55:33/,
      );
    }
    const rowing = { ...run, types: ['Rowing'] };
    expect(sportThresholdErrors(rowing, { ...form, thresholdPace: '2:10' })).toEqual({});
  });

  it('takes the fastest sport of a profile, also when its pace is per 100 m', () => {
    // 4:10 per km.
    const values = { ...form, thresholdPace: '0:25' };
    const both = { ...run, types: ['Run', 'Swim'] };
    expect(sportThresholdErrors(both, values, 'per-100m')).toEqual({});
    expect(editedThresholds(both, values, 'per-100m').thresholdPace).toBeCloseTo(4, 6);
    const swims = [{ types: ['Swim', 'OpenWaterSwim'] }, { types: [], name: 'Swim' }];
    for (const swim of swims) {
      expect(sportThresholdErrors({ ...run, ...swim }, values, 'per-100m')).toHaveProperty(
        'thresholdPace',
      );
    }
  });
});

describe('formFromSportProfile threshold pace display', () => {
  it('renders the stored m/s value as an mm:ss label', () => {
    const runProfile: SportProfile = {
      ...sample,
      thresholdPace: 1000 / 300, // 5:00 min/km
    };
    expect(formFromSportProfile(runProfile).thresholdPace).toBe('5:00');
  });

  it('round-trips display -> parse back to the original m/s value', () => {
    const mps = 1000 / 315; // 5:15 min/km
    const label = formFromSportProfile({ ...sample, thresholdPace: mps }).thresholdPace;
    const patch = editedThresholds(sample, {
      ...formFromSportProfile(sample),
      thresholdPace: label,
    });
    expect(patch?.thresholdPace).toBeCloseTo(mps, 5);
  });
});

describe('pace unit resolution (CW-483)', () => {
  const swim: SportProfile = { ...sample, name: 'Swimming', types: ['Swim', 'OpenWaterSwim'] };
  const run: SportProfile = { ...sample, name: 'Running', types: ['Run', 'VirtualRun'] };

  it('detects swim profiles by type or name', () => {
    expect(isSwimSportProfile(swim)).toBe(true);
    expect(isSwimSportProfile({ ...sample, name: 'Pool swim', types: [] })).toBe(true);
    expect(isSwimSportProfile(run)).toBe(false);
    expect(isSwimSportProfile(sample)).toBe(false);
  });

  it('always uses per-100m for swim, whatever the distance preference', () => {
    expect(paceUnitForSport(swim, 'Kilometers')).toBe('per-100m');
    expect(paceUnitForSport(swim, 'Miles')).toBe('per-100m');
  });

  it('follows the athlete distanceUnits preference for non-swim sports', () => {
    expect(paceUnitForSport(run, 'Kilometers')).toBe('per-km');
    expect(paceUnitForSport(run, 'Miles')).toBe('per-mile');
  });

  it('defaults to per-km when the athlete profile has not loaded', () => {
    expect(paceUnitForSport(run, null)).toBe('per-km');
    expect(paceUnitForSport(run, undefined)).toBe('per-km');
    expect(paceUnitForSport(run)).toBe('per-km');
  });

  it('labels the field with the single resolved unit', () => {
    expect(thresholdPaceFieldLabel('per-mile')).toBe('Threshold pace (min/mi)');
    expect(thresholdPaceFieldLabel('per-100m')).toBe('Threshold pace (min/100m)');
    expect(thresholdPaceHelperText('per-100m')).toBe('Format mm:ss per 100 m (e.g. 1:45).');
    expect(thresholdPaceHelperText('per-km')).toBe('Format mm:ss per km (e.g. 5:15).');
    // Never describes three units at once any more.
    expect(thresholdPaceHelperText('per-mile')).not.toContain('100m');
  });
});

describe('threshold pace form uses the resolved unit end to end', () => {
  const swim: SportProfile = { ...sample, name: 'Swimming', types: ['Swim'] };

  it('renders a correct 1.25 m/s swim threshold as 1:20, not 13:20', () => {
    expect(formFromSportProfile({ ...swim, thresholdPace: 1.25 }, 'per-100m').thresholdPace).toBe(
      '1:20',
    );
  });

  it('stores 8:00 typed by a miles runner as 3.353 m/s', () => {
    const patch = editedThresholds(
      sample,
      { ...formFromSportProfile(sample), thresholdPace: '8:00' },
      'per-mile',
    );
    expect(patch?.thresholdPace).toBeCloseTo(3.3528, 4);
  });

  it('stores 1:45 typed by a swimmer as 0.952 m/s', () => {
    const patch = editedThresholds(
      sample,
      { ...formFromSportProfile(sample), thresholdPace: '1:45' },
      'per-100m',
    );
    expect(patch?.thresholdPace).toBeCloseTo(0.9524, 4);
  });

  it('round-trips display -> parse in every unit', () => {
    for (const [unit, meters] of [
      ['per-km', 1000],
      ['per-mile', 1609.344],
      ['per-100m', 100],
    ] as const) {
      const mps = meters / (5.25 * 60);
      const label = formFromSportProfile({ ...sample, thresholdPace: mps }, unit).thresholdPace;
      const patch = editedThresholds(
        sample,
        { ...formFromSportProfile(sample), thresholdPace: label },
        unit,
      );
      expect(patch?.thresholdPace).toBeCloseTo(mps, 5);
    }
  });
});

describe('convertPaceText', () => {
  it('keeps the speed when the unit changes', () => {
    expect(convertPaceText('4:00', 'per-km', 'per-mile')).toBe('6:26');
  });

  it('leaves unfinished text alone', () => {
    expect(convertPaceText('4:', 'per-km', 'per-mile')).toBe('4:');
    expect(convertPaceText('', 'per-km', 'per-mile')).toBe('');
  });
});

describe('thresholdSummary', () => {
  it('shows a threshold pace, also when it is the only threshold', () => {
    const run = { ...sample, types: ['Run'], ftp: null, lthr: null, maxHr: null };
    expect(thresholdSummary({ ...run, thresholdPace: 1000 / 270 }, 'Kilometers')).toMatch(/4:30/);
    expect(thresholdSummary(run, 'Kilometers')).toBe('No thresholds set');
  });
});

describe('findSportProfile', () => {
  const run = { ...sample, id: 'run', isDefault: false, types: ['Run'] };
  const trail = { ...sample, id: 'trail', isDefault: false, types: ['TrailRun'] };

  it('prefers the exact type, then the sport, then the default', () => {
    expect(findSportProfile([sample, run, trail], 'TrailRun')?.id).toBe('trail');
    expect(findSportProfile([sample, run], 'TrailRun')?.id).toBe('run');
    expect(findSportProfile([sample, run], 'Swim')?.id).toBe('sp-1');
    expect(findSportProfile([], 'Run')).toBeNull();
  });
});
