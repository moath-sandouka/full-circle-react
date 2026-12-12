// Validates a parsed profile: first against schema/profile.schema.json, then against the
// rules a schema cannot express (settings that contradict each other), and, when a
// package.json is given, against the versions the project really installs.
//
// Every problem is { level: 'error' | 'warning', path, message }.

const TIERS = { community: 0, pro: 1, premium: 2 };
const SUPPORTED = { next: 16, material: 9, x: 9, react: 19 };

// ---------- schema subset (the keywords profile.schema.json uses) ----------

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const fits = (v, t) => typeOf(v) === t || (t === 'number' && typeof v === 'number');
const show = (v) => JSON.stringify(v);

export function checkSchema(value, schema, path = '', out = []) {
  const at = path || '(root)';
  const err = (message) => out.push({ level: 'error', path: at, message });

  if ('const' in schema && value !== schema.const) {
    err(`must be ${show(schema.const)}, got ${show(value)}`);
    return out;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    err(`must be one of ${schema.enum.map(show).join(', ')}; got ${show(value)}`);
    return out;
  }
  if (schema.type) {
    const types = [].concat(schema.type);
    if (!types.some((t) => fits(value, t))) {
      err(`must be ${types.join(' or ')}, got ${typeOf(value)}`);
      return out;
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) err('must not be empty');
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) err(`must match ${schema.pattern}`);
  }
  if (typeof value === 'number') {
    if ('minimum' in schema && value < schema.minimum) err(`must be at least ${schema.minimum}`);
    if ('maximum' in schema && value > schema.maximum) err(`must be at most ${schema.maximum}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) err(`needs at least ${schema.minItems} item(s)`);
    if (schema.uniqueItems && new Set(value.map(show)).size !== value.length) err('has duplicate items');
    if (schema.items) value.forEach((v, i) => checkSchema(v, schema.items, `${path}[${i}]`, out));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required ?? []) {
      if (!(key in value)) out.push({ level: 'error', path: path ? `${path}.${key}` : key, message: 'is required' });
    }
    for (const [key, v] of Object.entries(value)) {
      const p = path ? `${path}.${key}` : key;
      const sub = schema.properties?.[key];
      if (sub) checkSchema(v, sub, p, out);
      else if (schema.additionalProperties === false) out.push({ level: 'error', path: p, message: 'is not a known setting' });
      else if (typeof schema.additionalProperties === 'object') checkSchema(v, schema.additionalProperties, p, out);
    }
  }
  return out;
}

// ---------- cross-field rules ----------

const get = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

export function checkRules(p) {
  const out = [];
  const error = (path, message) => out.push({ level: 'error', path, message });
  const warn = (path, message) => out.push({ level: 'warning', path, message });

  const kind = get(p, 'framework.kind');
  const fwVersion = get(p, 'framework.version');

  // Framework
  if (kind === 'nextjs') {
    if (!get(p, 'framework.router')) error('framework.router', 'is required for Next.js (app or pages)');
    if (fwVersion < SUPPORTED.next) warn('framework.version', `Next.js ${fwVersion} is older than the kit's rules (written for ${SUPPORTED.next})`);
    if (get(p, 'framework.router') === 'pages') warn('framework.router', 'the kit is written for the App Router; Pages Router support is limited');
  }
  if (kind === 'vite') {
    if (get(p, 'framework.router')) error('framework.router', 'only applies to Next.js; remove it for Vite');
    if (get(p, 'state.server') === 'server-first') error('state.server', 'server-first needs Next.js (Server Components); use client-query with Vite');
    if (get(p, 'officialSkills.required')?.includes('nextjs')) warn('officialSkills.required', 'lists the Next.js skills, but the project uses Vite');
  }
  if (get(p, 'react.version') < SUPPORTED.react) warn('react.version', `React ${get(p, 'react.version')} is older than the kit's rules (written for ${SUPPORTED.react})`);

  // Language
  if (get(p, 'language.typescript') === false && get(p, 'language.strict') === true) {
    error('language.strict', 'strict mode needs TypeScript');
  }

  // MUI
  const material = get(p, 'mui.material');
  if (material !== undefined && material < SUPPORTED.material) warn('mui.material', `Material UI ${material} is older than the kit's rules (written for ${SUPPORTED.material})`);
  const x = get(p, 'mui.x');
  if (x) {
    if (x.version === 9 && material !== undefined && ![7, 9].includes(material)) {
      error('mui.x.version', `MUI X 9 needs Material UI 7 or 9, but mui.material is ${material}`);
    } else if (x.version !== undefined && material !== undefined && x.version !== material && x.version !== 9) {
      warn('mui.x.version', `MUI X ${x.version} with Material UI ${material}: check the MUI X peer dependency range`);
    }
    const plan = TIERS[x.plan];
    for (const [i, pkg] of (x.packages ?? []).entries()) {
      const tier = pkg.endsWith('-premium') ? 'premium' : pkg.endsWith('-pro') ? 'pro' : 'community';
      if (plan !== undefined && TIERS[tier] > plan) {
        error(`mui.x.packages[${i}]`, `@mui/x-${pkg} needs the ${tier} plan, but mui.x.plan is ${x.plan}`);
      }
    }
    const usesPickers = (x.packages ?? []).some((pkg) => pkg.startsWith('date-pickers') || pkg.startsWith('scheduler'));
    if (usesPickers && (get(p, 'mui.dates.adapter') ?? 'none') === 'none') {
      error('mui.dates.adapter', 'date pickers need a date adapter (date-fns, dayjs, luxon or moment)');
    }
  }
  if (get(p, 'mui.styling') === 'tailwind' && get(p, 'mui.theme.cssVariables') === false) {
    warn('mui.theme.cssVariables', 'Tailwind beside MUI works best with theme CSS variables turned on');
  }

  // Forms
  if (get(p, 'forms.library') === 'none' && get(p, 'forms.schema') === 'zod') {
    warn('forms.schema', 'zod is set without a form library; it will be used for Server Action input only');
  }

  // Testing depth: each level needs certain tools
  const t = p.testing ?? {};
  const need = (cond, path, message) => { if (cond) error(path, message); };
  if (t.depth === 'lean' || t.depth === 'balanced' || t.depth === 'thorough') {
    need(!t.e2e || t.e2e === 'none', 'testing.e2e', `depth ${t.depth} needs an end-to-end runner (playwright)`);
  }
  if (t.depth === 'balanced' || t.depth === 'thorough') {
    need(!t.dom || t.dom === 'none', 'testing.dom', `depth ${t.depth} needs component tests (rtl)`);
    need(!t.a11y || t.a11y === 'none', 'testing.a11y', `depth ${t.depth} needs accessibility checks (axe)`);
    need(!t.mocks || t.mocks === 'none', 'testing.mocks', `depth ${t.depth} needs network-level mocks (msw)`);
  }
  if (t.depth === 'thorough') {
    need(!t.visual || t.visual === 'none', 'testing.visual', 'depth thorough needs screenshot tests (playwright-screenshots)');
    need(t.coverage?.min === undefined, 'testing.coverage.min', 'depth thorough needs a coverage minimum');
  }
  if (t.visual === 'playwright-screenshots' && t.e2e !== 'playwright') {
    error('testing.visual', 'screenshot tests run on Playwright; set testing.e2e to playwright');
  }
  if (t.e2e === 'playwright' && !get(p, 'commands.e2e')) {
    warn('commands.e2e', 'no command to run the Playwright tests');
  }

  // Version control, tracker, deploy
  const host = get(p, 'vcs.host');
  const cli = get(p, 'vcs.cli');
  if (cli && cli !== 'none' && ({ github: 'gh', gitlab: 'glab' })[host] !== cli) {
    error('vcs.cli', `${cli} does not match vcs.host ${host}`);
  }
  if (get(p, 'tracker.kind') === 'github-issues' && host !== 'github') {
    error('tracker.kind', 'GitHub Issues needs vcs.host github');
  }
  if (get(p, 'deploy.previews') === true && (get(p, 'deploy.host') ?? 'none') === 'none') {
    error('deploy.previews', 'preview deploys need a deploy host');
  }
  if (get(p, 'project.portfolio') === true && (get(p, 'deploy.host') ?? 'none') === 'none') {
    warn('deploy.host', 'portfolio projects should have a live deploy to link to');
  }

  // Paths
  const aliases = get(p, 'paths.aliases') ?? {};
  for (const [alias, target] of Object.entries(aliases)) {
    if (alias.endsWith('/') !== target.endsWith('/')) {
      warn(`paths.aliases.${alias}`, 'alias and target should both end in "/" or neither');
    }
  }

  return out;
}

// ---------- repo evidence: package.json ----------

const major = (range) => {
  const m = /(\d+)/.exec(String(range ?? ''));
  return m ? Number(m[1]) : undefined;
};

export function checkPackageJson(p, pkg) {
  const out = [];
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  const mismatch = (path, name, want) => {
    const have = major(deps[name]);
    if (have === undefined) out.push({ level: 'warning', path, message: `${name} is not in package.json` });
    else if (have !== want) out.push({ level: 'error', path, message: `profile says ${want}, package.json has ${name} ${deps[name]}` });
  };

  if (get(p, 'framework.kind') === 'nextjs') mismatch('framework.version', 'next', get(p, 'framework.version'));
  if (get(p, 'framework.kind') === 'vite') mismatch('framework.version', 'vite', get(p, 'framework.version'));
  if (get(p, 'react.version') !== undefined) mismatch('react.version', 'react', get(p, 'react.version'));
  if (get(p, 'mui.material') !== undefined) mismatch('mui.material', '@mui/material', get(p, 'mui.material'));

  const x = get(p, 'mui.x');
  for (const [i, name] of (x?.packages ?? []).entries()) {
    mismatch(`mui.x.packages[${i}]`, `@mui/x-${name}`, x.version);
  }
  for (const name of Object.keys(deps)) {
    const m = /^@mui\/x-(.+)$/.exec(name);
    if (!m || /^(license|internals|codemod|telemetry|data-grid-generator|charts-vendor)$/.test(m[1])) continue;
    if (!(x?.packages ?? []).includes(m[1])) {
      out.push({ level: 'warning', path: 'mui.x.packages', message: `package.json has ${name}, but the profile does not list "${m[1]}"` });
    }
  }

  const tools = [
    ['testing.unit', get(p, 'testing.unit'), { vitest: 'vitest', jest: 'jest' }],
    ['testing.e2e', get(p, 'testing.e2e'), { playwright: '@playwright/test' }],
    ['testing.mocks', get(p, 'testing.mocks'), { msw: 'msw' }],
    ['testing.dom', get(p, 'testing.dom'), { rtl: '@testing-library/react' }],
    ['testing.a11y', get(p, 'testing.a11y'), { axe: '@axe-core/playwright' }],
    ['forms.library', get(p, 'forms.library'), { 'react-hook-form': 'react-hook-form' }],
    ['forms.schema', get(p, 'forms.schema'), { zod: 'zod' }],
    ['feedback.notify', get(p, 'feedback.notify'), { notistack: 'notistack' }],
    ['i18n.library', get(p, 'i18n.library'), { 'next-intl': 'next-intl', 'react-i18next': 'react-i18next' }],
    ['mui.dates.adapter', get(p, 'mui.dates.adapter'), { 'date-fns': 'date-fns', dayjs: 'dayjs', luxon: 'luxon', moment: 'moment' }],
  ];
  for (const [path, value, map] of tools) {
    const dep = map[value];
    if (dep && !(dep in deps)) out.push({ level: 'warning', path, message: `${value} is set, but ${dep} is not in package.json` });
  }
  if (get(p, 'language.typescript') === true && !('typescript' in deps)) {
    out.push({ level: 'warning', path: 'language.typescript', message: 'typescript is not in package.json' });
  }
  return out;
}

export function validate(profile, schema, pkg) {
  const schemaProblems = checkSchema(profile, schema);
  // Rules assume the shape is right; skip them when the schema already failed.
  if (schemaProblems.some((x) => x.level === 'error')) return schemaProblems;
  return [...checkRules(profile), ...(pkg ? checkPackageJson(profile, pkg) : [])];
}
