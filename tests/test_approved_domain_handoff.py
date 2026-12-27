#!/usr/bin/env python3
"""The approved Core solid travels to Resource by itself: cut, labelled, and never silently lost."""
import csv
import functools
import http.server
import os
import sys
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

from geological_review_fixture import reviewed_packet

ROOT = next(p for p in Path(__file__).resolve().parents if (p / 'build/build.mjs').is_file())
DIST = Path(os.environ.get('OREBIT_TEST_DIST', ROOT / 'dist'))

PASSED = 0
# One solid per code, side by side; the measured spans below decide the labels.
CODES = {'SAP': 0, 'LIM': 200}
# Spans per interval index within each hole, as (state, share of the interval).
SPANS = """async ([base, codes]) => {
  const cols=DATA.columns||DATA.cols,context=await OrebitAssayWorkflow.estimationContext(),at=n=>cols.indexOf(n);
  const sourceRevision=await _opcAssayDataRevision({columns:cols,rows:DATA.rows}),geologicalRevision=await _opcSha256(base);
  const intervals=DATA.rows.map((row,index)=>{
    const from=Number(row[at('from_m')]),to=Number(row[at('to_m')]),mid=(from+to)/2,hole=Math.floor(index/4),code=codes[hole%codes.length];
    const parts=hole===3?[['boundary',from,to]]:index%4===0?[['inside',from,to]]:index%4===1?[['inside',from,mid],['outside',mid,to]]:[['outside',from,to]];
    const len=s=>parts.filter(p=>p[0]===s).reduce((n,p)=>n+p[2]-p[1],0),status=parts.length>1?'crossing':parts[0][0];
    const spans=parts.map(([state,entryMD,exitMD])=>({state,entryMD,exitMD,supportLength:exitMD-entryMD}));
    return {parentObservationId:context.parentObservationIds[index],holeId:String(row[at('hole_id')]),from:row[at('from_m')],to:row[at('to_m')],status,geometryStatus:'measured',
      domains:codes.map(c=>c===code?{code:c,status,insideLength:len('inside'),outsideLength:len('outside'),boundaryLength:len('boundary'),spans}
        :{code:c,status:'outside',insideLength:0,outsideLength:to-from,boundaryLength:0,spans:[{state:'outside',entryMD:from,exitMD:to,supportLength:to-from}]}),
      spans:spans.map(s=>({...s,geologicalDomainId:s.state==='inside'?code:s.state==='outside'?'__OUTSIDE__':'__BOUNDARY__'}))};
  });
  const packet={schema:'orebit-assay-interval-membership',version:1,sourceRevision,geologicalRevision,intervals};
  packet.revision=await _opcSha256(packet);base.intervalMembership=packet;
  return OrebitHandoff.acceptReturnedDomain(base);
}"""
# What the real handoff would send, without leaving the page.
SENT = """async () => {
  const said=[],old=window.toast;window.toast=(m,k)=>{if(k==='warn')said.push(m);return old(m,k)};
  try{const spans=await approvedDomainSpans(OrebitHandoff.domain());
    const file=OrebitHandoff.capture(()=>exportMasterForEstimation({_allowStale:true,domainSpans:spans}));
    return {text:file.text,said};}
  finally{window.toast=old}
}"""


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def check(value, message):
    global PASSED
    assert value, message
    PASSED += 1
    print('PASS:', message, flush=True)


def box(x):
    return {'v': [[x, 0, 6], [x + 100, 0, 6], [x + 100, 100, 6], [x, 100, 6], [x, 0, 0], [x + 100, 0, 0], [x + 100, 100, 0], [x, 100, 0]],
            'f': [[0, 1, 2], [0, 2, 3], [4, 6, 5], [4, 7, 6], [0, 4, 5], [0, 5, 1], [1, 5, 6], [1, 6, 2], [2, 7, 3], [2, 6, 7], [3, 7, 4], [3, 4, 0]]}


def packet(codes):
    parts = [reviewed_packet(box(CODES[c]), 60000, code=c) for c in codes]
    out = parts[0]
    out['domains'] = [p['domains'][0] for p in parts]
    out['handoff']['volume'] = 60000 * len(parts)
    return out


def rows(text):
    return list(csv.DictReader(line for line in text.splitlines() if not line.startswith('#')))


def main():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(DIST)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=['--no-sandbox', '--disable-gpu'])
        errors = []
        source = Path(tmp) / 'holes.csv'
        source.write_text('hole_id,from_m,to_m,midx,midy,midz,au_gpt\n' + ''.join(
            f'H{i // 4},{i % 4 * 2},{i % 4 * 2 + 2},{20 + i // 4 * 15},{30 + i // 4 % 3 * 20},{300 - i % 4 * 2},{1 + i / 10}\n' for i in range(24)))

        def install_canary(page, label):
            page.evaluate("""() => {
              window.__handRenderFailures = [];
              const orig = window.safeRender;
              if (typeof orig === 'function') {
                window.safeRender = function(name, fn) {
                  let threw = false;
                  const wrapped = function() { try { return fn.apply(this, arguments); } catch (e) { threw = true; window.__handRenderFailures.push({name, message: String(e)}); throw e; } };
                  return orig.call(this, name, wrapped);
                };
              }
            }""")
            canary_ok = page.evaluate("""() => {
              if (typeof window.safeRender !== 'function') return false;
              const n0 = window.__handRenderFailures.length;
              window.safeRender('__canary__', () => { throw new Error('canary-boom'); });
              const caught = window.__handRenderFailures.length > n0;
              window.__handRenderFailures.length = n0;
              return caught;
            }""")
            check(canary_ok is True, f'{label}: safeRender canary catches live failure')

        def assay(csv_path=source):
            context = browser.new_context(viewport={'width': 1440, 'height': 1000})
            context.add_init_script("try{localStorage.setItem('orebit.samplePractice.v1','1');localStorage.setItem('orebit.lang','en')}catch(e){}")
            page = context.new_page()
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(f'{base}/Assay.html', wait_until='load')
            page.wait_for_function('()=>window.__i18nBooted===true && window.OrebitAssayWorkflow')
            install_canary(page, 'Assay')
            page.locator('#fileInput').set_input_files(str(csv_path))
            page.wait_for_function('()=>DATA?.rows?.length===24')
            return page

        page = assay()
        plain = page.evaluate(SENT)
        check('approved domain' not in plain['text'] and not plain['said'], f'without an approved domain nothing is added and nothing is said {plain["said"]}')

        check(page.evaluate(SPANS, [packet(['SAP']), ['SAP']]) is True, 'the approved domain is bound to this data')
        raw = page.evaluate('JSON.stringify(DATA.rows)')
        sent = page.evaluate(SENT)
        got = rows(sent['text'])
        metres = lambda d: sum(float(r['to_m']) - float(r['from_m']) for r in got if r['domain'] == d)
        check({r['domain'] for r in got} == {'SAP', 'Unassigned'} and metres('SAP') == 5 * 3, f'the 15 m measured inside the solid are SAP ({metres("SAP")} m)')
        check(all(float(r['to_m']) <= 3 for r in got if r['domain'] == 'SAP') and not any(r['hole_id'] == 'H3' and r['domain'] == 'SAP' for r in got),
              'samples stop at the contact, and a hole on the solid face is not assigned')
        check('# approved domain metres: SAP=15.00; boundary=8.00; outside=25.00;' in sent['text'] and not sent['said'], 'the file states the metres taken and left')
        check('1 hole(s) lie on the solid boundary with no metre inside, a geologist should check them: H3\n' in sent['text'],
              'the file names the hole that the domain loses')
        check(page.evaluate('JSON.stringify(DATA.rows)') == raw, 'the Assay data itself is not changed')

        # Prototype-key and state-key domain names ('toString', '__proto__', 'boundary') must not collide.
        proto_res = page.evaluate("""() => {
          const fake = [[
            {state: 'inside', geologicalDomainId: 'toString', entryMD: 0, exitMD: 2},
            {state: 'inside', geologicalDomainId: '__proto__', entryMD: 2, exitMD: 5},
            {state: 'inside', geologicalDomainId: 'boundary', entryMD: 5, exitMD: 9},
            {state: 'boundary', geologicalDomainId: '__BOUNDARY__', entryMD: 9, exitMD: 10},
            {state: 'outside', geologicalDomainId: '__OUTSIDE__', entryMD: 10, exitMD: 12}
          ]];
          fake.revision = 'rev1\\ninjected';
          const m = approvedDomainMetres(fake);
          const lines = _approvedDomainCsvLines(fake);
          return {
            protoNull: Object.getPrototypeOf(m.inside) === null && Object.getPrototypeOf(m.states) === null,
            toStringLen: m.inside['toString'],
            protoLen: m.inside['__proto__'],
            insideBoundary: m.inside['boundary'],
            stateBoundary: m.states['boundary'],
            lines
          };
        }""")
        check(proto_res['protoNull'] and proto_res['toStringLen'] == 2 and proto_res['protoLen'] == 3
              and proto_res['insideBoundary'] == 4 and proto_res['stateBoundary'] == 1
              and len(proto_res['lines']) == 2 and '\n' not in proto_res['lines'][0],
              f'approvedDomainMetres isolates Object.create(null) domain and state maps ({proto_res})')

        page.evaluate("DATA.rows[0][DATA.cols.indexOf('au_gpt')]=0.5")
        changed = page.evaluate(SENT)
        check('approved domain' not in changed['text'] and len(changed['said']) == 1, 'edited data is not labelled from the old measurement, and the user is told')
        check(page.evaluate('() => window.__handRenderFailures') == [], 'Assay zero swallowed render errors')
        page.context.close()

        # Regression: edited Assay data with a legacy 'SAP' domain column must NOT auto-select SAP in Resource.
        legacy_source = Path(tmp) / 'holes_legacy_domain.csv'
        legacy_source.write_text('hole_id,from_m,to_m,midx,midy,midz,au_gpt,domain\n' + ''.join(
            f'H{i // 4},{i % 4 * 2},{i % 4 * 2 + 2},{20 + i // 4 * 15},{30 + i // 4 % 3 * 20},{300 - i % 4 * 2},{1 + i / 10},{"SAP" if i < 12 else "LIM"}\n' for i in range(24)))
        page = assay(legacy_source)
        check(page.evaluate(SPANS, [packet(['SAP']), ['SAP']]) is True, 'legacy-domain Assay bound to SAP')
        page.evaluate("DATA.rows[0][DATA.cols.indexOf('au_gpt')]=0.5; OrebitQuickRun.expect('Resource')")
        check(page.evaluate('sendResourceHandoff(true)') is False, 'background refresh cannot drop an approved domain')
        page.evaluate('window.sent = sendResourceHandoff(false,true); void 0')
        dialog = page.get_by_role('dialog').filter(has_text='without the approved domain')
        dialog.get_by_role('button', name='Cancel').click(timeout=5000)
        check(page.evaluate('window.sent') is False and 'Assay.html' in page.url, 'cancel keeps the edited data in Assay')
        with page.expect_navigation(url='**/Resource.html*', timeout=60000):
            page.evaluate('void sendResourceHandoff(false,true)')
            dialog.get_by_role('button', name='Continue').click(timeout=5000)
        page.wait_for_function("()=>window.__i18nBooted===true&&DATA?.rows?.length>0&&document.getElementById('resultSummary')?.dataset.state==='pending'", timeout=60000)
        install_canary(page, 'Resource (stale handoff)')
        page.wait_for_function("()=>OrebitHandoff.domainReady().then(()=>true)", timeout=30000)
        stale_state = page.evaluate("({d:setupState.domain,used:rowsFiltered().length,all:DATA.rows.length,hasHeader:(_lastRawComments||[]).some(l=>/^approved domain:/.test(l))})")
        check(stale_state['d'] == 'all' and stale_state['used'] == stale_state['all'] and not stale_state['hasHeader'],
              f'edited Assay stale domain is NOT auto-selected in Resource even when legacy domain column has SAP ({stale_state})')
        check(page.evaluate('() => window.__handRenderFailures') == [], 'Resource stale zero swallowed render errors')
        page.context.close()

        for codes, chosen in ((['SAP'], 'SAP'), (['SAP', 'LIM'], 'all')):
            page = assay()
            check(page.evaluate(SPANS, [packet(codes), codes]) is True, f'{len(codes)} approved domain(s) bound')
            page.evaluate("OrebitQuickRun.expect('Resource');window.__said=[];const o=window.toast;window.toast=(m,k)=>{window.__said.push(m);return o(m,k)};void 0")
            with page.expect_navigation(url='**/Resource.html*', timeout=60000):
                page.evaluate('void sendResourceHandoff(false,true)')
            page.wait_for_function("()=>window.__i18nBooted===true&&DATA?.rows?.length>0&&DATA.cols.includes('domain')&&document.getElementById('resultSummary')?.dataset.state==='pending'", timeout=60000)
            install_canary(page, f'Resource ({codes})')
            page.wait_for_function("()=>OrebitHandoff.domainReady().then(()=>true)", timeout=30000)
            if chosen != 'all':
                page.wait_for_function("(want)=>setupState.domain===want", arg=chosen, timeout=15000)
            else:
                page.wait_for_timeout(500)
            state = page.evaluate("({d:setupState.domain,used:rowsFiltered().length,all:DATA.rows.length,list:uniqueDomains().sort(),done:estimState.done})")
            check(state['d'] == chosen and set(codes) < set(state['list']) and not state['done'] and (state['used'] < state['all']) == (chosen != 'all'),
                  f'quick arrival with {codes}: scope {state["d"]}, {state["used"]} of {state["all"]} samples, no estimate yet')
            check(page.evaluate('() => window.__handRenderFailures') == [], f'Resource ({codes}) zero swallowed render errors')
            page.context.close()
        check(not errors, f'no page errors {errors}')
        browser.close()
    server.shutdown()
    print(f'\nAPPROVED DOMAIN HANDOFF: {PASSED} passed')


if __name__ == '__main__':
    sys.exit(main())
