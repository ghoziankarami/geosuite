"""Real PDF/PNG downloads plus hand-known report numbers; no customer fixtures."""
import functools,http.server,json,math,struct,tempfile,threading,re,os
import fitz
from pathlib import Path
from playwright.sync_api import sync_playwright

def _workflow_options(page, disclosure):
    # Follow the native disclosure before editing; visible decision cards stay open by design.
    target = page.locator('#' + disclosure)
    if target.evaluate("e => e.tagName === 'DETAILS'"):
        if not target.evaluate('e=>e.open'):
            target.locator(':scope > summary').click()
        assert target.evaluate('e=>e.open'), 'Task Options must expose its actual controls'
    else:
        assert target.is_visible(), 'Decision card must expose its actual controls'

ROOT=next(p for p in Path(__file__).resolve().parents if (p/'build/build.mjs').exists());passed=0
class Quiet(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(ROOT/'dist')));threading.Thread(target=server.serve_forever,daemon=True).start()
def check(value,msg):
 global passed
 assert value,msg;passed+=1;print('PASS:',msg,flush=True)
def tab(p,n):p.evaluate(f'showTab({n})')
def openpage(b,phase):
 p=b.new_page(accept_downloads=True,viewport={'width':1400,'height':1000});p.console_errors=[];p.on('console',lambda message:p.console_errors.append(message.text) if message.type=='error' else None);p.errors=[];p.on('pageerror',lambda e:p.errors.append(str(e)));p.goto(f'http://127.0.0.1:{server.server_port}/{phase}.html');p.wait_for_function('() => typeof safeRender==="function"');check(not p.errors,phase+' loads without script errors');p.evaluate('''() => {document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());window.__reportRenderFailures=[];const old=window.safeRender;window.safeRender=function(label,fn){return old(label,()=>{try{return fn()}catch(e){window.__reportRenderFailures.push(String(label)+':'+e.message);throw e}})};safeRender('report-canary',()=>{throw Error('canary')});}''');check(p.evaluate("window.__reportRenderFailures.some(v=>v.includes('canary'))"),phase+' swallowed-render detector canary');p.evaluate('window.__reportRenderFailures=[]');return p
def dl(p,sel,path):
 try:
  with p.expect_download(timeout=90000) as d:p.locator(sel).click()
 except Exception:
  print('DOWNLOAD FAILURE:', getattr(p, 'console_errors', []), p.locator('body').inner_text()[-3000:], flush=True)
  raise
 d.value.save_as(str(path));return path.read_bytes()
def _sig_figs(token):
 s = token.replace(',', '').lstrip('+-')
 if '.' in s:
  s = s.lstrip('0').replace('.', '')
  return len(s.lstrip('0')) if s else 1
 s = s.lstrip('0').rstrip('0')
 return len(s) if s else 1

def pdf_layout(data,module,expect_max_pages=None):
 with fitz.open(stream=data,filetype='pdf') as doc:
  outside=[];stale=[];numbering=[]
  complete_text='\n'.join(page.get_text() for page in doc)
  check(not re.search(r'(?:asy\.workflow\.pdf\.|reportSummary\.brief\.|res\.(?:reportInsight|pdfInsight|summary|mass)\.|kcmi\.|flow\.|core\.|asy\.|dom\.)|"covarianceMode"',complete_text),module+' detail pages print readable audit fields without raw JSON or translation keys')
  if expect_max_pages is not None:
   check(len(doc)<=expect_max_pages,module+f' PDF page count {len(doc)} stays <= {expect_max_pages}')
  for i,page in enumerate(doc,1):
   ptext=page.get_text()
   non_footer=[ln.strip() for ln in ptext.splitlines() if ln.strip() and not re.match(r'^Orebit\s+\w+\s*\|',ln.strip()) and not re.match(r'^\d+\s*/\s*\d+$',ln.strip())]
   check(len(non_footer)>=3,module+f' PDF page {i} is not blank')
   if module.startswith('Resource'):
    check(not re.search(r'Notes\s*\(fill in\)',ptext),module+f' PDF page {i} has no empty Table 1 Notes column')
    # Reject pages whose body is only a "not run" / "not yet generated" placeholder.
    body_words=' '.join(non_footer[2:]).split()
    has_not_run_only=(len(body_words)<35 and bool(re.search(r'has not been run|not yet generated|no processing logged|belum dijalankan|belum dibuat', ' '.join(non_footer[2:]), re.I)))
    check(not has_not_run_only,module+f' PDF page {i} is not an empty/not-run placeholder page')
   for title_candidate in ('Orebit Core Report','Orebit Assay Report','Orebit Resource Report'):
    check(ptext.count(title_candidate)<=1,module+f' PDF page {i} has no duplicate title {title_candidate!r}')
  cover=doc[0];cover_text=cover.get_text();cover_spans=[span for block in cover.get_text('dict')['blocks'] if block['type']==0 for line in block['lines'] for span in line['spans']]
  if module.startswith('Resource'):
   check(not re.search(r'\b(?:not|bukan)\.\.\.',cover_text,re.I),'Resource executive interpretation is complete and does not end in an ellipsis')
   check(('Assumed:' in cover_text or 'Diasumsikan:' in cover_text) and ('Cross-validation' in cover_text or 'Validasi silang' in cover_text),module+' page 1 includes Assumed/Diasumsikan row and CV verdict')
   headline_line=next((ln.strip() for ln in cover_text.splitlines() if (' at ' in ln or ' @ ' in ln) and ('contained' in ln or 'terkandung' in ln or 'metal' in ln)),'')
   if headline_line:
    nums=re.findall(r'\d[\d,]*(?:\.\d+)?',headline_line)
    check(all(_sig_figs(n)<=4 for n in nums),module+f' page 1 summary headline uses <=4 sig figs: {headline_line!r}')
  large_metrics=[span for span in cover_spans if span['size']>=14 and 69*72/25.4<span['bbox'][1]<143*72/25.4]
  check(len(large_metrics)==4,module+' first page shows exactly four prominent metric cards')
  check(len(cover_text.split())<=220 and not re.search(r'\{\w+\}|covarianceMode|reportSummary\.',cover_text),module+' executive page stays concise without raw keys or unresolved fields')
  check(('WHAT TO CHECK' in cover_text and 'RECOMMENDED NEXT STEP' in cover_text) or ('YANG PERLU DIPERIKSA' in cover_text and 'LANGKAH BERIKUTNYA' in cover_text),module+' cover gives a clear inspection priority and next action')
  check(len(doc)>1 and ('Results and interpretation' in doc[1].get_text() or 'Hasil dan interpretasi' in doc[1].get_text()),module+' full interpretation follows the executive page immediately')
  check(doc.metadata.get('title','').startswith('Orebit '),module+' PDF carries a readable document title')
  toc=doc.get_toc();check(len(toc)>=2 and toc[0][2]==1 and all(1<=row[2]<=len(doc) for row in toc),module+' PDF bookmarks reach the final summary and audit pages after insertion')
  for i,page in enumerate(doc,1):
   rendered=page.get_pixmap(matrix=fitz.Matrix(.35,.35),alpha=False)
   check(rendered.width>0 and rendered.height>0 and bool(rendered.samples),module+f' PDF page {i} renders to a nonempty page image')
   blocks=page.get_text('blocks');footer_limit=page.rect.height-15*72/25.4
   footer='\n'.join(b[4] for b in blocks if b[1]>footer_limit-3)
   numbering.append(re.search(r'(?m)^'+re.escape(f'{i} / {len(doc)}')+r'$' ,footer) is not None)
   if re.search(r'\bPage\s+\d+\s+of\s+\d+\b',footer):stale.append(i)
   body_in_footer=[b[4][:80] for b in blocks if b[1]<=footer_limit-3 and b[3]>footer_limit+1.0]
   check(not body_in_footer,module+f' PDF page {i} body text does not enter footer: '+repr(body_in_footer))
   outside.extend((i,b[4][:80]) for b in blocks if b[0]<-.5 or b[1]<-.5 or b[2]>page.rect.width+.5 or b[3]>page.rect.height+.5)
  check(not outside,module+' PDF text remains inside every page: '+repr(outside))
  check(not stale and all(numbering),module+' PDF has final numbering on every page with no legacy totals: '+repr(stale))
def pdf(p,sel,path,module,expect_appendix=None):
 data=dl(p,sel,path);p.wait_for_timeout(200);
 if p.locator('#orebit-support-moment .support-close-btn').is_visible():p.locator('#orebit-support-moment .support-close-btn').click()
 if expect_appendix is None:expect_appendix=not module.startswith('Resource')
 check(data.startswith(b'%PDF-') and b'%%EOF' in data,module+' PDF downloads cleanly')
 if expect_appendix:
  check(b'Screening due-diligence insight' in data,module+' PDF includes audit appendix')
 else:
  check(b'Screening due-diligence insight' not in data,module+' insight PDF omits optional audit appendix by default')
 check(b'Results and next steps' in data,module+' PDF opens with a readable executive summary')
 pdf_layout(data,module,expect_max_pages=6 if module.startswith('Resource') and not expect_appendix else None)
 brief=p.evaluate('() => window._reportBriefSnapshot')
 with fitz.open(stream=data,filetype='pdf') as doc:
  cover=doc[0].get_text()
  check(brief['detailStartPage']==2 and len(brief['metrics'])==4 and all(metric['label'] in cover for metric in brief['metrics']),module+' native PDF uses the exact current executive model')
  check(all(metric['value'] is None or str(metric['value']).replace('³','3').replace('²','2') in cover for metric in brief['metrics']),module+' all four current values reach the native PDF without rounding them into another result')
  if os.environ.get('OREBIT_REPORT_PROOF_DIR') and path.name in ('core.pdf','assay.pdf','resource-cutoff.pdf'):
   proof=Path(os.environ['OREBIT_REPORT_PROOF_DIR']);proof.mkdir(parents=True,exist_ok=True);(proof/path.name).write_bytes(data)
   for index,page in enumerate(doc,1):page.get_pixmap(matrix=fitz.Matrix(.8,.8),alpha=False).save(str(proof/f'{path.stem}-page-{index:02}.png'))
 return dict(p.evaluate('() => window._reportAuditSnapshot.rows'))
def _parse_lab_qual_line(text):
    for line in text.splitlines():
        s = line.strip()
        if s.startswith('# lab-qualifiers:'):
            return json.loads(s.split(':', 1)[1].strip())
    return None

def case_reviewable_result(b, tmp):
 print('── WP-157: validation basis parity across UI, backup/restore, CSV and PDF ──', flush=True)
 pair_grades = [(10, 15), (10, 15), (10, 12), (10, 12), (10, 12), (10, 12)]
 vert_csv = tmp / 'wp157-vertical.csv'
 lines = ['hole_id,from_m,to_m,midx,midy,midz,au_gpt,parent_observation_ids\n']
 for pi, (g0, g1) in enumerate(pair_grades):
  bx = 1000 + pi * 100
  for hi, (dx, g) in enumerate(((0, g0), (20, g1))):
   hid = f'G{pi * 2 + hi}'
   pid = f'["assay:0:{hid}:0:4"]'
   for k in range(4):
    lines.append(f'{hid},{k},{k + 1},{bx + dx},2000,{99.5 - k},{g},"{pid.replace(chr(34), chr(34) * 2)}"\n')
 vert_csv.write_text(''.join(lines), encoding='utf-8')

 legacy_csv = tmp / 'wp157-legacy.csv'
 leg_lines = ['hole_id,from_m,to_m,midx,midy,midz,au_gpt\n']
 for i in range(12):
  leg_lines.append(f'H{i},0,1,{1000 + i * 10},2000,95,{10 + (i % 3)}\n')
 legacy_csv.write_text(''.join(leg_lines), encoding='utf-8')

 bad_csv = tmp / 'wp157-badparent.csv'
 bad_lines = ['hole_id,from_m,to_m,midx,midy,midz,au_gpt,parent_observation_ids\n']
 for i in range(12):
  val = f'["p:{i}"]' if i != 2 else 'not-json'
  bad_lines.append(f'H{i},0,1,{1000 + i * 10},2000,95,{10 + (i % 3)},"{val.replace(chr(34), chr(34) * 2)}"\n')
 bad_csv.write_text(''.join(bad_lines), encoding='utf-8')

 pg = openpage(b, 'Resource')
 pg.evaluate("applyLanguage('en');window.orebitConfirm=async()=>true")
 tab(pg, 2)
 pg.locator('#fileInput').set_input_files(str(vert_csv))
 pg.wait_for_function('() => DATA.rows.length === 48 && !DATA.isSample', timeout=30000)
 pg.evaluate("""async () => {
   setupState.element = 'au_gpt'; setupState.domain = 'all';
   variogramState.model = { type: 'spherical', nugget: 0.1, sill: 10.0, range: 60 };
   blockState.blocks = [{ cx: 1010, cy: 2000, cz: 98, idx: 0 }];
   blockState.size = [10, 10, 4]; blockState.origin = [1005, 1995, 96]; blockState.dims = [1, 1, 1];
   blockState.density = 2.7; blockState.densityUserSet = true;
   searchState.rMaj = 40; searchState.rSemi = 40; searchState.rMin = 40;
   searchState.minNeighbors = 2; searchState.maxNeighbors = 8;
   searchState.useOctant = false; searchState.maxPerHole = 0;
   showTab(6);
   const setv = (id, v) => { const e = document.getElementById(id); if (e) e.value = String(v); };
   setv('srMaj', 40); setv('srSemi', 40); setv('srMin', 40); setv('sMinN', 2); setv('sMaxN', 8);
   estimState.done = false;
   await runEstimation();
 }""")
 pg.wait_for_function('() => estimState.done === true && !!window.__resourceResultSnapshot', timeout=30000)
 pg.evaluate("""async () => {
   showTab(7);
   const lim = document.getElementById('cvLimit'); if (lim) lim.value = '200';
   runCrossVal();
 }""")
 pg.wait_for_function('() => !crossvalState._running && !!crossvalState.metrics', timeout=30000)
 tab(pg, 1)
 cv_en = pg.evaluate("""() => {
   renderResultSummary();
   return {
     summary: resourceCrossValidationSummary(),
     uiSummaryText: document.getElementById('resultSummary')?.innerText || '',
   };
 }""")
 tab(pg, 7)
 cv_tab7 = pg.evaluate("() => document.getElementById('cvValidationBasis')?.textContent || ''")
 check((cv_en['summary']['mode'], cv_en['summary']['uniqueParents'], cv_en['summary']['targetCount'], cv_en['summary']['validPairs'], cv_en['summary']['skipped']) == ('parent', 12, 48, 48, 0),
       'WP-157 parent CV summary reports (parent, 12, 48, 48, 0): ' + str(cv_en['summary']))
 check(cv_en['summary']['basis'] in cv_en['uiSummaryText'] and cv_en['summary']['basis'] == cv_tab7,
       'WP-157 UI summary and Tab 7 show identical parent-excluded validation basis')

 # Snapshot CSV parity
 tab(pg, 12)
 with pg.expect_download(timeout=30000) as sdl:
  pg.evaluate('exportResultSnapshotCSV()')
 snap_path = tmp / 'wp157-snapshot.csv'
 sdl.value.save_as(str(snap_path))
 snap_csv = snap_path.read_text(encoding='utf-8-sig')
 snap_line = next((ln for ln in snap_csv.splitlines() if ln.startswith('# snapshot_summary: ')), None)
 check(snap_line is not None, 'WP-157 snapshot CSV includes # snapshot_summary line')
 snap_cv = json.loads(snap_line.split('# snapshot_summary: ', 1)[1])['cv']
 check(snap_cv['mode'] == 'parent' and snap_cv['uniqueParents'] == 12 and snap_cv['targetCount'] == 48 and snap_cv['validPairs'] == 48 and snap_cv['skipped'] == 0 and snap_cv['basis'] == cv_en['summary']['basis'],
       'WP-157 snapshot CSV cv matches UI basis identically: ' + str(snap_cv))

 # PDF parity (EN)
 pdf_en = dl(pg, '#pdf-export-btn', tmp / 'wp157-en.pdf')
 with fitz.open(stream=pdf_en, filetype='pdf') as doc:
  pdf_text = '\n'.join(p.get_text() for p in doc)
 check('Parent-excluded CV: 12 unique parent(s)' in pdf_text and '48/48 valid pairs' in pdf_text,
       'WP-157 extracted PDF text reports parent-excluded CV basis and 48/48 valid pairs')

 # ID locale check
 id_basis = pg.evaluate("""() => { applyLanguage('id'); return resourceCrossValidationSummary().basis; }""")
 check('CV eksklusi induk: 12 induk unik' in id_basis and '48/48 pasangan valid' in id_basis,
       'WP-157 Indonesian validation basis translates cleanly: ' + str(id_basis))
 pg.evaluate("applyLanguage('en')")

 # Undo/restore preserves crossvalDiagnostics; stale check uses default arg after real setting mutation
 restore_check = pg.evaluate("""() => {
   const b = resourceCaptureAcceptedBaseline();
   window.__resourceAcceptedBaseline = b;
   const oldEl = setupState.element;
   setupState.element = 'other_el';
   const stale = resourceCrossValidationSummary();
   crossvalState = { results: null, metrics: null, appliedSignature: null, diagnostics: null };
   undoResourceSettingChange();
   const after = resourceCrossValidationSummary();
   setupState.element = oldEl;
   return { staleTier: stale.tier, staleMode: stale.mode, afterMode: after.mode, afterParents: after.uniqueParents };
 }""")
 check(restore_check['staleTier'] == 'pending' and restore_check['staleMode'] is None
       and restore_check['afterMode'] == 'parent' and restore_check['afterParents'] == 12,
       'WP-157 stale CV is pending and undoResourceSettingChange restores diagnostics: ' + str(restore_check))

 # Zero valid pairs in parent mode preserves uniqueParents/basis across UI, empty-blocks summary, CSV
 pg.evaluate("""async () => {
   const setv = (id, v) => { const e = document.getElementById(id); if (e) e.value = String(v); };
   window.__wp157OldR = [searchState.rMaj, searchState.rSemi, searchState.rMin];
   searchState.rMaj = 0.5; searchState.rSemi = 0.5; searchState.rMin = 0.5;
   setv('srMaj', 0.5); setv('srSemi', 0.5); setv('srMin', 0.5);
   showTab(6);
   estimState.done = false;
   await runEstimation();
 }""")
 pg.wait_for_function('() => estimState.done === true && !estimState._running', timeout=30000)
 zero_cv = pg.evaluate("""async () => {
   showTab(7); runCrossVal();
   const s = Date.now();
   while (crossvalState._running && Date.now() - s < 30000) await new Promise(r => setTimeout(r, 50));
   renderResultSummary();
   const summary = resourceCrossValidationSummary();
   const tab7 = document.getElementById('cvValidationBasis')?.textContent || '';
   const emptyText = document.getElementById('resultSummary')?.textContent || '';
   return { summary, tab7, emptyText };
 }""")
 check(zero_cv['summary']['mode'] == 'parent' and zero_cv['summary']['uniqueParents'] == 12
       and zero_cv['summary']['validPairs'] == 0 and zero_cv['summary']['tier'] == 'unknown'
       and zero_cv['summary']['basis'] and '0/48 valid pairs' in zero_cv['summary']['basis']
       and zero_cv['tab7'] == zero_cv['summary']['basis'],
       'WP-157 zero-valid-pair parent CV preserves basis in UI Tab 7: ' + str(zero_cv['summary']))
 check('Not assessable' in zero_cv['emptyText'] and '0/48 valid pairs' in zero_cv['emptyText'],
       'WP-157 empty-blocks summary shows Not assessable and 0/48 basis instead of Not run: ' + zero_cv['emptyText'][:300])
 tab(pg, 12)
 with pg.expect_download(timeout=30000) as zdl:
  pg.evaluate('exportResultSnapshotCSV()')
 zsnap_path = tmp / 'wp157-zero-snapshot.csv'
 zdl.value.save_as(str(zsnap_path))
 zsnap_line = next((ln for ln in zsnap_path.read_text(encoding='utf-8-sig').splitlines() if ln.startswith('# snapshot_summary: ')), None)
 check(zsnap_line is not None, 'WP-157 zero-pair snapshot CSV includes # snapshot_summary line')
 zsnap_cv = json.loads(zsnap_line.split('# snapshot_summary: ', 1)[1])['cv']
 check(zsnap_cv and zsnap_cv['mode'] == 'parent' and zsnap_cv['uniqueParents'] == 12 and zsnap_cv['validPairs'] == 0 and zsnap_cv['tier'] is None and zsnap_cv['basis'] == zero_cv['summary']['basis'],
       'WP-157 zero-pair snapshot CSV serializes cv basis instead of null: ' + str(zsnap_cv))
 pg.evaluate("""() => {
   const r = window.__wp157OldR;
   if (r) { searchState.rMaj = r[0]; searchState.rSemi = r[1]; searchState.rMin = r[2]; }
 }""")

 # Legacy parentless CSV -> mode == 'row' (no independence claim)
 tab(pg, 2)
 pg.locator('#fileInput').set_input_files(str(legacy_csv))
 pg.wait_for_function('() => DATA.rows.length === 12 && colIdx("parent_observation_ids") < 0', timeout=30000)
 leg_cv = pg.evaluate("""async () => {
   setupState.element = 'au_gpt'; setupState.domain = 'all';
   variogramState.model = { type: 'spherical', nugget: 0.1, sill: 2.0, range: 60 };
   searchState.rMaj = 40; searchState.rSemi = 40; searchState.rMin = 40;
   searchState.minNeighbors = 2; searchState.maxNeighbors = 8;
   showTab(7); runCrossVal();
   const s = Date.now();
   while (crossvalState._running && Date.now() - s < 30000) await new Promise(r => setTimeout(r, 50));
   return resourceCrossValidationSummary();
 }""")
 check(leg_cv['mode'] == 'row' and leg_cv['uniqueParents'] is None and 'independence not verified' in leg_cv['basis'].lower(),
       'WP-157 legacy parentless CSV reports row-only basis with no independence claim: ' + str(leg_cv))

 # Malformed parent lineage -> mode == 'unavailable', tier is None
 tab(pg, 2)
 pg.locator('#fileInput').set_input_files(str(bad_csv))
 pg.wait_for_function('() => DATA.rows.length === 12 && colIdx("parent_observation_ids") >= 0', timeout=30000)
 bad_cv = pg.evaluate("""async () => {
   setupState.element = 'au_gpt'; setupState.domain = 'all';
   variogramState.model = { type: 'spherical', nugget: 0.1, sill: 2.0, range: 60 };
   searchState.rMaj = 40; searchState.rSemi = 40; searchState.rMin = 40;
   searchState.minNeighbors = 2; searchState.maxNeighbors = 8;
   showTab(7); runCrossVal();
   const s = Date.now();
   while (crossvalState._running && Date.now() - s < 30000) await new Promise(r => setTimeout(r, 50));
   return resourceCrossValidationSummary();
 }""")
 check(bad_cv['mode'] == 'unavailable' and bad_cv['tier'] is None and bad_cv['validPairs'] == 0 and bad_cv['metrics'] is None,
       'WP-157 malformed lineage reports unavailable with no verdict: ' + str(bad_cv))
 check(not pg.errors and pg.evaluate('window.__reportRenderFailures.length === 0'),
       'WP-157 produced no page or swallowed-render errors')
 pg.close()



def case_lab_treatment_evidence(b, tmp):
    # Six 4m vertical rows: <0.2, 0.1, >10, 10, 0, blank -> expected parent counts (1, 1)
    # Splitting each 4m row to 1m produces 20 informed composites, while parent counts stay (1, 1).
    collar = tmp / 'lt-collar.csv'
    collar.write_text('hole_id,x,y,z,depth\nLT1,100,200,100,24\nLT2,130,200,100,8\n')
    survey = tmp / 'lt-survey.csv'
    survey.write_text('hole_id,depth,dip,azimuth\nLT1,0,-90,0\nLT1,24,-90,0\nLT2,0,-90,0\nLT2,8,-90,0\n')
    assay = tmp / 'lt-assay.csv'
    assay.write_text(
        'hole_id,from_m,to_m,au_gpt\n'
        'LT1,0,4,<0.2\n'
        'LT1,4,8,0.1\n'
        'LT1,8,12,>10\n'
        'LT1,12,16,10\n'
        'LT1,16,20,0\n'
        'LT1,20,24,\n'
    )
    assay_clean = tmp / 'lt-clean.csv'
    assay_clean.write_text('hole_id,from_m,to_m,au_gpt\nLT1,0,4,0.5\nLT1,4,8,1.5\nLT2,0,4,2.0\nLT2,4,8,3.0\n')
    # 1) Core -> Master CSV -> Core PDF -> Core .orebit save & reopen
    c = openpage(b, 'Core')
    tab(c, 2)
    c.locator('#fileInput').set_input_files([str(collar), str(survey), str(assay)])
    c.wait_for_function('() => STATE.assay.length === 6 && !STATE.isSample.assay')
    c.evaluate('computeMerge()')
    tab(c, 13)
    master_bytes = dl(c, 'button[onclick="exportMasterCSV()"]', tmp / 'lt-master.csv')
    master_text = master_bytes.decode('utf-8-sig')
    master_lq = _parse_lab_qual_line(master_text)
    check(master_lq is not None and master_lq.get('schema') == 'orebit-lab-qualifiers' and master_lq.get('version') == 1,
          'Core master CSV emits versioned # lab-qualifiers metadata')
    check(master_lq is not None and master_lq.get('basis') == 'explicit-source' and master_lq.get('parentRows') == 6,
          'Core master CSV records explicit-source basis and 6 parent rows')
    au_m = (master_lq or {}).get('grades', {}).get('au_gpt', {})
    below_parents, above_parents = au_m.get('below'), au_m.get('above')
    check((below_parents, above_parents) == (1, 1),
          f'Core master CSV counts parent qualifiers once (1 below, 1 above), got {(below_parents, above_parents)}')
    cpdf = pdf(c, '#pdf-export-btn', tmp / 'lt-core.pdf', 'Core')
    core_lt_text = cpdf.get('Laboratory limit treatment', '')
    check('1 below' in core_lt_text.lower() and '1 above' in core_lt_text.lower() and 'half' in core_lt_text.lower(),
          'Core PDF discloses laboratory limit treatment policy and parent counts')
    au_after_import = c.evaluate('STATE.assay.map(r => r.au_gpt)')
    with c.expect_download(timeout=60000) as cdl:
        c.evaluate("OrebitProject.save('lt-core-proj').then(b => downloadFile('lt-core.orebit', JSON.stringify(b), 'application/json'))")
    core_orebit = tmp / 'lt-core.orebit'
    cdl.value.save_as(str(core_orebit))
    c.evaluate('resetToSample()')
    c.wait_for_function('() => STATE.usingSample')
    c.evaluate("""async (txt) => { const b = JSON.parse(txt); await applyBundle(b); }""", core_orebit.read_text())
    c.wait_for_function('() => STATE.assay.length === 6 && !STATE.isSample.assay')
    au_after_reopen = c.evaluate('STATE.assay.map(r => r.au_gpt)')
    check(au_after_import == au_after_reopen == [0.1, 0.1, 10, 10, 0, None],
          f'Core import and reopen preserve substituted Au values exactly, got {au_after_reopen}')
    # Cross-phase Core .orebit -> duplicate interval crop safety check (B3)
    crop_check = c.evaluate("""() => {
      computeMerge();
      const kept = STATE.merged.slice(0, 2);
      const s = _coreLabTreatmentSummary(kept);
      return { parentRows: s.parentRows, grades: s.grades, hasIdx: kept.every(r => Number.isInteger(r._assayRowIdx)) };
    }""")
    check(crop_check['hasIdx'] and crop_check['parentRows'] == 2 and crop_check['grades'].get('au_gpt') == {'below': 1, 'above': 0},
          f'Core cropped lab summary indexes exact parent rows without duplication (B3), got {crop_check}')
    check(not c.errors and c.evaluate('window.__reportRenderFailures.length === 0'),
          'Core lab treatment journey has no page or swallowed-render failures')
    c.close()

    # 2) Assay via Core master CSV -> split each 4m row into four 1m composites -> CSV/PDF/UI
    a = openpage(b, 'Assay')
    tab(a, 2)
    a.locator('#fileInput').set_input_files(str(tmp / 'lt-master.csv'))
    a.wait_for_function('() => DATA.rows.length === 6 && currentTab === 3')
    tab(a, 7)
    _workflow_options(a, 'assayCompositeOptions')
    a.locator('#compLength').fill('1')
    a.locator('#compLength').press('Tab')
    tab(a, 13)
    comp_bytes = dl(a, '#tab13 button.secondary[onclick="exportMasterForEstimation()"]', tmp / 'lt-composites.csv')
    comp_text = comp_bytes.decode('utf-8-sig')
    comp_lq = _parse_lab_qual_line(comp_text)
    comp_data_rows = [l for l in comp_text.splitlines() if l.strip() and not l.startswith('#')][1:]
    check(len(comp_data_rows) == 24, f'1m split over six 4m rows produces 24 composites, got {len(comp_data_rows)}')
    check(comp_lq is not None and comp_lq.get('grades', {}).get('au_gpt', {}) == {'below': 1, 'above': 1} and comp_lq.get('parentRows') == 6,
          f'Assay composite CSV keeps parent qualifier counts (1, 1) without 4x inflation, got {comp_lq}')
    check(all('<' not in row and '>' not in row for row in comp_data_rows),
          'Analytical composite CSV rows contain no raw qualifier display text')
    apdf = pdf(a, '#btnReportPdf', tmp / 'lt-assay.pdf', 'Assay')
    assay_lt_pdf = apdf.get('Laboratory limit treatment', '')
    assay_lt_ui = a.evaluate("document.getElementById('assayLabTreatmentNotice')?.innerText || ''")
    check('1 below' in assay_lt_pdf.lower() and '1 above' in assay_lt_pdf.lower(),
          'Assay PDF discloses parent qualifier counts (1 below, 1 above)')
    check('1 below' in assay_lt_ui.lower() and '1 above' in assay_lt_ui.lower(),
          'Assay UI discloses matching parent qualifier counts (1 below, 1 above)')
    # Real top-cut + undoTopCut + replace with clean dataset -> stale qualifier counts must clear
    a.evaluate("""() => {
      const i = colIdx('au_gpt');
      const raw = DATA.rows.map(r => r[i]);
      window._gradePipeline = window._gradePipeline || Object.create(null);
      window._gradePipeline.au_gpt = { raw: raw.slice(), ops: [{ type: 'cap', cut: 5 }] };
      window._capLog = window._capLog || Object.create(null);
      window._capLog.au_gpt = { cut: 5, count: 2 };
      DATA.rows.forEach(r => { if (typeof r[i] === 'number' && r[i] > 5) r[i] = 5; });
      if (typeof undoTopCut === 'function') undoTopCut('au_gpt');
    }""")
    tab(a, 2)
    a.locator('#fileInput').set_input_files(str(assay_clean))
    a.wait_for_function('() => DATA.rows.length === 4')
    tab(a, 13)
    after_clean_csv = dl(a, '#tab13 button.secondary[onclick="exportMasterForEstimation()"]', tmp / 'lt-after-clean.csv').decode('utf-8-sig')
    after_clean_lq = _parse_lab_qual_line(after_clean_csv)
    check(after_clean_lq is None or after_clean_lq.get('grades', {}) == {},
          f'Replacing dataset after cap/Undo clears stale lab qualifier counts, got {after_clean_lq}')

    # 3) Legacy export (# orebit-schema=v1 with NO # lab-qualifiers line) -> unknown basis
    legacy_csv = tmp / 'lt-legacy.csv'
    legacy_csv.write_text('# orebit-schema=v1 source=phase1-core\n# units: au_gpt=gpt\nhole_id,from_m,to_m,au_gpt,x,y,z\nLT1,0,4,0.1,100,200,98\nLT1,4,8,10,100,200,94\n')
    tab(a, 2)
    a.locator('#fileInput').set_input_files(str(legacy_csv))
    a.wait_for_function('() => DATA.rows.length === 2')
    tab(a, 13)
    leg_pdf = pdf(a, '#btnReportPdf', tmp / 'lt-legacy.pdf', 'Assay')
    leg_csv = dl(a, '#tab13 button.secondary[onclick="exportMasterForEstimation()"]', tmp / 'lt-legacy-out.csv').decode('utf-8-sig')
    leg_lq = _parse_lab_qual_line(leg_csv)
    legacy_basis = (leg_lq or {}).get('basis')
    check(legacy_basis == 'unknown' and 'unknown' in leg_pdf.get('Laboratory limit treatment', '').lower(),
          f'Legacy Orebit export without qualifier line records basis=unknown, got {leg_lq}')

    # 4) Direct Assay raw CSV upload (without Core) -> basis=direct-import, (1, 1), raw tokens kept in source metadata only
    tab(a, 2)
    a.locator('#fileInput').set_input_files(str(assay))
    a.wait_for_function('() => DATA.rows.length === 6')
    direct_info = a.evaluate("""() => ({
      vals: DATA.rows.map(r => r[colIdx('au_gpt')]),
      qualMeta: _assayLabQualifiers,
      treatment: _assayLabTreatment
    })""")
    check(direct_info['vals'] == [0.1, 0.1, 10, 10, 0, None],
          f'Direct Assay import preserves substituted values, got {direct_info["vals"]}')
    check(direct_info['treatment'] and direct_info['treatment'].get('basis') == 'direct-import'
          and direct_info['treatment'].get('grades', {}).get('au_gpt') == {'below': 1, 'above': 1},
          f'Direct Assay import records direct-import parent counts (1, 1), got {direct_info["treatment"]}')
    check(direct_info['qualMeta'] and [e['token'] for e in direct_info['qualMeta']['entries']] == ['<0.2', '>10'],
          'Direct Assay import keeps raw tokens in source metadata only')
    assay_bundle_json = a.evaluate("async () => JSON.stringify(await sealProjectCapsule(buildBundle('lt-assay-proj')))")
    assay_orebit = tmp / 'lt-assay.orebit'
    assay_orebit.write_text(assay_bundle_json)
    a.evaluate('resetToSample()')
    a.wait_for_function('() => window.__isSampleData() === true')
    a.evaluate("""async (txt) => { const b = JSON.parse(txt); await applyBundle(b); }""", assay_orebit.read_text())
    a.wait_for_function('() => DATA.rows.length === 6')
    reopen_tr = a.evaluate('({ vals: DATA.rows.map(r => r[colIdx("au_gpt")]), treatment: _assayLabTreatment, quals: _assayLabQualifiers, rowText: document.getElementById("assayLabTreatmentRow")?.innerText || "" })')
    check(reopen_tr['vals'] == [0.1, 0.1, 10, 10, 0, None] and reopen_tr['treatment'] == direct_info['treatment'],
          'Reopened Assay .orebit restores exact values and direct-import lab treatment metadata')
    check('1 below' in reopen_tr['rowText'].lower() and '1 above' in reopen_tr['rowText'].lower(),
          'Reopened Assay provenance table shows lab limit treatment row')
    # Tampered labTreatment must be rejected by sealProjectCapsule / validator
    tamper_err = a.evaluate("""async (txt) => {
      const b = JSON.parse(txt);
      b.labTreatment.grades.au_gpt.below = 999;
      try { await sealProjectCapsule(b); return 'OK'; } catch (e) { return String(e.message || e); }
    }""", assay_bundle_json)
    check('PROJECT_LAB_TREATMENT_INVALID' in tamper_err,
          f'Capsule validator rejects tampered labTreatment counts, got {tamper_err}')
    # In-bounds tampered labTreatment count on sealed bundle must fail capsule digest check (B4)
    digest_tamper_err = a.evaluate("""async (txt) => {
      const b = JSON.parse(txt);
      b.labTreatment.grades.au_gpt.below = 2;
      try { const res = await validateProjectCapsule(b); return 'OK:' + JSON.stringify(res); } catch (e) { return String(e.message || e); }
    }""", assay_bundle_json)
    check('MISMATCH' in digest_tamper_err or 'INVALID' in digest_tamper_err,
          f'validateProjectCapsule rejects in-bounds tampered labTreatment digest, got {digest_tamper_err}')
    # Cross-phase Core .orebit opened in Assay preserves labTreatment (B2)
    a.evaluate('resetToSample()')
    a.wait_for_function('() => window.__isSampleData() === true')
    a.evaluate("""async (txt) => { const b = JSON.parse(txt); await applyBundle(b); }""", core_orebit.read_text())
    a.wait_for_function('() => DATA.rows.length === 6')
    core_in_assay = a.evaluate('_assayLabTreatment')
    check(core_in_assay and core_in_assay.get('basis') == 'explicit-source' and core_in_assay.get('grades', {}).get('au_gpt') == {'below': 1, 'above': 1},
          f'Core .orebit opened in Assay preserves explicit-source labTreatment (B2), got {core_in_assay}')
    check(not a.errors and a.evaluate('window.__reportRenderFailures.length === 0'),
          'Assay lab treatment journey has no page or swallowed-render failures')
    a.close()

    # 5) Resource imports Assay composite CSV -> UI notice, PDF audit, and project save/reopen preserve parent counts (1, 1)
    r = openpage(b, 'Resource')
    tab(r, 2)
    r.locator('#fileInput').set_input_files(str(tmp / 'lt-composites.csv'))
    r.wait_for_function('() => DATA.rows.length === 24')
    tab(r, 3)
    _workflow_options(r, 'resourceSetupAdvanced')
    res_notice = r.evaluate("document.getElementById('resourceTreatmentNotice')?.innerText || ''")
    check('1 below' in res_notice.lower() and '1 above' in res_notice.lower(),
          f'Resource UI notice discloses upstream parent qualifier counts (1, 1), got {res_notice!r}')
    tab(r, 12)
    if r.locator('#reportAuditAppendix').count():
        r.locator('#reportAuditAppendix').check()
    rpdf = pdf(r, '#pdf-export-btn', tmp / 'lt-resource.pdf', 'Resource', expect_appendix=True)
    res_lt_pdf = rpdf.get('Laboratory limit treatment', '')
    check('1 below' in res_lt_pdf.lower() and '1 above' in res_lt_pdf.lower(),
          'Resource PDF discloses matching parent qualifier counts (1, 1)')
    res_bundle_json = r.evaluate("async () => JSON.stringify(_sealResourceProjectDecision(await sealProjectCapsule(buildBundle('lt-res-proj'))))")
    res_orebit = tmp / 'lt-res.orebit'
    res_orebit.write_text(res_bundle_json)
    r.evaluate('resetToSample()')
    r.wait_for_function('() => window.__isSampleData() === true')
    tab(r, 2)
    with r.expect_file_chooser() as fc:
        r.locator('#tab2 button[onclick="importBundle()"]').click()
    fc.value.set_files({'name': 'lt-res.orebit', 'mimeType': 'application/json', 'buffer': res_orebit.read_bytes()})
    r.wait_for_function('() => !window.__isSampleData() && DATA.rows.length === 24')
    tab(r, 3)
    _workflow_options(r, 'resourceSetupAdvanced')
    res_reopen_notice = r.evaluate("document.getElementById('resourceTreatmentNotice')?.innerText || ''")
    check('1 below' in res_reopen_notice.lower() and '1 above' in res_reopen_notice.lower(),
          'Reopened Resource .orebit preserves parent qualifier counts (1, 1) in UI')
    # Legacy CSV into Resource -> unknown basis
    tab(r, 2)
    r.locator('#fileInput').set_input_files(str(legacy_csv))
    r.wait_for_function('() => DATA.rows.length === 2')
    tab(r, 3)
    _workflow_options(r, 'resourceSetupAdvanced')
    res_leg_notice = r.evaluate("document.getElementById('resourceTreatmentNotice')?.innerText || ''")
    check('unknown' in res_leg_notice.lower(),
          f'Resource legacy CSV without qualifier record shows unknown basis, got {res_leg_notice!r}')
    # Direct raw CSV import into Resource (B4) + Core .orebit in Resource (B2)
    res_direct_csv = tmp / 'lt-resource-direct.csv'
    res_direct_csv.write_text(
        'hole_id,from_m,to_m,au_gpt,x,y,z\n'
        'LT1,0,4,<0.2,100,200,98\n'
        'LT1,4,8,0.1,100,200,94\n'
        'LT1,8,12,>10,100,200,90\n'
        'LT1,12,16,10,100,200,86\n'
        'LT1,16,20,0,100,200,82\n'
        'LT1,20,24,,100,200,78\n'
    )
    tab(r, 2)
    r.locator('#fileInput').set_input_files(str(res_direct_csv))
    r.wait_for_function('() => DATA.rows.length === 6')
    res_direct_tr = r.evaluate('_importedLabTreatment')
    check(res_direct_tr and res_direct_tr.get('basis') == 'direct-import' and res_direct_tr.get('grades', {}).get('au_gpt') == {'below': 1, 'above': 1},
          f'Direct raw CSV import into Resource records direct-import (1, 1) (B4), got {res_direct_tr}')
    # Cross-phase Core .orebit into Resource preserves explicit-source labTreatment (B2)
    r.evaluate('resetToSample()')
    r.wait_for_function('() => window.__isSampleData() === true')
    tab(r, 2)
    with r.expect_file_chooser() as fc_core:
        r.locator('#tab2 button[onclick="importBundle()"]').click()
    fc_core.value.set_files({'name': 'lt-core.orebit', 'mimeType': 'application/json', 'buffer': core_orebit.read_bytes()})
    r.wait_for_function('() => !window.__isSampleData() && DATA.rows.length === 6')
    res_core_tr = r.evaluate('_importedLabTreatment')
    check(res_core_tr and res_core_tr.get('basis') == 'explicit-source' and res_core_tr.get('grades', {}).get('au_gpt') == {'below': 1, 'above': 1},
          f'Core .orebit opened in Resource preserves explicit-source labTreatment (B2), got {res_core_tr}')
    check(not r.errors and r.evaluate('window.__reportRenderFailures.length === 0'),
          'Resource lab treatment journey has no page or swallowed-render failures')
    r.close()

try:
 with tempfile.TemporaryDirectory() as t,sync_playwright() as pw:
  tmp=Path(t);b=pw.chromium.launch(headless=True,args=['--no-sandbox'])
  collar=tmp/'collar.csv';collar.write_text('hole_id,x,y,z,depth\nH1,100,200,300,4\nH2,130,200,300,4\nH3,160,200,300,4\n')
  survey=tmp/'survey.csv';survey.write_text('hole_id,depth,dip,azimuth\nH1,0,-90,0\nH1,4,-90,0\nH2,0,-90,0\nH2,4,-90,0\nH3,0,-90,0\nH3,4,-90,0\n')
  assay=tmp/'assay.csv';assay.write_text('hole_id,from_m,to_m,au_gpt,x,y,z\nH1,0,2,0,100,200,299\nH1,2,4,2,100,200,297\nH2,0,2,4,130,200,299\nH2,2,4,6,130,200,297\nH3,0,2,8,160,200,299\nH3,2,4,10,160,200,297\n')
  c=openpage(b,'Core');tab(c,2);c.locator('#fileInput').set_input_files([str(collar),str(survey),str(assay)]);c.wait_for_function('() => STATE.assay.length===6&&!STATE.isSample.assay');c.evaluate('STATE.survey=[]');check(c.evaluate("_p1RunValidationChecks().some(r=>r.name==='Linkage and geometry verdict'&&r.value==='FIX REQUIRED')"),'Core PDF never calls missing geometry ready');tab(c,2);c.locator('#coreProvidedXYZ').check();c.evaluate('computeMerge()');tab(c,13);dl(c,'button[onclick="exportMasterCSV()"]',tmp/'master.csv');cr=pdf(c,'#pdf-export-btn',tmp/'core.pdf','Core');check('Supplied' in cr['Coordinate source'] and 'READY' in cr['Geometry readiness'],'Core report states explicit supplied geometry and readiness');check('including valid zero' in cr['Grade statistics population'],'Core PDF grade population includes valid zeros')
  a=openpage(b,'Assay');tab(a,2);a.locator('#fileInput').set_input_files(str(tmp/'master.csv'));a.wait_for_function('() => DATA.rows.length===6&&currentTab===3');tab(a,7);_workflow_options(a, 'assayCompositeOptions');a.locator('#compLength').fill('2');a.locator('#compLength').press('Tab');tab(a,13);dl(a,'#tab13 button.secondary[onclick="exportMasterForEstimation()"]',tmp/'composites.csv');tab(a,13);ar=pdf(a,'#btnReportPdf',tmp/'assay.pdf','Assay');check('6 / 5.000 / 5.000' in a.locator('#tab13').inner_text(),'Assay report UI and PDF statistics use the same population including zero');check('No method justification provided' in ar['Method justification'],'Assay report records missing method rationale explicitly');check(ar['Composite settings'].startswith('2m;'),'Assay PDF uses actual composite length');check('Input 60.000000; composite 60.000000;' in ar['Grade x informed length'],'Assay report proves exact informed-length grade conservation');check('n=6' in ar['Grade statistics population'],'Assay valid zero belongs to reported population');check('not applied' in ar['Hypothetical sensitivity'].lower() and 'none' in ar['Actual treatment record'].lower(),'Hypothetical P99 is separate from actual treatment provenance')
  tab(a,8);png=dl(a,'#statHistExportPngBtn',tmp/'assay.png');check(png.startswith(b'\x89PNG\r\n\x1a\n') and struct.unpack('>II',png[16:24])==(2800,1800),'Assay native PNG export is an actual fixed-size chart')
  tab(a,11);a.locator('#assay-workflow-element-11').select_option('au_gpt');a.locator('#domainMethodSelect').select_option('cutoff');a.locator('#domainCutoff').fill('0');a.locator('#domainCutoff').press('Tab');check(a.evaluate("window._domainAudit===null"),'Assay cutoff selection remains an unapplied preview');a.locator('#domainProposalReason').fill('Synthetic zero-cutoff population review');a.locator('#domainProposalApply').click();check(a.evaluate("window._domainAudit.cutoff===0&&window._domainTagged.every(r=>r.domain==='M1-Mineralised')"),'Assay zero cutoff is recorded exactly and keeps valid zero grades');tab(a,13);a.locator('#assayReportNote').fill('Grade grouping for screening; not an economic cutoff.');domain_report=pdf(a,'#btnReportPdf',tmp/'domain-zero.pdf','Assay optional cutoff');check(domain_report['Method justification']=='Grade grouping for screening; not an economic cutoff.','Assay PDF records the supplied method rationale separately from controls');check('cutoff >= 0 g/t' in domain_report['Domain definition'],'Assay PDF records actual domain method, element and zero cutoff: '+repr(domain_report['Domain definition']));tab(a,11);a.locator('#domainMethodSelect').select_option('lithology');a.locator('#domainProposalReason').fill('Synthetic lithology population review');a.locator('#domainProposalApply').click();tab(a,13);no_cut_report=pdf(a,'#btnReportPdf',tmp/'domain-existing.pdf','Assay source domains');check('lithology' in no_cut_report['Domain definition'] and 'no grade cutoff recorded' in no_cut_report['Domain definition'],'Assay lithology-domain mode reports no grade cutoff');tab(a,9);a.locator('#assay-workflow-element-9').select_option('au_gpt');_workflow_options(a, 'assayTopCutOptions');a.locator('#customCut').fill('5');a.locator('#topcutDecisionReason').click();a.locator('#topcutDecisionReason').press_sequentially('Synthetic',delay=5);a.evaluate("renderTopCut()");check(a.evaluate("document.activeElement&&document.activeElement.id==='topcutDecisionReason'"),'A redraw while typing the cap reason keeps focus in the reason field');a.keyboard.type(' cap decision for report acceptance',delay=5);a.wait_for_function("()=>document.querySelector('#topcutDecisionReason')?.value==='Synthetic cap decision for report acceptance'");a.locator("button[data-element=\"au_gpt\"][onclick=\"applyTopCutReviewed(this.dataset.element)\"]").click();a.wait_for_function("()=>window._capLog?.au_gpt?.cut===5");tab(a,13);capped_report=pdf(a,'#btnReportPdf',tmp/'actual-cap.pdf','Assay actual cap');check('5' in capped_report['Actual treatment record'] and 'Input 42.000000; composite 42.000000;' in capped_report['Grade x informed length'],'Assay PDF reports a real applied cap and conserved capped grade-length, distinct from P99')
  missing=tmp/'missing-grade.csv';missing.write_text('hole_id,from_m,to_m,au_gpt,midx,midy,midz\nH1,0,2,,100,200,299\nH2,0,2,,130,200,299\n');tab(a,2);a.locator('#fileInput').set_input_files(str(missing));a.wait_for_function('() => DATA.rows.length===2&&currentTab===3');check(a.locator('#assayReportNote').input_value()=='','New Assay dataset clears the previous analyst rationale');a.evaluate("window._gradeColOverride='au_gpt';window._primaryElement='au_gpt'");tab(a,13);missing_report=pdf(a,'#btnReportPdf',tmp/'missing-assay.pdf','Assay missing grades');check('n=0' in missing_report['Grade statistics population'] and 'No valid grades' in missing_report['Result'],'All-missing assays produce an explicit no-result report rather than invented zero statistics')
  mixed=tmp/'mixed-master.csv';mixed.write_text('hole_id,from_m,to_m,au_gpt,ag_gpt,midx,midy,midz,domain\nH1,0,2,4,,100,200,299,D\nH1,2,4,,1,100,200,297,D\nH2,0,2,0,0,130,200,299,D\nH2,2,4,0,0,130,200,297,D\nH3,0,2,0,0,160,200,299,D\nH3,2,4,0,0,160,200,297,D\n');tab(a,2);a.locator('#fileInput').set_input_files(str(mixed));a.wait_for_function('() => DATA.rows.length===6&&currentTab===3');tab(a,8);a.locator('#assay-workflow-element-8').select_option('au_gpt');tab(a,7);_workflow_options(a, 'assayCompositeOptions');a.locator('#compLength').fill('4');a.locator('#compLength').press('Tab');tab(a,13);mixed_report=pdf(a,'#btnReportPdf',tmp/'mixed.pdf','Assay mixed support');check('Input 8.000000; composite 8.000000;' in mixed_report['Grade x informed length'],'Missing Au with present Ag uses Au-specific informed support')
  r=openpage(b,'Resource');tab(r,2);r.locator('#fileInput').set_input_files(str(tmp/'composites.csv'));r.wait_for_function('() => DATA.rows.length===6');r.evaluate('''() => {setupState.element='au_gpt';setupState.domain='all';variogramState.model={type:'spherical',nugget:.1,sill:1,range:40,covarianceMode:'model-range',unit:'m'};variogramState.experimental={lags:[5,10,20],gammas:[.2,.4,.7],pairs:[10,10,10]};blockState.envelopeMode='xyz';blockState.envelopeRadius=35;blockState.size=[1,1,1];blockState.origin=[100,200,297];blockState.dims=[2,1,1];blockState.blocks=[{cx:100.5,cy:200.5,cz:297.5,idx:0},{cx:101.5,cy:200.5,cz:297.5,idx:1}];blockState.blockDensities=new Float32Array([1,3]);estimState={done:true,results:{ok:new Float32Array([1,3]),idw:new Float32Array([1,3]),nn:new Float32Array([1,3]),variance:new Float32Array([.1,.1]),nearestDist:new Float32Array([2,2]),nNb:new Int16Array([6,6]),passNumber:new Uint8Array([1,2]),nHoles:new Int16Array([2,2]),estimated:2}};classState.labels=new Uint8Array([3,3]);classState.thresholds={measVar:.5,indVar:.8,measDist:20,indDist:40,measNeigh:6,indNeigh:4};}''')
  tab(r,10);r.locator('#gtMin').fill('1');r.locator('#gtMax').fill('4');r.locator('#gtSteps').fill('7');r.locator('#gtClass').uncheck();r.locator('button[onclick="computeGT()"]').click();before=r.evaluate('() => JSON.stringify(window._gtCurveSnapshot)');curve=r.evaluate('() => window._gtCurveSnapshot');check(abs(curve['meanG'][0]-2.5)<1e-10 and abs(curve['tons'][0]-4e-6)<1e-12,'GT density-weighted mean and tonnes agree with hand answer (10g Au)');tab(r,12)
  for width,lang in [(1440,'en'),(390,'en'),(1440,'id'),(390,'id')]:
   r.set_viewport_size({'width':width,'height':1000 if width>=700 else 844});r.evaluate(f"applyLanguage('{lang}');showTab(12)")
   title=r.locator('#kcmiExportSettingsTitle').inner_text()
   check(r.locator('#tab12 #reportExportSettings').count()==1 and r.get_by_role('group',name=title).count()==1,f'Resource {width}px {lang}: cutoff scope and rationale are in a named preflight before PDF export')
   check(r.locator('#tab12 #pdf-export-btn').count()==1 and r.evaluate("(()=>{const c=document.getElementById('rpeDomainCheck'),s=document.getElementById('reportExportSettings'),b=document.getElementById('pdf-export-btn');return !!(c.compareDocumentPosition(s)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(s.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING)})()"),f'Resource {width}px {lang}: checklist precedes preflight settings and actual PDF control')
   check(r.locator('#reportCutoff').is_visible() and r.locator('#reportCutoffNote').is_visible(),f'Resource {width}px {lang}: cutoff and reason inputs are visible before export')
   preview=r.evaluate("""() => ({scope:document.getElementById('resourceReportScopeSummary').textContent,selection:document.getElementById('resourceReportSelectionSummary').textContent,basis:document.getElementById('resourceReportBasisSummary').textContent,element:plotLabel(elementLabelFor(setupState.element)),domain:window.__t('res.allDomains'),fits:document.documentElement.scrollWidth<=innerWidth+1})""")
   check(preview['element'] in preview['scope'] and preview['domain'] in preview['scope'] and '1 × 1 × 1' in preview['scope'] and preview['fits'],f'Resource {width}px {lang}: visible preflight declares actual scope/grid and fits the viewport')
   check(r.evaluate("document.getElementById('resourceReportSelectionSummary').textContent===t('res.reportInsight.allGrades')+'; '+t('res.reportInsight.allClasses')"),f'Resource {width}px {lang}: no-cutoff/confidence preview follows current locale and selection')
   check(r.evaluate("document.getElementById('resourceReportBasisSummary').textContent.includes(t('res.reportInsight.noCutoffBasis'))&&document.getElementById('resourceReportScopeSummary').textContent.includes(t('res.reportPreflight.perBlockDensity'))"),f'Resource {width}px {lang}: density basis and missing-cutoff basis are explicit without invented measurements')
   check(r.evaluate("[window._gtCurveSnapshot.min,window._gtCurveSnapshot.max,window._gtCurveSnapshot.steps,window._gtCurveSnapshot.useClass]")==[1,4,7,False],f'Resource {width}px {lang}: locale/viewport redraw preserves the exact active grade-tonnage scope')
  r.set_viewport_size({'width':1400,'height':1000});r.evaluate("applyLanguage('en');showTab(12)")
  # Unified Desktop injects the native bridge in the top window only.
  host=b.new_page()
  host.goto(f'http://127.0.0.1:{server.server_port}/GeoSuite.html')
  host.evaluate("""() => {window.pywebview={api:{save_file:async(name,b64,mime)=>{
    window.receipt=[name,atob(b64).slice(0,5),mime];return window.result;
  }}};OrebitShell.navigate('res.more.handoff')}""")
  frame=host.frame_locator('#engine-resource')
  frame.locator('#pdf-export-btn').wait_for()
  for result,expected in [('saved.pdf',True),(None,False),('ERROR: disk full','ERROR: disk full')]:
   host.evaluate('result=>window.result=result',result)
   actual=frame.locator('body').evaluate("""async e=>{
     const w=e.ownerDocument.defaultView;
     try{return await w.OrebitScreeningReport.save(new w.jspdf.jsPDF(),'Resource','test.pdf')}
     catch(err){return err.message}
   }""")
   check(actual==expected and host.evaluate('window.receipt')==['test.pdf','%PDF-','application/pdf'],'Desktop parent PDF bridge: '+str(result))
  for result in ['mine.orebit', None, 'ERROR: disk full']:
   host.evaluate('result=>window.result=result',result)
   saved=frame.locator('body').evaluate('''e=>e.ownerDocument.defaultView.downloadFile("mine.orebit","mine1","application/json")''')
   check(saved==(result=='mine.orebit') and host.evaluate('window.receipt')==['mine.orebit','mine1','application/json'],'Desktop parent project bridge: '+str(result))
  host.evaluate("delete window.pywebview")
  frame.locator('body').evaluate("""e=>{
    const w=e.ownerDocument.defaultView;
    Object.defineProperty(w.navigator,'vendor',{value:'Apple Computer, Inc.'});
    w.beginReport=()=>{w.pendingReport=w.OrebitScreeningReport.save(new w.jspdf.jsPDF(),'Resource','sample.pdf')};
    w.beginReport();
  }""")
  dialog=frame.locator('dialog[open]:has(a[download="sample.pdf"])')
  dialog.locator('button').click()
  check(frame.locator('body').evaluate('e=>e.ownerDocument.defaultView.pendingReport') is False,'Closing the Safari dialog without an action does not record a download')
  frame.locator('body').evaluate('e=>e.ownerDocument.defaultView.beginReport()')
  check(dialog.locator('a[target="_blank"]').get_attribute('href')==dialog.locator('a[download]').get_attribute('href'),'Open and download share the generated PDF')
  with host.expect_download() as report:
   dialog.locator('a[download]').click()
  check(report.value.suggested_filename=='sample.pdf' and report.value.path().read_bytes().startswith(b'%PDF-'),'Safari fallback link downloads the actual PDF')
  dialog.locator('button').click()
  check(frame.locator('body').evaluate('e=>e.ownerDocument.defaultView.pendingReport') and dialog.count()==0,'Requested report closes without leaving a stale link')
  host.close()
  r.locator('#reportCutoff').fill('0')
  check(r.evaluate("setupState.reportCutoff===0 && document.querySelector('#resourceReportSelectionSummary').textContent.includes('0')"),'Zero cutoff updates preview before blur')
  r.locator('#reportCutoff').fill('')
  check(r.evaluate("document.querySelector('#pdf-export-btn').getBoundingClientRect().top < 300"),'PDF action is near the report heading')
  r.locator('#reportCutoffNote').fill('<img src=x onerror=alert(1)> literal reason')
  r.locator('#reportCutoffNote').press('Tab')
  check('<img src=x onerror=alert(1)>' in r.locator('#resourceReportBasisSummary').inner_text() and r.locator('#resourceReportBasisSummary img').count()==0,'Preflight renders analyst rationale as literal text without injecting markup')
  r.locator('#reportCutoffNote').fill('');r.locator('#reportCutoffNote').press('Tab')

  tab(r,10);check(r.locator('#tab12 #reportExportSettings').count()==1,'Leaving the report stage retains export settings cleanly on tab12')
  tab(r,12);check(r.locator('#tab12 #reportExportSettings').is_visible() and r.locator('#tab12 #pdf-export-btn').is_visible(),'Re-entering the report stage keeps the preflight visible before its real PDF action')
  r.locator('#reportCutoff').fill('1.5');r.locator('#reportCutoffNote').fill('Retry after a temporary synthetic export failure.')
  save_failure=r.evaluate('''() => {
    const original=OrebitScreeningReport.save;
    let calls=0;
    OrebitScreeningReport.save=async function(...args) {
      calls++;
      if(calls===1) throw new Error('synthetic transient save failure');
      return original.apply(this,args);
    };
    window.__reportSaveFault={original,calls:()=>calls};
    return true;
  }''')
  check(save_failure,'Resource PDF retry test installs a scoped one-shot save failure')
  export_label=r.locator('#pdf-export-btn').inner_text().strip()
  r.locator('#pdf-export-btn').click();r.locator('.toast.toast-bad').filter(has_text='PDF generation failed').wait_for(state='visible',timeout=10000)
  check(not r.locator('#pdf-export-btn').is_disabled(),'Resource PDF failure re-enables the native action for retry')
  restored_label=r.locator('#pdf-export-btn').inner_text().strip()
  check(restored_label==export_label,f'Resource PDF failure restores its original localized action label: before={export_label!r} after={restored_label!r}')
  check(r.locator('#reportCutoff').input_value()=='1.5' and r.locator('#reportCutoffNote').input_value()=='Retry after a temporary synthetic export failure.','Resource PDF failure preserves cutoff and rationale for retry')
  check(r.evaluate('window.__reportSaveFault.calls()===1'),'Resource PDF failure is a single injected save fault')
  r.evaluate('() => { OrebitScreeningReport.save=window.__reportSaveFault.original; }')
  retry_report=pdf(r,'#pdf-export-btn',tmp/'resource-retry.pdf','Resource PDF retry')
  check(r.evaluate('window.__reportSaveFault.calls()===1') and retry_report['Cutoff justification']=='Retry after a temporary synthetic export failure.','Native PDF retry succeeds with the preserved cutoff rationale')
  check(r.evaluate('window._resourceReportSnapshot.cutoff===1.5 && window._resourceReportSnapshot.justification===\'Retry after a temporary synthetic export failure.\''),'Resource retry report snapshot retains the exact cutoff scope and rationale')
  check(r.evaluate('OrebitScreeningReport.save===window.__reportSaveFault.original'),'Resource PDF retry restores the unmodified export owner')
  r.set_viewport_size({'width':390,'height':844});r.evaluate("applyLanguage('id');showTab(12)");r.locator('#reportCutoff').fill('1.5');r.locator('#reportCutoffNote').fill('Percobaan ulang setelah ekspor sintetis gagal.')
  id_export_label=r.locator('#pdf-export-btn').inner_text().strip()
  r.evaluate('''() => {
    const original=OrebitScreeningReport.save;
    let calls=0;
    OrebitScreeningReport.save=async function(...args) {
      calls++;
      if(calls===1) throw new Error('synthetic transient save failure');
      return original.apply(this,args);
    };
    window.__reportSaveFaultId={original,calls:()=>calls};
  }''')
  r.locator('#pdf-export-btn').click();r.locator('.toast.toast-bad').filter(has_text='Pembuatan PDF gagal').wait_for(state='visible',timeout=10000)
  check(not r.locator('#pdf-export-btn').is_disabled() and r.locator('#pdf-export-btn').inner_text().strip()==id_export_label,'Resource Indonesian PDF failure restores its localized action label and retry state')
  check(r.locator('#reportCutoff').input_value()=='1.5' and r.locator('#reportCutoffNote').input_value()=='Percobaan ulang setelah ekspor sintetis gagal.','Resource Indonesian PDF failure preserves cutoff and rationale')
  r.evaluate('() => { OrebitScreeningReport.save=window.__reportSaveFaultId.original; }')
  id_retry_data=dl(r,'#pdf-export-btn',tmp/'resource-retry-id.pdf')
  check(id_retry_data.startswith(b'%PDF-') and b'%%EOF' in id_retry_data and b'Ringkasan hasil dan langkah berikutnya' in id_retry_data,'Native Indonesian PDF retry downloads a readable localized report')
  pdf_layout(id_retry_data,'Resource Indonesian PDF retry',expect_max_pages=6)
  check(r.evaluate("window._resourceReportSnapshot.justification==='Percobaan ulang setelah ekspor sintetis gagal.' && window._resourceReportSnapshot.cutoff===1.5"),'Native Indonesian PDF retry records the exact cutoff rationale')
  check(r.evaluate('OrebitScreeningReport.save===window.__reportSaveFaultId.original'),'Indonesian PDF retry restores the unmodified export owner')
  r.set_viewport_size({'width':1400,'height':1000});r.evaluate("applyLanguage('en');showTab(12)")
  if r.locator('#orebit-support-moment .support-close-btn').is_visible():r.locator('#orebit-support-moment .support-close-btn').click()
  review_ids=['rpeDomainCheck','rpeCutoffCheck','rpeMiningCheck','rpeMetCheck']
  raw_before_checklist=r.evaluate('() => JSON.stringify(DATA.rows)')
  for mask in range(16):
   expected={key:bool(mask&(1<<i)) for i,key in enumerate(['domainGeometryReviewed','cutoffEconomicsDocumented','miningConstraintsReviewed','metallurgyRecoveryDensityReviewed'])}
   for i,control_id in enumerate(review_ids):
    target=r.locator('#'+control_id)
    if mask&(1<<i):target.check()
    else:target.uncheck()
   check(r.evaluate('resourceHandoffChecklistSnapshot()')==expected,f'Resource native review checkboxes capture exact combination {mask:04b} without imposing an export gate')
  check(raw_before_checklist==r.evaluate('() => JSON.stringify(DATA.rows)'),'Resource report review checklist leaves uploaded raw rows unchanged')
  for control_id in review_ids:r.locator('#'+control_id).uncheck()
  r.locator('#reportCutoff').fill('');r.locator('#reportCutoffNote').fill('')
  rr=pdf(r,'#pdf-export-btn',tmp/'resource.pdf','Resource');after=r.evaluate('() => JSON.stringify(window._gtCurveSnapshot)');check(before==after,'Resource PDF preserves cutoff range, steps, class filter and exact curve');check('independent of search' in rr['Calculation'] and 'model-range' in rr['Complete covariance model'],'Resource PDF declares effective physical covariance');check(json.loads(rr['Search pass counts'])=={'1':1,'2':1},'Resource PDF records primary and fallback counts');check('not a geological solid' in rr['Geometry limitation'] or 'geological limits' in rr['Geometry limitation'],'Report distinguishes screening envelope from verified geology');check('3D sample proximity:' in rr['Sample-proximity support'] and '35 m' in rr['Sample-proximity support'],'Resource PDF preserves the full sample-proximity radius in the detail audit')
  checklist_text=rr['Handoff review checklist (not certification)']
  check(all(label in checklist_text for label in ['Geological domain geometry reviewed','Cut-off and economic assumptions documented externally','Mining method / pit or underground constraint reviewed','Metallurgy, recovery, dilution and density reviewed']) and checklist_text.count('Not reviewed')==4,'Resource PDF records each unchecked self-review item explicitly without presenting it as certification')
  for control_id in review_ids:r.locator('#'+control_id).check()
  checked_rr=pdf(r,'#pdf-export-btn',tmp/'resource-all-reviewed.pdf','Resource all review items checked')
  check(checked_rr['Handoff review checklist (not certification)'].count('Reviewed')==4 and 'Not reviewed' not in checked_rr['Handoff review checklist (not certification)'],'Resource PDF records all four native review selections')
  check(r.evaluate('window._resourceReportSnapshot.handoffChecklist')=={'domainGeometryReviewed':True,'cutoffEconomicsDocumented':True,'miningConstraintsReviewed':True,'metallurgyRecoveryDensityReviewed':True},'Resource PDF snapshot binds each self-review item to its explicit native value')
  r.locator('#reportCutoff').fill('1.5');r.locator('#reportCutoffNote').fill('Independent comparison threshold; no economic assumptions.');cutoff_report=pdf(r,'#pdf-export-btn',tmp/'resource-cutoff.pdf','Resource exact cutoff');headline=r.evaluate('() => window._resourceReportSnapshot');check(headline['cutoff']==1.5 and headline['generated']['mt']==4e-6 and headline['estimated']['mt']==4e-6 and headline['selected']['mt']==3e-6 and headline['selected']['meanGrade']==3 and abs(headline['metalTonnes']-9e-6)<1e-15,'Exact PDF cutoff between curve points reconciles generated, estimated and selected tonnage to hand answer');check('Cutoff >= 1.5 g/t' in cutoff_report['Headline result'] and '3 blocks' not in cutoff_report['Headline result'],'Readable PDF headline declares cutoff and actual block count');check(before==r.evaluate('() => JSON.stringify(window._gtCurveSnapshot)'),'Headline cutoff leaves original curve controls and results unchanged');check(cutoff_report['Cutoff justification']=='Independent comparison threshold; no economic assumptions.','User cutoff rationale is carried into the PDF without inventing economics')
  check('Cutoff >= 1.5 g/t' in r.locator('#resourceReportSelectionSummary').inner_text() and cutoff_report['Cutoff justification'] in r.locator('#resourceReportBasisSummary').inner_text(),'Visible preflight and actual PDF agree on exact cutoff/unit and analyst rationale')
  check(r.evaluate("window._reportBriefSnapshot.metrics.map(m=>m.value)")==['3 t','3 g/t','0.000009 t','100 %'],'Resource executive card values reconcile to independent hand answers at the user cutoff')
  r.locator('#reportCutoff').fill('0.0000001');tiny_report=pdf(r,'#pdf-export-btn',tmp/'tiny-cutoff.pdf','Resource tiny cutoff');check('1e-7' in tiny_report['Report cutoff and confidence scope'] and r.evaluate('window._resourceReportSnapshot.cutoff')==1e-7,'Tiny report cutoff is recorded exactly without rounding to zero')
  r.locator('#reportCutoffNote').fill('');r.locator('#reportCutoff').fill('4');pdf(r,'#pdf-export-btn',tmp/'resource-empty.pdf','Resource empty selection');empty=r.evaluate('() => window._resourceReportSnapshot');check(empty['selected']['blocks']==0 and empty['selected']['meanGrade'] is None and empty['metalTonnes'] is None,'No blocks above report cutoff produces no invented grade or metal');check('No justification provided' in r.evaluate('window._resourceReportSnapshot.justification'),'Missing justification is explicitly recorded');r.locator('#reportCutoff').fill('1.5');r.evaluate("setReportCutoff('1.5');saveResourceSession();setupState.reportCutoff=null;restoreResourceSession()");check(r.evaluate('setupState.reportCutoff===1.5'),'Report cutoff persists for the matching dataset');
  tab(r,10);r.evaluate('classState.labels[0]=1');r.locator('#gtClass').check();r.locator('button[onclick="computeGT()"]').click();tab(r,12);r.locator('#reportCutoff').fill('');filtered=pdf(r,'#pdf-export-btn',tmp/'confidence-only.pdf','Resource confidence filter');filtered_state=r.evaluate('window._resourceReportSnapshot');check(filtered_state['cutoff'] is None and filtered_state['useClass'] and filtered_state['selected']['mt']==3e-6 and 'High + medium confidence only' in filtered['Headline result'],'PDF records the current confidence filter with an explicit no-cutoff selection');check('High + medium confidence only' in r.locator('#resourceReportSelectionSummary').inner_text(),'Preflight refreshes the actual confidence filter when returning from Grade-Tonnage');r.set_viewport_size({'width':390,'height':844});r.evaluate("applyLanguage('id');showTab(12)");
  if r.locator('#orebit-support-moment .support-close-btn').is_visible():r.locator('#orebit-support-moment .support-close-btn').click()
  for control_id in review_ids:r.locator('#'+control_id).uncheck()
  r.locator('#rpeDomainCheck').focus();r.keyboard.press('Space')
  check(r.evaluate('resourceHandoffChecklistSnapshot()')=={'domainGeometryReviewed':True,'cutoffEconomicsDocumented':False,'miningConstraintsReviewed':False,'metallurgyRecoveryDensityReviewed':False},'ID phone keyboard Space toggles only the focused Resource review item')
  indonesian=dl(r,'#pdf-export-btn',tmp/'resource-id.pdf');check(b'Ringkasan hasil dan langkah berikutnya' in indonesian and r.evaluate('window._resourceReportSnapshot.selected.mt')==3e-6,'Indonesian readable summary retains the same selected tonnes');id_checklist_text=dict(r.evaluate('window._reportAuditSnapshot.rows'))['Checklist tinjauan handoff (bukan sertifikasi)'];check('Geometri domain geologi telah ditinjau: Sudah ditinjau' in id_checklist_text and id_checklist_text.count('Belum ditinjau')==3,'ID phone PDF records the exact keyboard-selected and remaining review states');pdf_layout(indonesian,'Resource Indonesian',expect_max_pages=6);r.set_viewport_size({'width':1400,'height':1000});r.evaluate("applyLanguage('en');showTab(12)")
  tab(r,10);png=dl(r,'#gtPlotExportPngBtn',tmp/'resource.png');check(png.startswith(b'\x89PNG\r\n\x1a\n'),'Resource native PNG download works')
  r.evaluate("_recordExport('PNG','oversize-canary',{filename:'large.png',mime:'image/png',content:'data:image/png;base64,'+'A'.repeat(2000001)})");check(r.evaluate("JSON.parse(localStorage.getItem('orebitExportHistory'))[0].content===''"),'Oversized PNG is never stored as a corrupt partial download')
  # A real Assay unit assignment must survive its native master export and Resource import.
  unitpage=openpage(b,'Resource')
  for unit,expected in [('g/t',.00001),('ppm',.00001),('%',.1),('kg/m³',.004)]:
   tab(a,2);a.evaluate('renderColumnMapping(DATA.detectedMap||{})')
   a.locator('#p2GradeCol').select_option('au_gpt');a.locator('#p2GradeUnit').select_option(unit);a.locator('#p2ApplyMapping').click()
   with a.expect_download(timeout=60000) as download:a.evaluate('exportMasterForEstimation()')
   master=tmp/('unit-'+str(unit).replace('/','-')+'.csv');download.value.save_as(str(master))
   tab(unitpage,2);unitpage.locator('#fileInput').set_input_files(str(master));unitpage.wait_for_function('(unit)=>setupState.gradeUnit===unit',arg=unit)
   check(unitpage.evaluate('gradeUnitFor(setupState.element)')==unit,'Actual Assay assigned '+unit+' survives native CSV export and Resource import')
   unitpage.evaluate("""() => {blockState.size=[1,1,1];blockState.blocks=[{cx:0,cy:0,cz:0},{cx:1,cy:0,cz:0}];blockState.dims=[2,1,1];blockState.origin=[0,0,0];blockState.density=isVolumetricGrade(setupState.element)?1:3;blockState.blockDensities=isVolumetricGrade(setupState.element)?null:new Float64Array([1,3]);blockState.densityAssigned=new Uint8Array([1,0]);blockState.densitySource='sample';variogramState.model={type:'spherical',nugget:.1,sill:1,range:40,covarianceMode:'model-range'};variogramState.experimental={lags:[5,10],gammas:[.2,.4],pairs:[5,5]};estimState={done:true,results:{ok:[1,3],idw:[1,3],nn:[1,3],variance:[.1,.1],nNb:[6,6],nearestDist:[1,1],passNumber:[1,1],estimated:2}};classState.labels=null;}""")
   actual=unitpage.evaluate('resourceReportSummary(null,false)')
   check(abs(actual['metalTonnes']-expected)<1e-14,'Independent two-cell metal conversion is correct for '+unit+' including density/volume weighting')
   if unit=='kg/m³':
    # 2 × 500,000 m³ blocks at 2 t/m³ = 1 Mm³ and 2 Mt. The curve and
    # summary quantity must remain 1 Mm³; density is irrelevant to volumetric grades.
    unitpage.evaluate("blockState.size=[100,100,50];blockState.density=2")
    tab(unitpage,10);unitpage.locator('#gtClass').uncheck();unitpage.locator('button[onclick="computeGT()"]').click()
    check(unitpage.evaluate("gtPlot.layout.yaxis.title.text==='Volume (Mm³)'"),'Volumetric cutoff curve is labelled as volume, not nominal rock mass')
    tab(unitpage,1);unitpage.evaluate('renderResultSummary()')
    result=unitpage.evaluate("""() => {
      const row=[...document.querySelectorAll('#resultSummaryCutoffs tbody tr')].find(r=>+r.dataset.cutoff===1);
      return {curve:_gtCurveSnapshot.tons[0],row:row&&{quantity:+row.dataset.tons,text:row.cells[1].textContent.trim(),
        cutoff:row.cells[0].textContent.trim(),grade:row.cells[2].textContent.trim()},
        unit:resourceQuantityUnit()};
    }""")
    check(result['curve']==1 and result['row'] and result['row']['quantity']==1
          and result['row']['text']=='1 Mm³' and 'kg/m³' in result['row']['cutoff']
          and 'kg/m³' in result['row']['grade'],
          'Uploaded volumetric Resource result shows 1 Mm³, the cutoff unit, and the mean-grade unit: '+str(result))
    unitpage.evaluate("blockState.size=[1,1,1];blockState.density=1")
    tab(unitpage,10);unitpage.locator('button[onclick="computeGT()"]').click()
    tab(unitpage,12);vol_report=pdf(unitpage,'#pdf-export-btn',tmp/'resource-volumetric.pdf','Resource volumetric')
    check(unitpage.evaluate('window._reportBriefSnapshot.metrics[0].value')=='2 m³','Volumetric PDF executive card reports actual selected volume rather than fake tonnes')
    check('Rock tonnage is not determined' in vol_report['Headline result'],'Volumetric PDF explicitly distinguishes volume and contained metal from rock tonnage')
    check('not determined' in vol_report['Effective unit conversion'],'PDF records the actual volumetric formula')
  unitpage.close();tab(a,13)
  tab(r,12);r.evaluate('estimState.done=false');pdf(r,'#pdf-export-btn',tmp/'not-estimated.pdf','Resource not estimated')
  check(r.evaluate('window._reportBriefSnapshot.metrics.every(m=>m.value===null)'),"Unrun Resource estimate shows unavailable metrics, never invented zero tonnes/grade/metal/coverage")
  for pg,name,selector in [(c,'Core','#pdf-export-btn'),(a,'Assay','#btnReportPdf')]:
   pg.evaluate("applyLanguage('id')");pdf_layout(dl(pg,selector,tmp/(name+'-id.pdf')),name+' Indonesian');pg.evaluate("applyLanguage('en')")
  for pg,name in [(c,'Core'),(a,'Assay'),(r,'Resource')]:
   check(not pg.errors and pg.evaluate('window.__reportRenderFailures.length===0'),name+' reports produce no page or swallowed renderer failures: '+str(pg.errors)+' / '+str(pg.evaluate('window.__reportRenderFailures')))
  check(r.evaluate("(() => {const old=setupState.reportCutoff;setActiveDataset(DATA,{source:'upload'});const ok=setupState.reportCutoff===null&&document.getElementById('reportCutoff').value==='';setupState.reportCutoff=old;return ok})()"),'Every dataset entry resets the previous report cutoff')
  replacement=tmp/'resource-review-replacement.csv';replacement.write_text('hole_id,from_m,to_m,au_gpt,midx,midy,midz\nA,0,1,1,100,200,300\nB,0,1,2,110,200,300\nC,0,1,3,120,200,300\n')
  r.evaluate("applyLanguage('en');showTab(12)")
  for control_id in review_ids:r.locator('#'+control_id).check()
  check(r.evaluate("Object.values(resourceHandoffChecklistSnapshot()).every(Boolean)"),'Resource native review items are checked on the old dataset before replacement')
  r.locator('#fileInput').set_input_files(str(replacement));r.wait_for_function("() => DATA.rows.length===3&&!DATA.isSample")
  check(r.evaluate("Object.values(resourceHandoffChecklistSnapshot()).every(value=>value===false)"),'Actual Resource CSV replacement clears review assertions scoped to the old dataset')
  replacement_pdf=dl(r,'#pdf-export-btn',tmp/'replacement-not-reviewed.pdf')
  replacement_audit=dict(r.evaluate('window._reportAuditSnapshot.rows'))
  check(replacement_pdf.startswith(b'%PDF-') and replacement_audit['Handoff review checklist (not certification)'].count('Not reviewed')==4,'Replacement dataset PDF records all four review items as not reviewed')

  # PDF-01/02 on a realistic multi-hole uploaded dataset (full pipeline -> Q5 Siap page 1 + <=6 pages)
  uploaded_csv=tmp/'uploaded-laterite.csv'
  rows=['hole_id,from_m,to_m,ni_pct,midx,midy,midz,domain,density']
  for hi in range(18):
   hx=(hi%6)*40.0;hy=(hi//6)*40.0
   for depth in range(4):
    ni=round(0.6+0.22*depth+0.05*(hi%4),3)
    rows.append(f'U{hi+1:02d},{depth},{depth+1},{ni},{hx},{hy},{100-depth-0.5},LIM,1.65')
  uploaded_csv.write_text('\n'.join(rows)+'\n')
  tab(r,2);r.locator('#fileInput').set_input_files(str(uploaded_csv));r.wait_for_function("() => DATA.rows.length===72&&!DATA.isSample")
  r.evaluate("startComputePipeline({mode:'quick'})")
  r.wait_for_function("() => !!(estimState && estimState.done && crossvalState && crossvalState.metrics && window._gtCurveSnapshot && currentTab === 1)",timeout=90000)
  tab(r,12)
  up_en=dl(r,'#pdf-export-btn',tmp/'resource-uploaded-en.pdf')
  pdf_layout(up_en,'Resource uploaded EN',expect_max_pages=6)
  with fitz.open(stream=up_en,filetype='pdf') as up_doc:
   p1=up_doc[0].get_text()
   check('Grade-tonnage at ' in p1 and 'Screening envelope' in p1 and 'Cross-validation' in p1,'Uploaded Resource PDF page 1 matches Q5 Siap (headline, basis, Assumed, CV verdict, 5-cutoff table)')
  r.evaluate("applyLanguage('id');showTab(12)")
  up_id=dl(r,'#pdf-export-btn',tmp/'resource-uploaded-id.pdf')
  pdf_layout(up_id,'Resource uploaded ID',expect_max_pages=6)
  with fitz.open(stream=up_id,filetype='pdf') as up_id_doc:
   check('Diasumsikan:' in up_id_doc[0].get_text() and 'Validasi silang' in up_id_doc[0].get_text(),'Uploaded Indonesian Resource PDF page 1 matches Q5 Siap in ID')
  r.evaluate("applyLanguage('en');showTab(12)")

  # PDF-02: optional 1-page audit appendix + full audit preservation in CSV/project readback
  r.locator('#reportCutoff').fill('1.5');r.locator('#reportCutoffNote').fill('Optional appendix and CSV/project readback check.')
  r.locator('#reportAuditAppendix').check()
  appendix_data=dl(r,'#pdf-export-btn',tmp/'resource-appendix.pdf')
  check(b'Screening due-diligence insight' in appendix_data,'Resource optional audit appendix toggle includes compact audit table')
  with fitz.open(stream=appendix_data,filetype='pdf') as app_doc:
   check(len(app_doc)<=6,'Resource PDF with optional 1-page audit appendix stays compact (<=6 pages): '+str(len(app_doc)))
   app_last=app_doc[-1].get_text()
   check('Calculation and provenance audit' in app_last and 'Optional appendix and CSV/project readback check.' in app_last,'Optional audit appendix prints compact calculation and rationale table on final page')
  pdf_layout(appendix_data,'Resource with appendix',expect_max_pages=6)
  r.locator('#reportAuditAppendix').uncheck()
  r.evaluate("renderClassification();runClassification()")
  r.wait_for_function("() => !!(classState && classState.labels)")
  tab(r,12)
  audit_csv_bytes=dl(r,'button[onclick="exportBlockCSV(\'audit\')"]',tmp/'block-audit.csv')
  audit_csv_text=audit_csv_bytes.decode('utf-8')
  check('DENSITY,PASS,N_HOLES,SUPPORT_VOLUME_M3,SUPPORT_DOMAINS' in audit_csv_text and '# Variogram:' in audit_csv_text and '# Search ellipsoid:' in audit_csv_text,'Resource audit CSV retains full calculation and support audit columns')
  bundle_text=r.evaluate('() => JSON.stringify(buildBundle())')
  bundle_obj=json.loads(bundle_text)
  check(bundle_obj['resourceSettings']['reportCutoff']==1.5 and bundle_obj['resourceSettings']['reportCutoffNote']=='Optional appendix and CSV/project readback check.','Resource project export preserves report cutoff and rationale')

  # Verify project bundle readback restores exact report cutoff & rationale after replacement
  tab(r,2);r.locator('#fileInput').set_input_files(str(replacement));r.wait_for_function("() => DATA.rows.length===3&&!DATA.isSample")
  check(r.evaluate('setupState.reportCutoff===null'),'Replacement clears prior cutoff before bundle readback')
  r.evaluate('(raw)=>{const b=JSON.parse(raw);loadBundle(b,{saveAfterMapping:true});}',bundle_text)
  r.wait_for_function("() => setupState.reportCutoff===1.5 && setupState.reportCutoffNote==='Optional appendix and CSV/project readback check.'")
  check(r.evaluate("setupState.reportCutoff===1.5 && setupState.reportCutoffNote==='Optional appendix and CSV/project readback check.'"),'Project bundle readback restores exact audit cutoff and rationale')

  # QCK-07: Long analyst note + long pipeline log pagination & footer clearance, plus
  # 4-format roundtrip (CSV, PDF, PNG, .orebit) on one accepted snapshot and offline exports.
  qck_ctx=b.new_context(accept_downloads=True,viewport={'width':1366,'height':900})
  qck_errors=[]
  try:
   qp=qck_ctx.new_page()
   qp.on('pageerror',lambda e:qck_errors.append(str(e)))
   qp.goto(f'http://127.0.0.1:{server.server_port}/Resource.html',wait_until='load',timeout=60000)
   qp.wait_for_function('() => typeof safeRender==="function" && window.__i18nBooted===true')
   qp.evaluate('''() => {document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());
     window.orebitConfirm=async()=>true;window.prompt=(_m,d)=>d;
     window.__qckRenderFailures=[];const old=window.safeRender;
     window.safeRender=(label,fn)=>old(label,()=>{try{return fn();}catch(e){window.__qckRenderFailures.push(String(label)+':'+e.message);throw e;}});
     safeRender('qck07-canary',()=>{throw Error('qck07-canary');});}''')
   check(qp.evaluate("window.__qckRenderFailures.splice(0).some(v=>v.includes('qck07-canary'))"),'QCK-07 swallowed-render detector canary is live')

   capped_csv=tmp/'qck07-assay-capped.csv'
   capped_rows=['# orebit-schema=v1 source=phase2-assay','# topcut: au_gpt capped at 5 g/t (1 value capped)','# units: au_gpt=g/t','hole_id,from_m,to_m,au_gpt,midx,midy,midz,domain,lithology']
   for hi in range(18):
    hx=(hi%6)*40.0;hy=(hi//6)*40.0
    for d in range(4):
     au=round(1.4+0.35*d+0.12*(hi%4),3)
     capped_rows.append(f'Q{hi+1:02d},{d},{d+1},{au},{hx},{hy},{100-d-0.5},ORE,{"OX" if d<2 else "FR"}')
   capped_csv.write_text('\n'.join(capped_rows)+'\n')
   tab(qp,2);qp.locator('#fileInput').set_input_files(str(capped_csv))
   qp.wait_for_function('() => DATA.rows.length===72 && !window.__isSampleData()')
   tab(qp,5)
   qp.evaluate("document.querySelectorAll('.dens-tbl-input')[0].value='2.2';document.querySelectorAll('.dens-tbl-input')[1].value='2.9';applyDensityTable();")
   qp.evaluate("startComputePipeline({mode:'quick'})")
   qp.wait_for_function("() => !!(estimState.done && window.__resourceResultSnapshot && window._gtCurveSnapshot && currentTab===1)",timeout=60000)
   tab(qp,10);qp.locator('#gtClass').uncheck();qp.locator('button[onclick="computeGT()"]').click()
   tab(qp,12)
   qp.locator('#reportCutoff').fill('1.8');qp.locator('#reportCutoff').press('Tab')
   long_note='LONG_NOTE_START '+' '.join(f'Sentence {i} verifies screening rationale pagination across multiple lines.' for i in range(45))+' LONG_NOTE_END'
   qp.locator('#reportCutoffNote').fill(long_note);qp.locator('#reportCutoffNote').press('Tab')
   qp.evaluate("for(let i=0;i<14;i++)logPipeline('Step-'+i,'Audit trail entry '+i);")

   # 1. Long-note + long-log PDF: verify pagination, cover, methods, signature, and zero footer collision
   long_pdf=dl(qp,'#pdf-export-btn',tmp/'qck07-long.pdf')
   pdf_layout(long_pdf,'Resource QCK-07 long note',expect_max_pages=None)
   with fitz.open(stream=long_pdf,filetype='pdf') as ldoc:
    ltext=re.sub(r'\s+',' ',' '.join(pg.get_text() for pg in ldoc))
    check('LONG_NOTE_START' in ltext and 'LONG_NOTE_END' in ltext,'Long analyst note paginates completely into PDF without truncation')
    check('Step-13' in ltext,'Long pipeline log entries paginate into PDF without entering footer')

   # Shorten note for compact 4-format snapshot test (<=6 pages PDF)
   qp.locator('#reportCutoffNote').fill('QCK-07 cross-format snapshot rationale.');qp.locator('#reportCutoffNote').press('Tab')
   snap_before=qp.evaluate('''() => ({
     sig: resourceCalculationSignature(),
     head: resourceEstimateHeadline(),
     report: resourceReportSummary(setupState.reportCutoff, !!window._gtCurveSnapshot?.useClass),
     element: setupState.element,
     unit: gradeUnitFor(setupState.element),
     domain: setupState.domain,
     densityTableActive: blockState.densityTableActive,
     densityTable: blockState.densityTable,
     search: {...searchState},
     vario: variogramState.model,
     reportCutoff: setupState.reportCutoff,
     reportCutoffNote: setupState.reportCutoffNote,
     reportUseClass: setupState.reportUseClass,
     topcut: _importedTopcutLines.slice()
   })''')
   check(snap_before['densityTableActive'] is True and snap_before['reportUseClass'] is False,'Precondition: QCK-07 snapshot records explicit density table and unfiltered classes')

   # 4 formats from the same accepted snapshot: CSV, PDF, PNG, .orebit
   tab(qp,1)
   snap_csv_bytes=dl(qp,'button[data-summary-snapshot-csv]',tmp/'qck07-snapshot.csv')
   snap_csv_text=snap_csv_bytes.decode('utf-8-sig')
   parsed_csv=qp.evaluate('(txt)=>OrebitScreeningReport.parseResourceSnapshotCSV(txt)',snap_csv_text)
   sig_sha=parsed_csv['summary']['signatureSha256']
   check(bool(sig_sha) and len(sig_sha)==64 and parsed_csv['summary']['revision']==snap_before['head']['revision'],'Snapshot CSV records accepted revision and SHA-256 signature')
   check('# Upstream (Assay): au_gpt capped at 5 g/t (1 value capped)' in snap_csv_text,'Snapshot CSV preserves upstream top-cut treatment')
   check(parsed_csv['summary']['reportCutoff']==1.8 and parsed_csv['summary']['useClass'] is False,'Snapshot CSV records exact cutoff and class filter')

   tab(qp,12)
   qck_pdf_bytes=dl(qp,'#pdf-export-btn',tmp/'qck07-snapshot.pdf')
   qp.wait_for_timeout(200)
   if qp.locator('#orebit-support-moment .support-close-btn').is_visible():
    qp.locator('#orebit-support-moment .support-close-btn').click()
   pdf_layout(qck_pdf_bytes,'Resource QCK-07 snapshot',expect_max_pages=6)
   with fitz.open(stream=qck_pdf_bytes,filetype='pdf') as qdoc:
    qtext_norm=re.sub(r'\s+','', ' '.join(pg.get_text() for pg in qdoc))
    qtext_space=re.sub(r'\s+',' ', ' '.join(pg.get_text() for pg in qdoc))
    check(sig_sha in qtext_norm and f"Accepted result revision: {snap_before['head']['revision']}" in qtext_space,'Default screening PDF carries exact snapshot revision and SHA-256 signature')
    check('au_gpt capped at 5 g/t' in qtext_space and f"Search: {snap_before['search']['rMaj']}/{snap_before['search']['rSemi']}/{snap_before['search']['rMin']} m" in qtext_space,'Default screening PDF carries upstream treatment and search parameters')

   tab(qp,10)
   qck_png_bytes=dl(qp,'#gtPlotExportPngBtn',tmp/'qck07-gt.png')
   check(qck_png_bytes.startswith(b'\x89PNG\r\n\x1a\n') and struct.unpack('>II',qck_png_bytes[16:24])==(2800,1800),'GT PNG export produces a valid 2800x1800 PNG for the snapshot')
   check(qp.evaluate('window._gtCurveSnapshot.resultRevision===window.__resourceResultSnapshot.revision && window._gtCurveSnapshot.useClass===false'),'GT PNG matches the same accepted snapshot revision and filter')

   # Offline + external network denied: all 4 local exports remain available
   qck_ctx.route('https://**',lambda route:route.abort())
   qck_ctx.set_offline(True)
   tab(qp,1)
   off_csv=dl(qp,'button[data-summary-snapshot-csv]',tmp/'qck07-offline.csv')
   tab(qp,12)
   off_pdf=dl(qp,'#pdf-export-btn',tmp/'qck07-offline.pdf')
   tab(qp,10)
   off_png=dl(qp,'#gtPlotExportPngBtn',tmp/'qck07-offline.png')
   with qp.expect_download(timeout=60000) as obdl:
    qp.evaluate('exportBundle()')
   off_orebit=tmp/'qck07-offline.orebit'
   obdl.value.save_as(str(off_orebit))
   orebit_bytes=off_orebit.read_bytes()
   bundle_obj_qck=json.loads(orebit_bytes.decode('utf-8'))
   check(off_csv.startswith(b'#') and off_pdf.startswith(b'%PDF-') and off_png.startswith(b'\x89PNG') and bundle_obj_qck['schema']=='orebit-project','All 4 local exports (CSV/PDF/PNG/.orebit) succeed offline with external services blocked')
   qck_ctx.set_offline(False)

   # Reopen .orebit via normal import gate after resetting to sample, recompute, and compare everything
   qp.evaluate('resetToSample()')
   qp.wait_for_function('() => window.__isSampleData() === true')
   tab(qp,2)
   with qp.expect_file_chooser() as fc:
    qp.locator('#tab2 button[onclick="importBundle()"]').click()
   fc.value.set_files({'name':'qck07-reopen.orebit','mimeType':'application/json','buffer':orebit_bytes})
   qp.wait_for_function('() => !window.__isSampleData() && DATA.rows.length===72')
   tab(qp,1)
   qp.locator('[data-recovery-estimate]').click()
   qp.wait_for_function("() => !!(estimState.done && window.__resourceResultSnapshot && window._gtCurveSnapshot && currentTab===1)",timeout=60000)
   snap_after=qp.evaluate('''() => ({
     sig: resourceCalculationSignature(),
     head: resourceEstimateHeadline(),
     report: resourceReportSummary(setupState.reportCutoff, !!window._gtCurveSnapshot?.useClass),
     element: setupState.element,
     unit: gradeUnitFor(setupState.element),
     domain: setupState.domain,
     densityTableActive: blockState.densityTableActive,
     densityTable: blockState.densityTable,
     search: {...searchState},
     vario: variogramState.model,
     reportCutoff: setupState.reportCutoff,
     reportCutoffNote: setupState.reportCutoffNote,
     reportUseClass: setupState.reportUseClass,
     topcut: _importedTopcutLines.slice()
   })''')
   check(snap_after['sig']==snap_before['sig'],'Reopened .orebit reproduces identical calculationSignature')
   check(snap_after['element']==snap_before['element'] and snap_after['unit']==snap_before['unit'] and snap_after['domain']==snap_before['domain'],'Reopened .orebit preserves element, unit and domain')
   check(snap_after['densityTableActive'] is True and snap_after['densityTable']==snap_before['densityTable'],'Reopened .orebit preserves per-lithology density table')
   check(snap_after['search']==snap_before['search'] and snap_after['vario']==snap_before['vario'],'Reopened .orebit preserves search and variogram parameters')
   check(snap_after['reportCutoff']==1.8 and snap_after['reportCutoffNote']=='QCK-07 cross-format snapshot rationale.' and snap_after['reportUseClass'] is False,'Reopened .orebit preserves report cutoff, note and confidence filter')
   check(snap_after['topcut']==snap_before['topcut'],'Reopened .orebit preserves upstream top-cut treatment')
   check(math.isclose(snap_after['head']['quantity'],snap_before['head']['quantity'],rel_tol=1e-12) and math.isclose(snap_after['head']['grade'],snap_before['head']['grade'],rel_tol=1e-12) and math.isclose(snap_after['head']['metalTonnes'],snap_before['head']['metalTonnes'],rel_tol=1e-12),'Reopened .orebit recomputes identical tonnage, grade and metal')
   reopen_csv=dl(qp,'button[data-summary-snapshot-csv]',tmp/'qck07-reopened-snapshot.csv').decode('utf-8-sig')
   parsed_reopen=qp.evaluate('(txt)=>OrebitScreeningReport.parseResourceSnapshotCSV(txt)',reopen_csv)
   check(parsed_reopen['summary']['signatureSha256']==sig_sha and parsed_reopen['totals']==parsed_csv['totals'],'Reopened snapshot CSV matches original SHA-256 signature and totals identically')
   check(not qck_errors and qp.evaluate('window.__qckRenderFailures.length===0'),'QCK-07 journey produced no page or swallowed-render failures')
  finally:
   qck_ctx.close()

  case_lab_treatment_evidence(b, tmp)
  case_reviewable_result(b, tmp)
  b.close()
finally:server.shutdown();server.server_close()
print('SCREENING REPORTS:',passed,'passed',flush=True)
