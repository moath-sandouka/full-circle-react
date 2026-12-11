#!/usr/bin/env node
// Rule 1 guard: fails when any file, file path or commit message contains a blocked term.
// Blocked terms are stored only as salted SHA-256 hashes in scripts/blocked-terms.json,
// so this repository never contains them in plain text.
//
// Usage:
//   node scripts/term-check.mjs --staged          staged files (pre-commit hook)
//   node scripts/term-check.mjs --all             every tracked and untracked, non-ignored file
//   node scripts/term-check.mjs --message <file>  a commit message file (commit-msg hook)
//   node scripts/term-check.mjs --hash <term>     print the hash to add for a new term

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const { salt, hashes } = JSON.parse(readFileSync(join(here, 'blocked-terms.json'), 'utf8'));
const blocked = new Set(hashes);
const hash = (term) => createHash('sha256').update(salt + term.toLowerCase()).digest('hex');

const git = (...args) => execFileSync('git', args, { encoding: 'buffer', maxBuffer: 1 << 28 });
const nulList = (buf) => buf.toString('utf8').split('\0').filter(Boolean);

// A term matches as a whole token, or as two adjacent tokens joined ("Some Name" -> "somename").
function findHit(text) {
  const tokens = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    if (blocked.has(hash(tokens[i]))) return true;
    if (i + 1 < tokens.length && blocked.has(hash(tokens[i] + tokens[i + 1]))) return true;
  }
  return false;
}

function scan(label, content) {
  const found = [];
  if (findHit(label)) found.push(`${label}: blocked term in the file path`);
  if (content.includes('\0')) return found; // binary file: path only
  content.split(/\r?\n/).forEach((line, i) => {
    if (findHit(line)) found.push(`${label}:${i + 1}: blocked term`);
  });
  return found;
}

const [mode, arg] = process.argv.slice(2);
let problems = [];

if (mode === '--hash' && arg) {
  console.log(hash(arg));
  process.exit(0);
} else if (mode === '--staged') {
  for (const file of nulList(git('diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'))) {
    problems.push(...scan(file, git('show', `:${file}`).toString('utf8')));
  }
} else if (mode === '--all') {
  for (const file of nulList(git('ls-files', '-co', '--exclude-standard', '-z'))) {
    let content = '';
    try { content = readFileSync(file, 'utf8'); } catch { /* deleted or unreadable: path only */ }
    problems.push(...scan(file, content));
  }
} else if (mode === '--message' && arg) {
  problems = scan('commit message', readFileSync(arg, 'utf8'));
} else {
  console.error('Usage: term-check.mjs --staged | --all | --message <file> | --hash <term>');
  process.exit(2);
}

if (problems.length) {
  console.error('Rule 1: blocked terms found. This kit is original and standalone; remove them.');
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log('Rule 1: no blocked terms.');
