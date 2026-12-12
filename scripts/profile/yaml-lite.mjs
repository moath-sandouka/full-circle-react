// A small YAML reader for Full Circle profiles, with no dependencies.
//
// Supported: block mappings by indentation, block lists of scalars or flow collections,
// flow mappings {a: b} and flow lists [a, b] (nested), single- and double-quoted strings,
// null / ~, true / false, integers and decimals, and # comments.
// Not supported, and rejected with a clear error: anchors, aliases, tags, multi-line strings,
// multiple documents, tabs for indentation, and mappings inside block list items.
//
// parse(text) returns { value, lines }, where lines maps a dotted path ("mui.x.plan")
// to the 1-based line it was defined on, so errors can point at the right line.

export class YamlError extends Error {
  constructor(message, line) {
    super(line ? `line ${line}: ${message}` : message);
    this.line = line;
  }
}

function stripComment(raw) {
  let quote = null;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"') i++;
    } else if (c === '"' || c === "'") {
      quote = c;
    } else if (c === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i);
    }
  }
  return raw;
}

function scalar(text, line) {
  const t = text.trim();
  if (t === '' || t === '~' || t === 'null') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+$/.test(t)) return Number(t);
  if (/^-?\d+\.\d+$/.test(t)) return Number(t);
  if (t.startsWith('"') || t.startsWith("'")) {
    const r = new FlowReader(t, line);
    const v = r.quoted();
    r.end();
    return v;
  }
  if (/^[&*!|>%@`]/.test(t)) throw new YamlError(`unsupported YAML syntax: ${t}`, line);
  return t;
}

class FlowReader {
  constructor(text, line) {
    this.s = text;
    this.i = 0;
    this.line = line;
  }
  ws() { while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++; }
  peek() { this.ws(); return this.s[this.i]; }
  fail(msg) { throw new YamlError(msg, this.line); }
  end() { this.ws(); if (this.i < this.s.length) this.fail(`unexpected text: ${this.s.slice(this.i)}`); }
  expect(ch) { if (this.peek() !== ch) this.fail(`expected "${ch}"`); this.i++; }

  value() {
    const c = this.peek();
    if (c === '{') return this.map();
    if (c === '[') return this.list();
    if (c === '"' || c === "'") return this.quoted();
    const start = this.i;
    while (this.i < this.s.length && !',]}'.includes(this.s[this.i])) this.i++;
    return scalar(this.s.slice(start, this.i), this.line);
  }

  quoted() {
    this.ws();
    const q = this.s[this.i++];
    let out = '';
    while (this.i < this.s.length) {
      const c = this.s[this.i++];
      if (q === "'" && c === "'" && this.s[this.i] === "'") { out += "'"; this.i++; continue; }
      if (c === q) return out;
      if (q === '"' && c === '\\') {
        const e = this.s[this.i++];
        out += { n: '\n', t: '\t', '"': '"', '\\': '\\' }[e] ?? this.fail(`unsupported escape \\${e}`);
        continue;
      }
      out += c;
    }
    this.fail('unterminated string');
  }

  key() {
    const c = this.peek();
    if (c === '"' || c === "'") return this.quoted();
    const start = this.i;
    while (this.i < this.s.length && this.s[this.i] !== ':' && !',]}'.includes(this.s[this.i])) this.i++;
    const k = this.s.slice(start, this.i).trim();
    if (!k) this.fail('empty key');
    return k;
  }

  map() {
    this.expect('{');
    const out = {};
    if (this.peek() === '}') { this.i++; return out; }
    for (;;) {
      const k = this.key();
      this.expect(':');
      if (Object.hasOwn(out, k)) this.fail(`duplicate key "${k}"`);
      out[k] = this.value();
      const c = this.peek();
      this.i++;
      if (c === '}') return out;
      if (c !== ',') this.fail('expected "," or "}"');
    }
  }

  list() {
    this.expect('[');
    const out = [];
    if (this.peek() === ']') { this.i++; return out; }
    for (;;) {
      out.push(this.value());
      const c = this.peek();
      this.i++;
      if (c === ']') return out;
      if (c !== ',') this.fail('expected "," or "]"');
    }
  }
}

function inlineValue(text, line, path, lines) {
  const t = text.trim();
  if (t.startsWith('{') || t.startsWith('[')) {
    const r = new FlowReader(t, line);
    const v = r.value();
    r.end();
    recordFlowLines(v, path, line, lines);
    return v;
  }
  return scalar(t, line);
}

function recordFlowLines(v, path, line, lines) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const k of Object.keys(v)) {
      const p = path ? `${path}.${k}` : k;
      lines[p] = line;
      recordFlowLines(v[k], p, line, lines);
    }
  }
}

export function parse(text) {
  const rows = [];
  text.replace(/^﻿/, '').split(/\r?\n/).forEach((raw, idx) => {
    const line = idx + 1;
    if (/^\s*\t/.test(raw)) throw new YamlError('tabs are not allowed for indentation', line);
    const content = stripComment(raw).replace(/\s+$/, '');
    if (!content.trim()) return;
    if (/^(---|\.\.\.)\s*$/.test(content.trim())) {
      if (rows.length) throw new YamlError('multiple documents are not supported', line);
      return;
    }
    rows.push({ indent: content.length - content.trimStart().length, text: content.trim(), line });
  });

  const lines = {};
  let pos = 0;

  function block(indent, path) {
    const first = rows[pos];
    if (first.text.startsWith('- ') || first.text === '-') return blockList(indent, path);
    const out = {};
    while (pos < rows.length && rows[pos].indent === indent) {
      const row = rows[pos];
      if (row.text.startsWith('-')) throw new YamlError('list item where a key was expected', row.line);
      const m = /^("[^"]*"|'[^']*'|[^:]+?)\s*:(?:\s+(.*))?$/.exec(row.text);
      if (!m) throw new YamlError(`expected "key: value", got: ${row.text}`, row.line);
      const key = m[1].replace(/^["']|["']$/g, '');
      if (Object.hasOwn(out, key)) throw new YamlError(`duplicate key "${key}"`, row.line);
      const p = path ? `${path}.${key}` : key;
      lines[p] = row.line;
      pos++;
      if (m[2] !== undefined && m[2] !== '') {
        out[key] = inlineValue(m[2], row.line, p, lines);
      } else if (pos < rows.length && rows[pos].indent > indent) {
        out[key] = block(rows[pos].indent, p);
      } else if (pos < rows.length && rows[pos].indent === indent && rows[pos].text.startsWith('- ')) {
        out[key] = blockList(indent, p);
      } else {
        out[key] = null;
      }
    }
    if (pos < rows.length && rows[pos].indent > indent) {
      throw new YamlError('unexpected indentation', rows[pos].line);
    }
    return out;
  }

  function blockList(indent, path) {
    const out = [];
    while (pos < rows.length && rows[pos].indent === indent && (rows[pos].text.startsWith('- ') || rows[pos].text === '-')) {
      const row = rows[pos];
      const item = row.text.slice(1).trim();
      if (/^("[^"]*"|'[^']*'|[^{\["':]+):(\s|$)/.test(item)) {
        throw new YamlError('mappings inside list items are not supported; use a flow map {key: value}', row.line);
      }
      lines[`${path}[${out.length}]`] = row.line;
      out.push(inlineValue(item, row.line, `${path}[${out.length}]`, lines));
      pos++;
    }
    return out;
  }

  if (!rows.length) return { value: null, lines };
  if (rows[0].indent !== 0) throw new YamlError('the document must start at column 1', rows[0].line);
  const value = block(0, '');
  if (pos < rows.length) throw new YamlError('unexpected content', rows[pos].line);
  return { value, lines };
}
