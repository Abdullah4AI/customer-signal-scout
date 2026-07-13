import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildReport } from '../skill/find-first-customers/scripts/build-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = path.join(root, 'fixtures', 'demo-prospects.json');

async function tempDir(prefix) {
  return mkdtemp(path.join(os.tmpdir(), prefix));
}

test('builds a complete, sorted, deduplicated report bundle', async () => {
  const out = await tempDir('signal-scout-report-');
  const result = await buildReport({ inputPath: fixture, outDir: out, now: new Date('2026-07-13T12:00:00Z') });

  assert.equal(result.summary.input_count, 6);
  assert.equal(result.summary.deduplicated_count, 5);
  assert.equal(result.summary.duplicates_removed, 1);
  assert.equal(result.summary.stale_count, 1);
  assert.equal(result.prospects[0].organization, 'Northstar Cloud');
  assert.equal(result.prospects[0].evidence.length, 1);
  assert.ok(result.prospects.every((prospect, index, all) => index === 0 || all[index - 1].overall_score >= prospect.overall_score));

  for (const filename of ['report.html', 'prospects.json', 'prospects.csv', 'outreach.md', 'summary.json']) {
    const content = await readFile(path.join(out, filename), 'utf8');
    assert.ok(content.length > 40, `${filename} should be populated`);
  }

  const html = await readFile(path.join(out, 'report.html'), 'utf8');
  assert.match(html, /Customer Signal Scout/);
  assert.match(html, /stale signal/);
});

test('keeps the highest-scoring duplicate as primary while preserving independent evidence', async () => {
  const input = JSON.parse(await readFile(fixture, 'utf8'));
  input.prospects = [input.prospects[1], input.prospects[0]];
  const dir = await tempDir('signal-scout-dedupe-');
  const inputPath = path.join(dir, 'input.json');
  await writeFile(inputPath, JSON.stringify(input));
  const result = await buildReport({ inputPath, validateOnly: true, now: new Date('2026-07-13T12:00:00Z') });
  assert.equal(result.prospects.length, 1);
  assert.match(result.prospects[0].source.url, /northstar-evaluation/);
  assert.equal(result.prospects[0].evidence.length, 1);
  assert.match(result.prospects[0].evidence[0].url, /northstar-timeline-gap/);
});

test('rejects direct email data', async () => {
  const input = JSON.parse(await readFile(fixture, 'utf8'));
  input.prospects[0].email = 'guessed@example.com';
  const dir = await tempDir('signal-scout-invalid-');
  const inputPath = path.join(dir, 'invalid.json');
  await writeFile(inputPath, JSON.stringify(input));
  await assert.rejects(() => buildReport({ inputPath, validateOnly: true }), /email\/phone fields are not allowed/);
});

test('rejects extra score fields before they reach HTML attributes', async () => {
  const input = JSON.parse(await readFile(fixture, 'utf8'));
  input.prospects[0].scores.extra = '0%" onmouseover="alert(1)';
  const dir = await tempDir('signal-scout-score-injection-');
  const inputPath = path.join(dir, 'invalid.json');
  await writeFile(inputPath, JSON.stringify(input));
  await assert.rejects(() => buildReport({ inputPath, validateOnly: true }), /scores contains unsupported fields: extra/);
});

test('rejects malformed corroborating evidence', async () => {
  const input = JSON.parse(await readFile(fixture, 'utf8'));
  input.prospects[0].evidence = [{ platform: 'Forum', date: 'not-a-date', excerpt: 'Missing URL' }];
  const dir = await tempDir('signal-scout-evidence-');
  const inputPath = path.join(dir, 'invalid.json');
  await writeFile(inputPath, JSON.stringify(input));
  await assert.rejects(() => buildReport({ inputPath, validateOnly: true }), /evidence\[0\]\.url must be an HTTP\(S\) URL/);
});

test('rejects invalid maximum prospect counts', async () => {
  const input = JSON.parse(await readFile(fixture, 'utf8'));
  input.config.max_prospects = 0;
  const dir = await tempDir('signal-scout-max-');
  const inputPath = path.join(dir, 'invalid.json');
  await writeFile(inputPath, JSON.stringify(input));
  await assert.rejects(() => buildReport({ inputPath, validateOnly: true }), /max_prospects must be a positive integer/);
});

test('escapes HTML and neutralizes CSV formulas after control whitespace', async () => {
  const input = JSON.parse(await readFile(fixture, 'utf8'));
  input.prospects = [input.prospects[0]];
  input.prospects[0].name = '\t=HYPERLINK("bad")<script>alert(1)</script>';
  const dir = await tempDir('signal-scout-escape-');
  const inputPath = path.join(dir, 'input.json');
  const out = path.join(dir, 'out');
  await writeFile(inputPath, JSON.stringify(input));
  await buildReport({ inputPath, outDir: out, now: new Date('2026-07-13T12:00:00Z') });
  const html = await readFile(path.join(out, 'report.html'), 'utf8');
  const csv = await readFile(path.join(out, 'prospects.csv'), 'utf8');
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(csv, /"'\t=HYPERLINK/);
});

test('CLI installs and safely updates the skill at an explicit target', async () => {
  const dir = await tempDir('signal-scout-install-');
  const target = path.join(dir, 'find-first-customers');
  const args = [path.join(root, 'src', 'cli.mjs'), 'install', '--target', target];
  const run = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const skill = await readFile(path.join(target, 'SKILL.md'), 'utf8');
  assert.match(skill, /^name: find-first-customers$/m);
  assert.match(run.stdout, /Installed find-first-customers/);

  const standalone = spawnSync(process.execPath, [path.join(target, 'scripts', 'build-report.mjs'), '--input', fixture, '--validate-only'], { encoding: 'utf8' });
  assert.equal(standalone.status, 0, standalone.stderr);
  assert.match(standalone.stdout, /Valid: 5 prospects/);

  const update = spawnSync(process.execPath, args, { encoding: 'utf8' });
  assert.equal(update.status, 0, update.stderr);
  assert.match(update.stdout, /Updated find-first-customers/);
});

test('CLI refuses to replace an unrecognized target directory', async () => {
  const dir = await tempDir('signal-scout-unrelated-');
  const target = path.join(dir, 'find-first-customers');
  await mkdir(target, { recursive: true });
  await writeFile(path.join(target, 'SKILL.md'), '---\nname: find-first-customers\n---\nCustom skill\n');
  const run = spawnSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'install', '--target', target], { encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Refusing to overwrite an unrecognized directory/);
  assert.match(await readFile(path.join(target, 'SKILL.md'), 'utf8'), /Custom skill/);
});
