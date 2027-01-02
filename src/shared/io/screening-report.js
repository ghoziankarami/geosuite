(function () {
 'use strict';
 const ascii = value => String(value == null ? 'not available' : value).replace(/≥/g,'>=').replace(/≤/g,'<=').replace(/×/g,'x').replace(/→/g,'->').replace(/[–—]/g,'-').replace(/³/g,'3').replace(/²/g,'2').replace(/°/g,' deg').replace(/•/g,'-').replace(/±/g,'+/-').replace(/[Δδ]/g,'delta').replace(/σ/g,'sigma').replace(/γ/g,'gamma').replace(/[Σ∑]/g,'sum').replace(/μ/g,'u').replace(/ρ/g,'rho').replace(/λ/g,'lambda').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e\n]/g,'');
 function prepare(pdf){
   if(pdf._orebitPrepared)return pdf;pdf._orebitPrepared=true;
   const clean=value=>typeof value==='string'?ascii(value):Array.isArray(value)?value.map(clean):value;
   const originalText=pdf.text,originalSplit=pdf.splitTextToSize;
   // Built-in Helvetica has no Unicode glyph map. Sanitize before measuring
   // and drawing so arrows/bullets cannot inflate width or become unreadable UTF-16.
   pdf.text=function(value,...args){return originalText.call(this,clean(value),...args);};
   pdf.splitTextToSize=function(value,...args){return originalSplit.call(this,clean(value),...args);};
   return pdf;
 }
 const ink=[24,41,54],teal=[0,112,108],muted=[94,111,122];
 function header(pdf,module,title,subtitle){
   pdf.internal.getCurrentPageInfo().pageContext.orebitSectionTitle=ascii(title);
   const W=pdf.internal.pageSize.getWidth();
   pdf.setFillColor(...teal);pdf.rect(0,0,W,4,'F');
   pdf.setFont('helvetica','bold');pdf.setTextColor(...teal);pdf.setFontSize(10);pdf.text('OREBIT / '+ascii(module).toUpperCase(),15,16);
   pdf.setTextColor(...ink);pdf.setFontSize(19);pdf.text(ascii(title),15,28);
   pdf.setFont('helvetica','normal');pdf.setFontSize(9);pdf.setTextColor(...muted);pdf.text(ascii(subtitle),15,36);
   pdf.setDrawColor(219,228,231);pdf.line(15,41,W-15,41);
 }
 // Content is paginated before the footer. A long note/parameter record is never clipped.
 function cards(pdf,module,rows,opts={}){
   const W=pdf.internal.pageSize.getWidth(),H=pdf.internal.pageSize.getHeight();let y=49,index=opts.afterPage||0;
   const newPage=()=>{opts.insert?pdf.insertPage(++index):pdf.addPage();if(opts.insert)pdf.setPage(index);header(pdf,module,opts.title,opts.subtitle);y=49;};
   const tail=pdf._orebitCardsTail,reuse=!opts.insert&&tail&&tail.module===module&&tail.title===opts.title&&tail.page===pdf.internal.getNumberOfPages();
   let numbering=reuse?tail.nextNumber:0;
   if(reuse){pdf.setPage(tail.page);y=tail.y;}
   else if(!opts.insert&&Number.isFinite(opts.startY)&&opts.startY>=49&&opts.startY<H-55){
     pdf.setPage(pdf.internal.getNumberOfPages());y=opts.startY;
     pdf.setFont('helvetica','bold');pdf.setFontSize(15);pdf.setTextColor(...teal);pdf.text(ascii(opts.title),15,y);y+=12;
     const context=pdf.internal.getCurrentPageInfo().pageContext;
     context.orebitSectionTitle=(context.orebitSectionTitle||module)+' / '+ascii(opts.title);
   }else newPage();
   rows.forEach(([label,value],rowIndex)=>{
     const first=!!opts.executive&&rowIndex===0,bodySize=11,lineHeight=5.2;
     pdf.setFont('helvetica','normal');pdf.setFontSize(bodySize);
     const labelWidth=44,valueX=69,valueWidth=W-valueX-20;
     const lines=pdf.splitTextToSize(readable(value,label),valueWidth);
     pdf.setFont('helvetica','bold');pdf.setFontSize(10);
     const labels=pdf.splitTextToSize(ascii(label).replace(/^\d+\.\s*/,''),labelWidth);let at=0,continued=false;
     do{
       const labelHeight=labels.length*4.8;
       if(H-22-y<Math.max(labelHeight,lineHeight)+10)newPage();
       const count=Math.max(1,Math.min(lines.length-at,Math.floor((H-22-y-10)/lineHeight)));
       const height=Math.max(labelHeight,count*lineHeight)+10;
       pdf.setFillColor(...(first?[230,245,242]:[245,248,249]));pdf.roundedRect(15,y,W-30,height,2,2,'F');
       pdf.setFillColor(...teal);pdf.roundedRect(15,y,1.2,height,0.5,0.5,'F');
       pdf.setFont('helvetica','bold');pdf.setFontSize(10);pdf.setTextColor(...teal);pdf.text(labels,20,y+8);
       if(continued){pdf.setFontSize(7);pdf.text('(continued)',W-20,y+4,{align:'right'});}
       pdf.setFont('helvetica','normal');pdf.setFontSize(bodySize);pdf.setTextColor(...ink);
       let lineY=y+8;for(const line of lines.slice(at,at+count)){pdf.text(line,valueX,lineY);lineY+=lineHeight;}
       y+=height+3;at+=count;continued=true;if(at<lines.length)newPage();
     }while(at<lines.length);
     numbering++;
   });
   pdf._orebitCardsTail={module,title:opts.title,page:pdf.internal.getNumberOfPages(),y,nextNumber:numbering};
   pdf.setPage(pdf.internal.getNumberOfPages());
 }
 function recordAudit(module,rows){
   window._reportAuditSnapshot={module,rows:rows.map(row=>row.map(ascii)),generated:new Date().toISOString()};
   return window._reportAuditSnapshot;
 }
 function append(pdf,module,rows,opts={}){
   const snap=recordAudit(module,rows);
   cards(pdf,module,snap.rows,{title:'Screening due-diligence insight',subtitle:'Data, assumptions and calculation audit | Orebit '+module,startY:opts.startY});
 }
 function auditTable(pdf,module,rows,opts={}){
   const snap=recordAudit(module,rows);
   const W=pdf.internal.pageSize.getWidth(),H=pdf.internal.pageSize.getHeight();
   const title=opts.title||'Screening due-diligence insight';
   const subtitle=opts.subtitle||'Data, assumptions and calculation audit | Orebit '+module;
   const startAuditPage=()=>{pdf.addPage();header(pdf,module,title,subtitle);return 46;};
   let y=startAuditPage();
   const labelW=48,valW=W-30-labelW,lineH=3.1;
   const compact=(value,label)=>{
     const text=readable(value,label).replace(/\n+/g,' · ');
     return text.length>210?text.slice(0,207)+'...':text;
   };
   snap.rows.forEach(([label,value],idx)=>{
     pdf.setFont('helvetica','bold');pdf.setFontSize(7.2);
     const lblLines=pdf.splitTextToSize(ascii(label).replace(/^\d+\.\s*/,''),labelW-4);
     pdf.setFont('helvetica','normal');pdf.setFontSize(7.2);
     const valLines=pdf.splitTextToSize(compact(value,label),valW-4);
     const rowH=Math.max(lblLines.length,valLines.length)*lineH+2.6;
     if(y+rowH>H-18)y=startAuditPage();
     if(idx%2===1){pdf.setFillColor(245,248,249);pdf.rect(15,y,W-30,rowH,'F');}
     pdf.setDrawColor(219,228,231);pdf.setLineWidth(0.2);pdf.line(15,y+rowH,W-15,y+rowH);
     pdf.setFont('helvetica','bold');pdf.setTextColor(...teal);
     lblLines.forEach((l,i)=>pdf.text(l,17,y+3.3+i*lineH));
     pdf.setFont('helvetica','normal');pdf.setTextColor(...ink);
     valLines.forEach((l,i)=>pdf.text(l,15+labelW+2,y+3.3+i*lineH));
     y+=rowH;
   });
   pdf.setPage(pdf.internal.getNumberOfPages());
 }
  // One formatter for headline, summary card and PDF: three significant digits,
  // counts (blocks, validation pairs) kept whole. CSV/audit/project
  // exports keep their own fixed-precision format and are not touched.
  function summaryNumber(value,{count=false}={}){
    // A blank field is not a zero: '' would otherwise coerce to 0 and print as "0".
    if(value==null||(typeof value==='string'&&value.trim()===''))return null;
    const n=Number(value);
    if(!Number.isFinite(n))return null;
    const locale=document.documentElement.lang==='id'?'id-ID':'en-US';
    if(count&&Number.isInteger(n))return n.toLocaleString(locale);
    return new Intl.NumberFormat(locale,{maximumSignificantDigits:3}).format(n);
  }
  function quantity(value,digits=6){
   if(value==null||!Number.isFinite(Number(value)))return null;
   const n=Number(value),locale=document.documentElement.lang==='id'?'id-ID':'en-US';
   return n!==0&&Math.abs(n)<10**-digits?n.toExponential(2):n.toLocaleString(locale,{maximumFractionDigits:digits});
 }
 // Keep machine-readable originals in the audit snapshot, but print labelled fields.
 function readable(value,label=''){
   const source=ascii(value).replace(/^#\s*/gm,'').trim();
   try{
     const parsed=JSON.parse(source);
     if(parsed&&typeof parsed==='object'){
       if(label==='Search pass counts')return Object.entries(parsed).map(([pass,n])=>
         ({0:'Unestimated',1:'Primary search',2:'Fallback search'}[pass]||'Search pass '+pass)+': '+n).join('\n');
       // Generic audit JSON is not an Assay review schema: a model's unit may
       // describe distance rather than grade. Preserve every field and its meaning.
       const human=key=>String(key).replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/^./,c=>c.toUpperCase());
       const lines=[];
       const visit=(item,path)=>{
         if(item&&typeof item==='object'){
           const entries=Object.entries(item);
           if(!entries.length)lines.push(path+': not available');
           for(const [key,v] of entries)visit(v,path?path+' / '+human(key):human(key));
         }else lines.push(path+': '+(item==null?'not available':String(item)));
       };
       visit(parsed,'');return lines.join('\n');
     }
   }catch(_){/* ordinary prose */}
   return source;
 }
 function executive(pdf,module,brief,tr){
   pdf.insertPage(1);pdf.setPage(1);
   const W=pdf.internal.pageSize.getWidth(),H=pdf.internal.pageSize.getHeight(),width=W-30;
   header(pdf,module,tr('title'),tr('subtitle'));
   // A bounded cover is a reading aid, not a replacement for full notes/settings.
   // Every original section follows on page 2, including text shortened here.
   const text=(value,x,y,maxWidth,maxLines,size=10,color=ink,bold=false)=>{
     pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(size);pdf.setTextColor(...color);
     let lines=pdf.splitTextToSize(readable(value),maxWidth);
     if(lines.length>maxLines){lines=lines.slice(0,maxLines);lines[maxLines-1]=lines[maxLines-1].replace(/\s+\S*$/,'')+'...';}
     pdf.text(lines,x,y,{lineHeightFactor:1.3});
   };
   const hasQ5=Boolean(brief.headline||brief.cutoffTable);
   if(hasQ5){
     text(tr('brief.scope'),15,45.5,width,1,7.5,muted,true);
     text(brief.scope,15,50,width,1,9);
     pdf.setFillColor(236,245,244);pdf.roundedRect(15,52.5,width,16,2,2,'F');
     pdf.setFillColor(...teal);pdf.roundedRect(15,52.5,1.2,16,0.5,0.5,'F');
     text(brief.headline||'',19,57.5,width-7,1,10,teal,true);
     if(brief.basis)text(brief.basis,19,62.3,width-7,1,7.5,ink);
     if(brief.assumed)text(brief.assumed,19,66.6,width-7,1,7.5,muted);
     const gap=5,cell=(width-gap)/2,top=70.5,cardH=23.5;
     brief.metrics.slice(0,4).forEach((metric,i)=>{
       const x=15+(i%2)*(cell+gap),y=top+Math.floor(i/2)*(cardH+gap);
       pdf.setFillColor(245,248,249);pdf.roundedRect(x,y,cell,cardH,2,2,'F');
       text(metric.label,x+4,y+5.5,cell-8,1,7.5,muted,true);
       const value=ascii(metric.value==null?tr('brief.unavailable'):metric.value);
       pdf.setFont('helvetica','bold');let size=19;pdf.setFontSize(size);
       while(size>12&&pdf.getTextWidth(value)>cell-8){size--;pdf.setFontSize(size);}
       text(value,x+4,y+14.5,cell-8,1,size,teal,true);
       text(metric.detail||'',x+4,y+20.5,cell-8,1,7,muted);
     });
     const y=125.5,warning=brief.attentionRequired,hasCv=Boolean(brief.cvVerdict?.text);
     const readoutH=hasCv?20.5:16.5;
     pdf.setFillColor(...(warning?[255,246,225]:[230,245,242]));pdf.roundedRect(15,y,width,readoutH,2,2,'F');
     text(tr('brief.readout'),19,y+5,width-8,1,7.5,warning?[125,83,8]:teal,true);
     text(brief.interpretation,19,y+10,width-8,2,8.5);
     if(hasCv){
       const tier=brief.cvVerdict.tier;
       const cvColor=tier==='good'?[22,163,74]:tier==='review'?[180,83,9]:tier==='weak'?[185,28,28]:muted;
       text(brief.cvVerdict.text,19,y+18.2,width-8,1,7.5,cvColor,true);
     }
     const ct=brief.cutoffTable;
     if(ct&&Array.isArray(ct.rows)&&ct.rows.length){
       let ty=150;
       text(ct.title||'',15,ty,width,1,8.5,teal,true);ty+=3;
       const cols=ct.columns||[],xs=[17,64,114,162];
       pdf.setFillColor(236,244,245);pdf.rect(15,ty,width,5,'F');
       pdf.setFont('helvetica','bold');pdf.setFontSize(7.5);pdf.setTextColor(...ink);
       cols.slice(0,4).forEach((c,ci)=>pdf.text(ascii(c),xs[ci],ty+3.6));
       ty+=5;
       ct.rows.slice(0,5).forEach((r,ri)=>{
         if(ri%2===1){pdf.setFillColor(248,250,251);pdf.rect(15,ty,width,4.6,'F');}
         pdf.setFont('helvetica','normal');pdf.setFontSize(7.5);pdf.setTextColor(...ink);
         r.slice(0,4).forEach((v,ci)=>pdf.text(ascii(v),xs[ci],ty+3.4));
         ty+=4.6;
       });
       pdf.setDrawColor(219,228,231);pdf.setLineWidth(0.2);pdf.line(15,ty,W-15,ty);
       text(tr('brief.attentionTitle'),15,187,width,1,8.5,teal,true);
       text(brief.attention,15,192.5,width,3,9);
       pdf.setDrawColor(219,228,231);pdf.line(15,212,W-15,212);
       text(tr('brief.nextTitle'),15,219,width,1,8.5,teal,true);
       text(brief.next,15,225,width,3,9.5);
     }else{
       text(tr('brief.attentionTitle'),15,185,width,1,9,teal,true);
       text(brief.attention,15,193,width,3,10);
       pdf.setDrawColor(219,228,231);pdf.line(15,210,W-15,210);
       text(tr('brief.nextTitle'),15,221,width,1,9,teal,true);
       text(brief.next,15,229,width,3,11);
     }
   }else{
     text(tr('brief.scope'),15,48,width,1,8,muted,true);
     text(brief.scope,15,54,width,2,10);
     const gap=6,cell=(width-gap)/2,top=69,cardH=34;
     brief.metrics.slice(0,4).forEach((metric,i)=>{
       const x=15+(i%2)*(cell+gap),y=top+Math.floor(i/2)*(cardH+gap);
       pdf.setFillColor(245,248,249);pdf.roundedRect(x,y,cell,cardH,2,2,'F');
       text(metric.label,x+5,y+7,cell-10,1,8,muted,true);
       const value=ascii(metric.value==null?tr('brief.unavailable'):metric.value);
       pdf.setFont('helvetica','bold');let size=22;pdf.setFontSize(size);
       while(size>12&&pdf.getTextWidth(value)>cell-10){size--;pdf.setFontSize(size);}
       text(value,x+5,y+19,cell-10,1,size,teal,true);
       text(metric.detail||'',x+5,y+28,cell-10,1,8,muted);
     });
     const y=151,warning=brief.attentionRequired;
     pdf.setFillColor(...(warning?[255,246,225]:[230,245,242]));pdf.roundedRect(15,y,width,23,2,2,'F');
     text(tr('brief.readout'),20,y+7,width-10,1,8,warning?[125,83,8]:teal,true);
     text(brief.interpretation,20,y+14,width-10,2,10);
     text(tr('brief.attentionTitle'),15,185,width,1,9,teal,true);
     text(brief.attention,15,193,width,3,10);
     pdf.setDrawColor(219,228,231);pdf.line(15,210,W-15,210);
     text(tr('brief.nextTitle'),15,221,width,1,9,teal,true);
     text(brief.next,15,229,width,3,11);
   }
   text(tr('brief.limits'),15,H-36,width,2,8.5,muted);
   text(tr('brief.details'),15,H-22,width,1,8,teal,true);
   window._reportBriefSnapshot={module,...brief,detailStartPage:2};
 }
 function prepend(pdf,module,sections,brief){
   const prefix={Core:'core',Assay:'asy',Resource:'res'}[module],tr=key=>ascii(window.__t(prefix+'.reportSummary.'+key));
   window._reportExecutiveSnapshot={module,sections:sections.map(row=>row.map(ascii))};
   if(brief){
     executive(pdf,module,brief,tr);
     cards(pdf,module,window._reportExecutiveSnapshot.sections,{insert:true,afterPage:1,title:tr('brief.detailTitle'),subtitle:'Orebit '+module+' | '+tr('subtitle')});
   }else cards(pdf,module,window._reportExecutiveSnapshot.sections,{insert:true,executive:true,title:tr('title'),subtitle:'Orebit '+module+' | '+tr('subtitle')});
 }
 // Keep JSON in the downloadable machine record; reports use labelled values.
 // Recorded labels belong to the review snapshot, including a stale review.
 // Legacy records remain readable through generic names without discarding fields.
 function formatParameters(parameters){
   const tr=key=>window.__t('asy.workflow.pdf.'+key);
   const human=key=>String(key).replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').replace(/^./,c=>c.toUpperCase());
   const names={element:tr('element'),unit:tr('unit'),scope:tr('scope'),controls:tr('controls'),actualDomain:tr('domain'),actualTreatment:tr('treatment'),composite:tr('composite'),length:tr('length'),minimumTail:tr('tail'),breakAtLithology:tr('breakLithology')};
   const scalar=value=>value==null||value===''?tr('none'):typeof value==='boolean'?tr(value?'yes':'no'):String(value);
   const lines=[];
   const visit=(value,path)=>{
     if(Array.isArray(value)){
       if(value.every(item=>item==null||typeof item!=='object'))lines.push(path+': '+value.map(scalar).join(', '));
       else value.forEach((item,i)=>visit(item,path+' '+(i+1)));
     }else if(value&&typeof value==='object'){
       const entries=Object.entries(value);
       if(!entries.length)lines.push(path+': '+tr('none'));
       for(const [key,item] of entries)visit(item,path+' / '+human(key));
     }else lines.push(path+': '+scalar(value).replace(/^#\s*/gm,'').trim());
   };
   for(const [key,value] of Object.entries(parameters||{})){
     if(key==='controlLabels')continue;
     if(key==='controls'&&value&&typeof value==='object'){
       for(const [id,item] of Object.entries(value))visit(item,parameters.controlLabels?.[id]||human(id));
       if(!Object.keys(value).length)lines.push(names.controls+': '+tr('none'));
     }else if(key==='unit')visit(value?unitLabel(value):value,names.unit);
     else if(key==='composite'&&value&&typeof value==='object'){
       for(const [field,item] of Object.entries(value))visit(item,names.composite+' / '+(names[field]||human(field)));
     }else visit(value,names[key]||human(key));
   }
   return lines.join('\n');
 }
 function interpretation(pdf,module,record){
   if(!record||!Array.isArray(record.stages))return;
   window._reportInterpretationSnapshot=record;
   const tr=key=>ascii(window.__t('asy.workflow.'+key)),active=record.stages.filter(r=>r.parameters||r.note),pending=record.stages.filter(r=>!r.parameters&&!r.note);
   const rows=active.map(r=>{
     const status=tr(r.status==='not-reviewed'?'notReviewed':r.status);
     const body=[status,r.reviewedAt?'Reviewed at: '+r.reviewedAt:'',r.insight||'',r.note?'Interpretation: '+r.note:'Interpretation: no note provided',r.parameters?'Recorded settings (at review):\n'+formatParameters(r.parameters):'No reviewed settings recorded'].filter(Boolean).join('\n\n');
     return [r.title,body];
   });
   const spec=record.estimationSpec,approval=spec?.approval;
   if(approval){
     const say=(en,id)=>document.documentElement.lang==='id'?id:en;
     const status=record.estimationReadiness||{status:'unverified',reason:null};
     const population=spec.elements.map(element=>{
       const counts=element.decisions.reduce((out,row)=>{out[row.action]=(out[row.action]||0)+1;return out;},{});
       return element.elementId+' ('+element.unit+') | '+say('Domains: ','Domain: ')+(element.geologicalDomainIds||[]).join(', ')+' | '+
         say('Boundary: ','Batas: ')+element.boundaryPolicy+' | '+JSON.stringify(counts);
     });
     rows.unshift([say('Estimation population review','Tinjauan populasi estimasi'),[
       say('Current source check: ','Pemeriksaan sumber saat ini: ')+status.status+(status.reason?' | '+status.reason:''),
       say('Reviewer: ','Peninjau: ')+approval.reviewer+' | '+approval.at,
       say('Review rationale: ','Alasan tinjauan: ')+approval.reason,...population,
       say('Assay source revision: ','Revisi sumber Assay: ')+spec.sourceRevision,
       say('Geological revision: ','Revisi geologi: ')+spec.geologicalRevision,
       say('Measured membership revision: ','Revisi keanggotaan terukur: ')+spec.membershipRevision,
       say('This is a recorded population decision. A stale or invalid source check requires a new review before Resource export.','Ini rekaman keputusan populasi. Pemeriksaan sumber stale atau tidak valid memerlukan tinjauan ulang sebelum ekspor Resource.')
     ].join('\n')]);
   }
   if(pending.length)rows.push([tr('notReviewed'),pending.map(r=>r.title).join(', ')]);
   rows.unshift([tr('reviewRecord'),'Dataset: '+ascii(record.dataset?.name)+' | '+(record.dataset?.rows||0)+' rows. Only an explicit review records settings. Stale reviews refer to an earlier data/parameter state; re-review before relying on them. Optional tools are not a prerequisite for export.']);
   cards(pdf,module,rows,{title:tr('reviewRecord'),subtitle:'Orebit Assay | Stage decisions, notes and actual recorded settings'});
 }
 function footers(pdf,module){
   pdf.setProperties({title:'Orebit '+module+' screening report',author:'Orebit',subject:'Results, assumptions, interpretation and calculation audit',keywords:'screening, geology, due diligence'});
   const W=pdf.internal.pageSize.getWidth(),H=pdf.internal.pageSize.getHeight(),n=pdf.internal.getNumberOfPages();
   const seen=new Set();
   if(pdf.outline){for(let i=1;i<=n;i++){const title=pdf.internal.getPageInfo(i).pageContext.orebitSectionTitle;if(title&&!seen.has(title)){pdf.outline.add(null,title,{pageNumber:i});seen.add(title);}}}
   for(let i=1;i<=n;i++){
     pdf.setPage(i);pdf.setFillColor(255);pdf.rect(10,H-14,W-20,10,'F');pdf.setDrawColor(219,228,231);pdf.line(15,H-15,W-15,H-15);
     pdf.setFont('helvetica','normal');pdf.setFontSize(8);pdf.setTextColor(...muted);pdf.text('Orebit '+module+' | Screening | '+new Date().toISOString().slice(0,10),15,H-9);pdf.text(i+' / '+n,W-15,H-9,{align:'right'});
   }
   pdf.setPage(n);
 }
 function unitLabel(unit){
   const labels={gpt:'g/t',pct:'%',kgm3:'kg/m3',gm3:'g/m3',unitless:''};
   return Object.prototype.hasOwnProperty.call(labels,unit)?labels[unit]:String(unit||'');
 }
 // Safari can discard a scripted download after asynchronous chart rendering.
 function offerPdf(pdf,filename){
   const id=document.documentElement.lang==='id';
   const dialog=document.createElement('dialog');
   const title=document.createElement('h3');
   title.textContent=id?'PDF siap':'PDF ready';
   dialog.setAttribute('aria-label',title.textContent);
   const name=document.createElement('p');
   name.textContent=filename;
   const open=document.createElement('a'),download=document.createElement('a');
   open.textContent=id?'Buka PDF':'Open PDF';
   open.target='_blank';
   open.rel='noopener';
   download.textContent=id?'Unduh PDF':'Download PDF';
   download.download=filename;
   const close=document.createElement('button');
   close.type='button';
   close.textContent=id?'Tutup':'Close';
   close.onclick=()=>dialog.close();
   open.className=download.className=close.className='btn';
   dialog.append(title,name,open,' ',download,' ',close);
   const url=URL.createObjectURL(pdf.output('blob'));
   open.href=download.href=url;
   document.body.append(dialog);
   return new Promise(resolve=>{
     let requested=false;
     open.onclick=download.onclick=()=>{requested=true;};
     dialog.onclose=()=>{
       dialog.remove();
       // Allow a pending navigation or download to claim the blob.
       setTimeout(()=>URL.revokeObjectURL(url),requested?60000:0);
       resolve(requested);
     };
     dialog.showModal();
   });
 }
 async function save(pdf,module,filename){
   footers(pdf,module);const data=pdf.output('datauristring');
   const api=orebitFileApi();
   let saved=true;
   if(api?.save_file){
     const path=await api.save_file(filename,data.slice(data.indexOf(',')+1),'application/pdf');
     if(!path)return false;
     if(String(path).startsWith('ERROR'))throw Error(path);
   }else if(navigator.vendor==='Apple Computer, Inc.' && typeof HTMLDialogElement!=='undefined'){
     saved=await offerPdf(pdf,filename);
   }else{
     try{saved=await window.orebitSaveFile(filename,data,'application/pdf');}
     catch(error){console.warn('PDF bridge failed, jsPDF fallback:',error);pdf.save(filename);}
   }
   if(saved===false)return false;
   if(typeof window._recordExport==='function')window._recordExport('PDF','Orebit '+module+' - PDF Report',{filename,mime:'application/pdf',content:data.length<=1900000?data:''});
   return true;
 }
 // Carry source-declared exclusions through the CSV chain; this is provenance,
 // never a claim that a downstream app independently validated the raw source.
 function sourceScope(meta){
   const line=Array.isArray(meta?.raw)?meta.raw.find(row=>typeof row==='string'&&row.startsWith('validation-scope: {')):null;
   if(!line)return {lines:[],summary:''};
   try{const r=JSON.parse(line.slice('validation-scope: '.length));
     if(r.schema!=='orebit-core-validation-scope'||r.version!==1||!Array.isArray(r.included)||!Array.isArray(r.excluded)||typeof r.note!=='string')return {lines:[],summary:''};
     const id=document.documentElement.lang==='id';
     return {lines:['# '+line],summary:(id?'Lingkup sumber Core: ':'Core source scope: ')+r.included.length+(id?' lubang dipakai; ':' holes retained; ')+r.excluded.length+(id?' baris sumber dikecualikan. Alasan: ':' source records excluded. Reason: ')+r.note};
   }catch(_error){return {lines:[],summary:''};}
 }
 function parseResourceSnapshotCSV(csvText){
   const text=String(csvText||'').replace(/^\uFEFF/,'');
   const lines=text.split(/\r?\n/);
   const meta={};
   let summary=null;
   const dataLines=[];
   for(const raw of lines){
     const line=raw.trim();
     if(!line)continue;
     if(line.startsWith('#')){
       const body=line.slice(1).trim();
       if(body.startsWith('snapshot_summary:')){
         try{summary=JSON.parse(body.slice('snapshot_summary:'.length).trim());}catch(_e){}
       }else{
         const idx=body.indexOf(':');
         if(idx>0)meta[body.slice(0,idx).trim()]=body.slice(idx+1).trim();
       }
       continue;
     }
     dataLines.push(raw);
   }
   if(!dataLines.length)throw new Error('RESOURCE_SNAPSHOT_CSV_EMPTY');
   const splitRow=row=>{
     const out=[];let cur='',inQ=false;
     for(let i=0;i<row.length;i++){
       const ch=row[i];
       if(inQ){
         if(ch==='"'&&row[i+1]==='"'){cur+='"';i++;}
         else if(ch==='"')inQ=false;
         else cur+=ch;
       }else if(ch==='"'){inQ=true;}
       else if(ch===','){out.push(cur);cur='';}
       else cur+=ch;
     }
     out.push(cur);
     return out;
   };
   const headers=splitRow(dataLines[0].trim()).map(h=>h.trim());
   const idx=name=>headers.indexOf(name);
   const iGrade=idx('OK_GRADE')>=0?idx('OK_GRADE'):idx('OK');
   const iDens=idx('DENSITY');
   const iSup=idx('SUPPORT_VOLUME_M3');
   const iDx=idx('DX')>=0?idx('DX'):idx('X_INC');
   const iDy=idx('DY')>=0?idx('DY'):idx('Y_INC');
   const iDz=idx('DZ')>=0?idx('DZ'):idx('Z_INC');
   const iEst=idx('ESTIMATED');
   const isAuditFormat=idx('OK_GRADE')<0&&idx('OK')>=0;
   const unit=summary?.gradeUnit||'';
   const volumetric=unit==='kg/m³'||unit==='g/m³'||unit==='kg/m3'||unit==='g/m3';
   const energy=unit==='kcal/kg'||unit==='MJ/kg'||unit==='kcalkg'||unit==='mjkg';
   const energyFactor=(unit==='MJ/kg'||unit==='mjkg')?1:0.0041868;
   const blocks=[];
   let estimatedBlocks=0,tonnes=0,volume=0,gradeWeight=0,gradeDenom=0,metalTonnes=0,energyGJ=0;
   const metalFactor=unit==='%'?0.01:unit==='g/t'||unit==='ppm'||unit==='g/m³'||unit==='g/m3'?1e-6:unit==='ppb'?1e-9:unit==='kg/m³'||unit==='kg/m3'?1e-3:0;
   for(let r=1;r<dataLines.length;r++){
     const cells=splitRow(dataLines[r]);
     if(cells.length<headers.length)continue;
     const rawG=(iGrade>=0?cells[iGrade]:'').trim();
     const grade=(rawG===''||(isAuditFormat&&Number(rawG)===-999))?null:Number(rawG);
     const finiteGrade=grade!==null&&Number.isFinite(grade);
     const dens=iDens>=0&&cells[iDens].trim()!==''?Number(cells[iDens]):(summary?.uniformDensity??1);
     const dx=iDx>=0?Number(cells[iDx]):1,dy=iDy>=0?Number(cells[iDy]):1,dz=iDz>=0?Number(cells[iDz]):1;
     const cellVol=dx*dy*dz;
     const rawSup=iSup>=0?Number(cells[iSup]):0;
     const effVol=rawSup>0?rawSup:cellVol;
     const isEst=iEst>=0?(cells[iEst].trim()==='1'||cells[iEst].trim()==='true'):finiteGrade;
     blocks.push({grade:finiteGrade?grade:null,density:dens,supportVolume:rawSup,estimated:isEst});
     if(isEst&&finiteGrade){
       estimatedBlocks++;
       if(rawSup>0||iSup<0||!summary?.solid){
         const m=effVol*dens;
         const w=volumetric?effVol:m;
         tonnes+=m;volume+=effVol;gradeWeight+=w*grade;gradeDenom+=w;
         if(energy)energyGJ+=m*grade*energyFactor;
         else if(volumetric)metalTonnes+=effVol*grade*metalFactor;
         else metalTonnes+=m*grade*metalFactor;
       }
     }
   }
   const totalBlocks=blocks.length;
   const notEstimatedBlocks=totalBlocks-estimatedBlocks;
   const coveragePct=totalBlocks>0?(estimatedBlocks/totalBlocks)*100:null;
   const meanGrade=estimatedBlocks>0&&gradeDenom>0?gradeWeight/gradeDenom:null;
   return {
     meta,summary,headers,blocks,
     totals:{
       blocks:totalBlocks,estimatedBlocks,notEstimatedBlocks,coveragePct,
       tonnes,mt:tonnes/1e6,volume,volMm3:volume/1e6,
       meanGrade,metalTonnes:(energy||meanGrade===null)?null:metalTonnes,
       energyGJ:(!energy||meanGrade===null)?null:energyGJ
     }
   };
 }
 const _LAB_QUAL_SCHEMA='orebit-lab-qualifiers';
 const _LAB_QUAL_MAX_LINE=8192;
 const _LAB_QUAL_BASES=new Set(['explicit-source','direct-import','unknown']);
 const _LAB_QUAL_POLICY={below:'half-limit',above:'at-limit'};
 function _normalizeLabTreatment(raw){
   if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
   const keys=Object.keys(raw).sort().join(',');
   if(keys!=='basis,grades,parentRows,policy,schema,version')return null;
   if(raw.schema!==_LAB_QUAL_SCHEMA||raw.version!==1||!_LAB_QUAL_BASES.has(raw.basis))return null;
   if(!raw.policy||typeof raw.policy!=='object'||Array.isArray(raw.policy))return null;
   const pKeys=Object.keys(raw.policy).sort().join(',');
   if(pKeys!=='above,below'||raw.policy.below!==_LAB_QUAL_POLICY.below||raw.policy.above!==_LAB_QUAL_POLICY.above)return null;
   const parentRows=raw.parentRows;
   if(parentRows!==null&&(!Number.isInteger(parentRows)||parentRows<0))return null;
   if(!raw.grades||typeof raw.grades!=='object'||Array.isArray(raw.grades))return null;
   const grades={};
   for(const col of Object.keys(raw.grades).sort()){
     if(!col||col==='__proto__'||col==='constructor'||col==='prototype')return null;
     const entry=raw.grades[col];
     if(!col||!entry||typeof entry!=='object'||Array.isArray(entry))return null;
     if(Object.keys(entry).sort().join(',')!=='above,below')return null;
     if(!Number.isInteger(entry.below)||entry.below<0||!Number.isInteger(entry.above)||entry.above<0)return null;
     if(parentRows!==null&&(entry.below>parentRows||entry.above>parentRows||entry.below+entry.above>parentRows))return null;
     grades[col]={below:entry.below,above:entry.above};
   }
   return {schema:_LAB_QUAL_SCHEMA,version:1,basis:raw.basis,policy:{below:_LAB_QUAL_POLICY.below,above:_LAB_QUAL_POLICY.above},parentRows,grades};
 }
 function _unknownLabTreatment(parentRows){
   return {
     schema:_LAB_QUAL_SCHEMA,version:1,basis:'unknown',
     policy:{below:_LAB_QUAL_POLICY.below,above:_LAB_QUAL_POLICY.above},
     parentRows:Number.isInteger(parentRows)&&parentRows>=0?parentRows:null,
     grades:{}
   };
 }
 // Count unique original parent (row, column, kind) observations ONCE before splitting/compositing.
 function summarizeLabQualifiers(labQualifiers,parentRows,basis){
   if(!labQualifiers||typeof labQualifiers!=='object'||!Array.isArray(labQualifiers.entries)||labQualifiers.version!==1){
     return _unknownLabTreatment(parentRows);
   }
   const resolvedBasis=basis==='direct-import'?'direct-import':'explicit-source';
   const countRows=Number.isInteger(parentRows)&&parentRows>=0?parentRows:null;
   const seen=new Set();
   const counts=new Map();
   for(const entry of labQualifiers.entries){
     if(!entry||typeof entry!=='object')continue;
     if(!Number.isInteger(entry.row)||entry.row<0||(countRows!==null&&entry.row>=countRows))continue;
     if(typeof entry.column!=='string'||!entry.column)continue;
     if(entry.kind!=='below'&&entry.kind!=='above')continue;
     const pairKey=entry.row+'\0'+entry.column;
     if(seen.has(pairKey))continue;
     seen.add(pairKey);
     const cur=counts.get(entry.column)||{below:0,above:0};
     cur[entry.kind]++;
     counts.set(entry.column,cur);
   }
   const grades={};
   for(const col of Array.from(counts.keys()).sort())grades[col]=counts.get(col);
   return {
     schema:_LAB_QUAL_SCHEMA,version:1,basis:resolvedBasis,
     policy:{below:_LAB_QUAL_POLICY.below,above:_LAB_QUAL_POLICY.above},
     parentRows:countRows,grades
   };
 }
 function labQualifiersCsvLine(summary){
   const norm=_normalizeLabTreatment(summary);
   if(!norm)return '';
   const line='# lab-qualifiers: '+JSON.stringify(norm);
   return line.length<=_LAB_QUAL_MAX_LINE?line:'';
 }
 function parseLabQualifiersMeta(meta){
   const rawList=Array.isArray(meta?.raw)?meta.raw:[];
   const line=rawList.find(row=>typeof row==='string'&&row.trim().startsWith('lab-qualifiers:'));
   if(line){
     if(line.length>_LAB_QUAL_MAX_LINE)return {summary:_unknownLabTreatment(null),line:null,valid:false};
     try{
       const payload=JSON.parse(line.trim().slice('lab-qualifiers:'.length).trim());
       const norm=_normalizeLabTreatment(payload);
       if(!norm)return {summary:_unknownLabTreatment(null),line:null,valid:false};
       return {summary:norm,line:'# lab-qualifiers: '+JSON.stringify(norm),valid:true};
     }catch(_error){
       return {summary:_unknownLabTreatment(null),line:null,valid:false};
     }
   }
   if(meta&&meta.schema==='v1')return {summary:_unknownLabTreatment(null),line:null,valid:false};
   return {summary:null,line:null,valid:false};
 }
 function formatLabTreatment(summary){
   const norm=_normalizeLabTreatment(summary);
   const id=document.documentElement.lang==='id';
   if(!norm||norm.basis==='unknown'){
     return id
       ?'Riwayat perlakuan batas lab: unknown (tidak ada catatan qualifier lab pada sumber).'
       :'Laboratory limit treatment: unknown (no lab-qualifier record in source).';
   }
   const basisLabel=norm.basis==='direct-import'
     ?(id?'impor langsung':'direct-import')
     :(id?'sumber eksplisit':'explicit-source');
   const gradeKeys=Object.keys(norm.grades);
   const countsText=gradeKeys.length
     ?gradeKeys.map(col=>{
       const g=norm.grades[col];
       return col+': '+g.below+' below-limit, '+g.above+' above-limit';
     }).join('; ')
     :(id?'0 qualifier pada baris induk':'0 qualifiers in parent rows');
   const popText=norm.parentRows!==null
     ?(id?norm.parentRows+' baris induk':norm.parentRows+' parent rows')
     :(id?'baris induk tidak tercatat':'parent row count not recorded');
   return id
     ?'Perlakuan batas lab ('+basisLabel+'; kebijakan <L -> half-limit, >L -> at-limit; '+popText+'): '+countsText+'.'
     :'Laboratory limit treatment ('+basisLabel+'; policy <L -> half-limit, >L -> at-limit; '+popText+'): '+countsText+'.';
 }
 function reset(){
   window._reportBriefSnapshot=null;
   window._reportAuditSnapshot=null;
   window._reportExecutiveSnapshot=null;
   window._reportInterpretationSnapshot=null;
 }
 window.OrebitScreeningReport={prepare,header,recordAudit,append,auditTable,prepend,interpretation,formatParameters,unitLabel,quantity,summaryNumber,save,sourceScope,summarizeLabQualifiers,labQualifiersCsvLine,parseLabQualifiersMeta,formatLabTreatment,parseResourceSnapshotCSV,reset};
})();
