#!/usr/bin/env node

import { cp, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildReport } from '../skill/find-first-customers/scripts/build-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceSkill = path.join(root, 'skill', 'find-first-customers');

function parseFlags(args) {
  const flags = {};
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (!token.startsWith('--')) throw new Error(`Unexpected argument: ${token}`);
    const key = token.slice(2).replaceAll('-', '_');
    const value = args[index + 1];
    if (!value || value.startsWith('--')) throw new Error(`${token} requires a value`);
    flags[key] = value;
    index += 1;
  }
  return flags;
}

async function install(flags) {
  const target = path.resolve(flags.target ?? path.join(os.homedir(), '.codex', 'skills', 'find-first-customers'));
  await mkdir(path.dirname(target), { recursive: true });
  let existing = false;
  try {
    await stat(target);
    existing = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (existing) {
    const [current, marker] = await Promise.all([
      readFile(path.join(target, 'SKILL.md'), 'utf8'),
      readFile(path.join(target, 'assets', 'customer-signal-scout.json'), 'utf8'),
    ]).catch(() => {
      throw new Error(`Refusing to overwrite an unrecognized directory: ${target}`);
    });
    if (!/^name:\s*find-first-customers\s*$/m.test(current)) {
      throw new Error(`Refusing to overwrite an unrelated directory: ${target}`);
    }
    const owner = JSON.parse(marker);
    if (owner.package !== 'customer-signal-scout' || owner.skill !== 'find-first-customers') {
      throw new Error(`Refusing to overwrite a skill not owned by this package: ${target}`);
    }
  }

  const stagingRoot = await mkdtemp(path.join(path.dirname(target), '.find-first-customers-'));
  const staged = path.join(stagingRoot, 'skill');
  const backup = `${target}.backup-${process.pid}-${Date.now()}`;
  let backupMoved = false;
  let installed = false;
  try {
    await cp(sourceSkill, staged, { recursive: true, errorOnExist: true });
    if (existing) {
      await rename(target, backup);
      backupMoved = true;
    }
    await rename(staged, target);
    installed = true;
    if (backupMoved) {
      await rm(backup, { recursive: true, force: true }).catch(() => {});
      backupMoved = false;
    }
  } finally {
    if (!installed && backupMoved) {
      await rm(target, { recursive: true, force: true });
      await rename(backup, target);
      backupMoved = false;
    }
    await rm(stagingRoot, { recursive: true, force: true });
  }
  process.stdout.write(`${existing ? 'Updated' : 'Installed'} find-first-customers at ${target}\n`);
}

function help() {
  return `Customer Signal Scout\n\nCommands:\n  install [--target PATH]\n  report --input FILE --out DIR [--min-score N]\n  validate --input FILE [--min-score N]\n\nExamples:\n  customer-signal-scout install\n  customer-signal-scout report --input prospects.json --out report\n`;
}

async function main() {
  const [command = 'help', ...args] = process.argv.slice(2);
  if (command === 'help' || command === '--help' || command === '-h') {
    process.stdout.write(help());
    return;
  }
  const flags = parseFlags(args);
  if (command === 'install') return install(flags);
  if (command === 'report' || command === 'validate') {
    const result = await buildReport({
      inputPath: flags.input,
      outDir: flags.out,
      minScore: flags.min_score == null ? 0 : Number(flags.min_score),
      validateOnly: command === 'validate',
    });
    if (command === 'validate') process.stdout.write(`Valid: ${result.summary.deduplicated_count} prospects, average score ${result.summary.average_score}\n`);
    else process.stdout.write(`Report ready: ${result.output}\nProspects: ${result.summary.deduplicated_count} · Average score: ${result.summary.average_score}\n`);
    return;
  }
  throw new Error(`Unknown command: ${command}`);
}

main().catch((error) => {
  process.stderr.write(`Error: ${error.message}\n`);
  process.exitCode = 1;
});
