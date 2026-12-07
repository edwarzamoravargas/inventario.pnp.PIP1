// ===== Inventario HN PNP LNS (base V1 + PIP 1) — versión Vercel (backend Google Sheets + Drive) =====
const CFG = window.CONFIG || {};
let ROWS = [], idx = [], BYN = new Map();
// [n, interno, siga, desc, marca, modelo, serie, estado, servicio, upss]
const $ = s => document.querySelector(s);
const norm = s => (s||'').toUpperCase().replace(/[\s\-_.,/]/g,'');
const NOSERIE = new Set(['SS','SN','','NA','SM']);
const today = () => new Date().toLocaleDateString('en-CA',{timeZone:'America/Lima'});
const LS={get(k){try{return localStorage.getItem(k)||''}catch{return ''}},set(k,v){try{localStorage.setItem(k,v)}catch{}}};
const thumb = id => (window.DEMO_PH&&window.DEMO_PH[id]) || 'https://drive.google.com/thumbnail?id='+encodeURIComponent(id)+'&sz=w600';
const view  = id => (window.DEMO_PH&&window.DEMO_PH[id]) || 'https://drive.google.com/file/d/'+encodeURIComponent(id)+'/view';
const DRIVE_URL = 'https://drive.google.com/drive/folders/'+(CFG.FOLDER_ID||'');

// Clasificación por la letra del código (directiva vigente). Base: Inventario General V1 + PIP 1. r[10]=esPIP, r[11]=está en V1
const LETRA={P:'P – PIP 1',H:'H – HISTÓRICO',C:'C – CAJA CHICA',S:'S – SOBRANTE',D:'D – DONADO',T:'T – TRANSFERIDO',N:'N – NUEVO O/C'};
const CLS={OTRO:'OTRO – POR REVISAR',SS:'SIN STICKER'};
function clasif(r){ if(!r[1]) return LETRA.P; return LETRA[norm(r[1])[0]]||CLS.OTRO; }
function clasifNoBase(code){ const c=norm(code)[0]; if(!c||/^SIN/.test(norm(code))) return CLS.SS; return 'NO ESTÁ EN BASE – '+(LETRA[c]||CLS.OTRO); }
const noEnBase = x => /NO PIP|NO ESTÁ EN BASE|SIN STICKER|SOBRANTE/.test(String(x&&x.tipo||''));
let REG = {};                 // n -> {inventariador, fecha, hora, comentario, fotos:[{id,fecha}]}
let avDocs = [], avReady = false, current = null;
const db = null; window.__capsReady = true;   // compatibilidad con el dashboard

function el(tag, attrs={}, ...kids){
  const e=document.createElement(tag);
  for(const [k,v] of Object.entries(attrs)){ if(k==='class') e.className=v; else if(k.startsWith('on')) e.addEventListener(k.slice(2),v); else e.setAttribute(k,v); }
  for(const k of kids){ if(k==null) continue; e.append(k.nodeType?k:document.createTextNode(k)); }
  return e;
}

// ---------- backend ----------
const backendOK = () => CFG.API_URL && !/PEGA_AQUI/.test(CFG.API_URL);
async function apiGet(){
  if(window.DEMO_API) return window.DEMO_API.get();
  const r = await fetch(CFG.API_URL+'?k='+encodeURIComponent(CFG.CLAVE||''), {cache:'no-store'});
  const j = await r.json(); if(!j.ok) throw new Error(j.error||'Error del servidor'); return j;
}
async function apiPost(body){
  if(window.DEMO_API) return window.DEMO_API.post(body);
  const r = await fetch(CFG.API_URL, {method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, body:JSON.stringify({...body,k:CFG.CLAVE||''})});
  const j = await r.json(); if(!j.ok) throw new Error(j.error||'Error del servidor'); return j;
}
function rebuildAvance(){
  const byDay={};
  for(const [n,r] of Object.entries(REG)){ if(!r.fecha||isSob(n)) continue; (byDay[r.fecha]=byDay[r.fecha]||{})[n]=r.inventariador||'Sin asignar'; }
  avDocs=Object.entries(byDay).map(([id,items])=>({id,items})); avReady=true;
  const tot=Object.keys(REG).filter(n=>!isSob(n)).length, nsob=Object.keys(REG).filter(isSob).length, hoy=(byDay[today()]?Object.keys(byDay[today()]).length:0);
  $('#sDone').textContent=tot.toLocaleString('es-PE')+' ('+(ROWS.length?(tot/ROWS.length*100).toFixed(1):'0')+'%)';
  $('#sToday').textContent=hoy.toLocaleString('es-PE');
  $('#sSob').textContent=nsob.toLocaleString('es-PE');
  if(typeof ambStat==='function' && SERV_BY_UPSS.size) ambStat();
}
let syncing=false;
async function refresh(){
  if(!backendOK()){ $('#conn').textContent='⚠️ Falta configurar API_URL en config.js'; $('#conn').className='conn err'; return; }
  if(syncing) return; syncing=true;
  try{
    const j=await apiGet(); REG=j.registros||{}; rebuildAvance();
    $('#conn').textContent='● En línea · actualizado '+new Date().toLocaleTimeString('es-PE',{hour:'2-digit',minute:'2-digit'}); $('#conn').className='conn ok';
    if(current!=null) renderState();
    if($('#ambPanel').style.display!=='none') renderAmbPanel();
    if($('#vFotos').style.display!=='none') renderGal();
    if($('#vDash').style.display!=='none') renderDash();
  }catch(e){ $('#conn').textContent='⚠️ Sin conexión con el registro ('+(e.message||e)+')'; $('#conn').className='conn err'; }
  finally{ syncing=false; }
}

// ---------- búsqueda ----------
function search(qs){
  const q=norm(qs); if(q.length<3) return [];
  const exact=[], part=[];
  for(let i=0;i<ROWS.length;i++){
    const [a,b,c]=idx[i];
    if(a===q||b===q||c===q) exact.push(i);
    else if(part.length<50 && (a.includes(q)||b.includes(q)||(c&&c.includes(q)))) part.push(i);
  }
  return exact.length ? exact : part;
}
$('#f').addEventListener('submit', e => {
  e.preventDefault();
  const out=$('#out'); out.replaceChildren();
  if(!ROWS.length){ out.append(el('div',{class:'empty'},'Cargando la base de bienes…')); return; }
  if(norm($('#q').value).length<3){ out.append(el('div',{class:'empty'},'Ingresa al menos 3 caracteres.')); return; }
  const res = search($('#q').value);
  if(!res.length){ afterSearch($('#q').value,res); return; }
  if(res.length===1){ showItem(res[0]); afterSearch($('#q').value,res); return; }
  out.append(el('p',{class:'hint'},`${res.length}${res.length>=50?'+':''} coincidencias. Elige el bien:`));
  const list=el('div',{class:'list'});
  res.forEach(i=>{ const r=ROWS[i];
    list.append(el('button',{class:'row',type:'button',onclick:()=>showItem(i)},
      el('div',{class:'t'}, r[1]||r[2], ' · ', r[3]),
      el('div',{class:'s'}, `Serie: ${r[6]||'—'} · ${r[4]} ${r[5]} · ${r[8]} / ${r[9]}`)));
  });
  out.append(list); afterSearch($('#q').value,res);
});

function showItem(i){
  const r=ROWS[i]; current=i;
  const out=$('#out'); out.replaceChildren();
  const card=el('div',{class:'card'},
    el('div',{}, el('span',{class:'tag ok'},clasif(r)), el('span',{class:'tag'+(r[7]==='MALO'?' bad':'')},'Estado: '+(r[7]||'—')), el('span',{class:'tag',id:'stTag'},'Sin verificar')),
    el('h2',{style:'margin-top:8px'}, r[3]),
    el('div',{class:'loc'}, el('small',{},'Ubicación según listado'), el('div',{}, el('b',{}, r[8]||'—')), el('div',{}, r[9]||'')),
    locBanner(r), dupBanner(r),
    el('dl',{},
      el('dt',{},'Marca'), el('dd',{}, r[4]||'—'),
      el('dt',{},'Modelo'), el('dd',{}, r[5]||'—'),
      el('dt',{},'N° de serie'), el('dd',{}, r[6]||'—'),
      el('dt',{},'Código interno'), el('dd',{}, r[1]||'—'),
      el('dt',{},'Código SIGA'), el('dd',{}, r[2]||'—'),
      el('dt',{},'N° en listado'), el('dd',{}, r[0])),
    el('div',{class:'photos',id:'ph'}),
    el('div',{class:'ask',id:'ask'}));
  out.append(card);
  renderState(); renderAsk();
  card.scrollIntoView({behavior:'smooth',block:'start'});
}
const curReg = () => current==null ? null : REG[ROWS[current][0]];
function renderState(){
  const tag=$('#stTag'), ph=$('#ph'); if(!tag) return;
  const s=curReg(), fotos=(s&&s.fotos)||[];
  if(s){ tag.className='tag ok'; tag.textContent='Verificado '+(s.fecha||'')+(s.inventariador?' · '+s.inventariador:''); }
  else { tag.className='tag'; tag.textContent='Sin verificar'; }
  ph.replaceChildren(...fotos.map(f=>el('a',{href:view(f.id),target:'_blank',rel:'noopener'}, el('img',{src:thumb(f.id),alt:'Foto del bien',loading:'lazy',referrerpolicy:'no-referrer'}))));
  if(s&&s.comentario) ph.append(el('div',{class:'hint',style:'grid-column:1/-1'},'Comentario: '+s.comentario));
}
function setMsg(t,c){ const a=$('#ask'); if(!a) return; let m=a.querySelector('.msg'); if(!m){m=el('div',{class:'msg'});a.append(m);} m.className='msg '+(c||''); m.textContent=t; if(c==='ok') focusQ(); }
function needInv(){
  const inv=$('#inv').value.trim();
  if(!inv){ setMsg('Primero escribe tu nombre en "Inventariador" (arriba).','err'); $('#inv').focus(); window.scrollTo({top:0,behavior:'smooth'}); return null; }
  LS.set('inv',inv); return inv;
}
function bodyFor(r,inv){ return {n:r[0],tipo:clasif(r),codigo:r[1]||r[2],serie:r[6],descripcion:r[3],servicio:r[8],upss:r[9],inventariador:inv,fecha:fechaReg(),upssReal:AMB.upss||'',servReal:AMB.serv||''}; }
function localMark(r,inv){ if(!REG[r[0]]) REG[r[0]]={inventariador:inv,fecha:fechaReg(),comentario:'',fotos:[],upssReal:AMB.upss||'',servReal:AMB.serv||'',
  coincide:(AMB.upss&&AMB.serv)?((AMB.upss===r[9]&&AMB.serv===r[8])?'SI':'NO'):'',tipo:clasif(r)}; rebuildAvance(); }

function renderAsk(mode){
  const a=$('#ask'); if(!a) return; a.replaceChildren();
  if(!backendOK()){ a.append(el('p',{},'¿Deseas agregar una foto?'),el('div',{class:'hint'},'Falta configurar la conexión con Google (config.js).')); return; }
  const s=curReg(), n=((s&&s.fotos)||[]).length, r=ROWS[current];
  if(mode==='comment'){
    const ta=el('textarea',{placeholder:'Observación (opcional): estado real, ubicación distinta, etc.'}); ta.value=(s&&s.comentario)||'';
    a.append(el('p',{},'Agregar comentario'), ta, el('div',{class:'btns',style:'margin-top:8px'},
      el('button',{class:'primary',type:'button',onclick:async()=>{ const inv=needInv(); if(!inv) return;
        try{ setMsg('Guardando…'); await apiPost({action:'comentario',...bodyFor(r,inv),texto:ta.value.trim()}); localMark(r,inv); REG[r[0]].comentario=ta.value.trim(); renderState(); renderAsk(); }
        catch(e){ setMsg('No se pudo guardar: '+(e.message||e),'err'); } }},'Guardar'),
      el('button',{class:'ghost',type:'button',onclick:()=>renderAsk()},'Cancelar')));
    return;
  }
  const file=el('input',{type:'file',accept:'image/*',capture:'environment',style:'display:none'});
  file.addEventListener('change',()=>{ if(file.files[0]) addPhoto(file.files[0]); file.value=''; });
  a.append(el('p',{}, n ? `Este bien tiene ${n} foto${n>1?'s':''}. ¿Deseas agregar otra?` : '¿Deseas agregar una foto de este bien?'),
    el('div',{class:'btns'},
      el('button',{class:'primary',type:'button',onclick:()=>{ if(needInv()) file.click(); }},'📷 Sí, agregar foto'),
      el('button',{class:'ghost',type:'button',onclick:async()=>{ if(s){ setMsg('Este bien ya está verificado.','ok'); return; } const inv=needInv(); if(!inv) return;
        try{ setMsg('Guardando…'); await apiPost({action:'verificar',...bodyFor(r,inv)}); localMark(r,inv); renderState(); renderAsk(); setMsg('Bien marcado como verificado (sin foto).','ok'); }
        catch(e){ setMsg('No se pudo guardar: '+(e.message||e),'err'); } }}, s?'Ya está verificado':'No, solo marcar verificado'),
      el('button',{class:'ghost',type:'button',onclick:()=>renderAsk('comment')},'Comentario')),
    file);
}
async function compress(f){
  const img=await new Promise((res,rej)=>{ const i=new Image(); i.onload=()=>res(i); i.onerror=rej; i.src=URL.createObjectURL(f); });
  const max=1600, k=Math.min(1,max/Math.max(img.width,img.height));
  const c=document.createElement('canvas'); c.width=Math.round(img.width*k); c.height=Math.round(img.height*k);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height); URL.revokeObjectURL(img.src);
  return await new Promise(res=>c.toBlob(res,'image/jpeg',0.82));
}
const b64=blob=>new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result).split(',')[1]);fr.onerror=rej;fr.readAsDataURL(blob);});
async function addPhoto(f){
  const r=ROWS[current], inv=needInv(); if(!inv) return;
  setMsg('Subiendo foto a Google Drive…');
  try{
    let blob; try{ blob=await compress(f); }catch{ blob=f; }
    const j=await apiPost({action:'foto',...bodyFor(r,inv),mime:blob.type||'image/jpeg',base64:await b64(blob)});
    localMark(r,inv); REG[r[0]].fotos.push({id:j.id,fecha:fechaReg()});
    if(ROWS[current]===r){ renderState(); renderAsk(); setMsg('Foto guardada en Google Drive ✔','ok'); }
  }catch(e){ setMsg('No se pudo subir la foto: '+(e.message||e)+'. Revisa la señal e inténtalo de nuevo.','err'); }
}

// ---------- galería ----------
function renderGal(){
  const q=norm($('#fq').value), gal=$('#gal');
  const items=Object.entries(REG).filter(([,d])=>(d.fotos||[]).length).map(([n,d])=>({n,d,r:isSob(n)?['',d.codigo,'',(d.tipo||'NO ESTÁ EN BASE')+': '+(d.descripcion||''),d.marca||'',d.modelo||'',d.serie||'',d.estado||'',d.servReal||'',d.upssReal||'']:ROWS[BYN.get(n)]})).filter(x=>x.r)
    .filter(({r})=>!q||norm(r.join(' ')).includes(q))
    .sort((a,b)=>((b.d.fecha||'')+(b.d.hora||'')).localeCompare((a.d.fecha||'')+(a.d.hora||'')));
  const nf=items.reduce((s,x)=>s+x.d.fotos.length,0);
  $('#gInfo').textContent=`${items.length} bien${items.length!==1?'es':''} con foto · ${nf} foto${nf!==1?'s':''}`;
  gal.replaceChildren(...items.slice(0,300).map(({n,d,r})=>el('div',{class:'card',style:'margin-top:0'},
    el('div',{style:'font-weight:600'}, (r[1]||r[2])+' · '+r[3]),
    el('div',{class:'hint',style:'margin:2px 0 0'}, `${r[8]} / ${r[9]} · ${r[4]} ${r[5]} · Serie: ${r[6]||'—'} · ${d.fecha||''} · ${d.inventariador||''}`),
    el('div',{class:'photos'},...d.fotos.map(f=>el('a',{href:view(f.id),target:'_blank',rel:'noopener'},el('img',{src:thumb(f.id),alt:'Foto',loading:'lazy',referrerpolicy:'no-referrer'})))),
    isSob(n)?null:el('button',{class:'ghost',type:'button',style:'margin-top:10px',onclick:()=>{showView('b');showItem(BYN.get(n));}},'Abrir ficha'))));
  if(items.length>300) gal.append(el('div',{class:'hint'},'Mostrando los 300 más recientes. Usa el filtro para encontrar otros.'));
  if(!items.length) gal.append(el('div',{class:'empty'},'Aún no hay fotos registradas.'));
}
$('#fq').addEventListener('input',renderGal);

// ---------- navegación ----------
function showView(v){
  $('#vBuscar').style.display=v==='b'?'':'none'; $('#vFotos').style.display=v==='f'?'':'none'; $('#vDash').style.display=v==='d'?'':'none';
  $('#tabBuscar').className=v==='b'?'primary':'ghost'; $('#tabFotos').className=v==='f'?'primary':'ghost'; $('#tabDash').className=v==='d'?'primary':'ghost';
  document.querySelector('main').classList.toggle('wide',v==='d');
  document.querySelectorAll('.bnav button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
  window.scrollTo(0,0);
  if(v==='f') renderGal();
  if(v==='d') renderDash();
}
document.querySelectorAll('.bnav button').forEach(b=>b.onclick=()=>showView(b.dataset.v));
$('#tabBuscar').onclick=()=>showView('b'); $('#tabFotos').onclick=()=>showView('f'); $('#tabDash').onclick=()=>showView('d');
$('#inv').value=LS.get('inv');
$('#inv').addEventListener('change',e=>LS.set('inv',e.target.value.trim()));
$('#folderLink').href=DRIVE_URL;
window.addEventListener('hashchange',()=>{const h=location.hash;if(h==='#fotos')showView('f');else if(h==='#dashboard')showView('d');else if(h==='#buscar')showView('b');});

// ---------- arranque ----------
(async()=>{
  try{
    const r=await fetch('bienes.json'); ROWS=await r.json();
    idx=ROWS.map(r=>[norm(r[1]), norm(r[2]), NOSERIE.has(norm(r[6])) ? '' : norm(r[6])]);
    BYN=new Map(ROWS.map((r,i)=>[r[0],i]));
    $('#sTotal').textContent=ROWS.length.toLocaleString('es-PE');
    initAmbientes();
  }catch(e){ $('#out').replaceChildren(el('div',{class:'empty'},'No se pudo cargar la base de bienes (bienes.json).')); }
  showView(location.hash==='#fotos'?'f':location.hash==='#dashboard'?'d':'b');
  await refresh();
  setInterval(()=>{ if(document.visibilityState==='visible') refresh(); }, 60000);
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') refresh(); });
})();

// ================= LECTOR DE CÓDIGOS (pistola + cámara) =================
const SCAN = { on: LS.get('scanMode')==='1', ctx: null, lastKey: 0 };
function beep(ok){
  try{
    SCAN.ctx = SCAN.ctx || new (window.AudioContext||window.webkitAudioContext)();
    const c=SCAN.ctx, now=c.currentTime;
    const tone=(f,t0,d)=>{ const o=c.createOscillator(), g=c.createGain(); o.type=ok?'sine':'square'; o.frequency.value=f;
      g.gain.setValueAtTime(0.0001,now+t0); g.gain.exponentialRampToValueAtTime(0.25,now+t0+0.01); g.gain.exponentialRampToValueAtTime(0.0001,now+t0+d);
      o.connect(g); g.connect(c.destination); o.start(now+t0); o.stop(now+t0+d+0.02); };
    if(ok) tone(1800,0,0.09); else { tone(330,0,0.18); tone(260,0.22,0.3); }
  }catch{}
  try{ navigator.vibrate && navigator.vibrate(ok?60:[200,80,200]); }catch{}
}
function focusQ(){
  if(!SCAN.on) return;
  const q=$('#q'); if(!q) return;
  setTimeout(()=>{ if(Date.now()-SCAN.lastKey<200) return; try{ q.focus({preventScroll:true}); q.select(); }catch{} },60);
}
function cleanCode(s){ return String(s||'').replace(/[\r\n\t]/g,'').trim(); }
function applyScanMode(){
  const q=$('#q'), cb=$('#scanMode');
  if(cb) cb.checked=SCAN.on;
  if(q){ q.inputMode = SCAN.on ? 'none' : 'text'; }
  const h=$('#scanHint'); if(h) h.style.display=SCAN.on?'':'none';
  if(SCAN.on) focusQ();
}
// Captura de la pistola aunque el cursor no esté en el buscador
(function(){
  let buf='', last=0;
  document.addEventListener('keydown',e=>{
    const t=e.target, tag=(t&&t.tagName)||'';
    if(tag==='INPUT'||tag==='TEXTAREA'||tag==='SELECT'||(t&&t.isContentEditable)) return;
    if(e.ctrlKey||e.metaKey||e.altKey) return;
    const now=Date.now(); if(now-last>120) buf=''; last=now; SCAN.lastKey=now;
    if(e.key==='Enter'){ if(buf.length>=3){ e.preventDefault(); $('#q').value=buf; buf=''; showView('b'); $('#f').requestSubmit(); } return; }
    if(e.key.length===1){ buf+=e.key; }
  },true);
})();
// Al terminar cada búsqueda: sonido + volver al buscador
function afterSearch(qs, res){
  if(!res.length){ beep(false); notFoundCard(cleanCode(qs)); }
  else beep(true);
  focusQ();
}
// ---- lectura con cámara ----
const BC_FORMATS = () => { const F=window.Html5QrcodeSupportedFormats; if(!F) return undefined;
  return [F.CODE_128,F.CODE_39,F.CODE_93,F.EAN_13,F.EAN_8,F.UPC_A,F.UPC_E,F.ITF,F.CODABAR,F.QR_CODE,F.DATA_MATRIX].filter(x=>x!==undefined); };
function useScanned(text){
  const code=cleanCode(text); if(!code) return;
  showView('b'); $('#q').value=code; $('#f').requestSubmit();
}
async function scanFromPhoto(file){
  const msg=$('#camMsg'); msg.textContent='Leyendo código…'; msg.className='hint';
  try{
    if(!window.Html5Qrcode) throw new Error('lector no cargado');
    const tmp=document.getElementById('camTmp') || document.body.appendChild(el('div',{id:'camTmp',style:'display:none'}));
    const h=new Html5Qrcode('camTmp',{formatsToSupport:BC_FORMATS(),verbose:false,experimentalFeatures:{useBarCodeDetectorIfSupported:true}});
    let txt=''; try{ txt=await h.scanFile(file,false); }catch{} try{h.clear();}catch{}
    if(!txt){ msg.textContent='No se leyó el código de barras; leyendo el texto de la etiqueta…';
      try{ const d=parseEtiqueta(await ocrBlob(file)); if(d.codigo) txt=d.codigo; }catch{} }
    if(!txt) throw new Error('sin código');
    LAST_SHOT={code:norm(cleanCode(txt)),blob:file}; msg.textContent=''; useScanned(txt);
  }catch(e){ beep(false); msg.textContent='No se pudo leer el código en la foto. Acércate más, con buena luz y el código recto.'; msg.className='hint err'; }
}
let camLive=null;
async function openLiveCam(){
  const box=$('#camBox'), msg=$('#camMsg');
  box.style.display=''; msg.textContent='Apunta la cámara al código de barras…'; msg.className='hint';
  try{
    camLive=new Html5Qrcode('camView',{formatsToSupport:BC_FORMATS(),verbose:false,experimentalFeatures:{useBarCodeDetectorIfSupported:true}});
    await camLive.start({facingMode:'environment'},{fps:12,videoConstraints:{facingMode:'environment',width:{ideal:1920},height:{ideal:1080}},qrbox:(w,h)=>({width:Math.min(w*0.9,420),height:Math.min(h*0.45,180)})},
      async txt=>{ if(camLive&&camLive._got) return; if(camLive) camLive._got=true; let b=null; try{ b=await grabFrame(); }catch{} LAST_SHOT=b?{code:norm(cleanCode(txt)),blob:b}:null; closeLiveCam(); useScanned(txt); }, ()=>{});
  }catch(e){ msg.textContent='No se pudo abrir la cámara ('+((e&&e.message)||e)+'). Usa "Foto del código".'; msg.className='hint err'; closeLiveCam(true); }
}
async function closeLiveCam(keepMsg){
  const c=camLive; camLive=null;
  if(c){ try{ await c.stop(); }catch{} try{ c.clear(); }catch{} }
  $('#camBox').style.display='none'; if(!keepMsg) $('#camMsg').textContent='';
}
(function initCamUI(){
  const photo=$('#camFile');
  photo.addEventListener('change',()=>{ if(photo.files[0]) scanFromPhoto(photo.files[0]); photo.value=''; });
  $('#btnCamPhoto').onclick=()=>photo.click();
  const live=$('#btnCamLive'); if(live){ if(window.LIVE_CAM) live.onclick=openLiveCam; else live.remove(); }
  $('#camClose').onclick=()=>closeLiveCam();
  $('#scanMode').addEventListener('change',e=>{ SCAN.on=e.target.checked; LS.set('scanMode',SCAN.on?'1':'0'); applyScanMode(); });
  applyScanMode();
})();

$('#q').focus();


// ================= AMBIENTE ACTUAL · NO PIP · FALTANTES =================
let AMB = { upss: '', serv: '' };
let SERV_BY_UPSS = new Map();
const isSob = n => String(n).startsWith('S-');

const MANUAL='__manual__';
function ambLugares(){ try{ return JSON.parse(LS.get('ambManuales')||'[]'); }catch{ return []; } }
function ambGuardarLugar(u,s){ const L=ambLugares().filter(x=>!(x.u===u&&x.s===s)); L.unshift({u,s}); LS.set('ambManuales',JSON.stringify(L.slice(0,30))); }
function initAmbientes(){
  SERV_BY_UPSS = new Map();
  ROWS.forEach(r=>{ if(!SERV_BY_UPSS.has(r[9])) SERV_BY_UPSS.set(r[9],new Set()); SERV_BY_UPSS.get(r[9]).add(r[8]); });
  if(!AMB.upss&&!AMB.serv){ AMB.upss=LS.get('ambUpss'); AMB.serv=LS.get('ambServ'); AMB.manual=LS.get('ambManual')==='1'; }
  const su=$('#selUpss');
  su.replaceChildren(el('option',{value:''},'— Elige UPSS —'),
    ...[...SERV_BY_UPSS.keys()].sort((a,b)=>a.localeCompare(b,'es')).map(u=>el('option',{value:u},u)),
    el('option',{value:MANUAL},'✏️ Otro lugar (escribir)…'));
  const upssManual = AMB.manual && !SERV_BY_UPSS.has(AMB.upss);
  su.value = upssManual ? MANUAL : (SERV_BY_UPSS.has(AMB.upss) ? AMB.upss : '');
  fillServ(); ambManualUI();
  su.onchange=()=>{ if(su.value===MANUAL){ AMB.upss=''; AMB.serv=''; AMB.manual=true; }
                    else { AMB.upss=su.value; AMB.serv=''; AMB.manual=false; }
                    ambPersist(); fillServ(); ambManualUI(); ambStat(); };
  $('#selServ').onchange=()=>{ const v=$('#selServ').value;
    if(v===MANUAL){ AMB.serv=''; AMB.manual=true; } else { AMB.serv=v; AMB.manual=false; }
    ambPersist(); ambManualUI(); ambStat(); if($('#ambPanel').style.display!=='none') renderAmbPanel(); };
  $('#ambOk').onclick=ambUsarManual;
  [$('#ambUpssTxt'),$('#ambServTxt')].forEach(i=>i.addEventListener('keydown',e=>{ if(e.key==='Enter'){ e.preventDefault(); ambUsarManual(); } }));
  $('#btnAmb').onclick=()=>{ const p=$('#ambPanel'); if(p.style.display==='none'){ renderAmbPanel(); p.style.display=''; $('#btnAmb').textContent='✖ Ocultar lista del ambiente'; } else { p.style.display='none'; $('#btnAmb').textContent='📋 Ver bienes de este ambiente'; } };
  ambStat();
}
function ambPersist(){ LS.set('ambUpss',AMB.upss||''); LS.set('ambServ',AMB.serv||''); LS.set('ambManual',AMB.manual?'1':''); }
function ambManualUI(){
  const box=$('#ambManual'), su=$('#selUpss'), ss=$('#selServ');
  const upssMan = su.value===MANUAL, servMan = ss.value===MANUAL;
  box.style.display = (upssMan||servMan) ? '' : 'none';
  $('#ambUpssTxt').style.display = upssMan ? '' : 'none';
  if(upssMan){ $('#ambUpssTxt').value = AMB.manual&&!SERV_BY_UPSS.has(AMB.upss) ? AMB.upss : $('#ambUpssTxt').value; }
  if(upssMan||servMan){ const sv=AMB.manual?AMB.serv:''; if(sv) $('#ambServTxt').value=sv; }
  const dl=$('#ambLugaresList'); if(dl) dl.replaceChildren(...ambLugares().map(x=>el('option',{value:x.s},x.u)));
}
function ambUsarManual(){
  const upssMan = $('#selUpss').value===MANUAL;
  const s=($('#ambServTxt').value||'').trim().toUpperCase();
  const u=upssMan ? (($('#ambUpssTxt').value||'').trim().toUpperCase()||'OTRO LUGAR') : AMB.upss;
  if(!s){ $('#ambServTxt').focus(); $('#ambStat').textContent='Escribe el nombre del lugar o ambiente.'; return; }
  AMB.upss=u; AMB.serv=s; AMB.manual=true; ambPersist(); ambGuardarLugar(u,s); ambManualUI(); ambStat();
}
function fillServ(){
  const ss=$('#selServ'), upssMan=$('#selUpss').value===MANUAL, set=upssMan?null:SERV_BY_UPSS.get(AMB.upss);
  ss.replaceChildren(el('option',{value:''},set?'— Elige servicio / ambiente —':(upssMan?'Lugar escrito a mano':'— Primero elige la UPSS —')),
    ...(set?[...set].sort((a,b)=>a.localeCompare(b,'es')).map(s=>el('option',{value:s},s)):[]),
    ...(set?[el('option',{value:MANUAL},'✏️ Otro lugar (escribir)…')]:[]));
  ss.disabled=!set;
  if(upssMan) ss.value='';
  else if(set&&AMB.manual&&AMB.upss) ss.value=MANUAL;
  else ss.value = set&&set.has(AMB.serv) ? AMB.serv : '';
  if(!ss.value&&!upssMan&&!AMB.manual) AMB.serv='';
}
function ambRows(){ return AMB.upss&&AMB.serv ? ROWS.filter(r=>r[9]===AMB.upss&&r[8]===AMB.serv) : []; }
function ambStat(){
  const s=$('#ambStat'), b=$('#btnAmb');
  if(!(AMB.upss&&AMB.serv)){ s.textContent='Elige dónde estás para detectar bienes fuera de lugar y faltantes.'; b.style.display='none'; return; }
  if(AMB.manual){ const n=Object.values(REG).filter(x=>x.upssReal===AMB.upss&&x.servReal===AMB.serv).length;
    s.textContent=`✏️ Lugar escrito a mano: ${AMB.serv}${AMB.upss&&AMB.upss!=='OTRO LUGAR'?' ('+AMB.upss+')':''} · no figura en el listado · ${n} bien(es) registrados aquí. Lo que registres quedará con este lugar.`; b.style.display='none'; return; }
  const rs=ambRows(), ok=rs.filter(r=>REG[r[0]]).length;
  const fuera=Object.values(REG).filter(x=>x.upssReal===AMB.upss&&x.servReal===AMB.serv&&x.coincide==='NO'&&!noEnBase(x)).length;
  const sob=Object.values(REG).filter(x=>noEnBase(x)&&x.upssReal===AMB.upss&&x.servReal===AMB.serv).length;
  s.textContent=`${ok} de ${rs.length} bienes del listado verificados aquí · faltan ${rs.length-ok}`+(fuera?` · ${fuera} de otro ambiente`:'')+(sob?` · ${sob} no están en la base`:'');
  b.style.display='';
}
function renderAmbPanel(){
  const p=$('#ambPanel'); const rs=ambRows();
  if(!rs.length){ p.replaceChildren(el('div',{class:'hint'},'Elige UPSS y servicio.')); return; }
  const pend=rs.filter(r=>!REG[r[0]]), done=rs.filter(r=>REG[r[0]]);
  const extra=Object.entries(REG).filter(([,x])=>x.upssReal===AMB.upss&&x.servReal===AMB.serv&&(x.coincide==='NO'||noEnBase(x)));
  const item=(r,cls)=>el('button',{class:'row '+(cls||''),type:'button',onclick:()=>showItem(BYN.get(r[0]))},
    el('div',{class:'t'},(r[1]||r[2])+' · '+r[3]), el('div',{class:'s'},`${r[4]} ${r[5]} · Serie: ${r[6]||'—'} · Estado: ${r[7]}`));
  p.replaceChildren(el('div',{class:'card',style:'margin-top:0'},
    el('h3',{style:'margin:0 0 6px;font-size:15px'},`⏳ Faltan por verificar (${pend.length})`),
    pend.length? el('div',{class:'list',style:'margin-top:6px'},...pend.map(r=>item(r,'pend'))) : el('div',{class:'hint'},'✔ Todos los bienes del listado de este ambiente fueron verificados.'),
    pend.length? el('p',{class:'hint'},'Al cerrar el ambiente, los que sigan en esta lista son FALTANTES respecto a la base V1.') : null,
    extra.length? el('h3',{style:'margin:14px 0 6px;font-size:15px'},`📦 Encontrados aquí pero no son de este ambiente (${extra.length})`):null,
    ...extra.map(([n,x])=>{ const r=ROWS[BYN.get(n)];
      return el('div',{class:'row warn'}, el('div',{class:'t'}, noEnBase(x) ? `${x.tipo} · ${x.codigo} · ${x.descripcion}` : `${r[1]||r[2]} · ${r[3]}`),
        el('div',{class:'s'}, noEnBase(x) ? 'No figura en la base V1' : `Según listado: ${r[9]} / ${r[8]}`)); }),
    el('h3',{style:'margin:14px 0 6px;font-size:15px'},`✔ Verificados (${done.length})`),
    el('div',{class:'hint'}, done.map(r=>(r[1]||r[2])).join(' · ')||'—')));
}
function locBanner(r){
  if(!(AMB.upss&&AMB.serv)) return null;
  if(r[9]===AMB.upss&&r[8]===AMB.serv) return el('div',{class:'okb'},'✔ Está en el ambiente que indica el listado');
  return el('div',{class:'warnb'},el('b',{},'⚠️ Ubicación distinta'),el('div',{},`Listado: ${r[9]} / ${r[8]}`),el('div',{},`Estás en: ${AMB.upss} / ${AMB.serv}`),
    el('div',{class:'hint',style:'margin:4px 0 0'},'Se registrará con la ubicación donde lo encontraste.'));
}
function dupBanner(r){
  const s=REG[r[0]], inv=$('#inv').value.trim();
  if(!s) return null;
  if(s.inventariador && inv && s.inventariador!==inv) return el('div',{class:'warnb'},el('b',{},'🔁 Ya fue verificado'),el('div',{},`por ${s.inventariador} el ${s.fecha}${s.upssReal?` en ${s.upssReal} / ${s.servReal}`:''}`));
  return null;
}
// ---- sobrantes ----
function notFoundCard(code){
  const out=$('#out');
  const card=el('div',{class:'card nf'},
    el('div',{class:'nf-t'},'⚠️ CÓDIGO NO ENCONTRADO EN LA BASE'),
    el('div',{class:'nf-c'}, code),
    el('div',{class:'hint'},'Este código no está en la base V1. Regístralo con su foto como bien no registrado.'));
  const n='S-'+norm(code);
  if(REG[n]) card.append(el('div',{class:'okb',style:'margin-top:8px'},`Ya registrado (${REG[n].tipo}) por ${REG[n].inventariador} el ${REG[n].fecha}.`));
  else card.append(el('button',{class:'primary',type:'button',style:'margin-top:10px',onclick:()=>sobranteForm(code)},'➕ Registrar como bien que no está en la base'));
  out.replaceChildren(card);
  if(!REG[n]) ocrAutoFill(code,card);
}
function sobranteForm(code,pre){
  const inp=(ph,v)=>{ const i=el('input',{placeholder:ph,class:'fi'}); i.value=v||''; return i; };
  const fCod=inp('Código de la etiqueta',code), fDes=inp('Descripción (ej. ESCRITORIO DE MELAMINA)'), fMar=inp('Marca','S/M'), fMod=inp('Modelo','S/M'), fSer=inp('Serie','S/S');
  const fEst=el('select',{class:'fi'},...['BUENO','REGULAR','MALO'].map(x=>el('option',{},x)));
  pre=pre||null; const auto=[];
  if(pre){ [[fDes,pre.descripcion],[fMar,pre.marca],[fMod,pre.modelo],[fSer,pre.serie]].forEach(([f,v])=>{ if(v){ f.value=v; f.classList.add('auto'); auto.push(f); } });
    if(pre.estado){ fEst.value=pre.estado; fEst.classList.add('auto'); } }
  const shot=()=>LAST_SHOT&&LAST_SHOT.code===norm(code);
  const ocrFile=el('input',{type:'file',accept:'image/*',capture:'environment',style:'display:none'});
  const ocrMsg=el('div',{class:'hint'});
  ocrFile.onchange=async()=>{ const f=ocrFile.files[0]; ocrFile.value=''; if(!f) return; ocrMsg.textContent='🔎 Leyendo texto de la foto…';
    try{ const d=parseEtiqueta(await ocrBlob(f)); LAST_SHOT={code:norm(code),blob:f};
      const cur={descripcion:fDes.value.trim(),marca:fMar.value.trim(),modelo:fMod.value.trim(),serie:fSer.value.trim(),estado:''};
      const def=v=>!v||v==='S/M'||v==='S/S'; const m={...cur}; ['descripcion','marca','modelo','serie'].forEach(k=>{ if(d[k]&&(def(cur[k])||auto.some(f=>f===({descripcion:fDes,marca:fMar,modelo:fMod,serie:fSer})[k]))) m[k]=d[k]; }); m.estado=d.estado;
      sobranteForm(code,m);
    }catch(e){ ocrMsg.textContent='No se pudo leer el texto ('+(e.message||e)+').'; } };
  const sb=pre&&serieEnBase(pre.serie);
  const ocrBox=el('div',{},
    ...(auto.length?[el('div',{class:'okb',style:'margin-top:8px'},'✨ Datos leídos de la etiqueta (resaltados). Revísalos antes de guardar.')]:[]),
    ...(sb?[el('div',{class:'warnb',style:'margin-top:8px'},el('b',{},'⚠️ Esta serie sí está en la base V1'),el('div',{},`${sb[1]||sb[2]} · ${sb[3]} · ${sb[9]} / ${sb[8]}`),
        el('button',{class:'ghost',type:'button',style:'margin-top:6px',onclick:()=>{ $('#q').value=sb[1]||sb[2]; $('#f').requestSubmit(); }},'Ver ese bien'))]:[]),
    el('button',{class:'ghost',type:'button',style:'margin-top:8px',onclick:()=>ocrFile.click()},'📸 Leer datos con foto de la etiqueta o placa'), ocrMsg, ocrFile);
  const fCom=el('textarea',{placeholder:'Comentario (opcional): etiqueta antigua, otra entidad, etc.'});
  const file=el('input',{type:'file',accept:'image/*',capture:'environment',style:'display:none'});
  const msg=el('div',{class:'msg'});
  const card=el('div',{class:'card'},
    el('h2',{},'Registrar bien que no está en la base'),el('div',{},el('span',{class:'tag'},clasifNoBase(code))),
    el('div',{class:'hint'},AMB.upss&&AMB.serv?`Ubicación: ${AMB.upss} / ${AMB.serv}`:''),
    ocrBox, el('div',{class:'formg'},fCod,fDes,fMar,fMod,fSer,fEst,fCom),
    el('div',{class:'btns',style:'margin-top:10px'},
      ...(shot()?[el('button',{class:'primary',type:'button',onclick:()=>save('shot')},'💾 Guardar con la foto escaneada')]:[]),
      el('button',{class:shot()?'ghost':'primary',type:'button',onclick:()=>save(true)},'📷 Guardar y tomar foto'),
      el('button',{class:'ghost',type:'button',onclick:()=>save(false)},'Guardar sin foto')),
    msg, file);
  $('#out').replaceChildren(card); if(!pre) fDes.focus();
  let saved=null;
  async function save(withPhoto){
    const inv=$('#inv').value.trim(); if(!inv){ msg.className='msg err'; msg.textContent='Primero escribe tu nombre en "Inventariador".'; $('#inv').focus(); return; }
    if(!fDes.value.trim()){ msg.className='msg err'; msg.textContent='Escribe la descripción del bien.'; fDes.focus(); return; }
    const body={n:'S-'+norm(fCod.value), codigo:fCod.value.trim(), serie:fSer.value.trim(), descripcion:fDes.value.trim().toUpperCase(), marca:fMar.value.trim(), modelo:fMod.value.trim(),
      estado:fEst.value, texto:fCom.value.trim(), servicio:'', upss:'', upssReal:AMB.upss, servReal:AMB.serv, inventariador:inv, fecha:fechaReg(), tipo:clasifNoBase(fCod.value)};
    if(!saved){
      try{ msg.className='msg'; msg.textContent='Guardando…'; await apiPost({action:'sobrante',...body}); saved=body;
        REG[body.n]={inventariador:inv,fecha:body.fecha,comentario:body.texto,fotos:[],upssReal:AMB.upss,servReal:AMB.serv,coincide:'',tipo:body.tipo,codigo:body.codigo,serie:body.serie,descripcion:body.descripcion,marca:body.marca,modelo:body.modelo,estado:body.estado};
        rebuildAvance(); beep(true); msg.className='msg ok'; msg.textContent='Registrado ✔ ('+body.tipo+')';
      }catch(e){ msg.className='msg err'; msg.textContent='No se pudo guardar: '+(e.message||e); return; }
    }
    if(withPhoto){ file.onchange=async()=>{ const f=file.files[0]; file.value=''; if(!f) return;
      msg.className='msg'; msg.textContent='Subiendo foto a Google Drive…';
      try{ let blob; try{ blob=await compress(f); }catch{ blob=f; }
        const j=await apiPost({action:'foto',...saved,mime:blob.type||'image/jpeg',base64:await b64(blob)});
        REG[saved.n].fotos.push({id:j.id,fecha:fechaReg()}); msg.className='msg ok'; msg.textContent='Registro y foto guardados ✔'; focusQ();
      }catch(e){ msg.className='msg err'; msg.textContent='No se pudo subir la foto: '+(e.message||e); } };
      if(withPhoto==='shot'&&shot()){ const dt=new DataTransfer(); dt.items.add(new File([LAST_SHOT.blob],'etiqueta.jpg',{type:LAST_SHOT.blob.type||'image/jpeg'})); file.files=dt.files; file.onchange(); } else file.click(); }
    else focusQ();
  }
}


// ================= DASHBOARD =================
const DAYN=['dom','lun','mar','mié','jue','vie','sáb'];
const D=s=>new Date(s+'T12:00:00Z');
const S=d=>d.toISOString().slice(0,10);
const addD=(s,k)=>{const d=D(s);d.setUTCDate(d.getUTCDate()+k);return S(d);};
const fmtD=s=>{const d=D(s);return DAYN[d.getUTCDay()]+' '+String(d.getUTCDate()).padStart(2,'0')+'/'+String(d.getUTCMonth()+1).padStart(2,'0');};
const fmtL=s=>D(s).toLocaleDateString('es-PE',{weekday:'short',day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
const nf=x=>Math.round(x).toLocaleString('es-PE');
let pITouched=false, charts=[];
['pN','pM','pS','pSim'].forEach(id=>$('#'+id).addEventListener('change',renderDash));
$('#pI').addEventListener('change',()=>{pITouched=!!$('#pI').value;renderDash();});
let simDefaultSet=false;

function simData(N,M,sat){
  const isW=s=>{const w=D(s).getUTCDay();return w!==0&&(sat||w!==6);};
  let days=[],s=today(); while(days.length<12){ if(isW(s)) days.unshift(s); s=addD(s,-1); }
  let seed=7; const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
  const out={};
  days.forEach((d,k)=>{ const ramp=k===0?.55:k===1?.8:1, part=d===today()?.5:1; out[d]={};
    for(let i=1;i<=N;i++){ const skill=[1.08,.94,1.0,.86,1.03,.97,.9,1.1][(i-1)%8];
      if(rnd()<.05&&k>1) continue; // ausencia ocasional
      out[d]['Inventariador '+i]=Math.round(M*skill*ramp*part*(.85+rnd()*.3)); } });
  return out;
}
function realData(){
  const out={};
  avDocs.forEach(doc=>{ const m={}; for(const v of Object.values(doc.items)){ const k=(typeof v==='string'&&v.trim())?v.trim():'Sin asignar'; m[k]=(m[k]||0)+1; } out[doc.id]=m; });
  return out;
}

function renderDash(){
  if(typeof Chart==='undefined'){ $('#kpis').textContent='Cargando gráficos…'; setTimeout(renderDash,500); return; }
  const N=Math.max(1,+$('#pN').value||4), M=Math.max(1,+$('#pM').value||100), sat=$('#pS').checked;
  if(!simDefaultSet && avReady){ simDefaultSet=true; const realDays=avDocs.filter(d=>Object.keys(d.items).length).length; if(realDays<3) $('#pSim').checked=true; }
  const sim=$('#pSim').checked; $('#simBanner').style.display=sim?'':'none';
  const isW=s=>{const w=D(s).getUTCDay();return w!==0&&(sat||w!==6);};
  const data=sim?simData(N,M,sat):realData();
  const dataDays=Object.keys(data).filter(d=>Object.values(data[d]).some(v=>v>0)).sort();
  const T=today(), TOTAL=ROWS.length;
  let inicio = pITouched ? $('#pI').value : (dataDays[0]||T);
  if(!pITouched) $('#pI').value=inicio;
  // days from inicio to today: working days + any day with data
  const days=[]; for(let s=inicio;s<=T;s=addD(s,1)) if(isW(s)||data[s]) days.push(s);
  dataDays.filter(d=>d<inicio).forEach(d=>days.unshift(d)); days.sort();
  const names=[...new Set(days.flatMap(d=>Object.keys(data[d]||{})))].sort((a,b)=>a.localeCompare(b,'es',{numeric:true}));
  const cs=getComputedStyle($('#vDash')); const col=i=>cs.getPropertyValue('--s'+(i%8+1)).trim();
  const ink=getComputedStyle(document.body).getPropertyValue('--ink').trim(), muted=getComputedStyle(document.body).getPropertyValue('--muted').trim();
  const grid=cs.getPropertyValue('--grid').trim(), planC=cs.getPropertyValue('--plan').trim();
  const dayTot=days.map(d=>Object.values(data[d]||{}).reduce((a,b)=>a+b,0));
  const done=dayTot.reduce((a,b)=>a+b,0), rem=Math.max(0,TOTAL-done), planDaily=N*M;
  const durPlan=Math.ceil(TOTAL/planDaily);
  let planEnd=inicio,k=0; for(let s=inicio;;s=addD(s,1)){ if(isW(s)){k++; if(k>=durPlan){planEnd=s;break;}} }
  // rate: last up to 5 complete days with data (exclude today if possible)
  const past=days.map((d,i)=>[d,dayTot[i]]).filter(([d,v])=>v>0&&d<T).slice(-5);
  const rateArr=past.length?past:days.map((d,i)=>[d,dayTot[i]]).filter(([,v])=>v>0);
  const rate=rateArr.length?rateArr.reduce((a,[,v])=>a+v,0)/rateArr.length:0;
  let projEnd=null; if(rate>0){ let need=Math.ceil(rem/rate),s=T; while(need>0){ s=addD(s,1); if(isW(s)) need--; } projEnd=rem===0?T:s; }
  const diffDays=projEnd?(()=>{let a=projEnd<planEnd?projEnd:planEnd,b=projEnd<planEnd?planEnd:projEnd,c=0;for(let s=addD(a,1);s<=b;s=addD(s,1)) if(isW(s)) c++; return projEnd<=planEnd?-c:c;})():null;
  const hoy=(data[T]?Object.values(data[T]).reduce((a,b)=>a+b,0):0);
  // KPIs
  const kp=(l,v,s)=>el('div',{class:'kpi'},el('div',{class:'l'},l),el('div',{class:'v'},v),el('div',{class:'s'},s));
  $('#kpis').replaceChildren(
    kp('Avance total', (done/TOTAL*100).toFixed(1)+'%', `${nf(done)} de ${nf(TOTAL)} · faltan ${nf(rem)}`),
    kp('Verificados hoy', nf(hoy), `Meta del equipo: ${nf(planDaily)} (${(hoy/planDaily*100).toFixed(0)}%)`),
    kp('Rendimiento diario', nf(rate)+' /día', rate?`≈ ${nf(rate/N)} por inventariador (meta ${nf(M)})`:'Sin días registrados aún'),
    kp('Duración planificada', durPlan+' días hábiles', `${N} inventariadores × ${nf(M)} = ${nf(planDaily)}/día · fin ${fmtD(planEnd)}`),
    kp('Término proyectado', projEnd?fmtD(projEnd):'—', projEnd?(diffDays>0?`⚠️ ${diffDays} días hábiles de atraso vs. plan`:diffDays<0?`✔ ${-diffDays} días hábiles antes del plan`:'✔ En línea con el plan'):'Se calcula con el ritmo real')
  );
  charts.forEach(c=>c.destroy()); charts=[];
  Chart.defaults.font.family='system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'; Chart.defaults.color=muted;
  const scales=(stacked)=>({x:{stacked,grid:{display:false},ticks:{color:muted,maxRotation:0,autoSkip:true}},y:{stacked,beginAtZero:true,grid:{color:grid},border:{display:false},ticks:{color:muted,callback:v=>nf(v)}}});
  const legend={position:'top',align:'start',labels:{color:ink,boxWidth:10,boxHeight:10,useBorderRadius:true,borderRadius:3}};
  // Chart 1: stacked by inventariador + meta
  $('#sub1').textContent=`Barras apiladas por inventariador. Línea punteada: meta del equipo (${nf(planDaily)} bienes/día).`;
  charts.push(new Chart($('#c1'),{data:{labels:days.map(fmtD),datasets:[
    ...names.map((n,i)=>({type:'bar',label:n,data:days.map(d=>(data[d]||{})[n]||0),backgroundColor:col(i),borderColor:getComputedStyle(document.body).getPropertyValue('--card').trim(),borderWidth:{top:2},borderRadius:{topLeft:4,topRight:4},borderSkipped:'bottom',maxBarThickness:42,stack:'s'})),
    {type:'line',label:'Meta del equipo',data:days.map(()=>planDaily),borderColor:planC,borderDash:[6,4],borderWidth:2,pointRadius:0,pointHitRadius:8}
  ]},options:{maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend,tooltip:{callbacks:{footer:items=>{const t=items.filter(x=>x.dataset.type==='bar').reduce((a,x)=>a+x.parsed.y,0);return 'Total del día: '+nf(t);}}}},scales:scales(true)}}));
  // Chart 2: cumulative
  const end=[planEnd,projEnd||T,T].sort().pop(); const axis=[]; for(let s=inicio;s<=end&&axis.length<200;s=addD(s,1)) if(isW(s)||data[s]) axis.push(s);
  let acc=0; const realC=axis.map(d=>{ if(d>T) return null; acc+=Object.values(data[d]||{}).reduce((a,b)=>a+b,0); return acc; });
  let wi=0; const planC2=axis.map(d=>{ if(isW(d)) wi++; return Math.min(TOTAL,wi*planDaily); });
  const ti=axis.indexOf(T); const proj=axis.map((d,i)=>{ if(!rate||i<ti) return null; let w=0; for(let j=ti+1;j<=i;j++) if(isW(axis[j])) w++; return Math.min(TOTAL,done+w*rate); });
  $('#sub2').textContent=`Total a inventariar: ${nf(TOTAL)} bienes. La proyección usa el ritmo promedio de los últimos días (${nf(rate)}/día).`;
  charts.push(new Chart($('#c2'),{type:'line',data:{labels:axis.map(fmtD),datasets:[
    {label:'Real acumulado',data:realC,borderColor:col(0),backgroundColor:col(0),borderWidth:2,pointRadius:0,pointHoverRadius:5,spanGaps:false},
    {label:'Proyección (ritmo actual)',data:proj,borderColor:col(0),borderDash:[3,4],borderWidth:2,pointRadius:0,pointHoverRadius:5},
    {label:'Plan',data:planC2,borderColor:planC,borderDash:[6,4],borderWidth:2,pointRadius:0,pointHoverRadius:5}
  ]},options:{maintainAspectRatio:false,interaction:{mode:'index',intersect:false},plugins:{legend,tooltip:{callbacks:{label:c=>c.parsed.y==null?null:`${c.dataset.label}: ${nf(c.parsed.y)} (${(c.parsed.y/TOTAL*100).toFixed(1)}%)`}}},scales:{...scales(false),y:{...scales(false).y,max:TOTAL}}}}));
  // Table per inventariador
  $('#sub3').textContent=`Cumplimiento = promedio diario del inventariador ÷ meta individual (${nf(M)} bienes/día).`;
  const rowsInv=names.map((n,i)=>{ const v=days.map(d=>(data[d]||{})[n]||0), w=v.filter(x=>x>0), comp=days.filter(d=>d<T).map(d=>(data[d]||{})[n]||0).filter(x=>x>0);
    const prom=(comp.length?comp:w).reduce((a,b)=>a+b,0)/Math.max(1,(comp.length?comp:w).length);
    return {n,i,dias:w.length,tot:v.reduce((a,b)=>a+b,0),prom,max:Math.max(0,...v),hoy:(data[T]||{})[n]||0}; });
  const th=(...h)=>el('tr',{},...h.map(x=>el('th',{},x)));
  $('#tInv').replaceChildren(th('Inventariador','Días trab.','Total','Prom./día','Mejor día','Hoy','Cumplimiento',''),
    ...rowsInv.map(r=>{ const pc=r.prom/M*100; return el('tr',{},
      el('td',{},el('span',{class:'sw',style:'background:'+col(r.i)}),r.n), el('td',{},r.dias), el('td',{},nf(r.tot)), el('td',{},nf(r.prom)), el('td',{},nf(r.max)), el('td',{},nf(r.hoy)),
      el('td',{},(pc>=100?'✔ ':pc<85?'⚠️ ':'')+pc.toFixed(0)+'%'),
      el('td',{style:'width:30%'},el('div',{class:'bar'},el('i',{style:`width:${Math.min(100,pc)}%;background:${col(r.i)}`})))); }),
    ...(rowsInv.length?[]:[el('tr',{},el('td',{colspan:8,style:'text-align:center;color:var(--muted)'},'Aún no hay registros.'))]));
  // Daily table
  let ac=0; const drows=days.map((d,i)=>{ ac+=dayTot[i]; const pc=dayTot[i]/planDaily*100;
    return el('tr',{},el('td',{},fmtL(d)),...names.map(n=>el('td',{},nf((data[d]||{})[n]||0))),el('td',{style:'font-weight:700'},nf(dayTot[i])),el('td',{},nf(planDaily)),
      el('td',{},(pc>=100?'✔ ':pc<85?'⚠️ ':'')+pc.toFixed(0)+'%'),el('td',{},nf(ac)),el('td',{},(ac/TOTAL*100).toFixed(1)+'%')); }).reverse();
  $('#tDay').replaceChildren(th('Fecha',...names,'Total','Meta','Cumpl.','Acumulado','% avance'),...drows);
}

// ---- Fecha del registro (por defecto hoy; se puede elegir otra) ----
function fechaReg(){ const i=document.getElementById('fechaReg'); const v=i&&i.value; return (v&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&v<=today())?v:today(); }
(function initFecha(){ const i=document.getElementById('fechaReg'); if(!i) return;
  const upd=()=>{ const t=today(); i.max=t; if(!i.value||i.value>t) i.value=t; const n=document.getElementById('fechaNote'), hoy=i.value===t;
    i.classList.toggle('past',!hoy); document.getElementById('fechaHoy').style.display=hoy?'none':'';
    if(n){ const [y,m,d]=i.value.split('-'); n.textContent=hoy?'':`⚠️ Lo que registres quedará con fecha ${d}/${m}/${y}`; n.style.display=hoy?'none':''; } };
  i.value=today(); i.addEventListener('change',upd); i.addEventListener('input',upd);
  document.getElementById('fechaHoy').onclick=()=>{ i.value=today(); upd(); };
  document.addEventListener('visibilitychange',()=>{ if(!document.hidden&&i.value>today()) upd(); }); upd(); })();

// ================= OCR DE ETIQUETA (marca, modelo, serie) =================
let LAST_SHOT=null, _ocrW=null, _ocrP=null;
function loadScript(src){ return new Promise((res,rej)=>{ const s=document.createElement('script'); s.src=src; s.onload=res; s.onerror=()=>rej(new Error('sin conexión para cargar el lector de texto')); document.head.appendChild(s); }); }
async function ocrWorker(){
  if(_ocrW) return _ocrW; if(_ocrP) return _ocrP;
  _ocrP=(async()=>{ if(!window.Tesseract) await loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js');
    _ocrW=await Tesseract.createWorker('spa',1); return _ocrW; })();
  try{ return await _ocrP; }catch(e){ _ocrP=null; throw e; }
}
async function ocrPrep(blob){
  let bmp; try{ bmp=await createImageBitmap(blob,{imageOrientation:'from-image'}); }catch{ bmp=await createImageBitmap(blob); }
  const k=Math.min(1,1800/Math.max(bmp.width,bmp.height)), c=document.createElement('canvas');
  c.width=Math.round(bmp.width*k); c.height=Math.round(bmp.height*k); c.getContext('2d').drawImage(bmp,0,0,c.width,c.height); return c;
}
async function ocrBlob(blob){ const w=await ocrWorker(); const r=await w.recognize(await ocrPrep(blob)); return r.data.text||''; }
function parseEtiqueta(txt){
  const L=String(txt).split('\n').map(s=>s.replace(/[|«»“”"—–~]+/g,' ').replace(/\s+/g,' ').trim()).filter(s=>s.length>1);
  const U=L.map(s=>s.toUpperCase());
  const STOP='(?=\\s+(?:C[O0D]D\\.?\\s*S[BE8]N|F[_ .]?(?:ING|REG)|ESTADO|\\S?ODELO|\\S?ERIE|S/N)\\b|$)';
  const grab=re=>{ for(let i=0;i<U.length;i++){ const m=U[i].match(re); if(m) return {v:m[1].trim(),i}; } return {v:'',i:-1}; };
  const fixSM=v=>{ const t=v.replace(/[^A-Z0-9\/]/g,''); if(/^S[5IL1\/]{0,2}MF?$/.test(t)) return 'S/M'; if(/^S[5IL1\/]{0,2}S$/.test(t)) return 'S/S'; return v; };
  const tidy=v=>fixSM(v.replace(/^[\s:;.\-]+|[\s:;.,\-|]+$/g,'').replace(/\s+\S$/,'').trim());
  const MA=grab(new RegExp('(?:^|\\s)(?:\\S?ARCA|BRAND|FABRICANTE)\\s*[:;.\\-]\\s*(.+?)'+STOP));
  const MO=grab(new RegExp('(?:^|\\s)(?:\\S?ODELO|MODEL|MOD\\.)\\s*[:;.\\-]?\\s*(.+?)'+STOP));
  const SE=grab(new RegExp('(?:^|\\s)(?:\\S?ERIE|SERIAL(?:\\s*N[O0]\\.?)?|N[°º]?\\s*DE\\s*SERIE)\\s*[:;.\\-]?\\s*(.+?)'+STOP));
  const SE2=grab(new RegExp('(?:^|\\s)(?:S/N|SN)\\s*[:;.\\-]\\s*(.+?)'+STOP));
  const SB=grab(/C[O0D]D\.?\s*S[BE8]N\s*[:;.]?\s*(\d{6,})/);
  const ES=grab(/ESTADO\s*[:;.]?\s*(BUENO|R[EÉ]GULAR|MALO)/);
  let descripcion='';
  const HEAD=/HOSPITAL|PROYECTO|MEJORAMIENTO|CONSULTA|EXTERNA|DIRSAPOL|OFICINA|SECCI[OÓ]N|CR[IÍ]TICOS|SNIP|LUIS N|UE.?0?20|PATRIMONIAL|INVENTARIO/;
  const k=[MA.i,MO.i,SE.i>=0?SE.i:SE2.i].filter(i=>i>=0).sort((a,b)=>a-b)[0];
  if(k>0){ const parts=[]; for(let i=k-1;i>=0&&parts.length<2;i--){ if(HEAD.test(U[i])) break;
      const letters=(U[i].match(/[A-ZÁÉÍÓÚÑ]/g)||[]).length; if(letters<4||letters/U[i].replace(/\s/g,'').length<0.6) { if(parts.length) break; else continue; }
      const toks=L[i].split(' '); while(toks.length>1&&((toks[0].length<=2&&!/^(PC|TV)$/i.test(toks[0]))||(toks[0].length<=3&&/[a-z]/.test(toks[0])))) toks.shift();
      while(toks.length>1&&toks[toks.length-1].length<=1) toks.pop();
      parts.unshift(toks.join(' ').toUpperCase()); if(parts[0].length>=22) break; }
    descripcion=parts.join(' ').replace(/[:;,.]+$/,'').trim(); }
  let codigo=''; const cm=U.join(' ').match(/\b([PHN][0-9ODIQ]{12,16})\b/); if(cm) codigo=cm[1][0]+cm[1].slice(1).replace(/[ODQ]/g,'0').replace(/I/g,'1');
  return {descripcion, marca:tidy(MA.v), modelo:tidy(MO.v), serie:tidy(SE.v||SE2.v), sbn:SB.v, estado:ES.v.replace('É','E'), codigo};
}
async function grabFrame(){
  const v=document.querySelector('#camView video'); if(!v||!v.videoWidth) return null;
  const c=document.createElement('canvas'); c.width=v.videoWidth; c.height=v.videoHeight; c.getContext('2d').drawImage(v,0,0);
  return await new Promise(r=>c.toBlob(r,'image/jpeg',0.92));
}
function serieEnBase(serie){ const s=norm(serie); if(!s||s.length<4||/^S(S|M)$/.test(s)) return null; return ROWS.find(r=>norm(r[6])===s)||null; }
async function ocrAutoFill(code, card){
  const s=LAST_SHOT; if(!s||s.code!==norm(code)) return;
  const info=el('div',{class:'hint',style:'margin-top:8px'},'🔎 Leyendo descripción, marca, modelo y serie de la etiqueta… (la primera vez tarda un poco)'); card.append(info);
  try{ const d=parseEtiqueta(await ocrBlob(s.blob)); if(!document.body.contains(card)) return;
    if(![d.descripcion,d.marca,d.modelo,d.serie].some(Boolean)){ info.textContent='No se pudo leer el texto de la etiqueta. Pulsa "Registrar" y llena los datos a mano.'; return; }
    sobranteForm(code,d);
  }catch(e){ if(document.body.contains(card)) info.textContent='No se pudo leer el texto ('+(e.message||e)+'). Llena los datos a mano.'; }
}
