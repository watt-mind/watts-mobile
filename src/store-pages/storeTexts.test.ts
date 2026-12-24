import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('store page texts', () => {
  it('are complete in every app language and within the limits of both stores', () => {
    const output = execFileSync('node', ['scripts/store-texts.mjs', 'check'], { encoding: 'utf8' });
    expect(output).toContain('complete and within the limits');
  });
});
