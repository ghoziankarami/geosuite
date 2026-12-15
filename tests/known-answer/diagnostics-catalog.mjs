#!/usr/bin/env node
/**
 * diagnostics-catalog.mjs — WP-95 known-answer gate for the structured
 * geological diagnostics catalog (src/shared/io/diagnostics.js).
 *
 * Runs the REAL source file in a vm sandbox (classic script, no exports,
 * inlined into Core by build/build.mjs), exactly like shared-grades-boundary.mjs.
 *
 * Two contracts:
 *   1. All 15 GEO-* codes exist with complete EN + ID message and remediation.
 *   2. formatDiagnosticSummary() never leaks raw coordinates, assay grades,
 *      hole IDs or local file paths, even when the caller passes raw findings.
 *
 * Run: node tests/geosuite/known-answer/diagnostics-catalog.mjs
 */

import * as fs from 'fs';
import * as path from 'path';
import * as vm from 'vm';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function findRepoRoot(start) {
  let dir = start;
  while (true) {
    if (fs.existsSync(path.join(dir, 'build', 'build.mjs'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('could not find repo root (no build/build.mjs found above ' + start + ')');
}
const REPO_ROOT = findRepoRoot(__dirname);

const sandbox = { window: {} };
vm.createContext(sandbox);
const sourcePath = path.join(REPO_ROOT, 'src', 'shared', 'io', 'diagnostics.js');
if (!fs.existsSync(sourcePath)) {
  console.error('RED: src/shared/io/diagnostics.js does not exist yet');
  process.exit(1);
}
vm.runInContext(fs.readFileSync(sourcePath, 'utf8'), sandbox, { filename: sourcePath });

const api = sandbox.window.OrebitDiagnostics || sandbox.OrebitDiagnostics ||
  (typeof sandbox.CATALOG !== 'undefined' ? sandbox : null);

let passed = 0, failed = 0;
function assert(desc, ok) {
  if (ok) { passed++; console.log(`  ✅ ${desc}`); }
  else { failed++; console.log(`  ❌ ${desc}`); }
  return ok;
}
function section(s) { console.log(`\n── ${s} ──`); }

if (!assert('OrebitDiagnostics exposes CATALOG, createDiagnostic, formatDiagnosticSummary',
  api && api.CATALOG && typeof api.createDiagnostic === 'function' &&
  typeof api.formatDiagnosticSummary === 'function')) {
  console.error(`\nRED/GREEN failed: ${passed} passed, ${failed} failed`);
  process.exit(1);
}

section('catalog completeness');
const EXPECTED = [
  'GEO-IMP-001', 'GEO-IMP-002', 'GEO-IMP-003', 'GEO-IMP-004',
  'GEO-VAL-001', 'GEO-VAL-002', 'GEO-VAL-003', 'GEO-VAL-004',
  'GEO-VAL-005', 'GEO-VAL-006', 'GEO-VAL-007', 'GEO-VAL-008',
  'GEO-VAL-009', 'GEO-VAL-010', 'GEO-VAL-011', 'GEO-VAL-012',
  'GEO-VAL-013', 'GEO-VAL-014', 'GEO-VAL-015',
  'GEO-EST-001', 'GEO-EST-002', 'GEO-EST-003',
];
const catalog = api.CATALOG;
assert('catalog has exactly the required codes',
  JSON.stringify(Object.keys(catalog).sort()) === JSON.stringify(EXPECTED.slice().sort()));
for (const code of EXPECTED) {
  const entry = catalog[code];
  assert(`${code} exists`, !!entry);
  if (!entry) continue;
  assert(`${code} has valid severity`, ['error', 'warning', 'info'].includes(entry.severity));
  assert(`${code} has valid module`, ['Core', 'Assay', 'Resource'].includes(entry.module));
  assert(`${code} has a stage`, typeof entry.stage === 'string' && entry.stage.length > 0);
  assert(`${code} has EN message`, typeof entry.message?.en === 'string' && entry.message.en.trim().length > 0);
  assert(`${code} has ID message`, typeof entry.message?.id === 'string' && entry.message.id.trim().length > 0);
  assert(`${code} has EN remediation`, typeof entry.remediation?.en === 'string' && entry.remediation.en.trim().length > 0);
  assert(`${code} has ID remediation`, typeof entry.remediation?.id === 'string' && entry.remediation.id.trim().length > 0);
}

section('createDiagnostic');
const created = api.createDiagnostic('GEO-VAL-004', { table: 'assay', holeId: 'DH-014', row: 182 });
assert('returns the requested code', created.code === 'GEO-VAL-004');
assert('carries catalog severity/module/stage',
  created.severity === catalog['GEO-VAL-004'].severity &&
  created.module === catalog['GEO-VAL-004'].module &&
  created.stage === catalog['GEO-VAL-004'].stage);
assert('carries bilingual message and remediation',
  created.message.en && created.message.id && created.remediation.en && created.remediation.id);
assert('keeps context fields', created.table === 'assay' && created.holeId === 'DH-014' && created.row === 182);
let threw = false;
try { api.createDiagnostic('GEO-NOPE-999', {}); } catch (e) { threw = true; }
assert('unknown code throws instead of fabricating a diagnostic', threw);

section('validator code mapping');
// Every code emitted by _p1RunValidationChecks()/findings() must map to a
// catalog entry whose meaning matches the validator finding. A blocker that
// maps to null makes the exported summary print "none".
const MAPPING = [
  { code: 'missing-collar', table: 'collar', expect: 'GEO-VAL-002', label: 'orphan hole ID' },
  { code: 'missing-table', table: 'survey', expect: 'GEO-VAL-008', label: 'collar without survey' },
  { code: 'missing-table', table: 'assay', expect: 'GEO-VAL-011', label: 'collar without assay' },
  { code: 'missing-table', table: 'geology', expect: 'GEO-VAL-011', label: 'collar without geology' },
  { code: 'crs', table: 'collar', expect: 'GEO-VAL-012', label: 'geographic coordinates' },
  { code: 'duplicate', table: 'collar', expect: 'GEO-VAL-001', label: 'duplicate collar' },
  { code: 'completeness', table: 'collar', expect: 'GEO-VAL-015', label: 'empty required fields' },
  { code: 'final-depth', table: 'collar', expect: 'GEO-VAL-013', label: 'missing final depth' },
  { code: 'measurement', table: 'collar', expect: 'GEO-VAL-010', label: 'invalid collar measurement' },
  { code: 'measurement', table: 'survey', expect: 'GEO-VAL-003', label: 'invalid survey measurement' },
  { code: 'measurement', table: 'assay', expect: 'GEO-VAL-004', label: 'invalid assay interval' },
  { code: 'measurement', table: 'geology', expect: 'GEO-VAL-004', label: 'invalid geology interval' },
  { code: 'directions', table: 'survey', expect: 'GEO-VAL-009', label: 'conflicting survey directions' },
  { code: 'gaps', table: 'assay', expect: 'GEO-VAL-006', label: 'assay depth gap' },
  { code: 'overlaps', table: 'assay', expect: 'GEO-VAL-005', label: 'assay overlap' },
  { code: 'bdl', table: 'assay', expect: 'GEO-IMP-004', label: 'negative grade flag' },
  { code: 'geometry', table: 'collar', expect: 'GEO-VAL-014', label: 'missing/invalid geometry' },
  { code: 'missing-input', table: 'collar', expect: 'GEO-VAL-014', label: 'incomplete coordinate source' },
];
for (const item of MAPPING) {
  const mapped = api.diagnosticCodeFor({ code: item.code, table: item.table });
  assert(`${item.code}/${item.table} (${item.label}) maps to ${item.expect}`, mapped === item.expect);
  assert(`${item.code}/${item.table} maps to an existing catalog entry`, !!catalog[mapped]);
}
assert('unknown validator code maps to null instead of fabricating a diagnostic',
  api.diagnosticCodeFor({ code: 'not-a-real-code', table: 'collar' }) === null);

const mappedFindings = MAPPING.map(item => ({ code: item.code, table: item.table }));
const mappedText = api.formatDiagnosticSummary({
  version: 'v3.3.2', module: 'Core', stage: '07-validation',
  rowCounts: { collar: 2, survey: 2, assay: 3, geology: 3 }, delimiter: ',', decimal: '.',
}, mappedFindings, 'en');
const mappedCodes = [...new Set(MAPPING.map(item => item.expect))];
for (const code of mappedCodes) {
  assert(`blocking/workflow finding ${code} is counted, never dropped`, mappedText.includes(`${code}:`));
}
assert('a summary with validator findings never prints "none"', !/\bnone\b/i.test(mappedText));

section('catalog meaning matches the validator');
const enMessage = code => catalog[code].message.en.toLowerCase();
const enRemediation = code => catalog[code].remediation.en.toLowerCase();
assert('GEO-IMP-004 flags negative values without claiming normalization',
  enMessage('GEO-IMP-004').includes('negative') &&
  !enMessage('GEO-IMP-004').includes('normaliz') &&
  !enRemediation('GEO-IMP-004').includes('normaliz'));
assert('GEO-VAL-003 covers a missing or out-of-range survey measurement',
  enMessage('GEO-VAL-003').includes('survey') &&
  (enMessage('GEO-VAL-003').includes('missing') || enMessage('GEO-VAL-003').includes('out of range')));
assert('GEO-VAL-004 covers missing or invalid FROM/TO, not only FROM >= TO',
  enMessage('GEO-VAL-004').includes('from') &&
  enMessage('GEO-VAL-004').includes('to') &&
  (enMessage('GEO-VAL-004').includes('missing') || enMessage('GEO-VAL-004').includes('invalid')));
assert('GEO-VAL-009 describes conflicting or opposite survey directions',
  enMessage('GEO-VAL-009').includes('survey') &&
  (enMessage('GEO-VAL-009').includes('conflict') || enMessage('GEO-VAL-009').includes('opposite')));
assert('GEO-VAL-010 describes invalid measured collar values',
  enMessage('GEO-VAL-010').includes('collar'));
assert('GEO-VAL-011 covers missing assay or geology records',
  (enMessage('GEO-VAL-011').includes('assay') || enMessage('GEO-VAL-011').includes('geology')));
assert('GEO-VAL-012 explains geographic degrees instead of projected metres',
  (enMessage('GEO-VAL-012').includes('latitude') || enMessage('GEO-VAL-012').includes('longitude') ||
   enMessage('GEO-VAL-012').includes('degree')) &&
  enMessage('GEO-VAL-012').includes('metre'));
assert('GEO-VAL-013 describes a missing final measured depth',
  enMessage('GEO-VAL-013').includes('final') && enMessage('GEO-VAL-013').includes('depth'));
assert('GEO-VAL-014 never claims a missing required column',
  !enMessage('GEO-VAL-014').includes('required column'));
assert('GEO-VAL-015 describes empty required fields, not a missing column',
  enMessage('GEO-VAL-015').includes('required') && enMessage('GEO-VAL-015').includes('empty'));

section('formatDiagnosticSummary sanitization');
const profile = {
  version: 'v3.3.2',
  module: 'Core',
  stage: '07-validation',
  rowCounts: { collar: 12, survey: 5, assay: 40, geology: 4 },
  delimiter: ',',
  decimal: '.',
};
// Raw findings deliberately carry every field the summary must never emit.
const rawFindings = [
  { code: 'GEO-VAL-004', table: 'assay', holeId: 'DH-014', row: 182,
    easting: 293123.45, northing: 9556123.45, rl: 412.7, grade: 1.23,
    path: '/Users/geologist/private/assay.csv' },
  { code: 'GEO-VAL-004', table: 'assay', holeId: 'DH-099', row: 5,
    easting: 293999.99, northing: 9556999.99, rl: 400.1, grade: 9.87,
    path: 'C:\\Users\\Geo\\Desktop\\collar.csv' },
  { code: 'GEO-VAL-003', table: 'survey', holeId: 'DH-014', row: 1,
    easting: 293500.5, northing: 9556500.5, rl: 410, grade: 0.42,
    path: '/home/geo/data/survey.csv' },
  { code: 'GEO-IMP-003', table: 'collar', holeId: 'DH-014', row: 2,
    easting: 293111.1, northing: 9556111.1, rl: 402, grade: 2.5,
    path: '/tmp/secret.csv' },
  // An unknown/non-GEO code and a hostile string must be ignored entirely.
  { code: 'DROP TABLE customers', message: '/Users/leak' },
  { code: 'GEO-VAL-999', note: 'DH-014 293123.45' },
];
const text = api.formatDiagnosticSummary(profile, rawFindings, 'en');
console.log(text);
assert('starts with the required Markdown heading', text.startsWith('### GeoSuite Diagnostic Summary'));
assert('includes app version', text.includes('v3.3.2'));
assert('includes module', text.includes('Core'));
assert('includes stage', text.includes('07-validation'));
assert('includes row counts', text.includes('40'));
assert('includes delimiter and decimal settings', /comma/i.test(text) && /period|dot/i.test(text));
assert('counts GEO-VAL-004 twice', /GEO-VAL-004:\s*2/.test(text));
assert('counts GEO-VAL-003 once', /GEO-VAL-003:\s*1/.test(text));
assert('ignores unknown codes', !text.includes('GEO-VAL-999') && !text.includes('DROP TABLE'));

const leaks = [
  '293123', '9556123', '293999', '9556999', '293500', '293111', '9556111',
  'DH-014', 'DH-099', '412.7', '400.1', '1.23', '9.87', '0.42', '2.5',
  '/Users/', 'C:\\\\', '/home/', '/tmp/', 'private', 'secret.csv', 'collar.csv',
];
for (const leak of leaks) assert(`never leaks raw value ${leak}`, !text.includes(leak));

section('hostile profile fields');
const hostile = api.formatDiagnosticSummary({
  version: 'v3.3.2 /Users/private/leak',
  module: 'Evil"<script>',
  stage: '07-validation 293123.45',
  rowCounts: { assay: 40, 'DROP TABLE': 7, evil: '999999' },
  delimiter: '<script>',
  decimal: '1,234.56',
}, rawFindings, 'id');
assert('rejects a version carrying a path', !hostile.includes('/Users/'));
assert('rejects an unknown module', !hostile.includes('<script>'));
assert('rejects a stage carrying coordinates', !hostile.includes('293123'));
assert('keeps only numeric, safe row-count keys', hostile.includes('40') && !hostile.includes('999999') && !hostile.includes('DROP TABLE'));
assert('rejects an unknown delimiter', !hostile.includes('<script>'));

section('empty findings');
const empty = api.formatDiagnosticSummary(profile, [], 'en');
assert('still emits a valid summary', empty.startsWith('### GeoSuite Diagnostic Summary') && /none/i.test(empty));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
