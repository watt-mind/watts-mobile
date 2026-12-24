#!/usr/bin/env node
/**
 * Fails when a change leaves the app with more high or critical advisories than before,
 * or with more critical ones.
 * Usage: node scripts/check-new-vulnerabilities.mjs <base> <head>
 *
 * Both sides are checked against today's advisories, so a newly published one never fails
 * a change that did not cause it. The total decides, so that an update may bring in an
 * advisory when it removes more.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const FILES = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml'];

/** The high and critical advisories of one commit, as "<severity> <package> <link>". */
function advisories(commit) {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  try {
    for (const file of FILES) {
      writeFileSync(
        join(dir, file),
        execFileSync('git', ['show', `${commit}:${file}`], { maxBuffer: 64 * 1024 * 1024 }),
      );
    }
    // pnpm exits with 1 when it finds anything, so the output decides.
    const { stdout, stderr } = spawnSync('pnpm', ['audit', '--json'], {
      cwd: dir,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    let report;
    try {
      report = JSON.parse(stdout);
    } catch {
      report = null;
    }
    if (!report?.advisories || !report.metadata) {
      throw new Error(`pnpm audit gave no result for ${commit}:\n${stdout}\n${stderr}`);
    }
    return new Set(
      Object.values(report.advisories)
        .filter(({ severity }) => severity === 'high' || severity === 'critical')
        .map(
          ({ severity, module_name, github_advisory_id }) =>
            `${severity} ${module_name} https://github.com/advisories/${github_advisory_id}`,
        ),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const [base, head] = process.argv.slice(2);
if (!base || !head) {
  console.error('Usage: check-new-vulnerabilities.mjs <base> <head>');
  process.exit(2);
}

const diff = spawnSync('git', ['diff', '--quiet', base, head, '--', ...FILES], {
  stdio: 'inherit',
});
if (diff.status === 0) {
  console.log('No dependency changes.');
  process.exit(0);
}
if (diff.status !== 1) process.exit(2);

const before = advisories(base);
const after = advisories(head);
console.log(`High or critical advisories: ${before.size} before, ${after.size} now.`);
const added = [...after].filter((advisory) => !before.has(advisory));
if (added.length > 0) console.log(`New ones:\n${added.join('\n')}`);

const critical = (list) => [...list].filter((advisory) => advisory.startsWith('critical ')).length;
if (after.size > before.size || critical(after) > critical(before)) {
  console.log('::error::This change adds more high or critical vulnerabilities than it removes.');
  process.exit(1);
}
