// GEO-02: one summary formatter (three significant digits) without touching the
// fixed-precision quantity formatter the CSV/audit path uses.
//
// Expected values are the documented contract, written before running the owner:
// three significant digits for measurements, unrounded counts, locale-aware separators.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

let root = path.dirname(fileURLToPath(import.meta.url));
while (!fs.existsSync(path.join(root, 'build/build.mjs'))) {
  const parent = path.dirname(root);
  assert.notEqual(parent, root, 'repository root not found');
  root = parent;
}

function load(lang) {
  const context = vm.createContext({
    window: {},
    document: {documentElement: {lang}},
    Intl,
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'src/shared/io/screening-report.js'), 'utf8'), context);
  return context.window.OrebitScreeningReport;
}

let checks = 0;
const equal = (actual, expected, label) => {
  assert.equal(actual, expected, `${label}: ${actual} != ${expected}`);
  checks++;
};

const en = load('en');
equal(en.summaryNumber(1.23456), '1.23', '1.23456 prints three significant digits');
equal(en.summaryNumber(101.4), '101', '101.4 prints as 101');
equal(en.summaryNumber(0.000123456), '0.000123', 'small values keep three significant digits');
equal(en.summaryNumber(1234567), '1,230,000', 'integer measurements use three significant digits');
equal(en.summaryNumber(1234567,{count:true}), '1,234,567', 'counts stay whole with grouping');
equal(en.summaryNumber(4019,{count:true}), '4,019', 'block counts are never abbreviated');
equal(en.summaryNumber(0), '0', 'zero is printed as zero');
for (const blank of [null, undefined, NaN, '']) {
  equal(en.summaryNumber(blank), null, `blank ${String(blank)} is not a number`);
}

const id = load('id');
equal(id.summaryNumber(1.23456), '1,23', 'Indonesian uses a decimal comma');
equal(id.summaryNumber(1234567,{count:true}), '1.234.567', 'Indonesian groups with dots');

// The CSV/audit/PDF quantity path is deliberately unchanged: fixed precision.
equal(en.quantity(1.2345678), '1.234568', 'quantity keeps six digits for exports');
equal(en.quantity(1234.5, 1), '1,234.5', 'quantity honours its own digit argument');

console.log(`summary formatter oracle: ${checks} checks passed`);
