// Shared CSV parse boundary (PLAN-arsitektur-4.2-4.3.md Tahap 4.2, Commit #3
// of 7 -- NOT wired into any phase yet). One place to parse and validate an
// imported drillhole CSV; everything downstream of parseDrillholeCSV() is
// meant to trust its output instead of re-guarding itself.
//
// Design constraint that shaped every choice below (user's own words, kept
// verbatim because it is the actual product requirement): "solusinya bukan
// ganti data saya, tapi gimana cara software ini bisa handle semua data" --
// this is not a chance to narrow what's accepted. It has to keep handling
// semicolon/tab/comma delimiters, thousands-comma mixed with decimal-dot in
// the same column, Indonesian and Datamine-standard headers, BOM+CRLF, and a
// newline embedded inside a quoted field -- all of which the corpus at
// _meta/tests/fixtures/csv-corpus/ has a case for.
//
// Everything here is synthesized from the three phases' current
// implementations (readCSV/Core, parseCSV/Assay, parseCSV/Resource), taking
// whichever behaviour was already proven correct by inventory + the Langkah
// 0a characterization run against production, not invented fresh:
//   - tokenizer: Assay's char-level state machine, run over the WHOLE text
//     rather than split-by-line-first (Core and Resource's line-first
//     splitting is what breaks on a newline inside a quoted field --
//     confirmed broken by the characterization baseline itself, corpus case
//     08 on Core).
//   - decimal-convention detection: the scoring algorithm all three phases
//     had already independently converged on (_coreDetectDecimal,
//     detectDecimalSeparator, _p3DetectDecimal -- byte-for-byte identical
//     weights once diffed side by side). Kept as-is; there is no design
//     choice to make here, only a name to give the shared copy.
//   - BDL/null markers: Resource's set, the most complete of the three.
//   - delimiter detection: NEW logic, not copied from any phase. Temuan 3
//     found that Core's priority-based pick (";" wins if present at all)
//     and Assay/Resource's frequency-based pick (most characters on the
//     header line) each fail on files the other handles fine. This version
//     tokenizes a small sample of rows with each candidate delimiter and
//     picks whichever yields the header's column count most consistently
//     across that sample -- evidence from actual row shape, not a guess
//     from one line.
//   - short/malformed rows: rejected with a human-readable reason instead of
//     silently becoming an empty object (the bug in Core's parseCSVText,
//     Temuan 5) or silently dropped (the old csv-import-regression.mjs
//     reimplementation, corrected 2026-09-02 -- see that file's docstring).

// ── BDL / missing-value markers (Resource's set -- the most complete of the
// three phases' current parsers) ──
const _PARSE_NULL_TOKENS = new Set([
  'na', 'n/a', 'null', 'nd', 'n.d.', 'bdl', 'lod', '<lod', '<dl', '-',
]);

// Roles whose values are literal identifiers / codes (leading zeros like '001'
// and tokens like 'NA' or '-' must survive intact rather than turning into
// numbers or null). Only blank text becomes null.
const _PARSE_TEXT_ROLES = new Set(['hole_id', 'domain', 'category', 'qc', 'other_text']);

function isLiteralTextRole(role) {
  return _PARSE_TEXT_ROLES.has(role);
}

function parseCoerceCellForRole(raw, role, decimal) {
  if (raw === undefined || raw === null) return null;
  if (isLiteralTextRole(role)) {
    const s = String(raw).trim();
    return s === '' ? null : s;
  }
  return _parseCoerceCell(raw, decimal);
}

function _normalizeNumericSampleForClassify(raw, decimal) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number') return raw;
  const s = String(raw).trim();
  if (s === '') return '';
  if (/^[<>]\s*[\d.,]+$/.test(s)) {
    const n = _parseNumberOnly(s.replace(/^[<>]\s*/, ''), decimal);
    if (n !== null) return n;
  }
  const n = _parseNumberOnly(s, decimal);
  return n !== null ? n : raw;
}

function _sampleRowsForClassify(headers, rows, maxPerCol) {
  const list = Array.isArray(rows) ? rows : [];
  const cap = maxPerCol || 25;
  const nCols = headers.length;
  if (!nCols || !list.length) return [];
  const realVals = Array.from({ length: nCols }, () => []);
  const nullVals = Array.from({ length: nCols }, () => []);
  let fullCols = 0;
  for (let r = 0; r < list.length && fullCols < nCols; r++) {
    const row = list[r];
    if (!row) continue;
    const isArr = Array.isArray(row);
    for (let j = 0; j < nCols; j++) {
      if (realVals[j].length >= cap) continue;
      const v = isArr ? row[j] : row[headers[j]];
      if (v === undefined || v === null) continue;
      const s = String(v).trim();
      if (s === '') continue;
      if (_PARSE_NULL_TOKENS.has(s.toLowerCase())) {
        if (nullVals[j].length < 5) nullVals[j].push(v);
      } else {
        realVals[j].push(v);
        if (realVals[j].length >= cap) fullCols++;
      }
    }
  }
  let maxLen = 0;
  const perCol = new Array(nCols);
  for (let j = 0; j < nCols; j++) {
    const combined = realVals[j].concat(nullVals[j]).slice(0, cap);
    perCol[j] = combined;
    if (combined.length > maxLen) maxLen = combined.length;
  }
  const out = new Array(maxLen);
  for (let r = 0; r < maxLen; r++) {
    const compact = new Array(nCols);
    for (let j = 0; j < nCols; j++) compact[j] = r < perCol[j].length ? perCol[j][r] : '';
    out[r] = compact;
  }
  return out;
}

function resolveParseColumnRoles(headers, sampleRows, roleOverrides, decimal) {
  const roles = new Array(headers.length).fill(null);
  const samples = _sampleRowsForClassify(headers, sampleRows, 25);
  const dec = decimal === ',' ? ',' : '.';
  if (typeof classifyColumns === 'function') {
    const rawNormalized = samples.map(r => r.map(v => _normalizeNumericSampleForClassify(v, dec)));
    const classified = classifyColumns(headers, rawNormalized);
    if (classified && Array.isArray(classified.columns)) {
      for (let i = 0; i < headers.length && i < classified.columns.length; i++) {
        roles[i] = classified.columns[i] ? classified.columns[i].role : null;
      }
    }
    // Second pass: a grade header containing BDL/missing markers (e.g. au_gpt
    // with ['<0.5', 'nd', '-', 'N/A']) looks like other_text when null words
    // stay literal. Re-check only other_text columns with null tokens coerced
    // to null so grade columns keep numeric coercion while non-grade code
    // columns (e.g. SampleID with ['0007', 'NA']) stay literal text.
    if (samples.length && roles.some(r => r === 'other_text')) {
      const coerced = samples.map(r => r.map(v => {
        const c = _parseCoerceCell(v, dec);
        return (c !== null && typeof c === 'object') ? c.value : c;
      }));
      const recheck = classifyColumns(headers, coerced);
      if (recheck && Array.isArray(recheck.columns)) {
        for (let i = 0; i < headers.length && i < recheck.columns.length; i++) {
          if (roles[i] === 'other_text' && recheck.columns[i] && recheck.columns[i].role === 'grade') {
            roles[i] = 'grade';
          }
        }
      }
    }
  }
  if (Array.isArray(roleOverrides)) {
    for (let i = 0; i < headers.length && i < roleOverrides.length; i++) {
      if (roleOverrides[i] != null) roles[i] = roleOverrides[i];
    }
  } else if (roleOverrides && typeof roleOverrides === 'object') {
    for (let i = 0; i < headers.length; i++) {
      const h = headers[i];
      if (Object.prototype.hasOwnProperty.call(roleOverrides, h) && roleOverrides[h] != null) {
        roles[i] = roleOverrides[h];
      }
    }
  }
  return roles;
}

// Keep raw CSV tokens alongside coerced rows as a non-enumerable property so
// JSON.stringify / Object.keys stay identical while later column remapping can
// re-read the original literal text without ever stringifying a coerced number.
function _attachRawTokens(target, headers, tokenRows, decimal) {
  if (!target || (typeof target !== 'object' && typeof target !== 'function')) return target;
  Object.defineProperty(target, '_rawTokens', {
    value: { headers: headers.slice(), tokenRows, decimal },
    enumerable: false,
    writable: true,
    configurable: true,
  });
  return target;
}

function _parseStripBOM(text) {
  if (text && text.charCodeAt(0) === 0xFEFF) return text.slice(1);
  return text;
}

// Strip + capture leading "# ..." schema comments (the "orebit-schema=" /
// "source=" / "units:" / "notes:" convention emitted by GeoSuite's own P1
// exports). Returns { meta, rest } -- `rest` is the text with those lines
// removed, ready for tokenizing.
function _parseSchemaComments(text) {
  const meta = { schema: null, source: null, units: Object.create(null), notes: null, raw: [] };
  const lines = text.split(/\r?\n/);
  let cursor = 0;
  while (cursor < lines.length && lines[cursor].trim().startsWith('#')) {
    const line = lines[cursor].trim().replace(/^#\s*/, '');
    meta.raw.push(line);
    const sm = line.match(/orebit-schema=(\S+)/);
    if (sm) meta.schema = sm[1];
    const src = line.match(/source=([\w-]+)/);
    if (src) meta.source = src[1];
    if (/^units:/i.test(line)) {
      line.replace(/^units:\s*/i, '').split(',').forEach(pair => {
        // [\w/%]+ is load-bearing: a bare \w+ here is the exact bug fixed in
        // Resource (Temuan 2) -- it truncates "g/t" to "g" because \w does
        // not match "/". Do not narrow this back.
        const m = pair.trim().match(/^(\w+)\s*=\s*([\w/%³]+)/);
        if (m) meta.units[m[1].toLowerCase()] = m[2].toLowerCase().replace(/³/g,'3');
      });
    }
    if (/^notes:/i.test(line)) meta.notes = line.replace(/^notes:\s*/i, '');
    // Core writes "crs: EPSG:32748", Assay and older files "crs=EPSG:32748".
    const crs = line.match(/^crs\s*[:=]\s*(.+)$/i);
    if (crs && !/^not (declared|recorded)$/i.test(crs[1])) meta.crs = crs[1].slice(0, 200);
    cursor++;
  }
  const hasMeta = meta.schema || meta.source || Object.keys(meta.units).length || meta.notes || meta.crs;
  _lastRawComments = meta.raw;
  return { meta: hasMeta ? meta : null, rest: lines.slice(cursor).join('\n'), commentLines: cursor };
}

function _parseSetOwn(obj, key, value) {
  if (key === '__proto__') {
    Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    obj[key] = value;
  }
}

// Tokenize the FULL text (not line-by-line) with a quote-aware state
// machine, so a newline embedded inside a quoted field stays part of that
// field instead of splitting the row. Tracks physical 1-based line numbers
// and detects an unterminated quoted field at true EOF.
function _parseTokenizeDetailed(text, delim, lineOffset) {
  const rows = [];
  let row = [], field = '', inQuotes = false;
  let currentLine = (lineOffset || 0) + 1;
  let rowStartLine = currentLine;
  let quoteStartLine = 0, quoteStartCol = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], next = text[i + 1];
    if (inQuotes) {
      if (c === '"' && next === '"') { field += '"'; i++; }
      else if (c === '"') inQuotes = false;
      else {
        if (c === '\n') currentLine++;
        field += c;
      }
    } else {
      if (c === '"') {
        inQuotes = true;
        quoteStartLine = currentLine;
        quoteStartCol = row.length + 1;
      } else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n') {
        row.push(field);
        rows.push({ fields: row, line: rowStartLine });
        row = [];
        field = '';
        currentLine++;
        rowStartLine = currentLine;
      } else if (c === '\r') { /* skip -- \r\n handled by the \n branch */ }
      else field += c;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push({ fields: row, line: rowStartLine });
  }
  const filtered = rows.filter(entry => !(entry.fields.length === 1 && entry.fields[0] === ''));
  const unclosedQuote = inQuotes
    ? { code: 'CSV_UNCLOSED_QUOTE', line: quoteStartLine, columns: [quoteStartCol] }
    : null;
  return { rows: filtered, unclosedQuote };
}

function _parseTokenize(text, delim) {
  return _parseTokenizeDetailed(text, delim, 0).rows.map(entry => entry.fields);
}

const _PARSE_MAX_SHAPE_ERRORS = 25;

function formatCsvShapeError(err) {
  if (!err) return 'Invalid CSV structure';
  const loc = [];
  if (err.file) loc.push(err.file);
  if (err.line) loc.push(`line ${err.line}`);
  if (Array.isArray(err.columns) && err.columns.length) {
    loc.push(`column${err.columns.length > 1 ? 's' : ''} ${err.columns.join(', ')}`);
  }
  const prefix = loc.length ? `${loc.join(', ')}: ` : '';
  return `${prefix}${err.code || 'CSV_SHAPE_ERROR'} — ${err.message || 'malformed CSV'}`;
}

// Import refusal shown by every phase: one localized line per finding. The
// technical message above stays English for logs and thrown errors.
function csvShapeErrorHtml(errors, icon) {
  const fill = (key, vars) => t(key).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  const reasons = {
    CSV_EXTRA_VALUE: 'csv.shape.extraValue',
    CSV_UNEVEN_COLUMNS: 'csv.shape.unevenColumns',
    CSV_DUPLICATE_HEADER: 'csv.shape.duplicateHeader',
    CSV_UNCLOSED_QUOTE: 'csv.shape.unclosedQuote',
  };
  const items = errors.map(e => {
    const vars = { ...e, columns: e.columns.join(', ') };
    return `<li>${escapeHtml(`${fill('csv.shape.location', vars)}: ${fill(reasons[e.code], vars)} (${e.code})`)}</li>`;
  }).join('');
  const codes = [...new Set(errors.map(e => e.code))].join(',');
  return `<div class="hint bad" data-csv-shape-error="${escapeHtml(codes)}" style="max-width:100%;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;">${icon || ''} <strong>${escapeHtml(t('csv.shape.refused'))}</strong><ul style="margin:6px 0 0 18px;padding-left:0;overflow-wrap:anywhere;word-break:break-word;">${items}</ul></div>`;
}

function _makeCsvShapeError(errors) {
  const list = Array.isArray(errors) ? errors : [];
  const err = new Error(list.map(formatCsvShapeError).join('; ') || 'Invalid CSV structure');
  err.code = list.length ? list[0].code : 'CSV_SHAPE_ERROR';
  err.csvShapeErrors = list;
  return err;
}

// Temuan 3: pick whichever candidate delimiter tokenizes the header PLUS a
// sample of data rows into the MOST CONSISTENT column count -- not the one
// with the most characters on the header line alone (Assay/Resource's old
// approach) and not "semicolon wins if present at all" (Core's old
// approach). Both of those fail on real files the other approach handles;
// see PLAN-arsitektur-4.2-4.3.md Temuan 3 for the failing examples.
function _parseDetectDelimiter(text, override) {
  if (override && override !== 'auto') {
    return override === 'tab' ? '\t' : (override === 'semicolon' ? ';' : ',');
  }
  const candidates = [',', ';', '\t'];
  const sampleText = text.split(/\r?\n/).slice(0, 10).join('\n');
  let best = ',', bestScore = -1;
  for (const d of candidates) {
    const rows = _parseTokenize(sampleText, d);
    if (!rows.length || rows[0].length <= 1) continue; // must split the header into >1 column
    const headerCount = rows[0].length;
    const agree = rows.filter(r => r.length === headerCount).length;
    if (agree > bestScore) { best = d; bestScore = agree; }
  }
  return best;
}

// Decimal-convention scoring -- identical algorithm to what Core
// (_coreDetectDecimal), Assay (detectDecimalSeparator) and Resource
// (_p3DetectDecimal) each already implement independently (diffed
// side-by-side, byte-for-byte identical weights). One shared copy of an
// algorithm that was already the same everywhere, not a new design.
function _parseDetectDecimal(rawValues) {
  let dot = 0, comma = 0;
  for (let i = 0; i < rawValues.length; i++) {
    const s = String(rawValues[i] == null ? '' : rawValues[i]).trim();
    if (!s || !/[0-9]/.test(s) || !/^[\d.,\s-]+$/.test(s)) continue;
    const hasDot = s.indexOf('.') >= 0, hasComma = s.indexOf(',') >= 0;
    if (hasDot && hasComma) {
      if (s.lastIndexOf('.') > s.lastIndexOf(',')) dot += 5; else comma += 5;
    } else if (hasDot && !hasComma) {
      const p = s.split('.');
      if (p.length > 2) { /* 1.234.567 -- thousands, no decimal evidence */ }
      else if (p[1] && p[1].length !== 3) dot += 3;   // 572799.17 -- strong dot-decimal
      else dot += 0.1;                                 // 26.291 -- ambiguous
    } else if (hasComma && !hasDot) {
      const p = s.split(',');
      if (p.length > 2) { /* 1,234,567 -- thousands */ }
      else if (p[1] && p[1].length !== 3) comma += 3;  // 0,17 -- strong comma-decimal
      else comma += 0.1;                                // 26,291 -- ambiguous
    }
  }
  return comma > dot ? ',' : '.';
}

// Parse one token to a Number using a known decimal separator (the other
// character is treated as thousands grouping and stripped). Returns:
//   - null for a recognized BDL/missing marker
//   - { value: number, wasBelowDetection: true } for a "<0.5"-style marker
//     (half the detection limit, matching Resource's existing convention)
//   - { value: number, wasOverLimit: true } for a ">10"-style marker (the limit)
//   - a plain number for an ordinary numeric token
//   - the original trimmed string, unchanged, for anything non-numeric
//     (e.g. a hole_id or lithology code -- this function does not know
//     which columns are numeric, that is the caller's job via headers)
function _parseCoerceCell(raw, decimal) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (s === '') return null;
  const low = s.toLowerCase();
  if (_PARSE_NULL_TOKENS.has(low)) return null;
  const bdlMatch = s.match(/^<\s*([\d.,]+)$/);
  if (bdlMatch) {
    const half = _parseNumberOnly(bdlMatch[1], decimal);
    return half === null ? s : { value: half / 2, wasBelowDetection: true };
  }
  // ">10" = above the method's upper limit (over-limit, awaiting re-assay).
  // Read as the limit itself: a lower bound, so the sample stays in with a
  // conservative grade instead of being dropped -- dropping it removed the
  // highest-grade samples and biased every estimate low (audit 2026-09-25).
  const olMatch = s.match(/^>\s*([\d.,]+)$/);
  if (olMatch) {
    const lim = _parseNumberOnly(olMatch[1], decimal);
    return lim === null ? s : { value: lim, wasOverLimit: true };
  }
  const n = _parseNumberOnly(s, decimal);
  return n === null ? s : n;
}

function _parseNumberOnly(s, decimal) {
  const thousands = decimal === '.' ? ',' : '.';
  let t = String(s).split(thousands).join('');
  if (decimal !== '.') t = t.split(decimal).join('.');
  if (!/^-?\d*\.?\d+$/.test(t)) return null;
  const n = parseFloat(t);
  return Number.isFinite(n) ? n : null;
}

// Parse a censored laboratory token ("<0.2", "< 0,05", ">10") without changing
// numeric coercion policy. Returns null for plain values, blanks and null words.
function parseLabQualifierToken(raw, decimal) {
  if (raw === undefined || raw === null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const dec = decimal === ',' ? ',' : '.';
  const below = s.match(/^<\s*([\d.,]+)$/);
  if (below) {
    const limit = _parseNumberOnly(below[1], dec);
    return limit === null ? null : { token: s, kind: 'below', limit };
  }
  const above = s.match(/^>\s*([\d.,]+)$/);
  if (above) {
    const limit = _parseNumberOnly(above[1], dec);
    return limit === null ? null : { token: s, kind: 'above', limit };
  }
  return null;
}

// Extract sparse, deterministically sorted laboratory qualifier entries from raw
// CSV tokens while preserving literal text roles and caller-supplied column maps.
function extractLabQualifiersFromTokens(headers, tokenRows, decimal, options) {
  const hdrs = Array.isArray(headers) ? headers : [];
  const rows = Array.isArray(tokenRows) ? tokenRows : [];
  const opts = options || {};
  const roles = resolveParseColumnRoles(hdrs, rows, opts.roles, decimal);
  const colMap = opts.columnMap || null;
  const gradeCols = opts.gradeColumns || null;
  const isGradeCol = (rawH, mappedH, role) => {
    if (isLiteralTextRole(role)) return false;
    if (gradeCols instanceof Set) return gradeCols.has(mappedH);
    if (typeof gradeCols === 'function') return !!gradeCols(mappedH, rawH, role);
    return role === 'grade';
  };
  const entries = [];
  for (let r = 0; r < rows.length; r++) {
    const fields = rows[r];
    if (!Array.isArray(fields)) continue;
    for (let j = 0; j < hdrs.length && j < fields.length; j++) {
      const rawH = hdrs[j];
      const mappedCol = (colMap && Object.prototype.hasOwnProperty.call(colMap, rawH)) ? colMap[rawH] : rawH;
      if (!mappedCol || !isGradeCol(rawH, mappedCol, roles[j])) continue;
      const q = parseLabQualifierToken(fields[j], decimal);
      if (q) entries.push({ row: r, column: mappedCol, token: q.token, kind: q.kind, limit: q.limit });
    }
  }
  entries.sort((a, b) => a.row - b.row || (a.column < b.column ? -1 : a.column > b.column ? 1 : 0));
  return { version: 1, entries };
}

// ── Granular API (added after Commit #3 landed -- see the note below) ──
//
// CORRECTION, found integrating Commit #4 (Assay): the very first version
// of this file only exposed one all-in-one function that tokenizes, detects
// the decimal convention, AND coerces every cell for a SINGLE file in one
// call. That works for Core and Resource, which upload one file at a time
// (Resource: `ev.target.files[0]`, always one) or detect the convention
// independently per file even when several are picked at once (Core:
// Promise.all(files.map(f => readCSV(f))), each readCSV call is its own
// self-contained detection). It does NOT work for Assay, which deliberately
// combines the token evidence from EVERY uploaded file before deciding the
// convention once (processUploadedFiles's allTokenRows, existing behaviour,
// there for a real reason -- see its own comment: "resolve the
// decimal/thousands convention ONCE, from the combined evidence of every
// uploaded file"). Forcing Assay through a per-file all-in-one call would
// have silently changed what evidence the decision is based on -- exactly
// the kind of undocumented behaviour change Langkah 0's characterization
// harness exists to catch, caught here before it ever reached dist/.
//
// So parsing is split into three steps that can be composed either way:
//   parseDrillholeCSVTokens(text, options) -> tokenize only, no coercion
//   detectDecimalConvention(tokenRows, override) -> decide once, over
//     however many files' tokens the caller wants to combine
//   coerceTokenRows(tokenized, decimal) -> apply a known convention
// parseDrillholeCSV() below is a convenience wrapper chaining all three for
// the single-file case; its behaviour and return shape are UNCHANGED from
// the original Commit #3 version (all 42 existing unit tests still pass
// unmodified against this version -- verified, not assumed).

// Tokenize a single file's text: BOM strip, schema-comment extraction,
// delimiter detection, quote-aware tokenizing, and row-shape validation
// (short rows rejected here, before any value is coerced). No decimal
// detection and no numeric coercion happen in this step.
//
// Returns:
//   {
//     schemaMeta,   // { schema, source, units, notes, raw } | null
//     delimiter,    // ',' | ';' | '\t'
//     headers,      // string[]
//     tokenRows,    // Array<string[]>  (raw fields, one array per accepted data row)
//     rejected,     // Array<{ line, reason, raw }>  (1-based, header = line 1)
//   }
function parseDrillholeCSVTokens(text, options) {
  const opts = options || {};
  const fileName = opts.fileName ? String(opts.fileName) : '';
  if (!text || !text.trim()) {
    return { schemaMeta: null, delimiter: ',', headers: [], tokenRows: [], rejected: [], shapeErrors: [] };
  }
  text = _parseStripBOM(text);
  const { meta, rest, commentLines } = _parseSchemaComments(text);
  const delim = _parseDetectDelimiter(rest, opts.delimiter);
  const tok = _parseTokenizeDetailed(rest, delim, commentLines);
  const shapeErrors = [];
  if (tok.unclosedQuote) {
    shapeErrors.push({
      code: 'CSV_UNCLOSED_QUOTE',
      file: fileName,
      line: tok.unclosedQuote.line,
      columns: tok.unclosedQuote.columns,
      message: 'unclosed quoted field before end of file',
    });
    return { schemaMeta: meta, delimiter: delim, headers: [], tokenRows: [], rejected: [], shapeErrors };
  }
  const rawEntries = tok.rows;
  if (!rawEntries.length) {
    return { schemaMeta: meta, delimiter: delim, headers: [], tokenRows: [], rejected: [], shapeErrors: [] };
  }

  const headerEntry = rawEntries[0];
  const headers = headerEntry.fields.map(h => h.trim());
  // Spreadsheets often export empty trailing columns. They carry no header, so
  // any value under one is surplus, exactly like a value past the header row.
  let namedWidth = headers.length;
  while (namedWidth > 1 && headers[namedWidth - 1] === '') namedWidth--;
  const dataEntries = rawEntries.slice(1);
  const hasText = v => String(v == null ? '' : v).trim() !== '';

  // Column names match without case sensitivity, so au_gpt and AU_GPT collide.
  const headerPositions = new Map();
  for (let j = 0; j < namedWidth; j++) {
    const key = headers[j].toLowerCase();
    if (!headerPositions.has(key)) headerPositions.set(key, []);
    headerPositions.get(key).push(j);
  }
  headerPositions.forEach((cols, key) => {
    if (cols.length < 2 || shapeErrors.length >= _PARSE_MAX_SHAPE_ERRORS) return;
    if (key === '' && !dataEntries.some(entry => cols.some(j => hasText(entry.fields[j])))) return;
    const names = [...new Set(cols.map(j => headers[j]))].join(', ');
    shapeErrors.push({
      code: 'CSV_DUPLICATE_HEADER',
      file: fileName,
      line: headerEntry.line,
      header: names,
      columns: cols.map(j => j + 1),
      message: `duplicate header "${names}"`,
    });
  });

  // A blank field past the header is a harmless trailing delimiter only when
  // every row has it. On some rows only, it can be an unquoted decimal comma
  // (0,4,1,25,) that would move a grade into the next column.
  const fullWidths = new Set(dataEntries
    .filter(entry => entry.fields.length >= headers.length && entry.fields.some(hasText))
    .map(entry => entry.fields.length));
  const uneven = fullWidths.size > 1;
  const tokenRows = [];
  const rejected = [];
  for (let i = 0; i < dataEntries.length; i++) {
    const entry = dataEntries[i];
    const lineNo = entry.line; // physical 1-based line in source file
    const fields = entry.fields;
    if (fields.length < headers.length) {
      rejected.push({
        line: lineNo,
        reason: `expected ${headers.length} column(s), found ${fields.length}`,
        raw: fields.join(String(delim)),
      });
      continue;
    }
    const extraCols = [];
    for (let j = namedWidth; j < fields.length; j++) if (hasText(fields[j])) extraCols.push(j + 1);
    const surplusBlank = !extraCols.length && uneven && fields.length > headers.length && fields.some(hasText);
    if (extraCols.length || surplusBlank) {
      if (shapeErrors.length < _PARSE_MAX_SHAPE_ERRORS) {
        shapeErrors.push({
          code: surplusBlank ? 'CSV_UNEVEN_COLUMNS' : 'CSV_EXTRA_VALUE',
          file: fileName,
          line: lineNo,
          columns: surplusBlank ? fields.map((_, j) => j + 1).slice(headers.length) : extraCols,
          expected: namedWidth,
          actual: fields.length,
          message: surplusBlank
            ? `expected ${namedWidth} column(s), found ${fields.length} field(s); only some rows have the extra blank field(s)`
            : `expected ${namedWidth} column(s), found non-blank value(s) without a header (${fields.length} field(s))`,
        });
      }
      continue;
    }
    if (fields.length > headers.length) {
      tokenRows.push(fields.slice(0, headers.length));
      continue;
    }
    tokenRows.push(fields);
  }
  if (shapeErrors.length > 0) {
    return { schemaMeta: meta, delimiter: delim, headers, tokenRows: [], rejected, shapeErrors };
  }
  return { schemaMeta: meta, delimiter: delim, headers, tokenRows, rejected, shapeErrors };
}

// Decide the decimal convention from a flat list of token ROWS (each an
// array of raw string fields -- pass the tokenRows from ONE
// parseDrillholeCSVTokens() call, or concatenate several to combine
// evidence across multiple uploaded files, matching Assay's existing
// multi-file behaviour). `override`: 'auto' | 'dot' | 'comma'.
function detectDecimalConvention(tokenRowsList, override) {
  if (override === 'dot') return '.';
  if (override === 'comma') return ',';
  const flat = [];
  outer:
  for (let r = 0; r < tokenRowsList.length; r++) {
    for (let c = 0; c < tokenRowsList[r].length; c++) {
      flat.push(tokenRowsList[r][c]);
      if (flat.length >= 5000) break outer;
    }
  }
  return _parseDetectDecimal(flat);
}

// Apply a known decimal convention to a tokenized result, producing the
// same { headers, rows, rejected(passthrough), ... } shape
// parseDrillholeCSV() returns. Split out so a caller can detect the
// convention across multiple files first (Assay) and only then coerce each
// file's own tokenRows with that shared decision.
function coerceTokenRows(tokenized, decimal, options) {
  const roles = resolveParseColumnRoles(
    tokenized.headers,
    tokenized.tokenRows,
    options && options.roles,
    decimal
  );
  const rows = tokenized.tokenRows.map(fields => {
    const obj = {};
    for (let j = 0; j < tokenized.headers.length; j++) {
      _parseSetOwn(obj, tokenized.headers[j], parseCoerceCellForRole(fields[j], roles[j], decimal));
    }
    return obj;
  });
  _attachRawTokens(rows, tokenized.headers, tokenized.tokenRows, decimal);
  return {
    schemaMeta: tokenized.schemaMeta,
    delimiter: tokenized.delimiter,
    decimal,
    headers: tokenized.headers,
    rows,
    rejected: tokenized.rejected,
  };
}

// Resource's native dataset shape is column-indexed arrays. Convert tokens
// directly to that shape instead of allocating one temporary object per row
// and immediately mapping each object back into an array (large uploads made
// both populations coexist until collection). Core and Assay retain the
// object-shaped API above.
function coerceTokenRowsToColumns(tokenized, decimal, options) {
  const cols = tokenized.headers.slice();
  const roles = resolveParseColumnRoles(
    cols,
    tokenized.tokenRows,
    options && options.roles,
    decimal
  );
  const rows = tokenized.tokenRows.map(fields => {
    const row = new Array(cols.length);
    for (let j = 0; j < cols.length; j++) {
      const value = parseCoerceCellForRole(fields[j], roles[j], decimal);
      row[j] = value !== null && typeof value === 'object' ? value.value : value;
    }
    return row;
  });
  const out = { cols, rows, schemaMeta: tokenized.schemaMeta, decimal, rejected: tokenized.rejected };
  _attachRawTokens(out, cols, tokenized.tokenRows, decimal);
  return out;
}

// The one validated entry point for the single-file case: tokenize, detect
// the decimal convention from THIS file's own tokens, coerce. text in,
// structured + coerced result out; invalid rows are rejected at the door
// with a reason naming what's wrong, never silently dropped or turned into
// an empty object (Temuan 5).
//
// For the multi-file combined-detection case (Assay), call
// parseDrillholeCSVTokens() per file, detectDecimalConvention() over their
// combined tokenRows, then coerceTokenRows() per file instead of this.
//
// options:
//   delimiter: 'auto' | 'comma' | 'semicolon' | 'tab'  (manual override)
//   decimal:   'auto' | 'dot' | 'comma'                (manual override)
//
// Returns:
//   {
//     schemaMeta,          // { schema, source, units, notes, raw } | null
//     delimiter,           // the character actually used: ',' | ';' | '\t'
//     decimal,             // the convention actually used: '.' | ','
//     headers,              // string[]
//     rows,                // Array<Record<header, CellValue>>
//     rejected,             // Array<{ line, reason, raw }>  (1-based, header = line 1)
//   }
// CellValue is: number | string | null | { value: number, wasBelowDetection: true } | { value: number, wasOverLimit: true }
function parseDrillholeCSV(text, options) {
  const opts = options || {};
  const tokenized = parseDrillholeCSVTokens(text, opts);
  if (tokenized.shapeErrors && tokenized.shapeErrors.length) {
    return { schemaMeta: tokenized.schemaMeta, delimiter: tokenized.delimiter, decimal: '.', headers: tokenized.headers, rows: [], rejected: tokenized.rejected, shapeErrors: tokenized.shapeErrors };
  }
  if (!tokenized.headers.length) {
    return { schemaMeta: tokenized.schemaMeta, delimiter: tokenized.delimiter, decimal: '.', headers: [], rows: [], rejected: [] };
  }
  const decimal = detectDecimalConvention(tokenized.tokenRows, opts.decimal);
  return coerceTokenRows(tokenized, decimal);
}

// ── Thin adapters: each phase's CURRENT contract (Temuan 1), unchanged.
// The point of these is that when a phase is routed through
// parseDrillholeCSV() (Commits #4-6), its own downstream code does not have
// to change -- only what feeds it does. Do not "improve" a phase's shape
// here; that is a different, larger decision the plan deliberately did not
// make (see Temuan 1: "jangan diam-diam menyeragamkan bentuknya"). ──

// Core's shape: parseDrillholeCSV()'s `rows` already IS Array<Object> keyed
// by header -- named here only so a future caller reads intent, not because
// it transforms anything.
function parseResultToObjectRows(parsed) {
  return parsed.rows;
}

// Assay's shape: Array<Array<string>>, header row included at index 0,
// values stringified (Assay's parseCSV defers numeric coercion to a later
// stage -- see autodetectNumberFormat/_parseWithDecimal in Assay.html).
function parseResultToArrayRows(parsed) {
  const out = [parsed.headers.slice()];
  for (const row of parsed.rows) {
    out.push(parsed.headers.map(h => {
      const v = row[h];
      if (v === null || v === undefined) return '';
      if (typeof v === 'object') return String(v.value); // BDL marker
      return String(v);
    }));
  }
  return out;
}

// Resource's shape: { cols, rows } with rows as Array<Array<CellValue>>
// (numeric where coercible, matching Resource's existing 2-pass contract).
function parseResultToColsRows(parsed) {
  const rows = parsed.rows.map(row => parsed.headers.map(h => {
    const v = row[h];
    return (v !== null && typeof v === 'object') ? v.value : v;
  }));
  return { cols: parsed.headers.slice(), rows };
}

// Core's ACTUAL shape (Commit #6) -- correcting the assumption above ("Core's
// rows already IS Array<Object>, no transform needed") after running readCSV
// in production against real drillhole exports and inspecting its output.
// Core's own normalizeCell() never returns a CellValue -- it ALWAYS returns a
// string: a decimal-normalized numeric string ("572799.17"), an empty string
// for a null/BDL-missing token, or the original text unchanged. remapRows()
// and every downstream consumer (edit tracking, CSV re-export, the manual
// Column Mapping panel) depend on that string shape -- a native number is
// harmless (Number() round-trips it fine), but the { value, wasBelowDetection
// } BDL marker object is NOT: remapRows' own Number(v) coercion on it yields
// NaN and silently drops the value to null in a canonical numeric column, and
// its final verbatim-preserve pass for uncannonical columns would leak the
// object itself into the UI ("[object Object]"). This adapter re-derives
// readCSV's exact string contract from parse.js's typed CellValue instead.
function parseResultToCoreStringRows(parsed) {
  const outRows = parsed.rows.map(row => {
    const out = {};
    for (const h of parsed.headers) {
      const v = Object.prototype.hasOwnProperty.call(row, h) ? row[h] : undefined;
      if (v === null || v === undefined) _parseSetOwn(out, h, '');
      else if (typeof v === 'object') _parseSetOwn(out, h, String(v.value)); // BDL marker, halved
      else _parseSetOwn(out, h, String(v));
    }
    return out;
  });
  const rt = parsed && parsed.rows && parsed.rows._rawTokens;
  if (rt) _attachRawTokens(outRows, rt.headers, rt.tokenRows, rt.decimal);
  return outRows;
}

// One reading of a stored cell as a measurement. A missing cell (null,
// undefined or blank text) is NaN, never 0: Number(null) and Number('') are 0,
// which would count a missing sample as a zero grade or plot it at coordinate 0.
function cellNumber(v) {
  if (v === null || v === undefined) return NaN;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  return s === '' ? NaN : Number(s);
}

var _lastSchemaMeta = null, _lastRawComments = [];

function _extractTopcutLines(meta) {
  return meta && Array.isArray(meta.raw) ? meta.raw.filter(l => /^topcut:/i.test(l.trim())).map(l => l.trim().replace(/^topcut:\s*/i, '')) : [];
}

// Single shared parseCSV() owner for Assay (mode:'rows') and Resource
// (mode:'columns'). Phase defaults from OREBIT_BUILD_ID when omitted.
function parseCSV(text, opts) {
  const o = opts || {}, w = typeof window !== 'undefined' ? window : null;
  const col = (o.mode || (w && /^resource-/.test(w.OREBIT_BUILD_ID || '') ? 'columns' : 'rows')) === 'columns';
  const tokOpts = col ? o : { delimiter: o.delimiter || (typeof _delimiterMode !== 'undefined' && _delimiterMode) || 'auto', fileName: o.fileName || '' };
  const tok = parseDrillholeCSVTokens(text, tokOpts);
  if (tok.shapeErrors && tok.shapeErrors.length) {
    if (w) w._lastCsvShapeErrors = tok.shapeErrors;
    throw _makeCsvShapeError(tok.shapeErrors);
  }
  if (w) w._lastCsvShapeErrors = [];
  _lastSchemaMeta = tok.schemaMeta;
  if (w) { w._lastSchemaMeta = _lastSchemaMeta; w._lastRejected = tok.rejected || []; }
  if (!col) {
    if (w) w._detectedDelimiter = tok.delimiter === '\t' ? 'tab' : tok.delimiter === ';' ? 'semicolon' : 'comma';
    return tok.headers.length ? [tok.headers, ...tok.tokenRows] : [];
  }
  if (!tok.headers.length || !tok.tokenRows.length) throw new Error('CSV is empty or contains only a header');
  const ov = o.decimal || (w && w._p3NumberFormatMode) || 'auto', auto = detectDecimalConvention(tok.tokenRows, 'auto');
  if (w) w._p3DetectedDecimal = auto;
  const p = coerceTokenRowsToColumns(tok, ov === 'auto' ? auto : ov === 'dot' ? '.' : ',');
  p.upstreamTopcutLines = _extractTopcutLines({ raw: _lastRawComments });
  return p;
}
