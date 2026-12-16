// Orebit GeoSuite 3D Studio — pure geometry & colour-scale helpers plus the
// full-stage Three.js viewer. Inlined into GeoSuite.html by build/build.mjs.
// Everything here is READ-ONLY over Resource.__resourceResultSnapshot.
(root=>{
"use strict";
var M=Math,INF=Infinity;

function iN(v) { return typeof v === "number" && isFinite(v); }
function c01(t){return t<0?0:t>1?1:t;}

// Colour ramps as evenly-spaced control points (linear RGB interpolation).
var PALETTES={
warm:[[1,1,.694],[.996,.8,.361],[.992,.553,.235],[.941,.231,.125],[.741,0,.149]],viridis:[[.267,.005,.329],[.229,.322,.545],[.128,.567,.551],[.369,.789,.383],[.993,.906,.144]],cividis:[[0,.135,.305],[.184,.29,.518],[.443,.435,.463],[.729,.585,.53],[.996,.91,.341]],confidence:[[.278,.333,.412],[.58,.639,.722],[.961,.62,.043],[.086,.639,.29]]
};

function paletteColor(t,nm){var st=PALETTES[nm]||PALETTES.warm;t=c01(iN(t)?t:0);var x=t*(st.length-1),i=M.floor(x);if(i>=st.length-1)return st[st.length-1].slice();var f=x-i,a=st[i],b=st[i+1];return[a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f,a[2]+(b[2]-a[2])*f];}

// One Float64 origin shared by every Core and Resource layer: the centre is
// subtracted before any Float32 cast so UTM eastings/northings never jitter.
// Sources may be absent: Core-only entry still yields a usable scene frame.
function sceneOrigin(src){
src=src||{};var mx=INF,Mx=-INF,my=INF,My=-INF,mz=INF,Mz=-INF,bc=0,tc=0,sc=0,fc=0,i,j,b,p;
function add(x,y,z){if(!iN(x)||!iN(y)||!iN(z))return false;if(x<mx)mx=x;if(x>Mx)Mx=x;if(y<my)my=y;if(y>My)My=y;if(z<mz)mz=z;if(z>Mz)Mz=z;return true;}
function av(v){if(!v||!v.length)return 0;var n=0,k,q;for(k=0;k<v.length;k++){q=v[k];if(q&&add(q.x,q.y,q.z))n++;else if(q&&q.length>=3&&add(q[0],q[1],q[2]))n++;}return n;}
for(i=0;i<(src.blocks||[]).length;i++){b=src.blocks[i];if(b&&add(b.cx,b.cy,b.cz))bc++;}
for(i=0;i<(src.solids||[]).length;i++){var m=src.solids[i]&&src.solids[i].mesh;if(m&&av(m.v))sc++;else if(av(src.solids[i]&&src.solids[i].v))sc++;}
for(i=0;i<(src.surfaces||[]).length;i++){var t=src.surfaces[i]&&src.surfaces[i].tin;if(t&&av(t.v))fc++;else if(av(src.surfaces[i]&&src.surfaces[i].v))fc++;}
for(i=0;i<(src.traces||[]).length;i++){var pts=src.traces[i]||[],lk=0;for(j=0;j<pts.length;j++)if(add(pts[j].x,pts[j].y,pts[j].z))lk++;if(lk>1)tc++;}
if(!isFinite(mx))return null;
var xr=Mx-mx,yr=My-my,zr=Mz-mz,horiz=M.max(xr,yr,1e-6),autoExag=zr>1e-9?M.min(200,M.max(1,0.45*horiz/zr)):1;
return {center:[(mx+Mx)/2,(my+My)/2,(mz+Mz)/2],horiz:horiz,xr:xr,yr:yr,zr:zr,autoExag:autoExag,blockCount:bc,traceCount:tc,solidCount:sc,surfaceCount:fc};
}
function buildTinBuffers(verts,tris,origin){
var emp={positions:F32(0),normals:F32(0),faceCount:0},v=verts||[],t=tris||[],fr=origin||{},i;
if(!v.length||!t.length)return emp;
var c=fr.center,h=fr.horiz,ae=iN(fr.autoExag)?fr.autoExag:1;
if(!c||!iN(c[0])){var cm=sceneOrigin({surfaces:[{v:v}]});if(!cm)return emp;c=cm.center;h=cm.horiz;ae=cm.autoExag;}
if(!iN(h)||h<=0)h=1;
var nm=[];
for(i=0;i<v.length;i++){var p=v[i],q=!p?null:IA(p)?[+p[0],+p[1],+p[2]]:[+p.x,+p.y,+p.z];nm.push(!q||!iN(q[0])||!iN(q[1])||!iN(q[2])?null:[(q[0]-c[0])/h,(q[2]-c[2])/h*ae,-(q[1]-c[1])/h]);}
var kp=[];
for(i=0;i<t.length;i++){var tr2=t[i];if(!tr2||tr2.length<3)continue;var a=M.floor(tr2[0]),b=M.floor(tr2[1]),cc=M.floor(tr2[2]);if(a>=0&&b>=0&&cc>=0&&a<nm.length&&b<nm.length&&cc<nm.length&&nm[a]&&nm[b]&&nm[cc])kp.push([a,b,cc]);}
var fc=kp.length;if(!fc)return emp;
var pos=F32(fc*9),nrm=F32(fc*9),p2=0;
for(i=0;i<fc;i++){
var A=nm[kp[i][0]],B=nm[kp[i][1]],C=nm[kp[i][2]],ux=B[0]-A[0],uy=B[1]-A[1],uz=B[2]-A[2],vx=C[0]-A[0],vy=C[1]-A[1],vz=C[2]-A[2];
var nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,ln=M.sqrt(nx*nx+ny*ny+nz*nz)||1;nx/=ln;ny/=ln;nz/=ln;
[A,B,C].forEach(P=>{pos[p2]=P[0];pos[p2+1]=P[1];pos[p2+2]=P[2];nrm[p2]=nx;nrm[p2+1]=ny;nrm[p2+2]=nz;p2+=3;});
}
return {positions:pos,normals:nrm,faceCount:fc};
}

// 'quantile' → 5 equal-count class stops; 'linear' → 5 evenly-spaced stops.
function computeScale(vals,mode){
var fn=[],i,n=vals?vals.length:0;for(i=0;i<n;i++)if(iN(vals[i]))fn.push(vals[i]);fn.sort((a,b)=>a-b);
var c=fn.length,lo=c?fn[0]:0,hi=c?fn[c-1]:1,q=mode==="quantile",br=[];
for(i=0;i<5;i++){if(q&&c){var p=(c-1)*i/4,l=M.floor(p),r=M.ceil(p);br.push(fn[l]+(fn[r]-fn[l])*(p-l));}else if(!q)br.push(lo+(hi-lo)*i/4);}
for(i=1;i<br.length;i++)if(br[i]<br[i-1])br[i]=br[i-1];var lb=br.length-1;
function mapValue(v){if(!iN(v))return 0;if(!q)return hi>lo?(v-lo)/(hi-lo):0;if(!br.length||v<=br[0])return 0;if(v>=br[lb])return 1;for(var k=1;k<=lb;k++)if(v<=br[k]){var sp=br[k]-br[k-1];return(k-1)/lb+(sp>0?(v-br[k-1])/sp/lb:0);}return 1;}
return{mode:q?"quantile":"linear",breaks:br,min:lo,max:hi,mapValue:mapValue};
}

// Three.js space is right-handed with Up = +Y: East = +X, North = -Z.
// A face is (three.js axis, outward sign); its tangent axes are the other two.
var AXES=[[0,1],[0,-1],[1,1],[1,-1],[2,1],[2,-1]];

// Grid neighbour for a face. Three.js axis 1 is geological Z (grid iz) and
// axis 2 is -North (grid iy), so those two map with an inverted sign.
function neighbour(axis,sign){
return axis===0?[sign,0,0]:axis===1?[0,0,sign]:[0,-sign,0];
}

function buildCulledGeometryData(blocks,values,gridSize,opts){
opts=opts||{};var gs=gridSize||[1,1,1],dx=gs[0]>0?gs[0]:1,dy=gs[1]>0?gs[1]:1,dz=gs[2]>0?gs[2]:1,n=blocks?blocks.length:0;
var bounds={center:[0,0,0],horiz:1,xr:0,yr:0,zr:0,autoExag:1};
var emp={positions:F32(0),normals:F32(0),colors:F32(0),faceToBlock:new Int32Array(0),bounds:bounds,renderedBlocks:0,faceCount:0};
var i,b,v;function ok(x){return x&&iN(x.cx)&&iN(x.cy)&&iN(x.cz);}if(!n)return emp;
var mx=INF,Mx=-INF,my=INF,My=-INF,mz=INF,Mz=-INF,vm=INF,vM=-INF;
for(i=0;i<n;i++){
b=blocks[i];if(ok(b)){if(b.cx<mx)mx=b.cx;if(b.cx>Mx)Mx=b.cx;if(b.cy<my)my=b.cy;if(b.cy>My)My=b.cy;if(b.cz<mz)mz=b.cz;if(b.cz>Mz)Mz=b.cz;}
v=values?values[i]:0;if(iN(v)){if(v<vm)vm=v;if(v>vM)vM=v;}
}
if(!isFinite(mx))return emp;if(!isFinite(vm)){vm=0;vM=1;}if(vM<=vm)vM=vm+1e-9;
var cx0=(mx+Mx)/2,cy0=(my+My)/2,cz0=(mz+Mz)/2,xr=Mx-mx,yr=My-my,zr=Mz-mz,horiz=M.max(xr,yr,1e-6),autoExag=zr>1e-9?M.min(200,M.max(1,0.45*horiz/zr)):1;
if(opts.origin){var O=opts.origin;if(O.center&&iN(O.center[0])&&iN(O.center[1])&&iN(O.center[2])){cx0=O.center[0];cy0=O.center[1];cz0=O.center[2];}if(iN(O.horiz)&&O.horiz>0)horiz=O.horiz;if(iN(O.autoExag))autoExag=O.autoExag;}
bounds.center=[cx0,cy0,cz0];bounds.horiz=horiz;bounds.xr=xr;bounds.yr=yr;bounds.zr=zr;bounds.autoExag=autoExag;
var lo=iN(opts.min)?opts.min:-INF,hi=iN(opts.max)?opts.max:INF,pal=opts.palette||"warm";
var mv=opts.scale&&typeof opts.scale.mapValue==="function"?opts.scale.mapValue:x=>iN(x)?(x-vm)/(vM-vm):0;
function keyOf(ix,iy,iz){return(ix+32768)*4294967296+(iy+32768)*65536+(iz+32768);}
var pr=Object.create(null),kp=[];
for(i=0;i<n;i++){
b=blocks[i];if(!ok(b))continue;v=values?values[i]:0;var fv=opts.filterValues?opts.filterValues[i]:v;
if(iN(fv)?(fv<lo||fv>hi):(isFinite(lo)||isFinite(hi)))continue;
var ix=M.round((b.cx-mx)/dx),iy=M.round((b.cy-my)/dy),iz=M.round((b.cz-mz)/dz),k=keyOf(ix,iy,iz);
if(pr[k])continue;pr[k]=1;kp.push({index:i,ix:ix,iy:iy,iz:iz,value:v,cx:b.cx,cy:b.cy,cz:b.cz});
}
var fc=0,fi,s,d;
for(fi=0;fi<kp.length;fi++)for(s=0;s<6;s++){d=neighbour(AXES[s][0],AXES[s][1]);if(!pr[keyOf(kp[fi].ix+d[0],kp[fi].iy+d[1],kp[fi].iz+d[2])])fc++;}
if(!fc){emp.renderedBlocks=kp.length;return emp;}
var vr=fc*6,pos=F32(vr*3),nrm=F32(vr*3),col=F32(vr*3),f2b=new Int32Array(fc);
var hf=[dx/2/horiz,dz/2/horiz*autoExag,dy/2/horiz],CR=[[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]],face=0,p=0,ci,q;
for(fi=0;fi<kp.length;fi++){
var kb=kp[fi],ctr=[(kb.cx-cx0)/horiz,(kb.cz-cz0)/horiz*autoExag,-(kb.cy-cy0)/horiz],rgb=paletteColor(mv(kb.value),pal);
for(s=0;s<6;s++){
var ax=AXES[s][0],sg=AXES[s][1];d=neighbour(ax,sg);if(pr[keyOf(kb.ix+d[0],kb.iy+d[1],kb.iz+d[2])])continue;
var t1=(ax+1)%3,t2=(ax+2)%3,nr=[0,0,0];nr[ax]=sg;var bs=[ctr[0],ctr[1],ctr[2]];bs[ax]+=sg*hf[ax];
for(q=0;q<6;q++){ci=CR[q];pos[p]=bs[0];nrm[p]=nr[0];col[p]=rgb[0];pos[p+1]=bs[1];nrm[p+1]=nr[1];col[p+1]=rgb[1];pos[p+2]=bs[2];nrm[p+2]=nr[2];col[p+2]=rgb[2];pos[p+t1]+=ci[0]*hf[t1];pos[p+t2]+=ci[1]*hf[t2];p+=3;}
f2b[face++]=kb.index;
}
}
return {positions:pos,normals:nrm,colors:col,faceToBlock:f2b,bounds:bounds,renderedBlocks:kp.length,faceCount:fc};
}

var doc=typeof document!=="undefined"?document:null;
function computeCorridorPlanes(azD,off,hw){
if(!iN(azD)||!iN(off)||!iN(hw)||!(hw>0))throw new Error("Invalid corridor");
var az=azD*M.PI/180,n=[M.cos(az),-M.sin(az)],lo=off-hw,hi=off+hw;
function distance(x,y){return x*n[0]+y*n[1];}
return {normal:n,min:lo,max:hi,distance:distance,contains:(x,y)=>{var d=distance(x,y);return d>=lo&&d<=hi;}};
}
function anisoAxisVectors(azD,dpD,rkD){
var R=M.PI/180,az=(iN(azD)?azD:0)*R,dp=(iN(dpD)?dpD:0)*R,rk=(iN(rkD)?rkD:0)*R;
var mj=[M.cos(dp)*M.sin(az),M.cos(dp)*M.cos(az),M.sin(dp)],it=[M.cos(az),-M.sin(az),0];
var mn=[it[1]*mj[2]-it[2]*mj[1],it[2]*mj[0]-it[0]*mj[2],it[0]*mj[1]-it[1]*mj[0]];
if(rk){var c=M.cos(rk),s=M.sin(rk),i2=[c*it[0]+s*mn[0],c*it[1]+s*mn[1],c*it[2]+s*mn[2]];mn=[-s*it[0]+c*mn[0],-s*it[1]+c*mn[1],-s*it[2]+c*mn[2]];it=i2;}
return {major:mj,intermediate:it,minor:mn,azDeg:azD,dipDeg:dpD,rakeDeg:rkD||0};
}
function resolveAnisoRanges(md,sr){
var m=md||{},A=m.aniso||{},s=sr||{};
function p(){for(var i=0;i<arguments.length;i++)if(iN(arguments[i])&&arguments[i]>0)return arguments[i];return 200;}
return {major:p(m.rangeMaj,A.rMaj,m.range,s.rMaj),intermediate:p(m.rangeMin,A.rMin,s.rSemi,m.range),minor:p(m.rangeVert,A.rVert,s.rMin,m.range)};
}

function map0(){return Object.create(null);}
function nBl(v){return v!=null&&typeof v!=="boolean"&&ST(v).trim()!=="";}
function buildLithologyLookup(rows){
var b=map0(),s=map0(),cs=[],i,r,raw,l,f,t,h;
if(!IA(rows))return{byHole:b,codes:cs};
for(i=0;i<rows.length;i++){
r=rows[i];raw=r&&r.hole_id!=null?(r.lith1??r.lithology??r.LITHOLOGY):null;
l=raw==null?"":ST(raw).trim();if(!l||!nBl(r.from_m)||!nBl(r.to_m))continue;
f=NB(r.from_m);t=NB(r.to_m);if(!iN(f)||!iN(t)||f<0||t<=f)continue;
h=ST(r.hole_id);(b[h]||(b[h]=[])).push({from:f,to:t,lith:l});
if(!s[l]){s[l]=1;cs.push(l);}
}
for(h in b)b[h].sort((x,y)=>x.from-y.from||x.to-y.to);
return {byHole:b,codes:cs.sort()};
}
function matchLithologyForInterval(lk,hid,f,t){
var list=lk&&lk.byHole&&hid!=null?lk.byHole[ST(hid)]:null;
if(!list||!list.length||!iN(f)||!iN(t)||t<=f)return null;
var m=(f+t)/2,best=null,bo=0,bm=0,i,g,ov,hm;
for(i=0;i<list.length;i++){
g=list[i];if(g.to<=f)continue;if(g.from>=t)break;
ov=M.min(t,g.to)-M.max(f,g.from);if(ov<=1e-9)continue;
hm=g.from<=m&&m<=g.to;
if(ov>bo+1e-9||(M.abs(ov-bo)<=1e-9&&hm&&!bm)){best=g;bo=ov;bm=hm;}
}
return best?best.lith:null;
}
function resolveLithCode(raw,es){
var v=raw==null?"":ST(raw).trim();if(!v)return null;
var u=v.toUpperCase(),a=es||[],i,j,e;
for(i=0;i<a.length;i++){e=a[i];if(e&&e.lithologies)for(j=0;j<e.lithologies.length;j++)if(ST(e.lithologies[j]).trim().toUpperCase()===u)return e.code;}
for(i=0;i<a.length;i++)if(a[i]&&ST(a[i].code).trim().toUpperCase()===u)return a[i].code;
return v;
}
function selectAssayProbe(rows,cols,elName){
var cs=IA(cols)?cols.filter(Boolean):[],k=null,i,w=elName==null?"":ST(elName).trim(),wu=w.toUpperCase();
if(w){
for(i=0;i<cs.length;i++)if(cs[i]===w){k=cs[i];break;}
if(!k)for(i=0;i<cs.length;i++)if(ST(cs[i]).toUpperCase()===wu){k=cs[i];break;}
}
if(!k)k=cs[0]||null;
if(!k||!IA(rows)||!rows.length)return{key:null,values:[],min:0,max:1};
var vs=new Array(rows.length),lo=INF,hi=-INF,raw,v;
for(i=0;i<rows.length;i++){
raw=rows[i]?rows[i][k]:null;v=nBl(raw)?NB(raw):NaN;
vs[i]=iN(v)?v:null;if(iN(v)){if(v<lo)lo=v;if(v>hi)hi=v;}
}
return {key:k,values:vs,min:isFinite(lo)?lo:0,max:isFinite(hi)?hi:1};
}
function formatSectionGradeLabel(a,b){return iN(a)?{text:fG(a),source:"assay"}:(iN(b)?{text:"Est. "+fG(b),source:"block-estimate"}:null);}
var geo={buildCulledGeometryData,paletteColor,computeScale,sceneOrigin,buildTinBuffers,computeCorridorPlanes,anisoAxisVectors,resolveAnisoRanges,buildLithologyLookup,matchLithologyForInterval,resolveLithCode,selectAssayProbe,formatSectionGradeLabel};

// ---------------------------------------------------------------- viewer
var DARK_BG = "#0b1220";
var LIGHT_BG = "#f8fafc";

// One key column, two aligned value rows: the shell's EN/ID pair for every
// studio label, so both languages cost one table instead of two objects.
var TEXTS={
keys: "colorBy grade variance classification scale quantile linear palette warm viridis cividis exag iso top north east fit png fullscreen dark light screening emptyTitle emptyBody importHoles blocks filters cutMin cutMax sliceX sliceY sliceZ reset drillholes confidence high medium low outside noClass".split(" "),
en: "Color|Grade|Variance|Class|Scale|Quantile|Linear|Palette|Warm|Viridis|Cividis|VE|Iso|Top|N|E|Fit|PNG|Fullscreen|Light mode|Dark mode|Preliminary screening|Start from drillhole data|Import collar, survey, assay and geology tables.|Import drillholes|blocks|Slice & Filter|Min|Max|East|North|Elev.|Reset|Drillholes|Confidence|High|Medium|Low|Outside|Run Classification first".split("|"),
id: "Warna|Kadar|Varians|Kelas|Skala|Kuantil|Linear|Palet|Hangat|Viridis|Cividis|VE|Iso|Atas|U|T|Muat|PNG|Layar Penuh|Terang|Gelap|Penyaringan awal|Mulai dari data bor|Impor tabel collar, survei, assay dan geologi.|Impor data bor|blok|Iris & Saring|Min|Maks|Timur|Utara|Elev.|Reset|Lubang bor|Keyakinan|Tinggi|Sedang|Rendah|Di luar|Jalankan Klasifikasi dulu".split("|")
};
var DICTS={en:{},id:{}};
FE(TEXTS.keys,(k, i)=>{ DICTS.en[k] = TEXTS.en[i]; DICTS.id[k] = TEXTS.id[i]; });
function dict(l) { return DICTS[l] || DICTS.en; }
function lang() {
try { return SH() && SH().lang && SH().lang() === "id" ? "id" : "en"; }
catch (e) { return "en"; }
}
function tr(key) { return dict(lang())[key] || DICTS.en[key] || key; }

// Scene Tree copy kept apart from the toolbar dictionary so WP-92 layers can
// grow without editing the WP-87 keys the existing studio tests rely on.
var LAYER_TEXTS={
keys:"scene dh surf dom blk aniso collapse add close colorBy litho grade domain traceWidth assayBars dhOnTop collarMarks collarOnly opacity wire accepted draft notEstimated showWire readdTitle addTitle addDh addSurf addDom addBlk addVar emptyLayers restore mobileNote cutoff palette layersBtn section strike secLine corridor secStep secLen snap2d labels inspector nbCheck anisoVario anisoSearch anisoAxes runClass editModel editSolid editSurface".split(" "),
en:"Scene Layers · Live Sync|Drillholes|Surfaces & Topo|3D Domain Solids|Block Model|Variogram & Ellipsoid|Collapse or expand all layers|+ Add|Close layers panel|Color by|Lithology (Codebook)|Assay Grade|Domain|Trace width|Assay Bar Graph|On top of blocks|Collar points & EOH|Collar points only|Opacity|Wire|Accepted|Draft|Not estimated yet|Edge wireframe|Re-add Removed Layer|Add Data · Synced to Core & Resource|+ Drillholes (Collar / Survey / Assay / Litho)|+ Import Surface / Topography (DXF TIN)|+ Create / Edit 3D Domain Solid|+ Generate / Update Block Model|+ Inspect Variogram & Search Ellipsoid|All layers are removed from the 3D scene. Your Core and Resource source data is untouched.|Restore Default Layers|Mobile Field Viewer (Lite): pinch-zoom the 3D canvas. Full layer controls stay available on desktop.|Cutoff|Palette|Layers|Section|Azimuth|Section line|Width (\u00B1)|Spacing|Length|Snap 2D \u27C2|Labels \u25BE|Object Inspector|Neighborhood check|Variogram range|Search ellipsoid|Variogram & search ellipsoid|Run Classification|Edit variogram|Edit solid|Edit surface".split("|"),
id:"Lapisan Scene · Sinkron|Lubang bor|Permukaan & Topo|Solid Domain 3D|Model Blok|Variogram & Ellipsoid|Lipat atau buka semua lapisan|+ Tambah|Tutup panel lapisan|Warna berdasarkan|Litologi (Codebook)|Kadar Assay|Domain|Lebar jejak|Grafik Batang Assay|Di atas model blok|Titik collar & EOH|Hanya titik collar|Opasitas|Kawat|Diterima|Draf|Belum diestimasi|Wireframe tepi|Pulihkan lapisan|Tambah Data · Tersinkron Core & Resource|+ Lubang Bor (Collar / Survey / Assay / Litologi)|+ Impor Permukaan / Topografi (DXF TIN)|+ Buat / Ubah Solid Domain 3D|+ Buat / Perbarui Model Blok|+ Periksa Variogram & Ellipsoid Pencarian|Semua lapisan dilepas dari scene 3D. Data sumber Core dan Resource tetap utuh.|Pulihkan Lapisan Default|Penampil Lapangan Mobile (Lite): cubit-zoom kanvas 3D. Kontrol lapisan lengkap tersedia di desktop.|Cutoff|Palet|Lapisan|Penampang|Azimut|Garis penampang|Lebar (\u00B1)|Spasi|Panjang|Kunci 2D \u27C2|Label \u25BE|Inspektur Objek|Cek ketetanggaan|Rentang variogram|Ellipsoid pencarian|Ellipsoid variogram & pencarian|Jalankan Klasifikasi|Edit variogram|Edit solid|Edit permukaan".split("|")
};
var LDICTS={en:{},id:{}};
FE(LAYER_TEXTS.keys,(k,i)=>{LDICTS.en[k]=LAYER_TEXTS.en[i];LDICTS.id[k]=LAYER_TEXTS.id[i];});
function lt(key){var d=LDICTS[lang()]||LDICTS.en;return d[key]||LDICTS.en[key]||key;}

var LV,dLy = ["dh", "surf", "dom", "blk", "aniso"];
var S = {open:false,running:false,mode:"none",scale:"quantile",palette:"viridis",studioTheme:"dark",exag:1,renderedBlocks:0,totalBlocks:0,faceCount:0,hasDrillholes:false,slices:{ x:100,y:100,z:100 },colorBy:"grade",cutoff:{ min:null,max:null },drillholes:true,bg:DARK_BG,lastPngBytes:0,coreOnly:true,blockCount:0,surfaceCount:0,domainCount:0,dhBars:true,dhOnTop:true,collarMarks:true,dhCollarOnly:false,traceWidth:2,dhColorBy:"litho",codebook:map0(),codebookEntries:[],allOrder:dLy,order:dLy.slice(),removed:{},layerOrder:dLy.slice(),layerVisible:{ dh:true,surf:true,dom:true,blk:true,aniso:true },collapsed:{ dh:true,surf:true,dom:true,blk:false,aniso:true },markerScale:1,layerGroups:{},surfWire:false,surfVis:map0(),domVis:map0(),domWire:true,blockOpacity:0.86,cutoffValue:null,section:{ active:false,ortho:false,plan:false,azDeg:45,offset:0,halfWidth:25,step:50,length:0 },labels:{ collar:true,assay:true,tags:true,ruler:true },aniso:{ visible:true,vario:true,search:true,nbHighlight:false },picked:null};
LV=S.layerVisible;var SC=S.section,SL=S.labels,RM=S.removed,CL=S.collapsed,AN=S.aniso,LG=S.layerGroups;
var view=null,bTk=0,rafId=0,wPr,stE,bEl,lgE,hEl,tEl,eEl,flE,cMn,cMx,sEl={},dEl,tBE,lDk,lBd,lEm,aPp,lCd={},lMt={},cBI={},dCI={},dOE={},sDk,sOv,sTi,sRy,sRx,sLb,sMp,sHl,sMw,sFl,lPp,inE,aMp,lBd2=false,lPt={x:0,y:0};
function AP(p,n){p.appendChild(n);return n}
function SA(n,k,v){n.setAttribute(k,v);return n}
function SH(){return root.OrebitShell}
function CT(n,c,f){n.classList.toggle(c,f)}
function BR(n){return n.getBoundingClientRect()}
function OK(o){return Object.keys(o)}
function ST(v){return String(v)}
function NB(v){return Number(v)}
function TC(n,t){n.textContent=t}
function FE(a,f){a.forEach(f)}
function GP(){return view.group.position}
function HD(n,v){if(n)n.hidden=!!v}
function MS(T,g,m){return new T.Mesh(g,m)}
function IM(T,g,m,n){return new T.InstancedMesh(g,m,n)}
function IA(a){return Array.isArray(a)}
function F32(n){return new Float32Array(n)}
function HP(o,k){return o.hasOwnProperty(k)}
function RC(x,y){var r=BR(view.canvas);if(!r.width||!r.height)return null;var q=new view.THREE.Raycaster();q.setFromCamera({x:(x-r.left)/r.width*2-1,y:-((y-r.top)/r.height)*2+1},view.secOn?view.secCamera:view.camera);return q;}
function PF(v){return parseFloat(v)}
function V3(T,x,y,z){return new T.Vector3(x,y,z)}
function LM(T,o){return new T.MeshLambertMaterial(o)}
function LB(T,o){return new T.LineBasicMaterial(o)}
function BG(T,p,n,c){var g=new T.BufferGeometry();g.setAttribute("position",new T.BufferAttribute(p,3));if(n)g.setAttribute("normal",new T.BufferAttribute(n,3));if(c)g.setAttribute("color",new T.BufferAttribute(c,3));return g}
function ON(n,e,f,o){n.addEventListener(e,f,o)}
function el(t,c,x){var e=doc.createElement(t);if(c)e.className=c;if(x!=null)TC(e,x);return e;}
function DV(c,x){return el("div",c,x)}
function GA(n,k){return n.getAttribute(k)}
function BT(l,c,h){var b=el("button",c,l);ON(b,"click",h);return b;}
function mI8(n,k,p){SA(n,"data-s3d-i18n",k);if(p)SA(n,"data-s3d-prefix",p);n.textContent=(p||"")+tr(k);return n;}
function select(c,os,v,h){var s=el("select",c);FE(os,x=>{var o=mI8(el("option"),x[2]);o.value=x[0];AP(s,o);});s.value=v;ON(s,"change",()=>{h(s.value)});return s;}
function panel(){return Q("studio3dPanel");}
function wAv(){if(wPr!=null)return wPr;try{var c=doc.createElement("canvas");wPr=!!(c.getContext("webgl2")||c.getContext("webgl"));}catch(e){wPr=false;}return wPr;}
function canOpen(){return!!doc&&wAv();}
function fWn(){var f=Q("engine-resource");try{return f&&f.contentWindow;}catch(e){return null;}}
function rSn(){
var w=fWn(),s=null,l=null,i;
try{s=w&&(w.resourceAcceptedSnapshot?w.resourceAcceptedSnapshot():w.__resourceResultSnapshot);}catch(e){}
if(!s||!s.blocks||!s.blocks.length||!s.results)return null;
try{w.resourceClassSummary(1);l=[];for(i=0;i<s.blocks.length;i++)l.push(w._blockViewValue(i,"class"));}catch(e){l=null;}
return{snap:s,labels:l,hasDrillholes:false};
}
function vFr(d){var r=d.snap.results||{},a=S.colorBy==="variance"?r.variance:(S.colorBy==="class"?d.labels:r.ok),o=[],n=d.snap.blocks.length,i;for(i=0;i<n;i++)o.push(a?a[i]:null);return o;}

// ---- chrome ------------------------------------------------------------
function bCH(p){
TC(p,"");bEl=DV("s3d-bar");
var layersBtn=BT(lt("layersBtn")+" ("+S.order.length+")","s3d-btn-layers",()=>{tLD()});layersBtn.id="btnStudioLayers";AP(bEl,layersBtn);
function pair(lab,node){var l=el("label");AP(l,mI8(el("span"),lab));AP(l,node);AP(bEl,l);}
function picker(lab,cls,opts,cur,field){pair(lab,select(cls,opts.map(o=>{return[o[0],tr(o[1]),o[1]]}),cur,v=>{S[field]=v;rBd()}));}
picker("colorBy","s3d-colorby",[["grade","grade"],["variance","variance"],["class","classification"]],S.colorBy,"colorBy");
picker("scale","s3d-scale",[["quantile","quantile"],["linear","linear"]],S.scale,"scale");
picker("palette","s3d-palette",[["warm","warm"],["viridis","viridis"],["cividis","cividis"]],S.palette,"palette");
var exag=el("input","s3d-exag");exag.type="range";exag.min="0.25";exag.max="4";exag.step="0.05";exag.value=ST(S.exag);
ON(exag,"input",()=>{setExag(PF(exag.value))});
pair("exag",exag);
var presets=DV("s3d-presets");
"iso top north east fit".split(" ").forEach(name=>{AP(presets,mI8(BT(tr(name),"s3d-preset",()=>{setPreset(name)}),name))});
AP(bEl,presets);
AP(bEl,mI8(BT(tr("filters"),"s3d-toggle",()=>{if(!flE)return;flE.hidden=!flE.hidden;if(!flE.hidden){HD(lDk,1);HD(sDk,1);}sDkSync();}),"filters"));
var secBtn=BT("\u25AB "+lt("section"),"s3d-btn-section",()=>{tSD()});secBtn.id="btnStudioSection";AP(bEl,secBtn);
var lblBtn=BT(lt("labels"),"s3d-btn-labels",()=>{tLP()});lblBtn.id="btnStudioLabels";AP(bEl,lblBtn);
tBE=BT(tLb(),"s3d-theme",()=>{setStudioTheme(S.studioTheme==="dark"?"light":"dark")});AP(bEl,tBE);
AP(bEl,mI8(BT(tr("png"),"s3d-png",()=>{exportPng()}),"png"));
AP(bEl,mI8(BT("\u26F6 "+tr("fullscreen"),"s3d-fs",()=>{if(SH()&&SH().setFullscreen)SH().setFullscreen(true)}),"fullscreen","\u26F6 "));
AP(p,bEl);stE=DV("s3d-stage");AP(p,stE);
bLD(p);bFL(p);bSD(p);bLP(p);
inE=el("aside","s3d-inspector");inE.id="s3dInspector";inE.hidden=true;AP(p,inE);
function layer(cls){var e=DV(cls);e.hidden=true;AP(p,e);return e;}
lgE=layer("s3d-legend");hEl=layer("s3d-hud");tEl=layer("s3d-tip");eEl=layer("s3d-empty");
AP(eEl,mI8(el("strong"),"emptyTitle"));AP(eEl,mI8(el("p"),"emptyBody"));
AP(eEl,mI8(BT(tr("importHoles"),"btn-sm btn-primary",()=>{jTo("core.import","#fileInput")}),"importHoles"));
bLn();
}

// ---- Scene Tree / layer manager ---------------------------------------
function cCd(code) { return code.charAt(0).toUpperCase() + code.slice(1).toLowerCase(); }

var cBR=null;
function rCS(){
if(!cBR)return;TC(cBR,"");cBI={};
S.codebookEntries.slice(0,6).forEach(d=>{
var lab=el("label","cb-chip"),inp=el("input","swatch-pick");
inp.type="color";inp.value=S.codebook[d.code];inp.id="col"+cCd(d.code);
SA(inp,"aria-label",d.label+" color");
ON(inp,"input",()=>{setCodebookColor(d.code,inp.value)});
cBI[d.code]=inp;AP(lab,inp);AP(lab,el("span",null,d.code));AP(cBR,lab);
});
}
function eCB(entries,lk){
var list=entries&&entries.length?entries:null,m=map0();
S.codebookEntries=list?list.map(d=>{return{code:ST(d.code||d.label||"LIT"),label:ST(d.label||d.code||"LIT"),colour:ST(d.colour||d.color||"#0f766e"),lithologies:IA(d.lithologies)?d.lithologies.slice():null};})
:(lk&&lk.codes&&lk.codes.length?lk.codes.map(c=>{return{code:c,label:c,colour:cLC(c),lithologies:[c]};}):[]);
FE(S.codebookEntries,d=>{m[d.code]=S.codebook[d.code]||d.colour;});
S.codebook=m;rCS();
}

function lTt(k){return lt(k==="dh"||k==="surf"||k==="dom"||k==="blk"?k:"aniso");}

function mLC(k){
var card=DV("layer-card"+(CL[k]?" collapsed":"")),ltK=lTt(k);card.id="card"+cCd(k);SA(card,"data-layer",k);
var head=DV("layer-head"),left=DV("layer-head-left"),right=DV("layer-head-right");
var toggle=BT("","layer-toggle-btn",()=>{CL[k]=!CL[k];CT(card,"collapsed",!!CL[k]);SA(toggle,"aria-expanded",ST(!CL[k]));});
SA(toggle,"aria-expanded",ST(!CL[k]));SA(toggle,"aria-label","Toggle "+ltK+" settings");AP(toggle,el("span","chev","\u25BC"));
var title=el("label","layer-title"),check=el("input","layer-vis");check.type="checkbox";check.id="chk"+cCd(k);check.checked=!!LV[k];
ON(check,"change",()=>{setLayerVisible(k,check.checked)});AP(title,check);AP(title,el("span",null,ltK));
var meta=el("span","layer-meta mono",k==="blk"?lt("notEstimated"):"0");lMt[k]=meta;AP(right,meta);
function act(tx,cls,lbl,fn){var b=BT(tx,cls,fn);SA(b,"aria-label",lbl);AP(right,b);}
act("\u2191","layer-ord","Move "+ltK+" layer up",()=>{moveLayer(k,-1)});
act("\u2193","layer-ord","Move "+ltK+" layer down",()=>{moveLayer(k,1)});
act("\u00D7","layer-rm","Remove "+ltK+" from 3D scene",()=>{removeLayer(k)});
AP(left,toggle);AP(left,title);AP(head,left);AP(head,right);
var body=DV("layer-body");AP(card,head);AP(card,body);
return(lCd[k]={card:card,body:body,meta:meta,check:check,toggle:toggle});
}
function bLD(p){
lDk=el("section","dock layers-dock");lDk.id="layersDock";SA(lDk,"aria-label","Scene Layers");
var hdr=DV("dock-hdr"),acts=DV("dock-hdr-acts");AP(hdr,el("span",null,lt("scene")));
var cB=BT("\u25BC","dock-btn",tAL);cB.id="btnCollapseAll";SA(cB,"aria-label",lt("collapse"));
var aB=BT(lt("add"),"dock-btn dock-add",tAM);aB.id="btnLayerAdd";
var xB=BT("\u2715","dock-btn",()=>{lDk.hidden=true;sDkSync()});SA(xB,"aria-label",lt("close"));
AP(acts,cB);AP(acts,aB);AP(acts,xB);AP(hdr,acts);AP(lDk,hdr);
lBd=AP(lDk,DV("dock-body"));AP(lBd,DV("mobile-lite-note",lt("mobileNote")));
lEm=DV("empty-layers");lEm.id="layersEmptyState";SA(lEm,"role","status");
AP(lEm,DV(null,lt("emptyLayers")));
var rB=BT(lt("restore"),"btn-sm btn-primary",restoreAllLayers);rB.style.justifyContent="center";AP(lEm,rB);AP(lBd,lEm);
var fns={dh:bDB,surf:bSB,dom:bDmB,blk:bBB,aniso:bABd};
FE(S.allOrder,k=>{var c=mLC(k);AP(lBd,c.card);var edit={aniso:["editModel",4,"#varRange"],surf:["editSurface",1],dom:["editSolid",2]}[k];
if(edit){
var item=ADD_MENU_ITEMS[edit[1]],btn=BT(lt(edit[0]),"dock-add",()=>jTo(item[0],edit[2]||item[1]));
SA(btn,"data-edit",edit[0]);AP(c.body,btn);
}
fns[k](c.body);});
bAM(p);AP(p,lDk);if(root.innerWidth<=820)lDk.hidden=true;rLC();
}

function sRw(b,lk,cls,os,cur,fn){
var r=DV("ctrl-row"),s=el("select",cls);AP(r,el("label",null,lt(lk)));
FE(os,o=>{var x=el("option",null,o[1]);x.value=o[0];AP(s,x);});
s.value=cur;ON(s,"change",()=>{fn(s.value)});AP(r,s);AP(b,r);
}
function bDB(b){
sRw(b,"colorBy","s3d-dh-colorby",[["litho",lt("litho")],["grade",lt("grade")],["domain",lt("domain")]],S.dhColorBy,v=>{S.dhColorBy=v;rCL()});
var rw=DV("ctrl-row"),wr=el("input","s3d-dh-width");wr.type="range";wr.min="1";wr.max="4";wr.step="0.5";wr.value="2";
ON(wr,"change",()=>{S.traceWidth=PF(wr.value)||2;rCL()});
AP(rw,el("label",null,lt("traceWidth")));AP(rw,wr);AP(b,rw);
function ck(p,k,fn,id){var r=DV("ctrl-row"),l=el("label","ctrl-check"),x=el("input");x.type="checkbox";x.checked=!!S[p];x.id=id;ON(x,"change",()=>{fn(x.checked)});AP(l,x);AP(l,el("span",null,lt(k)));AP(r,l);AP(b,r);}
ck("dhBars","assayBars",setAssayBars,"chkDhBars");ck("dhOnTop","dhOnTop",setDrillholesOnTop,"chkDhOnTop");ck("collarMarks","collarMarks",v=>{S.collarMarks=v;if(!v)S.dhCollarOnly=false;var co=Q("chkDhCollarOnly");if(co&&!v)co.checked=false;rCL()},"chkDhCollars");ck("dhCollarOnly","collarOnly",v=>{S.dhCollarOnly=v;if(v){S.collarMarks=true;var c=Q("chkDhCollars");if(c)c.checked=true;}rCL();uSO();uLg()},"chkDhCollarOnly");
cBR=AP(b,DV("codebook-row"));rCS();
}
function wRw(body,id,k,prop){var r=DV("ctrl-row"),l=el("label","ctrl-check"),w=el("input");w.type="checkbox";w.id=id;w.checked=!!S[prop];ON(w,"change",()=>{S[prop]=w.checked;aWF()});AP(l,w);AP(l,el("span",null,lt(k)));AP(r,l);AP(body,r);}
function bSB(b){S.surfWire=true;AP(b,DV("surf-list"));wRw(b,"chkSurfWire","wire","surfWire");}
function bDmB(b){var d=DV("dom-list");d.id="domListBody";AP(b,d);wRw(b,"chkDomWire","showWire","domWire");}
function bBB(b){
sRw(b,"colorBy","s3d-block-colorby",[["grade",tr("grade")],["variance",tr("variance")],["class",tr("classification")]],S.colorBy,v=>{S.colorBy=v;rBd()});
sRw(b,"palette","s3d-block-palette",[["warm",tr("warm")],["viridis",tr("viridis")],["cividis",tr("cividis")]],S.palette,v=>{S.palette=v;sTl();rBd()});
var rk=DV("ctrl-row"),cut=el("input","s3d-block-cut");AP(rk,el("label",null,lt("cutoff")));cut.type="number";cut.step="any";
ON(cut,"input",()=>{var v=PF(cut.value);S.cutoffValue=iN(v)?v:null;setCutoff(v,null)});AP(rk,cut);AP(b,rk);
var ro=DV("ctrl-row"),op=el("input","s3d-block-opacity");AP(ro,el("label",null,lt("opacity")));op.type="range";op.min="15";op.max="100";op.value="86";
ON(op,"input",()=>{S.blockOpacity=clm(PF(op.value)/100,0.15,1);if(view&&view.mesh&&view.mesh.material){view.mesh.material.opacity=S.blockOpacity;touch();}});
AP(ro,op);AP(b,ro);
}
function sTl(){
if(!bEl)return;
var s=bEl.querySelector(".s3d-colorby");if(s)s.value=S.colorBy;
var c=bEl.querySelector(".s3d-scale");if(c)c.value=S.scale;
var p=bEl.querySelector(".s3d-palette");if(p)p.value=S.palette;
}
var ADD_MENU_ITEMS=[["core.import","#fileInput","addDh"],["core.domain","#domainSurfaceFile","addSurf"],["core.domain","#domainBuildMethod","addDom"],["res.block","#bmX","addBlk"],["res.variogram","#varDir","addVar"]];
function bAM(p){
if(!aPp){
aPp=DV("pop-menu s3d-add-pop");aPp.id="addDataPopover";SA(aPp,"role","dialog");SA(aPp,"aria-label",lt("addTitle"));
AP(aPp,DV("pop-hdr",lt("addTitle")));
var readd=DV("readd-section");readd.id="readdSection";AP(aPp,readd);
FE(ADD_MENU_ITEMS,item=>{var b=BT(lt(item[2]),"add-item",()=>{jTo(item[0],item[1])});b.type="button";SA(b,"data-add-key",item[2]);AP(aPp,b)});
aPp.hidden=true;
ON(aPp,"focusout",ev=>{if(ev.relatedTarget&&!aPp.contains(ev.relatedTarget)&&ev.relatedTarget.id!=="btnLayerAdd")cAM(false)});
ON(doc,"click",ev=>{if(!aPp||aPp.hidden)return;if(ev.composedPath().indexOf(aPp)>=0||ev.target.closest("#btnLayerAdd"))return;cAM(false)});
ON(doc,"keydown",ev=>{if(!aPp||aPp.hidden||ev.key!=="Escape")return;ev.preventDefault();cAM(true)});
}
if (p && aPp.parentNode !== p) AP(p,aPp);
}

function fAI(){var f=aPp&&aPp.querySelector(".add-item");if(f)try{f.focus();}catch(e){}}
function cAM(rf){if(!aPp||aPp.hidden)return;var hf=!!(doc.activeElement&&aPp.contains(doc.activeElement));aPp.hidden=true;if(rf&&hf){var t=Q("btnLayerAdd");if(t)try{t.focus();}catch(e){}}}
function rRL(){
var r=Q("readdSection");if(!r)return;TC(r,"");
var rm=S.allOrder.filter(k=>RM[k]);if(!rm.length){r.hidden=true;return;}
r.hidden=false;AP(r,DV("pop-hdr",lt("readdTitle")));
FE(rm,k=>{var b=BT("+ "+lTt(k),"add-item",()=>{rsL(k);rRL();fAI()});b.type="button";AP(r,b);});
}
function tAM(){if(!aPp)return;if(!aPp.hidden){cAM(true);return;}rRL();aPp.hidden=false;fAI();}

// Bring the user to the owning input after the target engine frame and tab are
// ready. DXF terrain lives behind Core 04's solid step, so reveal it first.
function rOT(d,sel){
if(!d)return null;
if(sel==="#varRange"){var model=d.getElementById("variogramModelCustom");if(model)model.open=true;}
if(sel==="#domainSurfaceFile"){var st=d.querySelector('[data-domain-step="solid"]');if(st)try{st.click();}catch(e){}var dt=d.getElementById("domainSurfaceImport");if(dt)dt.open=true;}
return d.querySelector(sel);
}
var aFT=0;
function fOT(nodeId,target){
var tok=++aFT,sh=SH(),eng=null,tab=null,dl=Date.now()+12000,fs=0,rv=false,wt=false;
try{eng=sh&&sh.engineOf?sh.engineOf(nodeId):null;}catch(e){}
try{tab=sh&&sh.NODES&&sh.NODES[nodeId]?sh.NODES[nodeId].tab:null;}catch(e){}
function step(){
if(tok!==aFT)return;
var an=doc.querySelector("#treeNav .tree-node.active");if(an&&an.dataset.node!==nodeId)return;
var d=null,rd=false;
try{d=sh&&sh.frameDocument?sh.frameDocument(eng):null;}catch(e){}
try{rd=!!(sh&&sh.isReady&&sh.isReady(eng));}catch(e){}
var pnl=d&&tab?d.getElementById("tab"+tab):null;
if(d&&rd&&(!pnl||pnl.classList.contains("active"))){
var nd=rv?d.querySelector(target):rOT(d,target);rv=!!nd;
if(nd&&!wt){wt=true;function cn(){if(tok===aFT)aFT++;}ON(d,"pointerdown",cn,{capture:true,once:true});ON(d,"keydown",cn,{capture:true,once:true});root.setTimeout(()=>{d.removeEventListener("pointerdown",cn,true);d.removeEventListener("keydown",cn,true);},12000);}
if(nd){
var fc=nd;try{var cs=d.defaultView?d.defaultView.getComputedStyle(nd):null;if(!nd.offsetParent||(cs&&(cs.display==="none"||cs.visibility==="hidden")))fc=d.getElementById("dropzone")||d.getElementById("quickChooseFiles")||nd;}catch(e){}
try{fc.focus({preventScroll:false});}catch(e){try{fc.focus();}catch(e2){}}
var ac=d.activeElement;
if(ac&&(ac===fc||(fc.id&&ac.id===fc.id))){if(!fs)fs=Date.now();if(Date.now()-fs>=120){try{fc.scrollIntoView({block:"center"});}catch(e){}return;}root.setTimeout(step,80);return;}
fs=0;
}
}
if(Date.now()<=dl)root.setTimeout(step,40);
}
root.setTimeout(step,0);
}
var liveTimer,restoreDock;
function endSplit(){
clearInterval(liveTimer);liveTimer=null;
if(restoreDock){HD(lDk,0);sDkSync();restoreDock=false;}
}
function jTo(nodeId,target){
cAM(false);restoreDock=lDk&&!lDk.hidden;HD(lDk,1);sDkSync();
SH().navigate(nodeId,{split:true});fOT(nodeId,target);
clearInterval(liveTimer);
var rev,model,blocks;
if(nodeId==="res.variogram"){S.picked=null;uIn();focusAnisotropy();}
liveTimer=setInterval(()=>{
if(!Q("shell").classList.contains("split")){clearInterval(liveTimer);return;}
if(nodeId.startsWith("core.")){
var api=cAp(),next=api&&api.interpretationRevision();
if(!api||next===rev)return;
rev=next;
if(!view||S.mode==="empty"){open();return;}
view.core=rCr(view.snap);if(view.core)eCB(view.core.codebook,view.core.lithology);rCL();
}else{
if(view?.snap&&fWn()?.__resourceResultSnapshot!==view.snap){
dNd(view.mesh);view.mesh=null;view.snap=null;view.data=null;view.scaleInfo=null;
S.renderedBlocks=S.totalBlocks=S.blockCount=S.faceCount=0;S.coreOnly=true;S.picked=null;uIn();
HD(tEl,1);uLg();TC(hEl,lt("notEstimated"));touch();
}
if(nodeId==="res.block"&&view){
var rows=fWn()?.orebitBlockPreview?.();
if(rows!==blocks){
blocks=rows;dNd(view.preview);
if(rows!==view.snap?.blocks){
if(view.mesh)view.mesh.visible=false;
view.scaleInfo=null;uLg();HD(tEl,1);
if(rows?.length){
view.preview=fWn().orebitBlockPoints(view.THREE,view.origin,sPt,aPl());
LG.blk.add(view.preview);setLayerVisible("blk",true);
TC(hEl,rows.length+" · "+(doc.documentElement.lang==="id"?"Pusat blok · belum diestimasi":"Block centres · unestimated"));
}
touch();
}
}
}
var d=JSON.stringify(aDt());
if(d!==model){model=d;rAn();}
}
},250);
}

// ---- WP-93 Cross-Section, Labels, Layer 5 --------------------------------
function Q(i){return doc?doc.getElementById(i):null}
function QA(s){return doc.querySelectorAll(s)}
function RG(b,id,lab,lo,hi,st,v,fn){
var w=AP(b,DV("sec-row")),t=AP(w,DV("sec-row-top")),vl=el("span","mono","");vl.id=id+"Val";
AP(t,el("span",null,lab));AP(t,vl);
var x=AP(w,el("input","sec-range"));x.id=id;x.type="range";x.min=lo;x.max=hi;x.step=st;x.value=v;x.oninput=()=>{fn(+x.value)};
}

function bSD(p){
var d=sDk=el("section","dock section-dock");d.id="sectionDock";d.hidden=true;
var h=AP(d,DV("dock-hdr"));AP(h,el("span",null,lt("section")));
AP(AP(h,DV("dock-hdr-acts")),BT("\u2715","dock-btn",()=>{setSection({active:false})}));
var b=AP(d,DV("dock-body")),pre=AP(b,DV("sec-presets"));
[["E-W",90],["N-S",0],["NE-SW",45],["NW-SE",135],["Plan",0,1]].forEach(o=>{
var bt=AP(pre,BT(o[0],"sec-preset",()=>{setSection({active:true,azDeg:o[1],offset:0,plan:!!o[2],ortho:true,fit:true})}));
SA(bt,"data-sec-pre",o[2]?"plan":ST(o[1]));
});
var nav=AP(b,DV("sec-nav"));
var pv=AP(nav,BT("\u25C0 Prev","dock-btn",()=>{setSection({offset:SC.offset-(SC.step||50)})}));pv.id="btnSecPrev";
var lv=AP(nav,el("span","sec-line-val mono","0 m"));lv.id="secLineVal";
var nx=AP(nav,BT("Next \u25B6","dock-btn",()=>{setSection({offset:SC.offset+(SC.step||50)})}));nx.id="btnSecNext";
var zr=AP(nav,BT("0","dock-btn",()=>{setSection({offset:0})}));zr.id="btnSecZero";SA(zr,"title","Reset line to 0 m");
var sr=AP(b,DV("sec-step-row"));AP(sr,el("span",null,lt("secStep")+" (m)"));
var si=AP(sr,el("input"));si.id="secStep";si.type="number";si.min="5";si.max="500";si.step="5";si.value=ST(SC.step);
si.onchange=()=>{setSection({step:PF(si.value)||50})};
[25,50,100].forEach(v=>{AP(sr,BT(ST(v),"dock-btn",()=>{setSection({step:v})}))});
RG(b,"secAz",lt("strike"),0,175,5,SC.azDeg,v=>{setSection({azDeg:v,plan:false})});
RG(b,"secOffset",lt("secLine"),-800,800,5,SC.offset,v=>{setSection({offset:v})});
RG(b,"secWidth",lt("corridor"),5,100,1,SC.halfWidth,v=>{setSection({halfWidth:v})});
RG(b,"secLen",lt("secLen"),0,2000,50,SC.length,v=>{setSection({length:v})});
var row=AP(b,el("label","ctrl-row")),c=AP(row,el("input"));c.type="checkbox";c.id="secOrtho";c.checked=!!SC.ortho;
c.onchange=()=>{setSection({ortho:c.checked})};AP(row,el("span",null,lt("snap2d")));
row=sMw=DV("sec-map-wrap");AP(b,row);
sHl=AP(row,el("span","mono sec-holes","0 / 0 DH"));sHl.id="secMapHoles";
sMp=AP(row,el("canvas","sec-map"));sMp.id="secMap";sMp.width=232;sMp.height=132;
SA(sMp,"role","img");SA(sMp,"aria-label","Plan Locator mini-map: click to move the section line");
sMp.onclick=e=>{
if(!view)return;var R=BR(sMp);if(!R.width)return;
var o=view.origin,sc=M.min(208/M.max(o.xr,1),108/M.max(o.yr,1)),az=SC.azDeg*M.PI/180;
var ex=((e.clientX-R.left)/R.width*232-116)/sc,ny=(66-(e.clientY-R.top)/R.height*132)/sc;setSection({offset:ex*M.cos(az)-ny*M.sin(az)});
};
AP(p,d);
sFl=el("aside","s3d-minimap-float");sFl.id="secMinimapDock";sFl.hidden=true;
SA(sFl,"aria-label","Plan Locator mini-map dock");
AP(sFl,DV("s3d-minimap-hdr",lt("section")));
AP(p,sFl);
sOv=DV("s3d-sec-overlay");sOv.id="secOverlay";sOv.hidden=true;
sTi=DV("s3d-sec-title");sTi.id="secTitle";
sRy=DV("ruler-y mono");sRy.id="secRulerY";
sRx=DV("ruler-x mono");sRx.id="secRulerX";
sLb=DV("s3d-sec-labels");sLb.id="secLabels";
[sTi,sRy,sRx,sLb].forEach(n=>{AP(sOv,n)});
AP(stE,sOv);
}

function bLP(p){
var d=lPp=DV("pop-menu s3d-labels-pop");d.id="labelsPopover";d.hidden=true;
AP(d,DV("pop-hdr",lt("labels")));
[["lblCollar","Collar IDs","collar"],["lblAssay","Assay & EOH depths","assay"],["lblTags","Domain & surface tags","tags"],["lblRuler","Section rulers & axis labels","ruler"]].forEach(o=>{
var w=AP(d,el("label","lbl-row")),x=AP(w,el("input"));x.type="checkbox";x.id=o[0];x.checked=!!S.labels[o[2]];
x.onchange=()=>{S.labels[o[2]]=x.checked;uSO()};AP(w,el("span",null,o[1]));
});
AP(p,d);
ON(doc,"click",ev=>{if(!d||d.hidden)return;if(ev.composedPath().indexOf(d)>=0||(ev.target&&ev.target.closest&&ev.target.closest("#btnStudioLabels")))return;d.hidden=true;});
ON(doc,"keydown",e=>{if(e.key==="Escape"&&!d.hidden)d.hidden=true});
}

function sDkSync(){var op=!!((sDk&&!sDk.hidden)||(lDk&&!lDk.hidden)||(flE&&!flE.hidden));if(sOv)CT(sOv,"dock-open",op);if(view&&view.secOn)resize();}
function tSD(f){if(!sDk)return;HD(flE,1);if(f==null&&SC.active&&sDk.hidden){HD(lDk,1);sDk.hidden=false;sDkSync();return;}var on=f==null?sDk.hidden:!!f;setSection(on?{active:true,ortho:true,fit:true}:{active:false});}
function tLP(){if(lPp)lPp.hidden=!lPp.hidden}

// One canvas, two hosts: the dock body while the panel is open, a compact
// bottom-right locator while it is closed.
function dSc(){
if(!sMw||!sFl)return;
var host=SC.active&&sDk?sDk.querySelector(".dock-body"):sFl;
if(host&&sMw.parentNode!==host)AP(host,sMw);
sFl.hidden=!!SC.active;
}

function setSection(o){
var s=S.section,k,doFit=!!(o&&o.fit);if(o)for(k in o)if(o.hasOwnProperty(k)&&k!=="fit")s[k]=o[k];
s.azDeg=clm(iN(s.azDeg)?s.azDeg:45,0,175);s.halfWidth=clm(iN(s.halfWidth)?s.halfWidth:25,5,100);s.offset=iN(s.offset)?s.offset:0;
s.step=clm(iN(s.step)?s.step:50,5,500);s.length=clm(iN(s.length)?s.length:0,0,4000);
HD(lDk,!!s.active);HD(sDk,!s.active);
if(s.active)HD(flE,1);HD(tEl,1);
if(sOv)CT(sOv,"dock-open",!!s.active);
[["secAz",s.azDeg,M.round(s.azDeg)+"\u00B0"],["secOffset",s.offset,M.round(s.offset)+" m"],["secWidth",s.halfWidth,"\u00B1"+M.round(s.halfWidth)+" m"],["secLen",s.length,s.length>0?M.round(s.length)+" m":"Auto"]].forEach(a=>{var n=Q(a[0]),v=Q(a[0]+"Val");if(n)n.value=ST(a[1]);if(v)TC(v,a[2]);});
var si=Q("secStep"),lv=Q("secLineVal");if(si)si.value=ST(M.round(s.step));if(lv)TC(lv,(s.offset>0?"+":"")+M.round(s.offset)+" m");
if(sDk)sDk.querySelectorAll("[data-sec-pre]").forEach(b=>{var p=GA(b,"data-sec-pre");CT(b,"active",s.plan?p==="plan":p===ST(M.round(s.azDeg)));});
var p=Q("secOrtho");if(p)p.checked=!!s.ortho;
if(doFit&&view){GP().set(0,0,0);if(view.secCamera)view.secCamera.zoom=1;}
dSc();
aSc();uSO();dSM();return state().section;
}

function aPl(){return SC.active&&!SC.plan&&view&&view.secPlanes&&view.secPlanes.length?view.secPlanes:(view?view.clipPlanes:[])}

function aSc(){
if(!view)return;
var T=view.THREE,s=S.section,o=view.origin,pl=[],n,c;
if(s.active&&!s.plan){c=computeCorridorPlanes(s.azDeg,s.offset/o.horiz,s.halfWidth/o.horiz);n=V3(T,c.normal[0],0,-c.normal[1]);pl=[new T.Plane(n,-c.min),new T.Plane(n.clone().negate(),c.max)];}
view.secPlanes=pl;
var list=pl.length?pl:view.clipPlanes;
if(view.mesh&&view.mesh.material)view.mesh.material.clippingPlanes=list;
view.group.traverse(x=>{if(!x.material||x===view.mesh)return;x.material.clippingPlanes=list;x.material.needsUpdate=true});
view.secOn=!!(s.active&&s.ortho);if(view.canvas)view.canvas.style.cursor=view.secOn?"grab":"";
var vf=(s.active&&stE&&stE.clientWidth>700)?M.max(0.45,(stE.clientWidth-308)/stE.clientWidth):1;
view.secHalf=s.length>0?(s.length/2)/M.max(1e-6,o.horiz)/M.max(0.5,(view.camAspect||1)*vf):M.max(0.92,M.max(o.xr,o.yr)/o.horiz*.72);
if(view.secOn&&!view.secCamera)view.secCamera=new T.OrthographicCamera(-1,1,1,-1,.01,200);
if(view.secOn){
var az=s.azDeg*M.PI/180,dir=V3(T,M.cos(az),0,M.sin(az)),cam=view.secCamera,off=s.offset/o.horiz;
cam.up.set(0,s.plan?0:1,s.plan?-1:0);
if(s.plan){cam.position.set(0,4,0);cam.lookAt(0,0,0);}else{cam.position.set(dir.x*(3+off),0,dir.z*(3+off));cam.lookAt(dir.x*off,0,dir.z*off);}
resize();
}else if(view.camera){view.camera.aspect=view.camAspect||1;view.camera.updateProjectionMatrix();}
touch();
}

function uSO(){
if(!sOv)return;
if(!view){sOv.hidden=true;return;}
var sec2d=!!(SC.active&&SC.ortho);
if(!sec2d){
var any3d=!!(SL.collar||SL.assay||SL.tags);
sOv.hidden=!any3d;sTi.hidden=true;sRy.hidden=true;sRx.hidden=true;
if(any3d)rSL();else if(sLb)TC(sLb,"");
return;
}
sOv.hidden=false;
var o=view.origin,a=view.camAspect||1,hh=view.secHalf||1,i,ys=[],xs=[],gp=GP(),ex=o.autoExag*(S.exag||1);
if(view.secCamera)hh=(view.secCamera.top-view.secCamera.bottom)/2/M.max(.01,view.secCamera.zoom);
var az=SC.azDeg*M.PI/180,se=M.sin(az),ce=M.cos(az),hw=hh*a;
for(i=1;i>=-1;i--)ys.push(ST(M.round(o.center[2]+(i*hh-gp.y)*o.horiz/ex)));
for(i=-1;i<2;i++)xs.push("E "+M.round(o.center[0]+(i*hw*se-gp.x)*o.horiz)+" \u00B7 N "+M.round(o.center[1]+(i*hw*ce+gp.z)*o.horiz));
var p=SC.plan;
TC(sTi,p?"PLAN VIEW":"2D ORTHO SECTION \u00B7 AZ "+M.round(SC.azDeg)+"\u00B0 \u00B7 \u00B1"+M.round(SC.halfWidth)+" m \u00B7 "+M.round(SC.offset)+" m");
sTi.hidden=!SL.ruler;sRy.hidden=!SL.ruler||p;sRx.hidden=!SL.ruler;
TC(sRy,"");TC(sRx,"");
FE(ys,t=>{AP(sRy,DV("ruler-y-tick",t))});
FE(xs,t=>{AP(sRx,DV("ruler-x-tick",t))});
rSL();
}

function rSL(){
if(!sLb)return;TC(sLb,"");
if(!view)return;
var sec2d=!!(SC.active&&SC.ortho&&view.secCamera);
var T=view.THREE,cam=sec2d?view.secCamera:view.camera;if(!cam)return;
cam.updateMatrixWorld();view.group.updateMatrixWorld();
var placed=[];
function put(p,t,c,de){
var sp=sPt(p,view.origin),v=V3(T,sp[0],sp[1],sp[2]).applyMatrix4(view.group.matrixWorld).project(cam);
if(M.abs(v.x)>(sec2d?1:.95)||M.abs(v.y)>(sec2d?1:.92)||(!sec2d&&v.z>1))return null;
var lx=(v.x*.5+.5)*100,ly=(-.5*v.y+.5)*100;
if(de){var dx=sec2d?3.4:5.5,dy=sec2d?2.2:3.2;for(var q=0;q<placed.length;q++)if(M.abs(lx-placed[q][0])<dx&&M.abs(ly-placed[q][1])<dy)return null;placed.push([lx,ly]);}
var d=AP(sLb,DV("s3d-sec-label"+(c?" "+c:""),t));
d.style.left=lx.toFixed(2)+"%";d.style.top=ly.toFixed(2)+"%";
return d;
}
function putTags(de){
if(LV.dom&&!RM.dom)(view.core&&view.core.solids||[]).slice(0,6).forEach(sd=>{
if(S.domVis[sd.code]===false)return;
var m=sd&&sd.mesh;if(!m||!m.v||!m.v.length)return;
var x=0,y=0,z=0,k=M.min(m.v.length,60);
for(var j=0;j<k;j++){var pt=m.v[j];x+=NB(IA(pt)?pt[0]:pt.x)||0;y+=NB(IA(pt)?pt[1]:pt.y)||0;z+=NB(IA(pt)?pt[2]:pt.z)||0;}
put({x:x/k,y:y/k,z:z/k},ST(sd.label||sd.code||"Domain"),"s3d-sec-tag",de);
});
if(!sec2d&&LV.surf&&!RM.surf&&view.surfaceItems)OK(view.surfaceItems).forEach(id=>{
var it=view.surfaceItems[id];if(it&&it.mesh.visible&&it.cen)put(it.cen,it.name||id,"s3d-sec-tag",de);
});
}
var az=SC.azDeg*M.PI/180,nE=M.cos(az),nN=-M.sin(az),lo=SC.offset-SC.halfWidth,hi=SC.offset+SC.halfWidth;
function inCorr(p){if(!SC.active||SC.plan)return true;var d=(p.x-view.origin.center[0])*nE+(p.y-view.origin.center[1])*nN;return d>=lo&&d<=hi;}
if(!sec2d){
var allH=(view.dhHoleData||[]).filter(h=>inCorr(h.start)),dhOn=LV.dh&&!RM.dh,st,i;
if(dhOn&&SL.collar&&allH.length){st=M.max(1,M.floor(allH.length/14));for(i=0;i<allH.length;i+=st)put(allH[i].start,allH[i].id,"s3d-sec-collar",true);}
if(dhOn&&!S.dhCollarOnly&&SL.assay&&allH.length){st=M.max(1,M.floor(allH.length/8));for(i=0;i<allH.length;i+=st)put(allH[i].end,"EOH "+fmt(allH[i].depth)+" m","s3d-sec-eoh",true);}
if(SL.tags&&!SC.active)putTags(true);
return;
}
var hs=(view.dhHoleData||[]).filter(h=>inCorr(h.start)),segs=view.dhSegs||[],n=0;
if(SL.assay){
var est=M.max(1,M.floor(hs.length/8));for(i=0;i<hs.length;i+=est)put(hs[i].end,"EOH "+fmt(hs[i].depth)+" m","s3d-sec-eoh",true);
var probe=view.dhProbe&&view.dhProbe.values?view.dhProbe.values:null,byH=map0();
for(i=0;i<segs.length;i++){
var sg=segs[i],p={x:(sg.a.x+sg.b.x)/2,y:(sg.a.y+sg.b.y)/2,z:(sg.a.z+sg.b.z)/2};
if(!inCorr(p))continue;
var ag=probe?probe[sg.sourceIndex]:null,v=iN(ag)?ag:-INF,bH=byH[sg.hole];
if(!bH||v>bH.v)byH[sg.hole]={p:p,ag:ag,v:v};
}
var ks=OK(byH);
for(i=0;i<ks.length&&n<22;i++){
var ct=byH[ks[i]],lbl=formatSectionGradeLabel(ct.ag,nGr(ct.p));if(!lbl)continue;
var node=put(ct.p,lbl.text,lbl.source==="assay"?"s3d-sec-grade s3d-sec-assay":"s3d-sec-grade s3d-sec-est",true);
if(node){SA(node,"data-source",lbl.source);n++;}
}
}
if(SL.collar)hs.slice(0,10).forEach(h=>{put(h.start,h.id,"s3d-sec-collar")});
if(SL.tags)putTags(false);
}

function dSM(){
if(!sMp||!view)return;
var o=view.origin,c=sMp.getContext("2d"),W=232,H=132,pd=12,sx=M.max(o.xr,1),sy=M.max(o.yr,1),sc=M.min((W-pd*2)/sx,(H-pd*2)/sy);
if(!c)return;
function P(e,n){return[W/2+e*sc,H/2-n*sc]}
var az=SC.azDeg*M.PI/180,nE=M.cos(az),nN=-M.sin(az),sE=M.sin(az),sN=M.cos(az);
var hl=SC.length>0?SC.length/2:M.max(sx,sy)*0.55,lo=SC.offset-SC.halfWidth,hi=SC.offset+SC.halfWidth;
c.clearRect(0,0,W,H);c.fillStyle="#0b1220";c.fillRect(0,0,W,H);c.strokeStyle="#334155";c.strokeRect(pd,pd,W-pd*2,H-pd*2);
if(!SC.plan){
var q1=P(nE*lo-sE*hl,nN*lo-sN*hl),q2=P(nE*hi-sE*hl,nN*hi-sN*hl),q3=P(nE*hi+sE*hl,nN*hi+sN*hl),q4=P(nE*lo+sE*hl,nN*lo+sN*hl);
c.fillStyle="rgba(45,212,191,.22)";c.beginPath();c.moveTo(q1[0],q1[1]);c.lineTo(q2[0],q2[1]);c.lineTo(q3[0],q3[1]);c.lineTo(q4[0],q4[1]);c.closePath();c.fill();
var c1=P(nE*SC.offset-sE*hl,nN*SC.offset-sN*hl),c2=P(nE*SC.offset+sE*hl,nN*SC.offset+sN*hl);
c.strokeStyle="#2dd4bf";c.lineWidth=1.5;c.beginPath();c.moveTo(c1[0],c1[1]);c.lineTo(c2[0],c2[1]);c.stroke();
}
var hs=view.dhHoleData||[],inside=0;
FE(hs,h=>{
var d=(h.start.x-o.center[0])*nE+(h.start.y-o.center[1])*nN,hit=SC.plan||(d>=lo&&d<=hi);
if(hit)inside++;var p=P(h.start.x-o.center[0],h.start.y-o.center[1]);
c.fillStyle=hit?"#2dd4bf":"#64748b";c.beginPath();c.arc(p[0],p[1],hit?2.6:1.7,0,6.284);c.fill();
});
if(sHl)TC(sHl,inside+" / "+hs.length+" DH");
}

function bABd(b){
[["visible","anisoAxes","chkAnisoVis"],["vario","anisoVario"],["search","anisoSearch"],["nbHighlight","nbCheck"]].forEach(o=>{
var r=AP(b,el("label","ctrl-row")),x=AP(r,el("input"));x.type="checkbox";if(o[2])x.id=o[2];x.checked=!!S.aniso[o[0]];
x.onchange=()=>{var v={};v[o[0]]=x.checked;setAnisotropy(v)};AP(r,el("span",null,lt(o[1])));
});
var t=AP(b,DV("aniso-tags"));
[["aniso-maj","Major"],["aniso-semi","Semi"],["aniso-min","Minor"]].forEach(o=>{AP(t,el("span","aniso-tag "+o[0],o[1]))});
aMp=AP(b,el("canvas","aniso-vmap"));aMp.id="anisoMap";aMp.width=188;aMp.height=118;
var n=AP(b,DV("layer-note"));n.id="anisoReadout";
}

function nGr(p){
var v=view;if(!v||!v.snap||!v.snap.blocks)return null;
var bs=v.snap.blocks,ok=v.snap.results&&v.snap.results.ok,best=-1,bd=1e18;
for(var i=0;i<bs.length;i++){var b=bs[i],dx=b.cx-p.x,dy=b.cy-p.y,dz=b.cz-p.z,dd=dx*dx+dy*dy+dz*dz;if(dd<bd){bd=dd;best=i}}
return best>=0&&ok&&iN(ok[best])?ok[best]:null;
}

function aDt(){
var w=fWn(),s=null;
try{s=w&&w.orebitGetVariographySnapshot?w.orebitGetVariographySnapshot():null}catch(e){}
var v=(s&&s.variogramState)||{},sr=(s&&s.searchState)||{},m=v.model||{},A=m.aniso||{};
function pos(){for(var i=0;i<arguments.length;i++)if(iN(arguments[i])&&arguments[i]>0)return arguments[i];return null}
var hasV=!!pos(m.rangeMaj,A.rMaj,m.range,m.rangeMin,A.rMin,m.rangeVert,A.rVert);
var hasS=(hasV||!!(view&&view.snap&&view.snap.blocks&&view.snap.blocks.length))&&!!pos(sr.rMaj,sr.rSemi,sr.rMin);
return{
hasVario:hasV,hasSearch:hasS,
azDeg:iN(m.azDeg)?m.azDeg:(iN(sr.azDeg)?sr.azDeg:0),
dipDeg:iN(m.dipDeg)?m.dipDeg:(iN(sr.dipDeg)?sr.dipDeg:0),
rakeDeg:iN(m.rakeDeg)?m.rakeDeg:(iN(sr.rakeDeg)?sr.rakeDeg:0),
varioRanges:hasV?resolveAnisoRanges(m,sr):{major:0,intermediate:0,minor:0},
searchRanges:hasS?{major:pos(sr.rMaj,sr.rSemi,sr.rMin),intermediate:pos(sr.rSemi,sr.rMaj,sr.rMin),minor:pos(sr.rMin,sr.rSemi,sr.rMaj)}:{major:0,intermediate:0,minor:0}
};
}

function setAnisotropy(o){
if(o)for(var k in o)if(o.hasOwnProperty(k))S.aniso[k]=o[k];
if(o&&o.hasOwnProperty("visible")){LV.aniso=!!AN.visible;if(lCd.aniso)lCd.aniso.check.checked=!!AN.visible;var cb=Q("chkAnisoVis");if(cb)cb.checked=!!AN.visible;}
rAn();return state().aniso;
}

function focusAnisotropy(){AN.visible=true;LV.aniso=true;if(lCd.aniso)lCd.aniso.check.checked=true;var cb=Q("chkAnisoVis");if(cb)cb.checked=true;rAn();return state().aniso}

function bAMs(T,g){
function sp(h,o){var m=MS(T,new T.SphereGeometry(1,16,10),new T.MeshBasicMaterial({color:h,wireframe:true,transparent:true,opacity:o,depthTest:false}));m.renderOrder=60;g.add(m);return m}
var v=sp(0x2dd4bf,.34),s=sp(0xf59e0b,.28),ax=new T.Group();
[[[1,0,0],0x2dd4bf],[[0,1,0],0xf472b6],[[0,0,1],0x38bdf8]].forEach(a=>{
var q=new T.BufferGeometry().setFromPoints([V3(T,-a[0][0],-a[0][1],-a[0][2]),V3(T,a[0][0],a[0][1],a[0][2])]);
var l=new T.Line(q,LB(T,{color:a[1],depthTest:false}));l.renderOrder=65;ax.add(l);
});
g.add(ax);view.anisoMeshes={vario:v,search:s,axes:ax};
}

function rAn(){
var d=aDt(),ro=Q("anisoReadout"),has=d.hasVario||d.hasSearch;S.aDt=d;
if(ro)TC(ro,has?("Az "+M.round(d.azDeg)+"\u00B0 \u00B7 Maj "+M.round(d.varioRanges.major||d.searchRanges.major)+" \u00B7 Semi "+M.round(d.varioRanges.intermediate||d.searchRanges.intermediate)+" \u00B7 Min "+M.round(d.varioRanges.minor||d.searchRanges.minor)+" m"):"No variogram model \u00B7 Fit variogram in Resource");
if(lMt.aniso)TC(lMt.aniso,has?("Az "+M.round(d.azDeg)+"\u00B0"):"Resource");
dAM(d);
if(!view)return;
var T=view.THREE,g=LG.aniso;if(!g)return;
if(!has){g.visible=false;touch();return;}
if(!g.children.length)bAMs(T,g);
g.visible=!!AN.visible&&!RM.aniso&&!!LV.aniso;touch();if(!g.visible)return;
var ax=anisoAxisVectors(d.azDeg,d.dipDeg,d.rakeDeg);
function v3(a){return V3(T,a[0],a[2],-a[1]).normalize()}
g.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(v3(ax.major),v3(ax.minor),v3(ax.intermediate)));
var an=view.anisoAnchor||{x:0,y:0,z:0},o=view.origin;g.position.set(an.x,an.y,an.z);
function sc(r){return[r.major/o.horiz,r.minor*o.autoExag/o.horiz,r.intermediate/o.horiz]}
var vs=sc(d.hasVario?d.varioRanges:d.searchRanges),ss=sc(d.hasSearch?d.searchRanges:d.varioRanges);
view.anisoMeshes.vario.scale.set(vs[0],vs[1],vs[2]);
view.anisoMeshes.search.scale.set(ss[0],ss[1],ss[2]);
view.anisoMeshes.axes.scale.set(vs[0]*1.12,vs[1]*1.3,vs[2]*1.12);
view.anisoMeshes.vario.visible=!!AN.vario&&d.hasVario;view.anisoMeshes.search.visible=!!AN.search&&d.hasSearch;
}

function nCt(blk,d){
if(!d.hasSearch)return{samples:0,holes:0};
var ax=anisoAxisVectors(d.azDeg,d.dipDeg,d.rakeDeg),r=d.searchRanges,seen=map0(),n=0;
((view&&view.dhSegs)||[]).forEach(s=>{
var v=[(s.a.x+s.b.x)/2-blk.cx,(s.a.y+s.b.y)/2-blk.cy,(s.a.z+s.b.z)/2-blk.cz],h=0;
h+=M.pow((v[0]*ax.major[0]+v[1]*ax.major[1]+v[2]*ax.major[2])/r.major,2);
h+=M.pow((v[0]*ax.intermediate[0]+v[1]*ax.intermediate[1]+v[2]*ax.intermediate[2])/r.intermediate,2);
h+=M.pow((v[0]*ax.minor[0]+v[1]*ax.minor[1]+v[2]*ax.minor[2])/r.minor,2);
if(h<=1){n++;seen[s.hole]=1}
});
return{samples:n,holes:OK(seen).length};
}

function uIn(){
if(!inE)return;var p=S.picked;
if(!p){inE.hidden=true;return}
inE.hidden=false;
var L=p.kind==="interval"
?[lt("inspector"),p.hole+" \u00B7 "+fmt(p.from)+"\u2013"+fmt(p.to)+" m ("+fmt(p.to-p.from)+" m)",...(p.code?["Lithology "+p.code]:[]),...(iN(p.val)?["Assay "+(p.key?p.key+" ":"")+fG(p.val)+(p.unit?" "+p.unit:"")]:[]),"E "+fmt(p.easting)+" \u00B7 N "+fmt(p.northing)+" \u00B7 RL "+fmt(p.rl)]
:[lt("inspector"),"Block #"+p.index,"E "+fmt(p.easting)+" \u00B7 N "+fmt(p.northing)+" \u00B7 RL "+fmt(p.rl),...(iN(p.grade)?["Grade "+fmt(p.grade)]:[]),...(iN(p.variance)?["Variance "+fmt(p.variance)]:[]),...(iN(p.nNb)?["Est. nNb "+p.nNb]:[]),...(AN.nbHighlight?["Geom. candidates "+(AN.nbSamples||0)+" \u00B7 Holes "+(AN.nbHoles||0)]:[])];
TC(inE,"");
FE(L,(t,i)=>{AP(inE,el(i?"div":"strong",null,t))});
}

function inspectBlock(i){
var v=view;if(!v||!v.snap||!v.snap.blocks||!v.snap.blocks[i])return false;
var b=v.snap.blocks[i],r=v.snap.results||{};
S.picked={kind:"block",index:i,easting:b.cx,northing:b.cy,rl:b.cz,grade:r.ok?r.ok[i]:null,variance:r.variance?r.variance[i]:null,nNb:r.nNb?r.nNb[i]:null};
if(AN.nbHighlight){var d=aDt(),nb=nCt(b,d),sp=sPt(b,v.origin);
AN.nbSamples=nb.samples;AN.nbHoles=nb.holes;AN.anchor=[b.cx,b.cy,b.cz];view.anisoAnchor={x:sp[0],y:sp[1],z:sp[2]};rAn();}
uIn();return true;
}

function dAM(d){
if(!aMp)return;var c=aMp.getContext("2d");if(!c)return;
var W=188,H=118,cx=94,cy=55,az=d.azDeg*M.PI/180;
c.clearRect(0,0,W,H);c.fillStyle="#0b1220";c.fillRect(0,0,W,H);
[["#2dd4bf",d.hasVario?d.varioRanges:null,30],["#f59e0b",d.hasSearch?d.searchRanges:null,40]].forEach(e=>{
var r=e[1];if(!r||!(r.major>0))return;var k=e[2]/M.max(r.major,r.intermediate);c.strokeStyle=e[0];c.beginPath();
c.ellipse(cx,cy,M.max(2,r.major*k),M.max(1.5,r.intermediate*k),az,0,6.284);c.stroke();
});
c.strokeStyle="#64748b";c.beginPath();c.moveTo(cx,5);c.lineTo(cx,H-5);c.moveTo(5,cy);c.lineTo(W-5,cy);c.stroke();
c.fillStyle="#e2e8f0";c.font="9px monospace";c.fillText("N",cx+3,11);
}

function tLD(){if(!lDk)return;lDk.hidden=!lDk.hidden;if(!lDk.hidden){HD(sDk,1);HD(flE,1);}sDkSync();}
function tAL(){var ex=S.allOrder.some(k=>{return!RM[k]&&!CL[k]});FE(S.allOrder,k=>{if(RM[k])return;CL[k]=!!ex;var c=lCd[k];if(c){CT(c.card,"collapsed",!!CL[k]);SA(c.toggle,"aria-expanded",ST(!CL[k]));}});}
function aOr(){return S.layerOrder.filter(k=>{return!RM[k]});}
function rLC(){
S.order=aOr();
FE(S.allOrder,k=>{var c=lCd[k];if(!c)return;CT(c.card,"removed",!!RM[k]);c.check.checked=!!LV[k]&&!RM[k];CT(c.card,"disabled-source",!!RM[k]);CT(c.card,"collapsed",!!CL[k]);SA(c.toggle,"aria-expanded",ST(!CL[k]));});
FE(S.order,k=>{var c=lCd[k];if(c&&lBd)AP(lBd,c.card);});
FE(S.allOrder,k=>{if(RM[k]&&lCd[k]&&lBd)AP(lBd,lCd[k].card);});
var m=lMt,ad=S.aDt;
if(m.dh)TC(m.dh,"Core \u00B7 "+(S.dhHoles||0));
if(m.surf)TC(m.surf,S.surfaceCount+" TINs");
if(m.dom)TC(m.dom,S.domainCount+" solids");
if(m.blk)TC(m.blk,S.blockCount>0?S.blockCount.toLocaleString("en-US"):lt("notEstimated"));
if(m.aniso)TC(m.aniso,ad&&(ad.hasVario||ad.hasSearch)?("Az "+M.round(ad.azDeg)+"\u00B0"):"Resource");
if(lEm)CT(lEm,"show",!S.order.length);
var btn=Q("btnStudioLayers"),bg=Q("layerCountBadge");
if(btn)TC(btn,lt("layersBtn")+" ("+S.order.length+")");
if(bg)TC(bg,S.order.length+" layers");
aLO();
}
function aLO(){
var n=S.order.length;
FE(S.order,(k,i)=>{var g=LG[k];if(!g)return;var ro=k==="aniso"?60:n-i;g.renderOrder=ro;g.traverse(nd=>{nd.renderOrder=k==="aniso"&&nd.isLine?65:ro;});});
touch();
}
function setLayerVisible(k,v){
if(!HP(S.layerGroups,k)&&!lCd[k])return;
LV[k]=!!v;if(k==="dh")S.drillholes=!!v;if(k==="blk"&&!v&&tEl)tEl.hidden=true;
if(k==="aniso"){AN.visible=!!v;var cb=Q("chkAnisoVis");if(cb)cb.checked=!!v;rAn();}
var g=LG[k];if(g&&k!=="aniso")g.visible=!!v&&!RM[k];
if(lCd[k])lCd[k].check.checked=!!v;touch();uSO();uLg();
}
function moveLayer(k,dir){var i=S.order.indexOf(k),j=i+(dir<0?-1:1);if(i<0||j<0||j>=S.order.length)return;var a=S.layerOrder.indexOf(k),b=S.layerOrder.indexOf(S.order[j]);S.layerOrder[a]=S.order[j];S.layerOrder[b]=k;rLC();}
function removeLayer(k){if(S.allOrder.indexOf(k)<0)return;RM[k]=true;LV[k]=false;var g=LG[k];if(g)g.visible=false;rLC();}
function rsL(k){if(!RM[k])return;RM[k]=false;LV[k]=true;if(k==="aniso"){AN.visible=true;var cb=Q("chkAnisoVis");if(cb)cb.checked=true;rAn();}else{var g=LG[k];if(g)g.visible=true;}rLC();}
function restoreAllLayers(){FE(S.allOrder,k=>{RM[k]=false;LV[k]=true;});AN.visible=true;var cb=Q("chkAnisoVis");if(cb)cb.checked=true;S.layerOrder=S.allOrder.slice();S.layerGroups&&OK(S.layerGroups).forEach(k=>{if(k!=="aniso")LG[k].visible=true;});rAn();rLC();}
function setCodebookColor(c,hx){if(!/^#[0-9a-fA-F]{6}$/.test(ST(hx||"")))return;S.codebook[c]=hx;if(cBI[c])cBI[c].value=hx;rCL();}
function setAssayBars(v){S.dhBars=!!v;rCL();uLg();}
function setDrillholesOnTop(v){S.dhOnTop=!!v;aDO();}
function setExag(v){var x=iN(v)?clm(v,0.25,5):1;S.exag=x;S.markerScale=1/x;if(view&&view.group)view.group.scale.y=x;if(view&&view.core&&LG.dh){if(view.markers){dNd(view.markers);view.markers=null;}bCM(view.THREE,(view.core.traces)||[],view.origin,LG.dh);}aSl();uSO();uHd();}

// Compact collapsible Slice & Filter drawer. Absolute so it never adds to the
// toolbar row height or the panel's scrollable width.
function bFL(p){
flE=DV("s3d-filters");flE.hidden=true;AP(p,flE);
function row(k,n){var l=el("label","s3d-field");AP(l,mI8(el("span"),k));AP(l,n);AP(flE,l);return n;}
function cut(cls){var x=el("input",cls);x.type="number";x.step="any";ON(x,"input",()=>{setCutoff(PF(cMn.value),PF(cMx.value))});return x;}
cMn=row("cutMin",cut("s3d-cut-min"));cMx=row("cutMax",cut("s3d-cut-max"));
["x","z","y"].forEach(a=>{var r=el("input","s3d-slice-"+a);r.type="range";r.min="0";r.max="100";r.step="1";r.value=ST(S.slices[a]);ON(r,"input",()=>{setSlice(a,PF(r.value))});sEl[a]=r;row(a==="x"?"sliceX":a==="z"?"sliceY":"sliceZ",r);});
dEl=el("input","s3d-drill");dEl.type="checkbox";dEl.checked=!!S.drillholes;ON(dEl,"change",()=>{setDrillholes(dEl.checked)});
var dl=el("label","s3d-field s3d-drill-label");AP(dl,dEl);AP(dl,mI8(el("span"),"drillholes"));AP(flE,dl);
AP(flE,mI8(BT(tr("reset"),"s3d-reset",rFl),"reset"));
}
function rFl(){if(cMn)cMn.value="";if(cMx)cMx.value="";setCutoff(null,null);S.slices={x:100,y:100,z:100};["x","y","z"].forEach(a=>{if(sEl[a])sEl[a].value="100"});aSl();setDrillholes(false);}
function bLn(){if(lBd2||!doc)return;lBd2=true;ON(doc,"orebit-shell-lang",rLb);}
function rLb(){
if(!doc)return;
FE(QA("#studio3dPanel [data-s3d-i18n]"),n=>{TC(n,(n.getAttribute("data-s3d-prefix")||"")+tr(n.getAttribute("data-s3d-i18n")))});
FE(QA("[data-edit]"),b=>TC(b,lt(GA(b,"data-edit"))));
FE(QA("#addDataPopover [data-add-key]"),b=>{TC(b,lt(GA(b,"data-add-key")))});
if(aPp){SA(aPp,"aria-label",lt("addTitle"));TC(aPp.firstElementChild,lt("addTitle"));}
if(lDk){var h=lDk.querySelector(".dock-hdr > span"),a=Q("btnLayerAdd");if(h)TC(h,lt("scene"));if(a)TC(a,lt("add"));}
var sb=Q("btnStudioSection"),lb=Q("btnStudioLabels");if(sb)TC(sb,"\u25AB "+lt("section"));if(lb)TC(lb,lt("labels"));
FE(S.allOrder,k=>{var c=lCd[k],sp=c&&c.card.querySelector(".layer-title > span");if(sp)TC(sp,lTt(k));});
rLC();rRL();sTB();uLg();uHd();
}
function sTB(){if(tBE)TC(tBE,tLb());}
function tLb(){return S.studioTheme==="dark"?tr("dark"):tr("light");}
function sEm(on){if(!eEl)return;eEl.hidden=!on;HD(lgE,1);HD(hEl,1);HD(tEl,1);}

// ---- scene -------------------------------------------------------------
function dVw(){
if(!view)return;
try{if(view.ro)view.ro.disconnect();view.renderer.dispose();}catch(e){}
try{if(view.group)view.group.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material){if(o.material.map)o.material.map.dispose();o.material.dispose();}});}catch(e){}
view=null;
}
function dNd(node){if(!node||!node.parent)return;node.parent.remove(node);node.traverse(o=>{if(o.geometry)o.geometry.dispose();if(o.material)o.material.dispose();});}
function cHx(v,fb){if(typeof v==="string"&&/^#[0-9a-fA-F]{6}$/.test(v))return v;if(typeof v==="number"&&isFinite(v))return"#"+("000000"+(v&0xffffff).toString(16)).slice(-6);return fb;}
function sPt(p,o){return[(p.x-o.center[0])/o.horiz,(p.z-o.center[2])/o.horiz*o.autoExag,-(p.y-o.center[1])/o.horiz];}
function bDS(core){
var g=core&&core.geometry;if(!g||!g.intervals||!g.intervals.length)return{segments:[],holes:0,traces:[]};
var gr=map0(),ord=[];
FE(g.intervals,it=>{if(!it||!it.start||!it.end||!Number.isFinite(it.start.x)||!Number.isFinite(it.end.x))return;var k=ST(it.hole_id);if(!gr[k]){gr[k]=[];ord.push(k);}gr[k].push(it);});
var segs=[],tr=[],hl=[];
FE(ord,k=>{
var list=gr[k].sort((a,b)=>NB(a.from_m)-NB(b.from_m)),pts=[];
FE(list,it=>{segs.push({a:it.start,b:it.end,sourceIndex:it.sourceIndex,hole:k,from:NB(it.from_m),to:NB(it.to_m)});pts.push(it.start,it.end);});
if(pts.length>1){tr.push(pts);hl.push({id:k,start:pts[0],end:pts[pts.length-1],depth:NB(list[list.length-1].to_m)});}
});
return{segments:segs,holes:ord.length,traces:tr,holeList:hl};
}

function lCF(c,s){return c&&s?resolveLithCode(matchLithologyForInterval(c.lithology,s.hole,s.from,s.to),S.codebookEntries):null;}
function sCl(s,core,pr){
var c=lCF(core,s);
if(S.dhColorBy==="grade"&&pr&&pr.values){var v=pr.values[s.sourceIndex];if(iN(v)&&iN(pr.min)&&pr.max>pr.min)return{rgb:geo.paletteColor((v-pr.min)/(pr.max-pr.min),"warm"),code:c};}
if(S.dhColorBy==="domain")return{rgb:[0.22,0.74,0.98],code:c};
var h=c?cHx(S.codebook[c]||cLC(c),"#38bdf8"):"#38bdf8";
return{rgb:[parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255],code:c};
}

function bDH(T,core,o) {
var dg=new T.Group();
LG.dh=dg;
view.group.add(dg);
var found=bDS(core);
var probe=core && core.assayProbe ? core.assayProbe : { values: [] };
var segs=found.segments,i,p,rgb;
S.dhHoles=found.holes;
view.dhSegs=segs;
view.dhProbe=probe;
view.dhHoleData=found.holeList || [];
view.dhCodes=[];
if (!segs.length) {
view.drillholeInfo={ source: "none",holes: 0,vertices: 0,aligned: false };
S.hasDrillholes=false;
return;
}
var ps=F32(segs.length * 6),cs=F32(segs.length * 6),at=0;
var minx=INF,maxx=-INF,minz=INF,maxz=-INF;
FE(segs,seg=>{
var A=sPt(seg.a,o),B=sPt(seg.b,o),col=sCl(seg,core,probe);
view.dhCodes.push(col.code);
[A,B].forEach(P=>{
ps[at]=P[0];ps[at+1]=P[1];ps[at+2]=P[2];
cs[at]=col.rgb[0];cs[at+1]=col.rgb[1];cs[at+2]=col.rgb[2];
if(P[0]<minx)minx=P[0];if(P[0]>maxx)maxx=P[0];if(P[2]<minz)minz=P[2];if(P[2]>maxz)maxz=P[2];
at+=3;
});
});
var geom=BG(T,ps,0,cs);
var cp=aPl();
var lines=new T.LineSegments(geom,LB(T,{vertexColors:true,clippingPlanes:cp}));
lines.visible=!S.dhCollarOnly;dg.add(lines);view.drillholeLines=lines;
var sp=M.min(0.045,0.34/M.sqrt(M.max(found.holes,9))),rRod=M.min(0.0032,sp*0.085)*((S.traceWidth||2)/2);
var rods=IM(T,new T.CylinderGeometry(1,1,1,8,1),LM(T,{color:0xffffff,clippingPlanes:cp}),segs.length);
var dm=new T.Object3D(),up=V3(T,0,1,0),va=V3(T,),vb=V3(T,),dv=V3(T,),cl=new T.Color();
for(i=0;i<segs.length;i++){
var k=i*6;va.set(ps[k],ps[k+1],ps[k+2]);vb.set(ps[k+3],ps[k+4],ps[k+5]);
dv.subVectors(vb,va);var sl=dv.length();if(sl<1e-6){dm.scale.set(0,0,0);}else{dm.position.addVectors(va,vb).multiplyScalar(0.5);dm.quaternion.setFromUnitVectors(up,dv.divideScalar(sl));dm.scale.set(rRod,sl,rRod);}
dm.updateMatrix();rods.setMatrixAt(i,dm.matrix);rods.setColorAt(i,cl.setRGB(cs[k],cs[k+1],cs[k+2]));
}
rods.instanceMatrix.needsUpdate=rods.instanceColor.needsUpdate=true;
rods.visible=!S.dhCollarOnly;dg.add(rods);view.drillholeRods=rods;
var ex=o.xr/2/o.horiz,ez=o.yr/2/o.horiz,eps=1e-6;
var aligned=isFinite(minx)&&minx<=ex+eps&&maxx>=-ex-eps&&minz<=ez+eps&&maxz>=-ez-eps;
view.drillholeInfo={source:"core",holes:found.holes,vertices:ps.length/3,aligned:aligned};
S.hasDrillholes=true;
bCM(T,found.traces,o,dg);
bAB(T,segs,probe,o,dg);
aDO();
}
function bCM(T,tr2,o,pr2){
if((!S.collarMarks&&!S.dhCollarOnly)||!tr2.length){view.markers=null;return;}
var mk=new T.Group();pr2.add(mk);view.markers=mk;
var r=M.min(0.0034,0.044/M.sqrt(M.max(tr2.length,9)))*(S.dhCollarOnly?1.35:1),cp=aPl(),sy=S.markerScale||1;
var top=IM(T,new T.SphereGeometry(r,10,8),LM(T,{color:0x5eead4,emissive:0x0f766e,emissiveIntensity:0.35,clippingPlanes:cp}),tr2.length);
var eoh=IM(T,new T.SphereGeometry(r*0.65,8,6),LM(T,{color:0x94a3b8,clippingPlanes:cp}),tr2.length);
var dm=new T.Object3D(),nc=0,ne=0;
FE(tr2,pts=>{
var p0=pts[0],p1=pts[pts.length-1];
if(p0){var P=sPt(p0,o);dm.position.set(P[0],P[1],P[2]);dm.rotation.set(0,0,0);dm.scale.set(1,sy,1);dm.updateMatrix();top.setMatrixAt(nc++,dm.matrix);}
if(!S.dhCollarOnly&&p1&&p1!==p0){var Qp=sPt(p1,o);dm.position.set(Qp[0],Qp[1],Qp[2]);dm.scale.set(1,sy,1);dm.updateMatrix();eoh.setMatrixAt(ne++,dm.matrix);}
});
top.count=nc;eoh.count=ne;eoh.visible=!S.dhCollarOnly;[top,eoh].forEach(m=>{m.instanceMatrix.needsUpdate=true;mk.add(m);});
}
function bAB(T,segs,probe,o,pr2){
view.bars=null;view.barSegs=null;if(S.dhCollarOnly||!S.dhBars||!probe||!probe.values||!probe.values.length)return;
var list=segs.filter(s=>iN(probe.values[s.sourceIndex]));if(!list.length)return;view.barSegs=list;
var inst=IM(T,new T.BoxGeometry(1,1,1),LM(T,{color:0xffffff,clippingPlanes:aPl()}),list.length);
var dm=new T.Object3D(),col=new T.Color(),n=0,lo=probe.min,hi=probe.max;
var sp=M.min(0.048,0.36/M.sqrt(M.max(S.dhHoles||9,9))),rOff=M.min(0.0036,sp*0.095),dz=M.min(0.001,sp*0.042);
FE(list,seg=>{
var v=probe.values[seg.sourceIndex],t=hi>lo?(v-lo)/(hi-lo):0.5,len=sp*(0.2+0.8*c01(t));
var A=sPt(seg.a,o),B=sPt(seg.b,o),dy=M.max(0.0008,M.abs(B[1]-A[1])*0.54);
dm.position.set((A[0]+B[0])/2+rOff+len/2,(A[1]+B[1])/2,(A[2]+B[2])/2);dm.rotation.set(0,0,0);dm.scale.set(len,dy,dz);dm.updateMatrix();
inst.setMatrixAt(n,dm.matrix);var c=geo.paletteColor(t,"warm");inst.setColorAt(n,col.setRGB(c[0],c[1],c[2]));n++;
});
inst.instanceMatrix.needsUpdate=inst.instanceColor.needsUpdate=true;pr2.add(inst);view.bars=inst;
}
function aDO(){if(!view)return;aLO();}

function dSt(c,core){var h=((core&&core.summaries)||[]).filter(s=>s.code===c)[0];return h&&h.build&&h.build.validation&&h.build.validation.geologistReview?lt("accepted"):lt("draft");}
function bDM(T,core,o){
var g=new T.Group();LG.dom=g;view.group.add(g);view.domainMaterials={};view.domainMeshes={};view.domainEdges=[];S.domainCount=0;
var cp=aPl();
if(Q("shell").classList.contains("split")){
var lines=cWn()?.orebitLoftLines?.()||[];
FE(lines,line=>{
var points=line.map(([x,y,z])=>V3(T,...sPt({x,y,z},o)));
var geom=new T.BufferGeometry().setFromPoints(points);
g.add(new T.Line(geom,LB(T,{color:0xffcf40,depthTest:false})));
g.add(new T.Points(geom,new T.PointsMaterial({color:0xffcf40,size:5,sizeAttenuation:false,depthTest:false})));
});
}
((core&&core.solids)||[]).forEach(s=>{
if(!s||!s.mesh||!s.mesh.v||!s.mesh.f)return;
var b=geo.buildTinBuffers(s.mesh.v,s.mesh.f,o);if(!b.faceCount)return;
var gm=BG(T,b.positions,b.normals);
var hx=cHx(S.codebook[s.code]||s.colour,"#0f766e"),vis=S.domVis[s.code]!==false,mt=LM(T,{color:hx,transparent:true,opacity:s.isPreview?0.28:0.45,side:T.DoubleSide,depthWrite:false,clippingPlanes:cp});
var m=MS(T,gm,mt);m.userData.domainCode=s.code;m.visible=vis;g.add(m);view.domainMaterials[s.code]=mt;view.domainMeshes[s.code]=m;
var e=new T.LineSegments(new T.WireframeGeometry(gm),LB(T,{color:hx,transparent:true,opacity:0.55,clippingPlanes:cp}));
e.userData.domainCode=s.code;e.visible=vis&&!!S.domWire;g.add(e);view.domainEdges.push(e);S.domainCount++;
});
rDR(core);g.visible=!!LV.dom&&!RM.dom;
}
function mSI(list,o){
var row=DV("sub-item"),top=DV("sub-top"),nm=DV("sub-name"),bx=el("input"),ip=el("input","swatch-pick"),or=DV("ctrl-row"),op=el("input");
bx.type="checkbox";bx.checked=o.vis!==false;if(o.attr)SA(bx,o.attr[0],o.attr[1]);
ip.type="color";ip.value=o.hex;
ON(bx,"change",()=>{o.onVis(bx.checked)});ON(ip,"input",()=>{o.onCol(ip.value)});
AP(nm,bx);AP(nm,ip);AP(nm,el("span",null,o.label));AP(top,nm);if(o.chip)AP(top,el("span","status-chip",o.chip));AP(row,top);
AP(or,el("label",null,lt("opacity")));op.type="range";op.min=ST(o.min||0);op.max="90";op.value=ST(o.op);
ON(op,"input",()=>{o.onOp(PF(op.value)/100)});AP(or,op);AP(row,or);AP(list,row);
return{ip:ip,op:op};
}
function rDR(core){
var list=Q("domListBody");if(!list)return;TC(list,"");
var solids=(core&&core.solids)||[];dCI={};dOE={};
if(!solids.length){AP(list,DV("layer-note","0 solids \u00B7 Core 04 3D Domain"));AP(list,BT(lt("addDom"),"add-item",()=>{jTo("core.domain","#domainBuildMethod")}));return;}
FE(solids,s=>{
var u=mSI(list,{vis:S.domVis[s.code]!==false,attr:["data-dom-vis",s.code],hex:cHx(S.codebook[s.code]||s.colour,"#0f766e"),label:s.label||s.code,chip:dSt(s.code,core),op:s.isPreview?28:45,onVis:v=>{sDV(s.code,v)},onCol:v=>{sDC(s.code,v)},onOp:v=>{sDO(s.code,v)}});
dCI[s.code]=u.ip;dOE[s.code]=u.op;
});
}
function touch(){if(view)view.dirty=true;}
function sDC(code,hex){
var mat=view&&view.domainMaterials&&view.domainMaterials[code];
if(mat&&/^#[0-9a-fA-F]{6}$/.test(hex))mat.color.set(hex);
if(view&&view.domainEdges)FE(view.domainEdges,e=>{if(e.userData.domainCode===code)e.material.color.set(hex)});
if(dCI[code])dCI[code].value=hex;touch();
}
function sDV(code,v){S.domVis[code]=!!v;if(view&&view.domainMeshes&&view.domainMeshes[code])view.domainMeshes[code].visible=!!v;if(view&&view.domainEdges)FE(view.domainEdges,e=>{if(e.userData.domainCode===code)e.visible=!!v&&!!S.domWire;});touch();uSO();}
function sDO(code,v){var mat=view&&view.domainMaterials&&view.domainMaterials[code];if(mat){mat.opacity=clm(v,0,1);mat.transparent=true;touch();}}
function aWF(){
if(!view)return;
if(view.domainEdges)FE(view.domainEdges,e=>{var c=e.userData&&e.userData.domainCode;e.visible=!!S.domWire&&(!c||S.domVis[c]!==false);});
if(view.surfaceEdges)FE(view.surfaceEdges,e=>{var id=e.userData&&e.userData.surfId;e.visible=!!S.surfWire&&(!id||S.surfVis[id]!==false);});
touch();
}
function bSF(T,core,o){
var sg=new T.Group();LG.surf=sg;view.group.add(sg);sg.visible=!!LV.surf&&!RM.surf;
view.surfaceMaterials={};view.surfaceItems={};view.surfaceEdges=[];S.surfaceCount=0;
function addTin(v,f,id,nm,hex,op,wOn){
var buf=geo.buildTinBuffers(v,f,o);if(!buf.faceCount)return;
var gm=BG(T,buf.positions,buf.normals);
var cp=aPl(),vis=S.surfVis[id]!==false,mt=LM(T,{color:hex,transparent:true,opacity:op||0.28,side:T.DoubleSide,depthWrite:false,clippingPlanes:cp});
var ms=MS(T,gm,mt);ms.visible=vis;sg.add(ms);
var ed=new T.LineSegments(new T.WireframeGeometry(gm),LB(T,{color:hex,transparent:true,opacity:0.42,clippingPlanes:cp}));
ed.userData.surfId=id;ed.visible=vis&&!!(wOn&&S.surfWire);sg.add(ed);view.surfaceEdges.push(ed);view.surfaceMaterials[id]=mt;
var x=0,y=0,z=0,k=M.min(v.length,60),j;for(j=0;j<k;j++){var q=v[j];x+=NB(IA(q)?q[0]:q.x)||0;y+=NB(IA(q)?q[1]:q.y)||0;z+=NB(IA(q)?q[2]:q.z)||0;}
view.surfaceItems[id]={mesh:ms,edge:ed,mat:mt,name:nm,cen:k?{x:x/k,y:y/k,z:z/k}:null};
S.surfaceCount++;rSR();rLC();touch();
}
var ter=core&&core.terrain,ct=core&&core.collarTin,cpv=core&&core.contactPreview;
if(ter&&ter.v&&(ter.triangles||ter.f))addTin(ter.v,ter.triangles||ter.f,"terrain",ter.sourceName||"Topography (DXF TIN)","#64748b",0.28,true);
else if(ct&&ct.v&&ct.triangles)addTin(ct.v,ct.triangles,"collarTin","Collar Topo","#64748b",0.24,true);
var api=cAp(),records=(core&&core.surfaces)||[];
if(!records.length&&cpv&&cpv.tin&&cpv.tin.v)addTin(cpv.tin.v,cpv.tin.triangles,"contactPrev",cpv.name,cpv.colour||"#d97706",0.22,false);
if(!api||!records.length){rSR();return;}
var token=view.sceneToken;
FE(records,rec=>{
var id=rec.id||rec.name,pending=null;
try{pending=api.previewContactSurface(id);}catch(e){pending=null;}
if(!pending||!pending.then)return;
pending.then(surface=>{
if(!view||view.sceneToken!==token||!surface||!surface.tin)return;
addTin(surface.tin.v,surface.tin.triangles,id,rec.displayName||rec.name||id,cHx(rec.colour,"#d97706"),0.32,false);
},()=>{});
});
}
function rSR(){
var body=lCd.surf&&lCd.surf.body;if(!body)return;
var old=body.querySelector(".surf-list");if(!old)return;TC(old,"");
var c=view&&view.core,ter=c&&c.terrain,ct=c&&c.collarTin,cpv=c&&c.contactPreview,recs=(c&&c.surfaces)||[];
var items=[];
if(ter&&ter.v)items.push({id:"terrain",displayName:ter.sourceName||"Topography (DXF TIN)",colour:"#64748b",op:28});
else if(ct&&ct.v)items.push({id:"collarTin",displayName:"Collar Topography (Preview)",colour:"#64748b",op:24});
if(!recs.length&&cpv&&cpv.tin)items.push({id:"contactPrev",displayName:cpv.name,colour:cpv.colour||"#d97706",op:22});
items=items.concat(recs);
if(!items.length){AP(old,DV("layer-note","0 TINs \u00B7 Core contact & DXF surfaces"));AP(old,BT(lt("addSurf"),"add-item",()=>{jTo("core.domain","#domainSurfaceFile")}));return;}
FE(items,rec=>{
var id=rec.id||rec.name;
mSI(old,{vis:S.surfVis[id]!==false,attr:["data-surf-vis",id],hex:cHx(rec.colour,"#d97706"),label:rec.displayName||rec.name||id,min:5,op:rec.op||32,
onVis:v=>{S.surfVis[id]=v;var it=view&&view.surfaceItems&&view.surfaceItems[id];if(it){it.mesh.visible=v;it.edge.visible=v&&!!S.surfWire;touch();uSO();}},
onCol:v=>{var it=view&&view.surfaceItems&&view.surfaceItems[id];if(it){it.mat.color.set(v);it.edge.material.color.set(v);touch();}},
onOp:v=>{var it=view&&view.surfaceItems&&view.surfaceItems[id];if(it){it.mat.opacity=clm(v,0.05,1);touch();}}});
});
}



function bSc(T,data){
dVw();TC(stE,"");if(sOv)AP(stE,sOv);
var rn=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
rn.setPixelRatio(M.min(root.devicePixelRatio||1,2));rn.setClearColor(S.bg,1);rn.localClippingEnabled=true;
var cv=rn.domElement;cv.className="s3d-canvas";AP(stE,cv);
var scene=new T.Scene();scene.background=new T.Color(S.bg);
var cm=new T.PerspectiveCamera(45,1,0.01,100);scene.add(new T.HemisphereLight(0xffffff,0x334155,0.75));
[[0.6,1,0.4,0.85],[-0.7,0.4,-0.6,0.35]].forEach(l=>{var lt2=new T.DirectionalLight(0xffffff,l[3]);lt2.position.set(l[0],l[1],l[2]);scene.add(lt2);});
var group=new T.Group();group.scale.y=S.exag;scene.add(group);
var o=data.origin||geo.sceneOrigin({blocks:data.snap?data.snap.blocks:[],solids:(data.core&&data.core.solids)||[],surfaces:(data.core&&data.core.surfaces)||[],traces:(data.core&&data.core.traces)||[]})||{center:[0,0,0],horiz:1,xr:1,yr:1,zr:1,autoExag:1};
view={THREE:T,renderer:rn,canvas:cv,scene:scene,camera:cm,group:group,mesh:null,data:null,snap:data.snap,core:data.core,origin:o,scaleInfo:null,ro:null,drillholeLines:null,drillholeRods:null,drillholeInfo:null,markers:null,bars:null,domainMaterials:{},domainMeshes:{},surfaceMaterials:{},surfaceEdges:[],sceneToken:(view&&view.sceneToken||0)+1,clipPlanes:[new T.Plane(V3(T,1,0,0),1e6),new T.Plane(V3(T,0,1,0),1e6),new T.Plane(V3(T,0,0,1),1e6)],cam:{theta:0.65,phi:0.92,radius:2.2,tTheta:0.65,tPhi:0.92,tRadius:2.2}};
LG=S.layerGroups={};S.coreOnly=!data.snap;S.blockCount=data.snap?data.snap.blocks.length:0;S.surfaceCount=0;S.domainCount=0;
var bG=new T.Group();group.add(bG);LG.blk=bG;
var gy=-(o.zr/2/M.max(o.horiz,1e-6)*o.autoExag)-0.04;
var grid=new T.GridHelper(1.4,14,0x334155,0x1e293b);grid.position.y=gy;group.add(grid);
var ax3=new T.AxesHelper(0.32);ax3.position.set(-0.7,gy,0.7);group.add(ax3);
var aG=new T.Group();group.add(aG);LG.aniso=aG;
bDH(T,data.core,o);bDM(T,data.core,o);bSF(T,data.core,o);
aWF();if(SC.active)aSc();rAn();rLC();fRd();
if(data.snap)rBd();else{S.renderedBlocks=0;S.totalBlocks=0;S.faceCount=0;uHd();}
ON(cv,"wheel",oWh,{passive:false});ON(cv,"pointerdown",oPD);
ON(cv,"pointermove",oPM);ON(cv,"pointerup",oPU);
ON(cv,"pointercancel",oPU);ON(cv,"contextmenu",e=>{e.preventDefault()});
ON(cv,"touchmove",oTM,{passive:false});
ON(cv,"click",ev=>{
if(!view)return;var ray=RC(ev.clientX,ev.clientY);if(!ray)return;
var dh=pDh(ray);
if(dh){var s=dh.seg;S.picked={kind:"interval",hole:s.hole,from:s.from,to:s.to,code:dh.code,key:dh.key,val:dh.val,unit:dh.unit,easting:(s.a.x+s.b.x)/2,northing:(s.a.y+s.b.y)/2,rl:(s.a.z+s.b.z)/2};uIn();return;}
if(!view.mesh?.visible||!LV.blk||RM.blk)return;
var hit=vHit(ray.intersectObject(view.mesh,false));if(hit&&view.data)inspectBlock(view.data.faceToBlock[M.floor(hit.faceIndex/2)]);
});
if(root.ResizeObserver){view.ro=new root.ResizeObserver(resize);view.ro.observe(stE);}
ON(doc,"orebit-shell-fullscreen",resize);resize();uCm();
}
function fRd(){
if(!view)return;var ext=1.6,b=view.origin||(view.data&&view.data.bounds);
if(b){ext=M.max(1,M.sqrt(b.xr*b.xr+b.yr*b.yr+(b.zr*b.autoExag)*(b.zr*b.autoExag))/M.max(1e-6,b.horiz));ext=M.max(1.1,M.min(3.5,ext))+0.25;}
view.cam.tRadius=ext;view.cam.radius=ext;GP().set(0,0,0);aSl();
}
function rBd(){
if(!view||!doc)return;var data=rSn();if(!data)return;
var T=view.THREE,values=vFr(data),byClass=S.colorBy==="class";
var scaleInfo=byClass?{mapValue:v=>iN(v)?v/3:0}:geo.computeScale(values,S.scale);
var g=geo.buildCulledGeometryData(data.snap.blocks,values,data.snap.gridSize,{palette:byClass?"confidence":S.palette,scale:scaleInfo,min:S.cutoff.min,max:S.cutoff.max,origin:view.origin,filterValues:(data.snap.results||{}).ok});
view.labels=data.labels;
QA("#studio3dPanel .s3d-colorby, #studio3dPanel .s3d-block-colorby").forEach(sel=>{sel.value=S.colorBy});
var geom=BG(T,g.positions,g.normals,g.colors);
if(view.mesh){(view.mesh.parent||view.group).remove(view.mesh);view.mesh.geometry.dispose();view.mesh.material.dispose();}
view.mesh=MS(T,geom,LM(T,{vertexColors:true,side:T.DoubleSide,clippingPlanes:aPl(),transparent:S.blockOpacity<1,opacity:S.blockOpacity}));
(LG.blk||view.group).add(view.mesh);
view.data=g;view.snap=data.snap;view.scaleInfo=scaleInfo;
S.renderedBlocks=g.renderedBlocks;S.totalBlocks=data.snap.blocks.length;S.faceCount=g.faceCount;
aSl();uLg();uHd();rLC();
}
function rCL(){
if(!view)return;var T=view.THREE;
["dh","dom","surf"].forEach(k=>{var g=LG[k];if(g){dNd(g);LG[k]=null;}});
bDH(T,view.core,view.origin);bDM(T,view.core,view.origin);bSF(T,view.core,view.origin);
if(SC.active)aSc();rAn();rLC();uLg();touch();
}

// ---- instant filter, GPU slicing, drillhole overlay --------------------
function setCutoff(lo,hi){S.cutoff.min=iN(lo)?lo:null;S.cutoff.max=iN(hi)?hi:null;if(view)rBd();uHd();}
function setSlice(a,p){if(a!=="x"&&a!=="y"&&a!=="z")return;S.slices[a]=iN(p)?clm(p,0,100):100;aSl();}
function aSl(){
touch();var v=view;if(!v||!v.clipPlanes||!v.data)return;
var b=v.data.bounds,gp=v.group.position,hf={x:b.xr/2/b.horiz,y:b.zr/2/b.horiz*b.autoExag,z:b.yr/2/b.horiz};
["x","y","z"].forEach((a,i)=>{var h=hf[a],p=iN(S.slices[a])?S.slices[a]:100,t=h-2*h*(p/100);v.clipPlanes[i].constant=a==="y"?-(t*S.exag+gp.y):a==="x"?-(t+gp.x):-(t+gp.z);});
}
function setDrillholes(v){S.drillholes=!!v;setLayerVisible("dh",!!v);}
function cWn(){var f=Q("engine-core");try{return f&&f.contentWindow;}catch(e){return null;}}
function cAp(){var w=cWn();try{return w&&w.OrebitCoreDomain;}catch(e){return null;}}

function cRw(w,t){
if(!w)return[];
try{
if(w.getEffectiveRows){var e=w.getEffectiveRows(t)||[],o=[],i,x;for(i=0;i<e.length;i++){x=e[i];if(x&&x.kind!=="new")o[x.idx]=x.kind==="deleted"?null:x.row;}return o;}
if(w._coreAnalysisSource){var s=w._coreAnalysisSource();return s&&IA(s[t])?s[t]:[];}
}catch(e){}
return[];
}
function cLC(c){var w=cWn();try{var h=w&&w.lithoColor&&w.lithoColor(c);if(/^#[0-9a-fA-F]{6}$/.test(h))return h;}catch(e){}return"#38bdf8";}
function aEN(s){
if(s&&s.element)return String(s.element);
try{var aw=doc&&doc.getElementById("engine-assay")?.contentWindow,n=aw&&aw.primaryElement&&aw.primaryElement();if(n)return String(n);}catch(e){}
return null;
}
function cAP(s){
var w=cWn();if(!w)return{values:[],key:null,min:0,max:1};
var cs=[];try{cs=(w.getActualGradeColumns&&w.getActualGradeColumns())||[];if(cs.length>1&&w.sortByCommodityPriority)cs=w.sortByCommodityPriority(cs);}catch(e){cs=[];}
return selectAssayProbe(cRw(w,"assay"),cs,aEN(s));
}
function cLt(){return buildLithologyLookup(cRw(cWn(),"geology"));}

// Strictly read-only over the Core domain API. No Core state is assigned and no
// Resource snapshot is required, so the studio opens after Core import alone.
function rCr(snap){
var api=cAp();if(!api)return null;
var gm=null,sf=[],sd=[],sm=[],cb=[],tr2=null,cT=null,cP=null;
try{gm=api.intervalGeometry("assay");}catch(e){}
try{sf=api.surfaces()||[];}catch(e){}
try{sd=api.displaySolids()||[];}catch(e){}
try{sm=api.summaries()||[];}catch(e){}
try{cb=api.codebook()||[];}catch(e){}
try{var es=api.exportState&&api.exportState();tr2=es&&es.workspace&&es.workspace.solid&&es.workspace.solid.terrainSurface||null;}catch(e){}
try{
var cw=cWn(),gp=cw&&cw.OrebitGeometryPrimitives,dc=cw&&cw.OrebitDomainContacts,db=cw&&cw.OrebitDomainBetween;
var cr=cRw(cw,"collar").filter(r=>r&&iN(+r.x)&&iN(+r.y)&&iN(+r.z));
if(gp&&gp.makeTIN&&cr.length>=3&&cr.length<=2000)cT=gp.makeTIN(cr.map(r=>{return[+r.x,+r.y,+r.z]}));
if((!sf.length||!sd.length)&&dc&&dc.pickContacts&&cr.length<=2000){
var gg=api.intervalGeometry("geology"),gr=cRw(cw,"geology"),lks=buildLithologyLookup(gr);
var mem=cd=>{return r=>{var v=gr[r.sourceIndex]&&gr[r.sourceIndex].lith1;return nBl(v)?ST(v).trim()===cd:null;};};
if(gg&&gg.intervals&&gg.intervals.length){
var tc=lks.codes.indexOf("SAP")>=0?"SAP":(lks.codes.indexOf("LIM")>=0?"LIM":lks.codes[0]);
if(!sf.length&&tc&&dc.contactSurface){
var cs=dc.contactSurface(dc.pickContacts(gg.intervals,"first_from",mem(tc)),{});
if(cs&&cs.status==="surface"&&cs.tin)cP={name:tc+" Top Contact (Preview)",tin:cs.tin,colour:"#d97706"};
}
if(!sd.length&&db&&db.buildBetween){
var topo=new Map(cr.map(r=>{return[ST(r.hole_id),+r.z]}));
FE(lks.codes,cd=>{
if(sd.length>=3)return;
var m=mem(cd),rs=db.buildBetween(dc.pickContacts(gg.intervals,"first_from",m),dc.pickContacts(gg.intervals,"last_to",m),{topography:topo});
if(rs&&rs.mesh&&rs.mesh.v&&rs.mesh.v.length&&rs.mesh.f&&rs.mesh.f.length)sd.push({code:cd,label:cd+" (Preview)",colour:cLC(cd),mesh:rs.mesh,isPreview:true});
});
}
}
}
}catch(e){}
try{var cap=api.capture();if(cap&&cap.then)cap.then(v=>{S.coreCapture=v},()=>{});}catch(e){}
var found=bDS({geometry:gm});
if(!found.segments.length&&!sd.length&&!sf.length&&!tr2)return null;
return{geometry:gm,surfaces:sf,solids:sd,summaries:sm,codebook:cb,terrain:tr2,collarTin:cT,contactPreview:cP,traces:found.traces,assayProbe:cAP(snap),lithology:cLt()};
}

// ---- colour legend + HUD ----------------------------------------------
function qNm(){var s=view&&view.snap;if(!s)return"";var u=s.gradeUnit||"";if(S.colorBy==="class")return tr("confidence");if(S.colorBy==="variance")return tr("variance")+" "+s.element+(u?" ("+(u.indexOf("/")<0?u:"("+u+")")+"\u00B2)":"");return s.element+(u?" ("+u+")":"");}
function rCs(c){return"rgb("+M.round(c[0]*255)+","+M.round(c[1]*255)+","+M.round(c[2]*255)+")";}
function lMd(){
if(S.colorBy==="class"){if(!view.labels)return{title:tr("noClass"),keys:[]};var ks=[["high",3],["medium",2],["low",1]];if(view.labels.indexOf(0)>=0)ks.push(["outside",0]);return{title:qNm(),keys:ks.map(k=>{return[tr(k[0]),rCs(PALETTES.confidence[k[1]])]})};}
return{title:qNm(),max:fmt(view.scaleInfo.max),min:fmt(view.scaleInfo.min),stops:(PALETTES[S.palette]||PALETTES.warm).map(rCs)};
}
function uLg(){
if(!lgE||!view)return;
var hasBlk=!!(view.scaleInfo&&LV.blk&&!RM.blk);
var pr=view.dhProbe,hasDh=!!(LV.dh&&!RM.dh&&!S.dhCollarOnly&&(S.dhBars||S.dhColorBy==="grade")&&pr&&pr.key&&iN(pr.min)&&pr.max>pr.min);
if(!hasBlk&&!hasDh){lgE.hidden=true;return;}
lgE.hidden=false;TC(lgE,"");
if(hasBlk){
var m=lMd();AP(lgE,DV("s3d-legend-title",m.title));
if(m.keys){
if(!m.keys.length&&S.colorBy==="class"){
var rb=BT(lt("runClass"),"btn-sm btn-primary",()=>{var w=fWn();if(w&&w.runClassification){try{if(w.showTab)w.showTab(9);w.runClassification();}catch(e){}rBd();}});
rb.id="btnRunClass3d";AP(lgE,rb);
}else FE(m.keys,k=>{var r=DV("s3d-legend-key"),c=el("span","s3d-chip");c.style.background=k[1];AP(r,c);AP(r,el("span",null,k[0]));AP(lgE,r);});
}else{
AP(lgE,DV("s3d-legend-val",m.max));var rp=DV("s3d-ramp");rp.style.background="linear-gradient(to top,"+m.stops.join(",")+")";AP(lgE,rp);AP(lgE,DV("s3d-legend-val",m.min));
}
}
if(hasDh&&(!hasBlk||S.colorBy!=="grade"||S.palette!=="warm")){
var bx=hasBlk?AP(lgE,DV("s3d-leg-sep")):lgE,un=(view.snap&&view.snap.gradeUnit)||"";
AP(bx,DV("s3d-legend-title","Assay "+pr.key+(un?" ("+un+")":"")));
var rw=AP(bx,DV("s3d-ramp-row")),dr=DV("s3d-ramp"),tk=DV("s3d-ramp-ticks");
dr.style.background="linear-gradient(to top,"+PALETTES.warm.map(rCs).join(",")+")";
[fmt(pr.max),fmt((pr.min+pr.max)/2),fmt(pr.min)].forEach(x=>{AP(tk,el("span",null,x))});
AP(rw,dr);AP(rw,tk);
}
}
function fmt(v){if(!iN(v))return"\u2014";var a=M.abs(v);return v.toFixed(a>=100?0:a>=1?1:3);}
function fG(v){return v.toFixed(M.abs(v)>=100?1:2)}
function uHd(){if(!hEl)return;hEl.hidden=false;var auto=view&&view.data?view.data.bounds.autoExag:1;TC(hEl,S.renderedBlocks.toLocaleString("en-US")+" / "+S.totalBlocks.toLocaleString("en-US")+" "+tr("blocks")+" \u00B7 "+qNm()+" \u00B7 VE "+(S.exag*auto).toFixed(1)+"\u00D7 \u00B7 "+tr("screening"));}
function uCm(){if(!view)return;var c=view.cam,sp=M.sin(c.phi),r=c.radius;view.camera.position.set(r*sp*M.sin(c.theta),r*M.cos(c.phi),r*sp*M.cos(c.theta));view.camera.lookAt(0,0,0);}

function clm(v,lo,hi){return v<lo?lo:v>hi?hi:v;}
function oWh(e){
if(!view)return;e.preventDefault();
if(view.secOn&&view.secCamera){view.secCamera.zoom=clm(view.secCamera.zoom*M.exp(-(e.deltaY||0)*0.0012),0.4,8);resize();return;}
view.cam.tRadius=clm(view.cam.tRadius*M.exp((e.deltaY||0)*0.0012),0.5,14);
}
var drag=null;
function oPD(e){
if(!view)return;
if(view.canvas.setPointerCapture){try{view.canvas.setPointerCapture(e.pointerId);}catch(err){}}
if(e.isPrimary===false){drag=null;return;}
drag={x:e.clientX,y:e.clientY,pan:e.button===2||e.shiftKey||e.ctrlKey};
if(view.secOn&&view.canvas)view.canvas.style.cursor="grabbing";
}
function oPM(e){
if(!view||e.isPrimary===false)return;
lPt.x=e.clientX;lPt.y=e.clientY;
if(!drag){hvr();return;}
var dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;
if(view.secOn&&view.secCamera){
var cm=view.secCamera,r=BR(view.canvas),m=cm.matrixWorld.elements,gp=GP();
var sx=dx/M.max(1,r.width)*(cm.right-cm.left)/M.max(.01,cm.zoom),sy=-dy/M.max(1,r.height)*(cm.top-cm.bottom)/M.max(.01,cm.zoom);
gp.set(gp.x+m[0]*sx+m[4]*sy,gp.y+m[1]*sx+m[5]*sy,gp.z+m[2]*sx+m[6]*sy);
aSl();uSO();HD(tEl,1);return;
}
var c=view.cam;
if(drag.pan){
var s=c.radius*0.0016,sinT=M.sin(c.theta),cosT=M.cos(c.theta),cosP=M.cos(c.phi),up=-dy*s,right=dx*s,gp2=GP();
gp2.set(gp2.x+cosT*right-cosP*sinT*up,gp2.y+M.sin(c.phi)*up,gp2.z-sinT*right-cosP*cosT*up);aSl();
}else{c.tTheta-=dx*0.006;c.tPhi=clm(c.tPhi-dy*0.006,0.08,M.PI-0.08);}
HD(tEl,1);
}
function oPU(){drag=null;if(view&&view.canvas)view.canvas.style.cursor=view.secOn?"grab":"";}
var pinch=null;
function oTM(e){
if(!view||e.touches.length!==2){pinch=null;return;}
e.preventDefault();var a=e.touches[0],b=e.touches[1],d=M.sqrt((a.clientX-b.clientX)*(a.clientX-b.clientX)+(a.clientY-b.clientY)*(a.clientY-b.clientY));
if(pinch)view.cam.tRadius=clm(view.cam.tRadius*(pinch/M.max(1,d)),0.5,14);
pinch=d;
}
function vHit(hs){var pl=aPl();for(var i=0;i<hs.length;i++){var p=hs[i].point,ok=true;for(var j=0;j<pl.length;j++)if(pl[j].distanceToPoint(p)<-1e-4){ok=false;break;}if(ok)return hs[i];}return null;}
function pDh(ray){
var v=view;if(!v||!LV.dh||RM.dh||S.dhCollarOnly)return null;
var h=v.bars&&v.barSegs?vHit(ray.intersectObject(v.bars,false)):null,seg=h&&v.barSegs[h.instanceId];
if(!seg&&v.drillholeRods&&v.drillholeRods.visible&&v.dhSegs){h=vHit(ray.intersectObject(v.drillholeRods,false));seg=h&&v.dhSegs[h.instanceId];}
if(!seg)return null;
var pr=v.dhProbe,val=pr&&pr.values?pr.values[seg.sourceIndex]:null;
return{seg:seg,code:lCF(v.core,seg),key:(pr&&pr.key)||"",val:val,unit:(v.snap&&v.snap.gradeUnit)||""};
}
function hvr(){
var v=view;if(!v||!tEl)return;
var ray=RC(lPt.x,lPt.y);if(!ray)return;
var dh=pDh(ray),parts=null;
if(dh){
parts=[dh.seg.hole,fmt(dh.seg.from)+"\u2013"+fmt(dh.seg.to)+" m"];
if(dh.code)parts.push(dh.code);
if(iN(dh.val))parts.push((dh.key?dh.key+" ":"")+fG(dh.val)+(dh.unit?" "+dh.unit:""));
}else if(v.mesh&&v.mesh.visible&&v.data&&LV.blk&&!RM.blk){
var hit=vHit(ray.intersectObject(v.mesh,false)),b=hit&&v.snap.blocks[v.data.faceToBlock[M.floor(hit.faceIndex/2)]];
if(b){
var i=v.data.faceToBlock[M.floor(hit.faceIndex/2)],res=v.snap.results||{};
parts=["E "+fmt(b.cx)+" \u00B7 N "+fmt(b.cy)+" \u00B7 Z "+fmt(b.cz)];
if(res.ok&&iN(res.ok[i]))parts.push(tr("grade")+" "+fmt(res.ok[i]));
if(res.variance&&iN(res.variance[i]))parts.push("Var "+fmt(res.variance[i]));
if(res.nNb&&iN(res.nNb[i])&&res.nNb[i]>=0)parts.push("nNb "+res.nNb[i]);
}
}
if(!parts){tEl.hidden=true;return;}
TC(tEl,parts.join(" \u00B7 "));tEl.hidden=false;
var pr=BR(tEl.offsetParent||v.canvas);
tEl.style.left=(lPt.x-pr.left+14)+"px";tEl.style.top=(lPt.y-pr.top+14)+"px";
}
function rFr(cam){
var r=view.renderer,dh=LG.dh,an=LG.aniso,dhTop=!!S.dhOnTop&&!!dh&&dh.visible;
if(!dhTop){r.autoClear=true;r.render(view.scene,cam);return;}
var ch=view.group.children,vis=ch.map(c=>c.visible),anVis=!!(an&&an.visible),bg=view.scene.background;
r.autoClear=false;r.clear();
dh.visible=false;if(an)an.visible=false;r.render(view.scene,cam);
view.scene.background=null;r.clearDepth();
FE(ch,c=>{c.visible=(c===dh)});r.render(view.scene,cam);
if(anVis){FE(ch,c=>{c.visible=(c===an)});r.render(view.scene,cam);}
view.scene.background=bg;FE(ch,(c,i)=>{c.visible=vis[i]});
}
var lastTick=0;
function tick(ts){
if(!S.running||!view){rafId=0;return;}
rafId=root.requestAnimationFrame(tick);
var dt=lastTick&&ts?clm(ts-lastTick,1,200):17,c=view.cam,k=1-M.pow(0.8,dt/16.67);lastTick=ts||0;
var mv=M.abs(c.tTheta-c.theta)>1e-4||M.abs(c.tPhi-c.phi)>1e-4||M.abs(c.tRadius-c.radius)>1e-4;
if(mv){c.theta+=(c.tTheta-c.theta)*k;c.phi+=(c.tPhi-c.phi)*k;c.radius+=(c.tRadius-c.radius)*k;uCm();}
if(mv||view.dirty){view.dirty=false;rFr(view.secOn&&view.secCamera?view.secCamera:view.camera);if(sOv&&!sOv.hidden&&!(SC.active&&SC.ortho))rSL();}
}
function sLp(){if(S.running||!root.requestAnimationFrame)return;S.running=true;lastTick=0;touch();if(!rafId)rafId=root.requestAnimationFrame(tick);}
function eLp(){S.running=false;if(rafId){try{root.cancelAnimationFrame(rafId);}catch(e){}}rafId=0;}
function resize(){
if(!view)return;var w=stE.clientWidth,h=stE.clientHeight;if(!w||!h)return;
view.camAspect=w/h;view.renderer.setSize(w,h,false);view.camera.aspect=view.camAspect;view.camera.updateProjectionMatrix();
if(view.secCamera){var dk=!!((sDk&&!sDk.hidden)||(lDk&&!lDk.hidden)),hh=(view.secHalf||1)/M.max(0.25,view.secCamera.zoom||1),hw=hh*view.camAspect,ox=(dk&&stE&&stE.clientWidth>700)?(308/stE.clientWidth)*hw:0;view.secCamera.left=-hw-ox;view.secCamera.right=hw-ox;view.secCamera.top=hh;view.secCamera.bottom=-hh;view.secCamera.updateProjectionMatrix();}
touch();uSO();
}

// ---- public API --------------------------------------------------------
function boot(p,token){
var sd=rSn(),snap=sd?sd.snap:null,core=rCr(snap);
eCB(core?core.codebook:[],core?core.lithology:null);
if(!p.firstChild)bCH(p);sEm(false);
if(!wAv()){fallback();return false;}
S.coreOnly=!snap;S.totalBlocks=snap?snap.blocks.length:0;S.hasDrillholes=!!(core&&core.traces&&core.traces.length);
function emp(){S.mode="empty";S.renderedBlocks=0;S.faceCount=0;sEm(true);return true;}
if(!snap&&!core)return emp();
var origin=geo.sceneOrigin({blocks:snap?snap.blocks:[],solids:core?core.solids:[],surfaces:core?core.surfaces:[],traces:core?core.traces:[]});
if(!origin)return emp();
var data={snap:snap,labels:sd?sd.labels:null,core:core,origin:origin};
return lTh().then(THREE=>{
if(token!==bTk)return false;if(!THREE){fallback();return false;}
bSc(THREE,data);S.mode="ready";sLp();
if(snap){try{if(SH()&&SH().setStatus)SH().setStatus("res.view3d","ok");}catch(e){}}
return true;
});
}
function lTh(){var sh=SH();return sh&&sh.loadThree?sh.loadThree().then(T=>T||root.THREE||null,()=>root.THREE||null):Promise.resolve(root.THREE||null);}
function fallback(){S.mode="fallback";S.open=false;eLp();var p=panel();if(p)p.hidden=true;try{if(SH()&&SH().showClassic3D)SH().showClassic3D();}catch(e){}}
function open(){
var previous=liveTimer&&view?.cam;
if(!Q("shell").classList.contains("split"))endSplit();
var p=panel();if(!p||!doc)return Promise.resolve(false);
S.open=true;p.hidden=false;eLp();
var now=view&&view.mesh?rSn():null;
if(now&&now.snap===view.snap){
view.labels=now.labels;var fc=rCr(now.snap);
if(fc){view.core=fc;eCB(fc.codebook,fc.lithology);}
rCL();rBd();S.mode="ready";sLp();return Promise.resolve(true);
}
var token=++bTk;
return Promise.resolve(boot(p,token)).then(ok=>{
if(token!==bTk)return false;if(!ok){S.open=false;return false;}
if(previous&&view){view.cam=previous;uCm();touch();}else if(view){view.cam.tTheta=0.65;view.cam.tPhi=0.92;fRd();}return true;
});
}

function close(){endSplit();bTk++;S.open=false;S.mode="none";eLp();HD(tEl,1);var p=panel();if(p)p.hidden=true;}
function setPreset(n){
if(!view)return;
if(n==="fit"&&view.secOn&&view.secCamera){GP().set(0,0,0);view.secCamera.zoom=1;resize();return;}
var c=view.cam;
if(n==="top"){c.tPhi=0.08;c.tTheta=0;}else if(n==="north"){c.tPhi=1.35;c.tTheta=M.PI;}else if(n==="east"){c.tPhi=1.35;c.tTheta=M.PI/2;}else if(n==="fit"){fRd();}else{c.tTheta=0.65;c.tPhi=0.92;fRd();}
}
function setStudioTheme(m){
S.studioTheme=m==="light"?"light":"dark";S.bg=S.studioTheme==="light"?LIGHT_BG:DARK_BG;sTB();
var p=panel();if(p)CT(p,"s3d-light",S.studioTheme==="light");if(!view)return;
view.scene.background=new view.THREE.Color(S.bg);view.renderer.setClearColor(S.bg,1);touch();
}

// The exported image must carry its own quantity, range and screening label.
function pWF(src){
var m=view.snap?lMd():null,k=M.max(1,src.width/M.max(1,src.clientWidth||src.width)),out=doc.createElement("canvas");
out.width=src.width;out.height=src.height+M.round(48*k);
var g=out.getContext("2d");g.fillStyle="#0f172a";g.fillRect(0,0,out.width,out.height);g.drawImage(src,0,0);
g.font=M.round(12*k)+"px sans-serif";g.textBaseline="middle";
var x=10*k,y=src.height+14*k;
function write(t){g.fillStyle="#e2e8f0";g.fillText(t,x,y);x+=g.measureText(t).width+14*k;}
if(m&&m.keys){write(m.title);FE(m.keys,p=>{g.fillStyle=p[1];g.fillRect(x,y-5*k,10*k,10*k);x+=14*k;write(p[0]);});}
else if(m){write(m.title+"  "+m.min);FE(m.stops,c=>{g.fillStyle=c;g.fillRect(x,y-5*k,14*k,10*k);x+=14*k;});x+=6*k;write(m.max);}
x=10*k;y+=20*k;write(hEl?hEl.textContent:"");return out.toDataURL("image/png");
}
function exportPng(){
if(!view||!view.renderer)return"";
rFr(view.secOn&&view.secCamera?view.secCamera:view.camera);
var url="";try{url=pWF(view.renderer.domElement);}catch(e){}
if(!url)return"";S.lastPngBytes=url.length;
try{var a=el("a");a.href=url;a.download="orebit-3d-studio.png";AP(doc.body,a);a.click();doc.body.removeChild(a);}catch(e){}
return url;
}

function state(){
var lines=view&&view.drillholeLines,di=(view&&view.drillholeInfo)||{source:"none",holes:0,vertices:0,aligned:false},layers={},s=S.section,a=S.aniso,d=aDt(),gp=view&&GP(),cm=view&&view.cam;
FE(S.allOrder,k=>{layers[k]={visible:!!LV[k]&&!RM[k],removed:!!RM[k],expanded:!CL[k],colors:k==="dh"?{...S.codebook}:null};});
return{
open:S.open,running:S.running,mode:S.mode,scale:S.scale,palette:S.palette,studioTheme:S.studioTheme,exag:S.exag,
renderedBlocks:S.renderedBlocks,totalBlocks:S.totalBlocks,faceCount:S.faceCount,hasDrillholes:S.hasDrillholes,
slices:{...S.slices},cutoff:{...S.cutoff},clippingEnabled:!!(view&&view.renderer&&view.renderer.localClippingEnabled),
drillholes:{visible:!!(LV.dh&&!RM.dh&&lines&&lines.visible),source:di.source,holes:di.holes,vertices:di.vertices,drawCalls:lines&&LV.dh&&lines.visible?1:0,aligned:di.aligned},
coreOnly:!!S.coreOnly,blockCount:S.blockCount,surfaceCount:S.surfaceCount,domainCount:S.domainCount,
order:S.order.slice(),layers,dhBars:!!S.dhBars,dhOnTop:!!S.dhOnTop,markerScale:S.markerScale,codebook:{...S.codebook},
bg:S.bg,lastPngBytes:S.lastPngBytes,pan:gp?{x:gp.x,y:gp.y,z:gp.z}:null,camera:cm?{theta:cm.theta,phi:cm.phi,radius:cm.radius}:null,
section:{active:!!s.active,ortho:!!s.ortho,plan:!!s.plan,azDeg:s.azDeg,offset:s.offset,halfWidth:s.halfWidth,step:s.step,length:s.length,camera:view&&s.active&&s.ortho?"ortho":"perspective"},
labels:{collar:!!SL.collar,assay:!!SL.assay,tags:!!SL.tags,ruler:!!SL.ruler},
aniso:{visible:!!a.visible,vario:!!a.vario,search:!!a.search,nbHighlight:!!a.nbHighlight,azDeg:d.azDeg,dipDeg:d.dipDeg,rakeDeg:d.rakeDeg,varioRanges:d.varioRanges,searchRanges:d.searchRanges,nbSamples:a.nbSamples||0,nbHoles:a.nbHoles||0,anchor:a.anchor||null},
pickedObject:S.picked?{...S.picked}:null
};
}

var api = root.OrebitStudio3D = root.OrebitStudio3D || {};
api._geo = geo;
Object.assign(api,{open,close,canOpen,setPreset,setStudioTheme,setCutoff,setSlice,setDrillholes,setLayerVisible,moveLayer,removeLayer,restoreAllLayers,setCodebookColor,setAssayBars,setDrillholesOnTop,setExag,exportPng,setSection,setAnisotropy,focusAnisotropy,inspectBlock,state});
})(typeof window !== "undefined" ? window : this);
