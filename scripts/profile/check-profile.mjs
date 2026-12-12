#!/usr/bin/env node
// Checks a Full Circle project profile.
//
// Usage: node check-profile.mjs [profile] [--package <package.json> | --no-package] [--json]
//   profile      defaults to .claude/kit/profile.yaml
//   --package    the project's package.json; defaults to ./package.json when it exists
//   --no-package skip the comparison with package.json
//   --json       print problems as JSON
//
// Exit codes: 0 no errors (warnings allowed), 1 errors found, 2 the file could not be read or parsed.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, YamlError } from './yaml-lite.mjs';
import { validate } from './validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const schema = JSON.parse(readFileSync(join(here, '..', '..', 'schema', 'profile.schema.json'), 'utf8'));

let json = false;
let noPackage = false;
let pkgPath;
let profilePath;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--json') json = true;
  else if (a === '--no-package') noPackage = true;
  else if (a === '--package') pkgPath = args[++i];
  else if (a.startsWith('--')) { console.error(`Unknown option ${a}`); process.exit(2); }
  else profilePath = a;
}
profilePath ??= join('.claude', 'kit', 'profile.yaml');
if (!pkgPath && !noPackage && existsSync('package.json')) pkgPath = 'package.json';

function fail(message) {
  if (json) console.log(JSON.stringify({ ok: false, fatal: message }));
  else console.error(message);
  process.exit(2);
}

let parsed;
try {
  parsed = parse(readFileSync(profilePath, 'utf8'));
} catch (e) {
  if (e.code === 'ENOENT') fail(`No profile at ${profilePath}. Run /fc:new or create one from examples/profile.yaml.`);
  if (e instanceof YamlError) fail(`${profilePath}: ${e.message}`);
  throw e;
}

let pkg;
if (pkgPath && !noPackage) {
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  } catch (e) {
    fail(`Could not read ${pkgPath}: ${e.message}`);
  }
}

const problems = validate(parsed.value ?? {}, schema, pkg);

// Point each problem at the closest line the path (or one of its parents) was written on.
const parent = (path) => {
  const up = path.replace(/(\.[^.[\]]+|\[\d+\])$/, '');
  return up === path ? '' : up;
};
const lineFor = (path) => {
  for (let p = path; p; p = parent(p)) {
    if (parsed.lines[p]) return parsed.lines[p];
  }
  return undefined;
};
for (const p of problems) p.line = lineFor(p.path);

const errors = problems.filter((p) => p.level === 'error');
const warnings = problems.filter((p) => p.level === 'warning');

if (json) {
  console.log(JSON.stringify({ ok: errors.length === 0, profile: profilePath, package: pkg ? pkgPath : null, problems }, null, 2));
} else {
  for (const p of problems) {
    const where = p.line ? `${profilePath}:${p.line}` : profilePath;
    console.log(`${p.level === 'error' ? 'error  ' : 'warning'} ${where}  ${p.path} ${p.message}`);
  }
  const checked = pkg ? ` (compared with ${pkgPath})` : '';
  console.log(`${errors.length} error(s), ${warnings.length} warning(s) in ${profilePath}${checked}`);
}
process.exit(errors.length ? 1 : 0);
