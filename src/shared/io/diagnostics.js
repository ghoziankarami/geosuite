// Structured geological field diagnostics (WP-95, PDF Audit Batch 2).
// Classic script, no export -- inlined into Core by build/build.mjs, same
// convention as parse.js/grades.js/columns.js. Unit-tested from Node via vm
// in tests/geosuite/known-answer/diagnostics-catalog.mjs.
//
// PRIVACY CONTRACT: formatDiagnosticSummary() is the only exporter. It emits
// app version, module/stage, row counts, delimiter/decimal settings and
// per-code counts. It never copies hole IDs, coordinates, assay grades or
// local file paths, even when the caller passes raw validation findings.
// Counts are derived from the code allowlist below, never from free text.

(function (root) {
  'use strict';

  var CATALOG = {
    'GEO-IMP-001': {
      severity: 'error', module: 'Core', stage: '02-import',
      message: {
        en: 'The file could not be read as a delimited text table.',
        id: 'Berkas tidak dapat dibaca sebagai tabel teks berdelimiter.'
      },
      remediation: {
        en: 'Save the file as UTF-8 CSV with one header row, then import it again.',
        id: 'Simpan berkas sebagai CSV UTF-8 dengan satu baris judul, lalu impor ulang.'
      }
    },
    'GEO-IMP-002': {
      severity: 'error', module: 'Core', stage: '02-import',
      message: {
        en: 'Mixed delimiter or decimal conventions were detected in one file.',
        id: 'Konvensi pemisah kolom atau desimal bercampur dalam satu berkas.'
      },
      remediation: {
        en: 'Use one delimiter and one decimal separator per file; split mixed exports before importing.',
        id: 'Gunakan satu pemisah kolom dan satu pemisah desimal per berkas; pisahkan ekspor campuran sebelum impor.'
      }
    },
    'GEO-IMP-003': {
      severity: 'error', module: 'Core', stage: '02-import',
      message: {
        en: 'A required column is missing or could not be mapped.',
        id: 'Kolom wajib tidak ada atau tidak dapat dipetakan.'
      },
      remediation: {
        en: 'Restore the required headers or assign the matching source column in Import Options.',
        id: 'Pulihkan judul kolom wajib atau petakan kolom sumber yang sesuai di Opsi Impor.'
      }
    },
    'GEO-IMP-004': {
      severity: 'warning', module: 'Core', stage: '02-import',
      message: {
        en: 'Negative grade values were flagged as below-detection candidates for explicit review.',
        id: 'Nilai kadar negatif ditandai sebagai kandidat di bawah batas deteksi untuk ditinjau secara eksplisit.'
      },
      remediation: {
        en: 'Review the laboratory detection-limit convention and choose the BDL handling explicitly.',
        id: 'Tinjau konvensi batas deteksi laboratorium dan pilih penanganan BDL secara eksplisit.'
      }
    },
    'GEO-VAL-001': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Duplicate collar hole ID: one hole has more than one collar record.',
        id: 'ID lubang collar ganda: satu lubang memiliki lebih dari satu catatan collar.'
      },
      remediation: {
        en: 'Keep the verified collar row and delete or correct the duplicate.',
        id: 'Pertahankan baris collar yang terverifikasi dan hapus atau koreksi duplikatnya.'
      }
    },
    'GEO-VAL-002': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Orphan hole ID: a table references a hole that has no collar record.',
        id: 'ID lubang yatim: suatu tabel merujuk lubang tanpa catatan collar.'
      },
      remediation: {
        en: 'Add the verified collar or correct the hole ID in the affected table.',
        id: 'Tambahkan collar terverifikasi atau koreksi ID lubang pada tabel terkait.'
      }
    },
    'GEO-VAL-003': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'A measured survey value is missing or outside its valid range (dip -90 to 90, azimuth 0 to 360).',
        id: 'Nilai survei terukur kosong atau di luar rentang sah (dip -90 sampai 90, azimut 0 sampai 360).'
      },
      remediation: {
        en: 'Enter the measured depth, dip and azimuth from the survey source.',
        id: 'Isi kedalaman, dip, dan azimut terukur dari sumber survei.'
      }
    },
    'GEO-VAL-004': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Invalid interval depth: FROM or TO is missing, FROM is negative, or TO is not greater than FROM.',
        id: 'Kedalaman interval tidak sah: FROM atau TO kosong, FROM negatif, atau TO tidak lebih besar dari FROM.'
      },
      remediation: {
        en: 'Enter measured FROM and TO depths with TO strictly greater than FROM; do not estimate missing values.',
        id: 'Isi kedalaman FROM dan TO terukur dengan TO harus lebih besar dari FROM; jangan menebak nilai yang kosong.'
      }
    },
    'GEO-VAL-005': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Interval overlap: the same depth range is sampled twice.',
        id: 'Tumpang tindih interval: rentang kedalaman yang sama tersampel dua kali.'
      },
      remediation: {
        en: 'Split or trim the intervals so each depth appears in exactly one sample.',
        id: 'Pisahkan atau potong interval agar setiap kedalaman muncul pada tepat satu sampel.'
      }
    },
    'GEO-VAL-006': {
      severity: 'warning', module: 'Core', stage: '07-validation',
      message: {
        en: 'Depth gap: unsampled ground remains between two consecutive intervals.',
        id: 'Celah kedalaman: ada bagian tak tersampel di antara dua interval berurutan.'
      },
      remediation: {
        en: 'Confirm the gap is real; keep it recorded rather than inventing a grade.',
        id: 'Pastikan celah itu nyata; catat apa adanya dan jangan mengarang kadar.'
      }
    },
    'GEO-VAL-007': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'A depth lies beyond the maximum depth declared for the hole.',
        id: 'Suatu kedalaman melebihi kedalaman maksimum yang dideklarasikan untuk lubang.'
      },
      remediation: {
        en: 'Verify the final depth and correct the interval or survey station.',
        id: 'Verifikasi kedalaman akhir dan koreksi interval atau stasiun survey.'
      }
    },
    'GEO-VAL-008': {
      severity: 'warning', module: 'Core', stage: '07-validation',
      message: {
        en: 'A collar has no measured directional survey.',
        id: 'Suatu collar tidak memiliki survey arah terukur.'
      },
      remediation: {
        en: 'Import the measured survey or explicitly exclude the hole from analysis.',
        id: 'Impor survey terukur atau kecualikan lubang tersebut secara eksplisit dari analisis.'
      }
    },
    'GEO-VAL-009': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Survey stations at the same depth conflict, or consecutive directions are opposite.',
        id: 'Stasiun survei pada kedalaman yang sama saling bertentangan, atau arah berurutan berlawanan.'
      },
      remediation: {
        en: 'Compare the station depths and directions with the source; the affected trace stays blocked until corrected.',
        id: 'Bandingkan kedalaman dan arah stasiun dengan sumber; lintasan terdampak tetap tertahan sampai dikoreksi.'
      }
    },
    'GEO-VAL-010': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'A measured collar value is missing, non-numeric, or negative.',
        id: 'Nilai collar terukur kosong, bukan angka, atau negatif.'
      },
      remediation: {
        en: 'Correct the highlighted collar values from the surveyed source; do not guess coordinates or depth.',
        id: 'Koreksi nilai collar yang ditandai dari sumber survei; jangan menebak koordinat atau kedalaman.'
      }
    },
    'GEO-VAL-011': {
      severity: 'warning', module: 'Core', stage: '07-validation',
      message: {
        en: 'A collar hole has no assay or geology records.',
        id: 'Suatu lubang collar tidak memiliki catatan assay atau geologi.'
      },
      remediation: {
        en: 'Import the matching source table or confirm the hole genuinely has no such records.',
        id: 'Impor tabel sumber yang sesuai atau pastikan lubang memang tidak memiliki catatan tersebut.'
      }
    },
    'GEO-VAL-012': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Collar coordinates look like latitude/longitude degrees, not projected metres.',
        id: 'Koordinat collar tampak berupa derajat lintang/bujur, bukan meter terproyeksi.'
      },
      remediation: {
        en: 'Verify the source CRS and reproject to metres; degrees cannot be mixed with depth in metres.',
        id: 'Verifikasi CRS sumber dan proyeksikan ke meter; derajat tidak dapat dicampur dengan kedalaman dalam meter.'
      }
    },
    'GEO-VAL-013': {
      severity: 'warning', module: 'Core', stage: '07-validation',
      message: {
        en: 'A collar has no final measured depth.',
        id: 'Suatu collar tidak memiliki kedalaman akhir terukur.'
      },
      remediation: {
        en: 'Enter the measured final depth if available; do not infer it from assay or survey extents.',
        id: 'Isi kedalaman akhir terukur bila tersedia; jangan menurunkannya dari rentang assay atau survei.'
      }
    },
    'GEO-VAL-014': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Measured interval coordinates are missing or invalid, so geometry cannot be calculated.',
        id: 'Koordinat interval terukur kosong atau tidak valid, sehingga geometri tidak dapat dihitung.'
      },
      remediation: {
        en: 'Map collar coordinates and survey angles, or supply verified interval midpoint XYZ; missing coordinates never become zero.',
        id: 'Petakan koordinat collar dan sudut survei, atau pasok XYZ titik tengah interval yang terverifikasi; koordinat kosong tidak menjadi nol.'
      }
    },
    'GEO-VAL-015': {
      severity: 'error', module: 'Core', stage: '07-validation',
      message: {
        en: 'Required fields are empty in a source table.',
        id: 'Field wajib kosong pada tabel sumber.'
      },
      remediation: {
        en: 'Fill the listed cells from verified source values, or correct the column mapping.',
        id: 'Isi sel yang tercantum dari nilai sumber terverifikasi, atau perbaiki pemetaan kolom.'
      }
    },
    'GEO-EST-001': {
      severity: 'warning', module: 'Resource', stage: '11-variogram',
      message: {
        en: 'Variogram pair count is too low for a reliable model.',
        id: 'Jumlah pasangan variogram terlalu rendah untuk model yang andal.'
      },
      remediation: {
        en: 'Increase the lag tolerance or composite support, or widen the search ranges.',
        id: 'Perbesar toleransi lag atau dukungan komposit, atau lebarkan rentang pencarian.'
      }
    },
    'GEO-EST-002': {
      severity: 'warning', module: 'Resource', stage: '12-estimate',
      message: {
        en: 'Block grid is oversized relative to the data spacing.',
        id: 'Grid blok terlalu besar dibandingkan jarak data.'
      },
      remediation: {
        en: 'Reduce the block size or add infill data before estimating.',
        id: 'Perkecil ukuran blok atau tambahkan data infill sebelum estimasi.'
      }
    },
    'GEO-EST-003': {
      severity: 'warning', module: 'Resource', stage: '12-estimate',
      message: {
        en: 'A high share of blocks could not be estimated.',
        id: 'Sebagian besar blok tidak dapat diestimasi.'
      },
      remediation: {
        en: 'Check search ellipsoid ranges, minimum samples and the domain limits.',
        id: 'Periksa rentang ellipsoid pencarian, jumlah sampel minimum dan batas domain.'
      }
    }
  };

  function createDiagnostic(code, ctx) {
    var entry = CATALOG[code];
    if (!entry) throw new Error('Unknown diagnostic code: ' + String(code));
    var context = ctx || {};
    var diagnostic = {
      code: code,
      severity: entry.severity,
      module: entry.module,
      stage: entry.stage,
      message: { en: entry.message.en, id: entry.message.id },
      remediation: { en: entry.remediation.en, id: entry.remediation.id }
    };
    if (context.table != null) diagnostic.table = context.table;
    if (context.holeId != null) diagnostic.holeId = context.holeId;
    if (context.row != null) diagnostic.row = context.row;
    return diagnostic;
  }

  // Maps the existing validation owner's finding codes to the catalog. Kept
  // here so the repair UI and the exporter cannot drift apart. Every code
  // emitted by _p1RunValidationChecks()/findings() has a meaning-preserving
  // mapping; a blocking finding must never fall through to "none".
  // GEO-IMP-001/002, GEO-VAL-007 and GEO-EST-* belong to the import and
  // Resource stage owners, not the Core validator, so they are intentionally
  // kept in the catalog without a mapping here.
  function diagnosticCodeFor(finding) {
    var code = finding && finding.code;
    var table = finding && finding.table;
    if (code === 'duplicate' && table === 'collar') return 'GEO-VAL-001';
    if (code === 'missing-collar') return 'GEO-VAL-002';
    if (code === 'directions') return 'GEO-VAL-009';
    if (code === 'measurement' && table === 'survey') return 'GEO-VAL-003';
    if (code === 'measurement' && (table === 'assay' || table === 'geology')) return 'GEO-VAL-004';
    if (code === 'measurement' && table === 'collar') return 'GEO-VAL-010';
    if (code === 'overlaps') return 'GEO-VAL-005';
    if (code === 'gaps') return 'GEO-VAL-006';
    if (code === 'missing-table' && table === 'survey') return 'GEO-VAL-008';
    if (code === 'missing-table' && (table === 'assay' || table === 'geology')) return 'GEO-VAL-011';
    if (code === 'bdl') return 'GEO-IMP-004';
    if (code === 'completeness') return 'GEO-VAL-015';
    if (code === 'crs') return 'GEO-VAL-012';
    if (code === 'final-depth') return 'GEO-VAL-013';
    if (code === 'geometry' || code === 'missing-input') return 'GEO-VAL-014';
    return null;
  }

  function delimiterName(value) {
    if (value === ',' || value === 'comma') return 'comma';
    if (value === ';' || value === 'semicolon') return 'semicolon';
    if (value === '\t' || value === 'tab') return 'tab';
    if (value === '|' || value === 'pipe') return 'pipe';
    if (value === 'auto') return 'auto-detect';
    return 'unknown';
  }

  function decimalName(value) {
    if (value === '.' || value === 'dot') return 'period (.)';
    if (value === ',' || value === 'comma') return 'comma (,)';
    return 'unknown';
  }

  function countDiagnostics(findings) {
    var counts = {};
    if (!Array.isArray(findings)) return counts;
    for (var i = 0; i < findings.length; i++) {
      var finding = findings[i];
      if (!finding) continue;
      var code = CATALOG[finding.code] ? finding.code : diagnosticCodeFor(finding);
      if (!code || !CATALOG[code]) continue;
      counts[code] = (counts[code] || 0) + 1;
    }
    return counts;
  }

  function safeVersion(value) {
    var text = String(value == null ? '' : value).replace(/^v/i, '');
    return /^[0-9][0-9A-Za-z._-]{0,19}$/.test(text) ? 'v' + text : 'unknown';
  }

  function safeModule(value) {
    return value === 'Core' || value === 'Assay' || value === 'Resource' ? value : 'unknown';
  }

  function safeStage(value) {
    var text = String(value == null ? '' : value);
    return /^[0-9]{2}-[a-z0-9-]{1,30}$/.test(text) ? text : 'unknown';
  }

  function rowLines(rows) {
    var parts = [];
    if (!rows || typeof rows !== 'object') return parts;
    var keys = Object.keys(rows).sort();
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var value = rows[key];
      if (!/^[a-z][a-z0-9_]{0,15}$/.test(key)) continue;
      if (typeof value !== 'number') continue;
      var count = Math.trunc(Number(value));
      if (!Number.isFinite(count) || count < 0) continue;
      parts.push(key + ' ' + count);
    }
    return parts;
  }

  function formatDiagnosticSummary(profile, findings, lang) {
    var safe = profile || {};
    var lines = ['### GeoSuite Diagnostic Summary'];
    lines.push('- App version: ' + safeVersion(safe.version));
    lines.push('- Module: ' + safeModule(safe.module));
    lines.push('- Stage: ' + safeStage(safe.stage));
    var rows = rowLines(safe.rowCounts);
    if (rows.length) lines.push('- Rows: ' + rows.join(', '));
    lines.push('- Delimiter: ' + delimiterName(safe.delimiter));
    lines.push('- Decimal separator: ' + decimalName(safe.decimal));
    lines.push('- Diagnostics:');
    var counts = countDiagnostics(findings);
    var codes = Object.keys(counts).sort();
    if (!codes.length) lines.push('  - none');
    for (var i = 0; i < codes.length; i++) lines.push('  - ' + codes[i] + ': ' + counts[codes[i]]);
    return lines.join('\n') + '\n';
  }

  var api = {
    CATALOG: CATALOG,
    createDiagnostic: createDiagnostic,
    diagnosticCodeFor: diagnosticCodeFor,
    countDiagnostics: countDiagnostics,
    formatDiagnosticSummary: formatDiagnosticSummary
  };
  root.OrebitDiagnostics = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
