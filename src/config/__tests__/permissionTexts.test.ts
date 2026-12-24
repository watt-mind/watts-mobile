import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

/**
 * Several plugins write the same iOS permission text, and the last one wins. This checks what
 * ends up in the app: iOS closes an app that uses the camera or microphone without a text.
 */
describe('iOS permission texts', () => {
  const output = execFileSync('npx', ['expo', 'config', '--type', 'introspect', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const config = JSON.parse(output) as {
    _internal: { modResults: { ios: { infoPlist: Record<string, unknown> } } };
  };
  const { infoPlist } = config._internal.modResults.ios;

  it('names everything the app uses', () => {
    expect(infoPlist.NSMicrophoneUsageDescription).toContain('dictate');
    expect(infoPlist.NSCameraUsageDescription).toContain('meals');
    expect(infoPlist.NSCameraUsageDescription).toContain('barcodes');
    expect(infoPlist.NSPhotoLibraryUsageDescription).toContain('photo');
  });

  it('does not mention Face ID, which the app never uses', () => {
    expect(infoPlist).not.toHaveProperty('NSFaceIDUsageDescription');
  });
}, 60_000);
