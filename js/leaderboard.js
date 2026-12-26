// Today's leaderboard, per hole. No account: the first time a player posts a score they pick a name,
// shown as Name#1234, and the API gives this device a secret token (kept in localStorage).
// API: worker/ (Cloudflare Worker + D1). Listens to bb:holed from js/game.js. Hidden when js/config.js has no apiUrl.
(function(){
const $=id=>document.getElementById(id);
const cfg=window.BB_CONFIG||{};
const API=(cfg.apiUrl||'').replace(/\/$/,''),on=!!API;
document.querySelectorAll('[data-lb]').forEach(el=>el.hidden=!on);
if(!on)return;

const NAME_OK=/^[A-Za-z0-9_ ]{3,16}$/,TOKEN='bb_token';
let me=null,pending=null,shown=null,lastNum=null;
// Our own rank per hole from the last post today, so the board can show our row even outside the top 50
const mine={};let mineDay=null;
function myRank(num){const d=window.BBCard?BBCard.dayKey():'';if(mineDay!==d){for(const k in mine)delete mine[k];mineDay=d}return mine[num]||null}

function token(){try{return localStorage.getItem(TOKEN)}catch(e){return null}}
async function call(method,path,data){
  const h={'Content-Type':'application/json'},t=token();if(t)h.Authorization='Bearer '+t;
  const r=await fetch(API+path,{method:method,headers:h,body:data?JSON.stringify(data):undefined});
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'http_'+r.status);return j}
async function loadMe(){if(!token())return null;try{me=await call('GET','/me')}catch(e){me=null}return me}
async function pickName(name){const j=await call('POST','/player',{name:name});
  if(j.token)try{localStorage.setItem(TOKEN,j.token)}catch(e){}
  me={name:j.name,tag:j.tag};return me}
async function submit(s){return call('POST','/score',{hole:s.num,strokes:s.strokes,best_m:s.best_m})}
// Boards are cached for 20 s, so opening hole cards and the result card does not hit the API every time
const cache={};
async function board(num,fresh){const c=cache[num];if(!fresh&&c&&Date.now()-c.t<20000)return c.rows;
  const rows=(await call('GET','/board?hole='+num)).rows;cache[num]={t:Date.now(),rows:rows};return rows}
async function top(num,fresh){return (await board(num,fresh))[0]||null}

function errText(e){const m=(e&&e.message)||'';
  if(/name_not_allowed/.test(m))return 'That name isn\u2019t allowed. Try another one.';
  if(/too_fast/.test(m))return 'Hold on a few seconds, then try again.';
  if(/name_taken/.test(m))return 'That name is busy right now. Try again.';
  if(/too_many/.test(m))return 'Too many new names from this connection. Try again later.';
  if(/bad_name/.test(m))return 'Use 3 to 16 letters, numbers, spaces or _.';
  if(/no_player/.test(m)){me=null;$('lbJoin').hidden=false;return 'Pick a name to post your score.'}
  return 'Couldn\u2019t reach the leaderboard. Check your connection and try again.'}
function who(p){return p.name+'#'+p.tag}
function showResult(r,s){
  $('lbJoin').hidden=true;$('lbErr').hidden=true;const el=$('lbResult');el.hidden=false;
  if(!r){el.textContent='Score saved.';return}
  myRank(s.num);mine[s.num]=r;
  const better=r.strokes<s.strokes||(r.strokes===s.strokes&&r.best_m<s.best_m);
  el.textContent=(better?'Your best today still counts: '+r.strokes+(r.strokes===1?' stroke':' strokes')+'. ':'')+
    who(me)+', you\u2019re #'+r.rank+' of '+r.players+' today on hole '+s.num+'.';
}
// Errors sit under the name field and are tied to it, so screen readers read them with the field.
function showErr(msg,onField){const el=$('lbErr'),f=$('lbName');el.textContent=msg;el.hidden=!msg;
  if(msg&&onField){f.setAttribute('aria-invalid','true');f.setAttribute('aria-describedby','lbErr lbHelp');f.focus()}
  else{f.removeAttribute('aria-invalid');f.setAttribute('aria-describedby','lbHelp')}
  if(msg&&!onField)el.setAttribute('role','alert');else el.removeAttribute('role')}
async function post(){
  const s=pending,my=seq;if(!s)return;showErr('');$('lbResult').hidden=true;
  try{const r=await submit(s);pending=null;showResult(r,s)}
  catch(e){showErr(errText(e),false)}
  showTop(s.num,my);
}
// Under the result: who has today's best score on this hole (after our own score is in)
let seq=0;
async function showTop(num,mine){const el=$('lbTop');
  try{const t=await top(num,true);if(mine!==seq||!t)return;
    el.textContent=t.is_me?'You have today’s best score on hole '+num+'.':'Today’s best on hole '+num+': '+t.strokes+(t.strokes===1?' stroke':' strokes')+', by '+who(t)+'.';el.hidden=false}
  catch(e){}}

// End of a hole: post straight away if the player already has a name, otherwise offer the name form.
addEventListener('bb:holed',e=>{
  const d=e.detail||{};pending={num:d.num,strokes:d.strokes,best_m:d.best_m};lastNum=d.num;seq++;
  $('lbBox').hidden=false;$('lbResult').hidden=true;$('lbTop').hidden=true;showErr('');
  if(me){$('lbJoin').hidden=true;post()}else{$('lbJoin').hidden=false;showTop(d.num,seq)}
});
$('lbJoin').addEventListener('submit',async e=>{
  e.preventDefault();const name=$('lbName').value.trim().replace(/\s+/g,' ');
  if(!NAME_OK.test(name)){showErr(name.length<3?'Use at least 3 characters.':'Use only letters, numbers, spaces or _.',true);return}
  const btn=$('lbJoin').querySelector('button');btn.disabled=true;btn.textContent='Posting…';
  try{await pickName(name);await post()}catch(err){showErr(errText(err),/name/.test(err.message))}
  btn.disabled=false;btn.textContent='Post';
});

// The board itself
const holes=window.BB_DATA.holes.map(h=>h.num);
// Hole picker: plain toggle buttons (one pressed), not a tab widget
function tabs(){const t=$('lbTabs');
  if(!t.children.length)holes.forEach(n=>{const b=document.createElement('button');b.type='button';b.textContent=n;
    b.setAttribute('aria-label','Hole '+n);b.onclick=()=>show(n);t.appendChild(b)});
  [...t.children].forEach((b,i)=>b.setAttribute('aria-pressed',holes[i]===shown))}
const fmt=new Intl.NumberFormat(undefined,{minimumFractionDigits:1,maximumFractionDigits:1});
function cell(cls,text){const td=document.createElement('td');td.className=cls;td.textContent=text;return td}
async function show(num){
  shown=num;tabs();$('lbTitle').textContent='Hole '+num;$('lbCaption').textContent='Today\u2019s leaderboard for hole '+num;
  const list=$('lbList');list.textContent='';
  const msg=t=>{const tr=document.createElement('tr'),td=cell('lbempty',t);td.colSpan=4;tr.appendChild(td);list.appendChild(tr)};
  msg('Loading…');
  let rows;try{rows=await board(num,true)}catch(e){list.textContent='';msg(errText(e));return}
  if(shown!==num)return;list.textContent='';
  const target=(window.BB_DATA.target||{})[num],items=rows.slice();
  // Our row from today's post when we are outside the top 50 the API sends
  const r0=myRank(num);if(me&&r0&&rows.length&&!rows.some(r=>r.is_me))items.push({gap:true},{rank:r0.rank,name:me.name,tag:me.tag,strokes:r0.strokes,best_m:r0.best_m,is_me:true});
  // Steffen's target sits above everyone who has not beaten it (fewer strokes beats it, equal does not)
  if(target){const i=items.findIndex(r=>r.gap||r.strokes>=target);items.splice(i<0?items.length:i,0,{target:target})}
  items.forEach(r=>{const tr=document.createElement('tr');
    if(r.gap){const td=cell('lbgap','…');td.colSpan=4;tr.appendChild(td);list.appendChild(tr);return}
    if(r.target){tr.className='target';const rk=cell('rk','');rk.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 21V3M6 4h11l-2.5 3.5L17 11H6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      const nm=cell('nm','Steffen’s target'),sm=document.createElement('small');sm.textContent='Beat it to top the pro';nm.appendChild(sm);
      tr.append(rk,nm,cell('sc',r.target),cell('bm','–'));list.appendChild(tr);return}
    if(r.is_me)tr.className='me';
    const nm=cell('nm',r.name),tg=document.createElement('small');tg.textContent='#'+r.tag;nm.appendChild(tg);
    if(r.is_me){const y=document.createElement('span');y.className='you';y.textContent='You';nm.appendChild(y)}
    const rk=cell('rk'+(r.rank<=3?' medal m'+r.rank:''),'');const n=document.createElement('span');n.textContent=r.rank;rk.appendChild(n);
    tr.append(rk,nm,cell('sc',r.strokes),cell('bm',r.strokes===1?'Ace':fmt.format(r.best_m)+'\u00a0m'));list.appendChild(tr)});
  if(!rows.length)msg('No scores yet today on hole '+num+'. Finish the hole to post the first one.');
}
function open(num){$('lbOverlay').hidden=false;show(num||(window.BB&&BB.hole?BB.hole.num:holes[0]))}
$('lbOpenBtn').onclick=()=>open(lastNum||BB.hole.num);
$('lbMenuBtn').onclick=()=>open();
$('lbClose').onclick=()=>{$('lbOverlay').hidden=true};
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('lbOverlay').hidden)$('lbOverlay').hidden=true});

// Settings card: show and change the name on the board. With this device's token, POST /player renames the player.
function nameUi(){const has=!!me;$('nameCur').textContent=has?who(me):'You’ll pick one when you post your first score.';$('nameCur').classList.toggle('none',!has);
  $('nameEditBtn').hidden=!has;$('nameForm').hidden=true;nameErr('')}
function nameErr(msg){const el=$('nameErr'),f=$('nameNew');el.textContent=msg;el.hidden=!msg;
  if(msg){f.setAttribute('aria-invalid','true');f.setAttribute('aria-describedby','nameErr nameHelp')}else{f.removeAttribute('aria-invalid');f.setAttribute('aria-describedby','nameHelp')}}
$('setBtn').addEventListener('click',nameUi);
$('nameEditBtn').onclick=()=>{$('nameForm').hidden=false;$('nameEditBtn').hidden=true;$('nameNew').value=me?me.name:'';$('nameNew').focus()};
$('nameForm').addEventListener('submit',async e=>{
  e.preventDefault();const name=$('nameNew').value.trim().replace(/\s+/g,' ');
  if(!NAME_OK.test(name)){nameErr(name.length<3?'Use at least 3 characters.':'Use only letters, numbers, spaces or _.');$('nameNew').focus();return}
  const btn=$('nameForm').querySelector('button');btn.disabled=true;btn.textContent='Saving…';
  try{await pickName(name);for(const k in cache)delete cache[k];nameUi();$('nameCur').textContent=who(me)+', saved';$('nameEditBtn').focus()}
  catch(err){nameErr(errText(err));$('nameNew').focus()}
  btn.disabled=false;btn.textContent='Save';
});
window.BBBoard={top:top};   // js/game.js: today's best on the hole card
loadMe().catch(()=>{});
})();
