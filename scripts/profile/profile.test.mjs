import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parse, YamlError } from './yaml-lite.mjs';
import { validate, checkRules, checkPackageJson } from './validate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const schema = JSON.parse(readFileSync(join(root, 'schema', 'profile.schema.json'), 'utf8'));
const exampleText = readFileSync(join(root, 'examples', 'profile.yaml'), 'utf8');
const example = () => structuredClone(parse(exampleText).value);
const paths = (problems, level) => problems.filter((p) => !level || p.level === level).map((p) => p.path);

describe('yaml-lite', () => {
  test('reads block maps, flow maps, flow lists and scalars', () => {
    const { value, lines } = parse([
      'a: 1',
      'b:',
      '  c: true',
      '  d: { e: [x, "y, z"], f: null }',
      '  g: 1.5',
      'h:',
      '  - one',
      '  - { k: v }',
      "i: 'it''s'",
      'j: "#not a comment" # a comment',
      'k: ~',
    ].join('\n'));
    assert.deepEqual(value, {
      a: 1,
      b: { c: true, d: { e: ['x', 'y, z'], f: null }, g: 1.5 },
      h: ['one', { k: 'v' }],
      i: "it's",
      j: '#not a comment',
      k: null,
    });
    assert.equal(lines['b.d.e'], 4);
    assert.equal(lines['h[1]'], 8);
  });

  test('accepts list items at the same indent as their key', () => {
    assert.deepEqual(parse('a:\n- x\n- y\nb: 2').value, { a: ['x', 'y'], b: 2 });
  });

  test('reads quoted keys', () => {
    assert.deepEqual(parse('aliases: { "@/": src/ }').value, { aliases: { '@/': 'src/' } });
  });

  for (const [name, text, line] of [
    ['tabs', 'a:\n\tb: 1', 2],
    ['duplicate keys', 'a: 1\na: 2', 2],
    ['duplicate flow keys', 'a: { b: 1, b: 2 }', 1],
    ['anchors', 'a: &x 1', 1],
    ['maps inside list items', 'a:\n  - b: 1', 2],
    ['unterminated strings', 'a: "x', 1],
    ['bad indentation', 'a: 1\n  b: 2', 2],
    ['multiple documents', 'a: 1\n---\nb: 2', 2],
  ]) {
    test(`rejects ${name} with a line number`, () => {
      assert.throws(() => parse(text), (e) => e instanceof YamlError && e.line === line);
    });
  }
});

describe('the example profile', () => {
  test('is valid with no warnings', () => {
    assert.deepEqual(validate(example(), schema), []);
  });
});

describe('schema checks', () => {
  test('flags unknown settings, wrong types, bad enums and missing sections', () => {
    const p = example();
    p.mui.colour = 'blue';
    p.react.version = '19';
    p.testing.depth = 'extreme';
    delete p.commands;
    const got = paths(validate(p, schema), 'error');
    assert.deepEqual(got.sort(), ['commands', 'mui.colour', 'react.version', 'testing.depth']);
  });

  test('flags a project name that is not kebab-case', () => {
    const p = example();
    p.project.name = 'Shop Admin';
    assert.deepEqual(paths(validate(p, schema)), ['project.name']);
  });
});

describe('cross-field rules', () => {
  const errorsFor = (change) => {
    const p = example();
    change(p);
    return paths(checkRules(p), 'error');
  };
  const warningsFor = (change) => {
    const p = example();
    change(p);
    return paths(checkRules(p), 'warning');
  };

  test('paid MUI X packages need a matching plan', () => {
    assert.deepEqual(errorsFor((p) => p.mui.x.packages.push('data-grid-pro')), ['mui.x.packages[2]']);
    assert.deepEqual(errorsFor((p) => { p.mui.x.plan = 'pro'; p.mui.x.packages.push('data-grid-pro'); }), []);
    assert.deepEqual(errorsFor((p) => { p.mui.x.plan = 'pro'; p.mui.x.packages.push('charts-premium'); }), ['mui.x.packages[2]']);
  });

  test('MUI X 9 needs Material UI 7 or 9', () => {
    assert.deepEqual(errorsFor((p) => { p.mui.material = 6; }), ['mui.x.version']);
    assert.deepEqual(errorsFor((p) => { p.mui.material = 7; }), []);
  });

  test('date pickers need a date adapter', () => {
    assert.deepEqual(errorsFor((p) => { p.mui.dates.adapter = 'none'; }), ['mui.dates.adapter']);
  });

  test('server-first needs Next.js, and router is Next.js only', () => {
    assert.deepEqual(errorsFor((p) => { p.framework = { kind: 'vite', version: 7, router: 'app' }; }).sort(), ['framework.router', 'state.server']);
  });

  test('strict mode needs TypeScript', () => {
    assert.deepEqual(errorsFor((p) => { p.language.typescript = false; }), ['language.strict']);
  });

  test('thorough testing needs every tool it promises', () => {
    assert.deepEqual(
      errorsFor((p) => { p.testing.visual = 'none'; p.testing.a11y = 'none'; delete p.testing.coverage; }).sort(),
      ['testing.a11y', 'testing.coverage.min', 'testing.visual'],
    );
    assert.deepEqual(errorsFor((p) => { p.testing.depth = 'lean'; p.testing.visual = 'none'; p.testing.a11y = 'none'; delete p.testing.coverage; }), []);
  });

  test('screenshot tests need Playwright', () => {
    assert.ok(errorsFor((p) => { p.testing.e2e = 'none'; }).includes('testing.visual'));
  });

  test('the CLI must match the git host, and GitHub Issues needs GitHub', () => {
    assert.deepEqual(errorsFor((p) => { p.vcs.host = 'gitlab'; }).sort(), ['tracker.kind', 'vcs.cli']);
  });

  test('previews need a deploy host', () => {
    assert.deepEqual(errorsFor((p) => { p.deploy.host = 'none'; }), ['deploy.previews']);
  });

  test('warns on old versions and on a portfolio with no deploy', () => {
    assert.deepEqual(warningsFor((p) => { p.framework.version = 15; }), ['framework.version']);
    assert.deepEqual(warningsFor((p) => { p.deploy = { host: 'none' }; }), ['deploy.host']);
  });
});

describe('package.json comparison', () => {
  const pkg = {
    dependencies: {
      next: '16.5.1', react: '^19.2.0', '@mui/material': '^9.6.0', '@mui/x-data-grid': '^9.19.0',
      '@mui/x-date-pickers': '^9.19.0', 'date-fns': '^4.1.0', 'react-hook-form': '^7.60.0', zod: '^4.0.0', notistack: '^3.0.2',
    },
    devDependencies: {
      typescript: '^5.9.0', vitest: '^4.0.0', '@testing-library/react': '^16.3.0', msw: '^2.10.0',
      '@playwright/test': '^1.56.0', '@axe-core/playwright': '^4.10.0',
    },
  };

  test('a matching project has no problems', () => {
    assert.deepEqual(checkPackageJson(example(), pkg), []);
  });

  test('flags version mismatches as errors and missing tools as warnings', () => {
    const p2 = structuredClone(pkg);
    p2.dependencies.next = '^15.3.0';
    p2.dependencies['@mui/x-charts'] = '^9.19.0';
    delete p2.devDependencies.msw;
    const got = checkPackageJson(example(), p2);
    assert.deepEqual(paths(got, 'error'), ['framework.version']);
    assert.deepEqual(paths(got, 'warning').sort(), ['mui.x.packages', 'testing.mocks']);
  });
});

describe('check-profile CLI', () => {
  const cli = join(here, 'check-profile.mjs');
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  const dir = mkdtempSync(join(tmpdir(), 'fc-profile-'));

  test('exits 0 on the example', () => {
    const r = run(join(root, 'examples', 'profile.yaml'), '--no-package');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /0 error\(s\), 0 warning\(s\)/);
  });

  test('exits 1 with the line of each error', () => {
    const file = join(dir, 'bad.yaml');
    const text = exampleText.replace('packages: [data-grid, date-pickers]', 'packages: [data-grid-premium]');
    assert.notEqual(text, exampleText);
    writeFileSync(file, text);
    const r = run(file, '--no-package', '--json');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const out = JSON.parse(r.stdout);
    const problem = out.problems.find((x) => x.path === 'mui.x.packages[0]');
    assert.ok(problem, r.stdout);
    const expectedLine = text.split('\n').findIndex((l) => l.includes('packages: [data-grid-premium]')) + 1;
    assert.equal(problem.line, expectedLine);
  });

  test('exits 2 when the file is missing or is not valid YAML', () => {
    assert.equal(run(join(dir, 'missing.yaml'), '--no-package').status, 2);
    const file = join(dir, 'broken.yaml');
    writeFileSync(file, 'a:\n\tb: 1\n');
    const r = run(file, '--no-package');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /line 2/);
  });
});
