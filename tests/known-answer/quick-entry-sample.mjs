import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.resolve(here, '../..');
const publicCore = path.join(publicRoot, 'phases/Core.html');
const isPublic = existsSync(publicCore);
const root = isPublic ? publicRoot : path.resolve(here, '../../..');
const corePath = isPublic ? publicCore : path.join(root, 'exe-wrapper/pywebview/phases/Core.html');
const sample = JSON.parse(readFileSync(path.join(root, 'src/assets/sample/core.json'), 'utf8'));
const source = JSON.parse(readFileSync(path.join(root, 'src/assets/sample/core-source.json'), 'utf8'));
const core = readFileSync(corePath, 'utf8');
const workflow = readFileSync(path.join(root, 'src/shared/ui/screening-workflow.js'), 'utf8');
const en = JSON.parse(readFileSync(path.join(root, 'src/locales/core/en.json'), 'utf8'));
const id = JSON.parse(readFileSync(path.join(root, 'src/locales/core/id.json'), 'utf8'));

assert.equal(sample.collar.length, 349, 'practice sample keeps its known missing collar');
assert.equal(source.collar.length, 350, 'ready sample uses the separate complete collar source');
assert.equal(sample.geology.length, 1368, 'practice sample keeps its known geology gaps');
assert.equal(source.geology.length, 1372, 'ready sample uses the separate complete geology source');
assert.ok(sample.assay.length > 0 && sample.assay.every(row => Number.isFinite(row.density) && row.density > 0),
  'sample assay carries positive density values for the ready example');

assert.equal(en['journey.entry.sample'], 'Start from sample');
assert.equal(id['journey.entry.sample'], 'Mulai dari contoh');
assert.equal(en['journey.entry.project'], 'Continue a project');
assert.equal(id['journey.entry.project'], 'Lanjutkan proyek');

assert.match(core, /const sample = practice \? SAMPLE_DATA : SAMPLE_SOURCE_DATA;/,
  'practice remains opt-in while the default selects the complete source tables');
assert.match(core, /STATE\.survey = SAMPLE_DATA\.survey\.map/);
assert.match(core, /STATE\.assay = SAMPLE_DATA\.assay\.map/);
assert.match(workflow, /const sampleReady=.*_coreAnalysisReady\(\).*OrebitQuickRun\?\.available\(\)/);
assert.match(workflow, /button\(window\.__t\('core\.check\.estimateSample'\),'next',\(\)=>coreQuickEstimate\(\)\)/,
  'the ready-sample entry hands off to the existing quick-run owner');

const start = workflow.indexOf('  function dashboard(');
const bodyStart = workflow.indexOf('{', start);
let depth = 0, end = bodyStart;
for (; end < workflow.length; end++) {
  if (workflow[end] === '{') depth++;
  if (workflow[end] === '}' && --depth === 0) { end++; break; }
}
const dashboardSource = `(${workflow.slice(start, end).trim().replace(/^function dashboard/, 'function')})`;

function runCase({
  mode = 'quick',
  isSample = false,
  repairCandidate = false,
  analysisReady = false,
  quickAvailable = true,
  applyResult = true,
  first = 2,
  resume = false,
} = {}) {
  const calls = [];
  const runDashboard = vm.runInNewContext(dashboardSource, {
    window: {
      __isSampleData: () => isSample,
      __t: key => key,
      OrebitQuickRun: { available: () => quickAvailable },
      OrebitCoreRepair: {
        candidate: () => (repairCandidate ? { id: 'missing-table:collar' } : null),
        armQuickReturn: () => calls.push('armQuickReturn'),
        disarmQuickReturn: () => calls.push('disarmQuickReturn'),
        applySource: async () => { calls.push('applySource'); return applyResult; },
      },
      resetToSample: opts => calls.push(['resetToSample', opts]),
      openProjectManager: () => calls.push('project'),
    },
    document: {
      createElement: () => ({ dataset: {}, classList: { add() {} }, append() {}, setAttribute() {}, addEventListener(type, fn) { this.click = fn; } }),
      body: { classList: { add() {} } },
    },
    localStorage: { getItem: key => (key === 'orebit.journeyMode.v1' ? mode : null) },
    _coreAnalysisReady: () => analysisReady,
    node: (tag, content, cls) => ({
      tag, textContent: content, className: cls, dataset: {}, children: [],
      append(...items) { this.children.push(...items); }, setAttribute() {}, querySelector() { return null; },
    }),
    button: (title, role, fn) => ({ textContent: title, dataset: { actionRole: role }, click: fn }),
    tr: (key, vals) => (vals?.stage ? `${key}:${vals.stage}` : key),
    label: n => `stage-${n}`,
    assay: () => false,
    resource: () => false,
    related: () => ({ tag: 'related' }),
    coreQuickEstimate: () => calls.push('estimate'),
    computeMerge: () => calls.push('computeMerge'),
    navigate: n => calls.push(`navigate:${n}`),
  });
  const panel = { children: [], querySelector() { return null; }, prepend(item) { this.children.unshift(item); } };
  const entry = runDashboard(panel, 'insight', 'purpose', first, resume);
  const actions = entry.children.find(child => child.className === 'workflow-actions').children;
  const action = name => actions.find(item => item.dataset.dashboardAction === name);
  return { actions, action, calls };
}

// (a) Empty session (first=2, resume=false, !__isSampleData()): Import + Start from sample + Continue project; zero side effects on render
for (const mode of ['quick', 'detailed']) {
  const empty = runCase({ mode, isSample: false, first: 2, resume: false });
  assert.deepEqual(empty.calls, [], `${mode} empty render must not reset, compute, or record approval`);
  assert.equal(empty.actions.filter(a => a.dataset.actionRole === 'next').length, 1, `${mode} empty has one primary`);
  assert.equal(empty.action('import')?.dataset.actionRole, 'next');
  assert.equal(empty.action('sample')?.dataset.actionRole, 'inspect');
  assert.equal(empty.action('sample')?.textContent, 'journey.entry.sample');
  assert.equal(empty.action('project')?.dataset.actionRole, 'inspect');
  assert.equal(empty.action('estimate-sample'), undefined);
  assert.equal(empty.action('repair-sample'), undefined);
  assert.equal(empty.action('resume'), undefined);

  empty.action('sample').click();
  assert.deepEqual(JSON.parse(JSON.stringify(empty.calls)), [['resetToSample', { practice: false }]], `${mode} Start from sample invokes real ready-sample loader`);
  empty.calls.length = 0;
  empty.action('import').click();
  assert.deepEqual(empty.calls, ['navigate:2']);
  empty.calls.length = 0;
  empty.action('project').click();
  assert.deepEqual(empty.calls, ['project']);
}

// (b) Uploaded project in Quick mode (!__isSampleData()): retains Resume / Start alongside Import and Continue project
const uploadedResume = runCase({ mode: 'quick', isSample: false, analysisReady: true, first: 7, resume: true });
assert.deepEqual(uploadedResume.calls, [], 'uploaded Quick resume render must not compute or reset');
assert.equal(uploadedResume.actions.filter(a => a.dataset.actionRole === 'next').length, 1);
assert.equal(uploadedResume.action('resume')?.dataset.actionRole, 'next');
assert.equal(uploadedResume.action('resume')?.textContent, 'resume:stage-7');
assert.equal(uploadedResume.action('import')?.dataset.actionRole, 'inspect');
assert.equal(uploadedResume.action('project')?.dataset.actionRole, 'inspect');
assert.equal(uploadedResume.action('sample'), undefined);
assert.equal(uploadedResume.action('estimate-sample'), undefined);
uploadedResume.action('resume').click();
assert.deepEqual(uploadedResume.calls, ['navigate:7'], 'Quick uploaded project Resume opens its last active stage');

const uploadedImportResume = runCase({ mode: 'quick', isSample: false, analysisReady: false, first: 2, resume: true });
assert.deepEqual(uploadedImportResume.calls, []);
assert.equal(uploadedImportResume.action('resume')?.dataset.actionRole, 'next');
assert.equal(uploadedImportResume.action('resume')?.textContent, 'resume:stage-2');
assert.equal(uploadedImportResume.action('import'), undefined, 'Resume Import does not duplicate Import');
assert.equal(uploadedImportResume.action('sample'), undefined, 'Loaded data with resume=true does not offer Start from sample');
assert.equal(uploadedImportResume.action('project')?.dataset.actionRole, 'inspect');

const uploadedFresh = runCase({ mode: 'quick', isSample: false, analysisReady: true, first: 7, resume: false });
assert.deepEqual(uploadedFresh.calls, []);
assert.equal(uploadedFresh.action('start')?.dataset.actionRole, 'next');
assert.equal(uploadedFresh.action('import')?.dataset.actionRole, 'inspect');
assert.equal(uploadedFresh.action('project')?.dataset.actionRole, 'inspect');

// (c) Detailed mode (orebit.journeyMode.v1='detailed'): retains Start/Resume + Import + Continue project
const detailedStart = runCase({ mode: 'detailed', isSample: true, analysisReady: true, first: 7, resume: false });
assert.deepEqual(detailedStart.calls, [], 'Detailed render must not reset or compute');
assert.equal(detailedStart.action('start')?.dataset.actionRole, 'next');
assert.equal(detailedStart.action('import')?.dataset.actionRole, 'inspect');
assert.equal(detailedStart.action('project')?.dataset.actionRole, 'inspect');
assert.equal(detailedStart.action('estimate-sample'), undefined);
detailedStart.action('start').click();
assert.deepEqual(detailedStart.calls, ['navigate:7']);

const detailedResume = runCase({ mode: 'detailed', isSample: false, analysisReady: true, first: 11, resume: true });
assert.deepEqual(detailedResume.calls, []);
assert.equal(detailedResume.action('resume')?.dataset.actionRole, 'next');
assert.equal(detailedResume.action('resume')?.textContent, 'resume:stage-11');
assert.equal(detailedResume.action('import')?.dataset.actionRole, 'inspect');
assert.equal(detailedResume.action('project')?.dataset.actionRole, 'inspect');
detailedResume.action('resume').click();
assert.deepEqual(detailedResume.calls, ['navigate:11']);

// (d) Ready built-in sample vs blocked practice sample in Quick mode
const readySample = runCase({ mode: 'quick', isSample: true, repairCandidate: false, analysisReady: true, quickAvailable: true, first: 7, resume: true });
assert.deepEqual(readySample.calls, [], 'ready sample render must not compute');
assert.ok(readySample.action('estimate-sample') && readySample.action('import') && readySample.action('project'));
assert.equal(readySample.action('estimate-sample').dataset.actionRole, 'next');
assert.equal(readySample.action('import').dataset.actionRole, 'inspect');
assert.equal(readySample.action('repair-sample'), undefined);
readySample.action('estimate-sample').click();
assert.deepEqual(readySample.calls, ['estimate'], 'ready sample calls the existing estimate owner');
readySample.calls.length = 0;
readySample.action('import').click();
assert.deepEqual(readySample.calls, ['navigate:2'], 'user data opens the existing import stage');
readySample.calls.length = 0;
readySample.action('project').click();
assert.deepEqual(readySample.calls, ['project'], 'saved projects open the existing project manager');

const blockedSample = runCase({ mode: 'quick', isSample: true, repairCandidate: true, analysisReady: false, quickAvailable: true, first: 7, resume: false });
assert.deepEqual(blockedSample.calls, [], 'blocked practice sample render must not repair or compute');
assert.equal(blockedSample.action('repair-sample')?.dataset.actionRole, 'next');
assert.equal(blockedSample.action('import')?.dataset.actionRole, 'inspect');
assert.equal(blockedSample.action('project')?.dataset.actionRole, 'inspect');
assert.equal(blockedSample.action('estimate-sample'), undefined);

assert.match(workflow, /journey\.entry\.project/);
assert.match(workflow, /journey\.entry\.sample/);

console.log('PASS: sample data, empty session, uploaded Quick resume, Detailed mode, and ready/blocked sample actions');
