(function(){
const S={TREES:0,FAIR:1,ROUGH:2,SAND:3,GREEN:4,PATH:5,WATER:6,ROCKS:7};
const LIE_NAME=["Trees","Fairway","Rough","Bunker","Green","Cart path","Water","Rocks"];
const ROLL=[900,380,700,1900,190,230,900,900];
const REST=[0,.10,.05,.01,.06,.16,0,0];
const GRIP=[0,.42,.26,.06,.40,.58,0,0];
const LIE_POWER=[1,1,.82,.55,1,.95,1,1];
const G0=600, ANGLE=0.55, SPEED0=610, CARRY0=SPEED0*SPEED0*Math.sin(2*ANGLE)/G0, PUTT0=230, BALL_R=8, HOLE_R=8;
const WIND_FX=1.5, CUP_SPEED=55; // wind push multiplier; a putt drops only below this speed (x sqrt k), about 2.5 m of roll past the cup
function decode(s){const m=new Uint8Array(s.length);for(let i=0;i<s.length;i++)m[i]=s.charCodeAt(i)-48;return m}
const HOLES=window.BB_DATA.holes.map(h=>Object.assign(h,{mask:decode(window.BB_MASKS[h.num])}));
// Hole artwork loads on demand (one hole at a time), with the next hole fetched once this one is in.
function loadImg(h){if(!h.img){h.img=new Image();h.img.decoding='async';h.img.onload=()=>{wake();
  const nx=HOLES[(HOLES.indexOf(h)+1)%HOLES.length];if(!nx.img)setTimeout(()=>loadImg(nx),1500)};h.img.src=h.src}return h.img}
// The canvas only redraws while something changes: the ball, the camera, an aim, a pan, or the 4 s "your turn" pulse.
// Input and state changes call wake(); when nothing is moving the loop stops, which saves battery on phones.
let running=false,wakeUntil=0,pulseUntil=0,camMoved=true,lastState='',prev=0;
function wake(ms){wakeUntil=Math.max(wakeUntil,performance.now()+(ms||250));if(!running){running=true;prev=performance.now();requestAnimationFrame(loop)}}
let hole=HOLES[0];
function lieAt(x,y){const mx=Math.floor(x/4),my=Math.floor(y/4);if(mx<0||my<0||mx>=hole.mw||my>=hole.mh)return S.WATER;return hole.mask[my*hole.mw+mx]}
function emit(name,detail){window.dispatchEvent(new CustomEvent('bb:'+name,{detail:detail}))}
// Game feel: short effects that confirm what just happened (strike, landing, penalty, holed). They never block input.
// Visual ones are skipped with reduced motion; haptics only fire on phones that support navigator.vibrate (Android).
function buzz(p){if(navigator.vibrate&&!(window.BBPrefs&&!BBPrefs.get('vibrate')))try{navigator.vibrate(p)}catch(e){}}
function calm(){return reduceMotion||!!(window.BBPrefs&&!BBPrefs.get('effects'))}
function burst(type,x,y,dur){if(calm())return;fx.push({type:type,x:x,y:y,t:0,dur:dur||.45,a0:Math.random()*6.28});wake()}
function shake(a){if(!calm()){trauma=Math.min(1,trauma+a);wake()}}   // shake = trauma², so small events barely move the view
function punchHud(){const p=document.querySelector('.hud .pill');if(calm()||!p||!p.animate)return;
  p.animate([{transform:'scale(1.08)'},{transform:'scale(1)'}],{duration:220,easing:'cubic-bezier(.2,.9,.3,1.4)'})}
const SNOW=false; // falling snow, switched off for now
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const cv=document.getElementById('c'),ctx=cv.getContext('2d');
const $=id=>document.getElementById(id);
let baseScale=1,fitScale=1,scale=0,mapMode=false,W=0,H=0,dpr=1,cam={x:0,y:0};
let fx=[],trauma=0,shakeT=0;   // game-feel effects (see burst/shake below)
let wind={ax:0,ay:0,kmh:0},ball,strokes=0,state='intro',last,drag=null,look=null,pan=null,flakes=[],sinkT=0,trail=[],aimMark=null,closest=Infinity;

// Wind is the same for every player: seeded by the hole and today's date in Curacao (UTC-4).
// Inland holes get 10-20 km/h, holes on the sea up to ~38 km/h. Later the backend can hand out this seed.
const CARDS=window.BBCard,dayKey=CARDS.dayKey;   // js/scorecard.js: today's best per hole, score names
function seeded(str){let h=2166136261;for(let i=0;i<str.length;i++)h=Math.imul(h^str.charCodeAt(i),16777619);
  return function(){h=Math.imul(h^(h>>>15),h|1);h^=h+Math.imul(h^(h>>>7),h|61);return((h^(h>>>14))>>>0)/4294967296}}
function dailyWind(num){const r=seeded('bb-wind/'+dayKey()+'/'+num),ex=window.BB_DATA.exposure[num]||0;
  const wa=r()*Math.PI*2,kmh=Math.round(10+r()*10+ex*(8+r()*10)),a=kmh*3.6*WIND_FX;return{ax:Math.cos(wa)*a,ay:Math.sin(wa)*a,kmh:kmh,wa:wa}}
// How today's wind plays on a hole, seen from the tee looking at the pin. Used by Steffen's tips and the start toast.
function windRead(num){const h=HOLES.find(x=>x.num===num),w=dailyWind(num);if(!h)return null;
  const dx=h.pin.x-h.tee.x,dy=h.pin.y-h.tee.y,l=Math.hypot(dx,dy),cw=Math.cos(w.wa),sw=Math.sin(w.wa);
  const along=(cw*dx+sw*dy)/l,side=(cw*-dy+sw*dx)/l;
  const push=Math.abs(side)>0.4?(side>0?'right':'left'):null,head=along<-0.4,tail=along>0.4;
  return{kmh:w.kmh,push:push,head:head,tail:tail,along:along,side:side,coast:(window.BB_DATA.exposure[num]||0)>=0.7}}
// "Into you, pushes left": how the wind meets a shot. along: +1 straight behind, -1 straight at you. side: +1 from the left (pushes right).
function windWords(along,side){const p=[];if(along<-0.4)p.push('into you');if(along>0.4)p.push('behind you');if(Math.abs(side)>0.4)p.push('pushes '+(side>0?'right':'left'));
  const t=p.join(', ');return t.charAt(0).toUpperCase()+t.slice(1)}
// The same for the shot in front of the player now: from the ball to the pin. Putts roll, so the wind leaves them alone.
function windNow(){if(!wind.kmh)return '';if(isPutt())return 'No effect on putts';
  const dx=hole.pin.x-ball.x,dy=hole.pin.y-ball.y,l=Math.hypot(dx,dy)||1,cw=Math.cos(wind.wa),sw=Math.sin(wind.wa);
  return windWords((cw*dx+sw*dy)/l,(cw*-dy+sw*dx)/l)}
function windShort(r){const parts=[];if(r.head)parts.push('into your face');if(r.tail)parts.push('behind you');if(r.push)parts.push('pushing the ball '+r.push);
  return 'Wind '+r.kmh+' km/h, '+(parts.join(' and ')||'swirling')+'.'}
function windTip(num){const r=windRead(num);if(!r)return null;
  const feel=r.kmh<15?'Just a light breeze today':r.kmh<25?'A steady breeze today':'The wind is really blowing today';
  const where=r.coast?" We’re right on the sea here, so it blows harder than inland.":'';
  const tips=[];if(r.push)tips.push('aim a little '+(r.push==='right'?'left':'right')+' of your target');
  if(r.head)tips.push('hit it harder, or keep it low under the wind');if(r.tail)tips.push('ease off, because the ball will fly further');
  if(!tips.length)tips.push('it will move your ball less than you think, so trust your line');
  if(r.kmh>=25&&r.push&&!r.head)tips.push('a low shot keeps it out of the worst of it');
  const t=tips.join(', and ');
  return feel+', '+r.kmh+' km/h, '+(windShort(r).replace(/^Wind \d+ km\/h, /,'').replace(/\.$/,''))+'.'+where+' The dotted arc ignores the wind, so '+t+'.'}
function startHole(i){
  hole=HOLES[i];loadImg(hole);wake();document.body.style.background=hole.bg;
  ball={x:hole.tee.x,y:hole.tee.y,vx:0,vy:0,vz:0,z:0,air:false,landed:false,scale:1};
  strokes=0;closest=Infinity;kb=null;fx=[];trauma=0;state='ready';last={x:ball.x,y:ball.y};setTimeout(()=>emit('start',{num:hole.num}),0);drag=null;look=null;pan=null;mapMode=false;syncMapBtn();
  wind=dailyWind(hole.num);trail=[];aimMark=null;
  $('windSpeed').textContent=wind.kmh;$('windArrow').style.transform='rotate('+(wind.wa*180/Math.PI+90)+'deg)';
  scale=0;resize();cam.x=ball.x;cam.y=ball.y;updateHud();$('hint').style.opacity=1;
  const num=hole.num;setTimeout(()=>{if(hole.num===num&&!document.body.classList.contains('tutorial-on'))toast(windShort(windRead(num)),4500)},700);
}
function updateHud(){
  const lf=document.querySelector('.loft');if(lf)lf.style.visibility=isPutt()?'hidden':'';
  const holed=state==='sinking'||state==='done';
  $('strokes').textContent='Hole '+hole.num+(holed?', holed in '+strokes:', shot '+(strokes+1));
  const d=Math.round(Math.hypot(hole.pin.x-ball.x,hole.pin.y-ball.y)*hole.m);
  $('info').textContent=holed?scoreName()+' on this par '+hole.par:'Par '+hole.par+'. '+LIE_NAME[lieAt(ball.x,ball.y)]+', '+d+' m to the pin';
  $('windRel').textContent=windNow();updateToday();
}
function updateToday(){const t=CARDS.totals(),el=$('today');el.hidden=!t.played;
  if(t.played)el.textContent='Today: '+CARDS.parWords(t.toPar)+' after '+t.played+(t.played===1?' hole':' holes')}
function toast(msg,ms){const t=$('toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast._t);toast._t=setTimeout(()=>t.classList.remove('show'),ms||2200)}

// TS: the reader's browser text size relative to 16px, so text drawn on the canvas grows with it (never shrinks).
let TS=1;
function resize(){
  TS=Math.min(Math.max(parseFloat(getComputedStyle(document.documentElement).fontSize)/16||1,1),2);
  dpr=Math.min(window.devicePixelRatio||1,2);W=cv.clientWidth;H=cv.clientHeight;cv.width=W*dpr;cv.height=H*dpr;
  baseScale=Math.max(Math.min(W/hole.w,H/hole.h),H/hole.h*0.85);fitScale=Math.min(W/hole.w,(H-150)/hole.h)*0.97;if(!scale)scale=baseScale;
  flakes=[];const n=(reduceMotion||!SNOW)?0:Math.round(W*H/9000);
  for(let i=0;i<n;i++)flakes.push({x:Math.random()*W,y:Math.random()*H,r:0.8+Math.random()*1.8,s:12+Math.random()*28,d:Math.random()*6});
}
addEventListener('resize',()=>{resize();wake()});

function isPutt(){return lieAt(ball.x,ball.y)===S.GREEN}
function eff(p){return Math.pow(p,1.35)}
const LOFTS=[{n:'Low',a:0.36,c:1.0,g:1.0},{n:'Mid',a:0.55,c:1.0,g:0.72},{n:'High',a:0.9,c:0.85,g:0.4}];let loft=1;
function launch(d){const L=LOFTS[loft];const v=Math.sqrt(eff(d.p)*LIE_POWER[lieAt(ball.x,ball.y)]*L.c*Math.sin(2*ANGLE)/Math.sin(2*L.a))*SPEED0*Math.sqrt(hole.k);return{hv:v*Math.cos(L.a),vz:v*Math.sin(L.a),T:2*v*Math.sin(L.a)/G0,g:L.g}}
// Where the shot lands in calm air. The aim guide shows only this, so reading the wind is up to the player.
function landing(d){const s=isPutt()?predict(d.p):launch(d).hv*launch(d).T;return{x:ball.x+d.ux*s,y:ball.y+d.uy*s}}
function predict(p){p=eff(p);return isPutt()?Math.pow(p*PUTT0,2)*hole.k/(2*ROLL[S.GREEN]):p*CARRY0*hole.k*LIE_POWER[lieAt(ball.x,ball.y)]*LOFTS[loft].c}
// Pulling starts outside a small circle around the touch point. Sliding back into it cancels the shot.
const CANCEL_R=36;
function dragInfo(){
  if(!drag)return null;
  const dx=drag.sx-drag.cx,dy=drag.sy-drag.cy,len=Math.hypot(dx,dy);
  if(len<CANCEL_R)return{p:0,ux:0,uy:0,cancel:!!drag.armed&&!drag.demo};
  drag.armed=true;
  return{p:Math.min((len-CANCEL_R)/(Math.min(W,H)*0.42),1),ux:dx/len,uy:dy/len};
}
function cancelAim(){if(!drag||drag.demo)return;const armed=drag.armed;drag=null;kb=null;$('hint').style.opacity=1;if(armed)toast('Shot cancelled.')}
// Keyboard play: Left/Right aim (Shift for fine steps), Up/Down set power, Space or Enter shoots, Escape cancels.
// Builds the same drag the touch controls do, so the aim guide, zoom and physics are identical.
let kb=null;
function kbReady(){
  if(state!=='ready'||mapEl.classList.contains('open'))return false;
  if(['introOverlay','endOverlay','lbOverlay','setOverlay'].some(id=>!$(id).hidden))return false;
  const a=document.activeElement;return !a||a===document.body||a===cv;
}
function kbAim(){const len=CANCEL_R+kb.p*Math.min(W,H)*0.42;drag={sx:0,sy:0,cx:-Math.cos(kb.ang)*len,cy:-Math.sin(kb.ang)*len,kb:true,armed:true};$('hint').style.opacity=0}
addEventListener('keydown',e=>{
  if(!kbReady())return;wake();const k=e.key,fine=e.shiftKey;
  if(k==='ArrowLeft'||k==='ArrowRight'||k==='ArrowUp'||k==='ArrowDown'){
    e.preventDefault();
    if(!kb)kb={ang:Math.atan2(hole.pin.y-ball.y,hole.pin.x-ball.x),p:isPutt()?0.3:0.6};
    if(k==='ArrowLeft')kb.ang-=(fine?0.5:2)*Math.PI/180;
    if(k==='ArrowRight')kb.ang+=(fine?0.5:2)*Math.PI/180;
    if(k==='ArrowUp')kb.p=Math.min(1,kb.p+(fine?0.005:0.02));
    if(k==='ArrowDown')kb.p=Math.max(0,kb.p-(fine?0.005:0.02));
    kbAim();
  }else if((k===' '||k==='Enter')&&drag&&drag.kb){
    e.preventDefault();const d=dragInfo();drag=null;kb=null;
    if(d&&d.p>=0.05){look=null;mapMode=false;syncMapBtn();shoot(d)}else $('hint').style.opacity=1;
  }
});
function syncMapBtn(){wake();const away=mapMode||look;$('mapBtn').setAttribute('aria-pressed',!!away);$('mapLabel').textContent=away?'Back to the ball':'See the hole'}

const pts=new Map();let lockAim=false;
function mid(){let x=0,y=0;pts.forEach(p=>{x+=p.x;y+=p.y});return{x:x/pts.size,y:y/pts.size}}
function startPan(){drag=null;if(!look)look={x:cam.x,y:cam.y};pan=mid();syncMapBtn();emit('look')}
cv.addEventListener('pointerdown',e=>{
  if(state==='intro'||state==='done')return;
  if(e.button>0){cancelAim();return}
  cv.setPointerCapture(e.pointerId);pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pts.size>=2){lockAim=true;startPan();return}
  if(state==='ready'&&!lockAim){drag={sx:e.clientX,sy:e.clientY,cx:e.clientX,cy:e.clientY};$('hint').style.opacity=0}
});
cv.addEventListener('pointermove',e=>{
  if(!pts.has(e.pointerId))return;pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pan&&pts.size>=2){const m=mid();look.x-=(m.x-pan.x)/scale;look.y-=(m.y-pan.y)/scale;pan=m}
  else if(drag){drag.cx=e.clientX;drag.cy=e.clientY}
});
function up(e){
  pts.delete(e.pointerId);
  if(pan){if(pts.size<2)pan=null;if(pts.size===0)lockAim=false;return}
  if(pts.size===0)lockAim=false;
  if(!drag)return;const armed=drag.armed,d=dragInfo();drag=null;
  if(e.type==='pointercancel'||!d||d.p<0.05){$('hint').style.opacity=1;if(armed&&e.type!=='pointercancel')toast('Shot cancelled.');return}
  look=null;mapMode=false;syncMapBtn();shoot(d);
}
cv.addEventListener('contextmenu',e=>{e.preventDefault();cancelAim()});
addEventListener('keydown',e=>{if(e.key==='Escape')cancelAim()});
cv.addEventListener('pointerup',up);cv.addEventListener('pointercancel',up);
cv.addEventListener('wheel',e=>{e.preventDefault();wake();if(state==='intro'||state==='done')return;if(!look)look={x:cam.x,y:cam.y};look.x+=e.deltaX/scale;look.y+=e.deltaY/scale;syncMapBtn();emit('look')},{passive:false});

// closest: nearest the ball came to rest before a shot (tee excluded), the leaderboard tiebreak
function shoot(d){
  if(strokes>0)closest=Math.min(closest,Math.hypot(hole.pin.x-ball.x,hole.pin.y-ball.y)*hole.m);
  strokes++;last={x:ball.x,y:ball.y};const k=hole.k,putt=isPutt();trail=[];aimMark=putt?null:landing(d);
  burst('ring',ball.x,ball.y,.32);buzz(putt?6:12);punchHud();
  if(putt){
    const v=eff(d.p)*PUTT0*Math.sqrt(k);ball.vx=d.ux*v;ball.vy=d.uy*v;ball.vz=0;ball.air=false;
  }else{
    const L=launch(d);ball.vx=d.ux*L.hv;ball.vy=d.uy*L.hv;ball.vz=L.vz;ball.grip=L.g;ball.air=true;ball.landed=false;
  }
  state='moving';updateHud();emit('shot');
}
function penalty(lie){
  strokes++;burst(lie===S.WATER?'splash':lie===S.TREES?'leaves':'rocks',ball.x,ball.y,.6);shake(.3);buzz([30,40,30]);punchHud();
  const toDrop=hole.drop&&(lie===S.WATER||lie===S.ROCKS);
  const msg=lie===S.WATER?'Splash. One-stroke penalty':lie===S.ROCKS?'Off the rocks and gone. One-stroke penalty':'Into the trees. One-stroke penalty';
  toast(msg+(toDrop?', playing from the drop zone.':'.'));
  const p=toDrop?hole.drop:last;ball.x=p.x;ball.y=p.y;ball.vx=ball.vy=ball.vz=0;ball.z=0;ball.air=false;state='ready';aimMark=null;updateHud();emit('stopped',{penalty:true});
}
function hazard(l){return l===S.TREES||l===S.WATER||l===S.ROCKS}
function step(dt){
  const k=hole.k,G=G0,rk=Math.sqrt(k);
  if(state==='moving'){
    const dh=Math.hypot(hole.pin.x-ball.x,hole.pin.y-ball.y);
    if(ball.air){
      if(!trail.length||Math.hypot(ball.x-trail[trail.length-1].x,ball.y-trail[trail.length-1].y)>14)trail.push({x:ball.x,y:ball.y,z:ball.z});
      ball.vz-=G*dt;ball.vx+=wind.ax*dt;ball.vy+=wind.ay*dt;ball.x+=ball.vx*dt;ball.y+=ball.vy*dt;ball.z+=ball.vz*dt;ball.rx=(ball.rx||0)+ball.vx*dt*0.5;ball.ry=(ball.ry||0)+ball.vy*dt*0.5;
      if(ball.z<=0){
        ball.z=0;const lie=lieAt(ball.x,ball.y),iv=-ball.vz;
        if(hazard(lie)){penalty(lie);return}
        const sp=Math.hypot(ball.vx,ball.vy);
        if(dh<HOLE_R&&sp<320*rk){sink();return}
        if(iv>60*rk){ball.sq=Math.min(iv/(450*rk),1);ball.sqT=0}   // squash harder on a steep landing
        if(!ball.landed){burst(lie===S.SAND?'sand':'turf',ball.x,ball.y,.5);buzz(6)}
        if(!ball.landed&&lie===S.SAND)toast('Right into the bunker.');
        if(!ball.landed){ball.vx*=ball.grip;ball.vy*=ball.grip}
        ball.landed=true;
        if(ball.vz<-90*rk){ball.vz=-ball.vz*REST[lie];ball.vx*=GRIP[lie];ball.vy*=GRIP[lie]}
        else{ball.vz=0;ball.air=false}
      }
      return;
    }
    const lie=lieAt(ball.x,ball.y);
    if(hazard(lie)){penalty(lie);return}
    const sp=Math.hypot(ball.vx,ball.vy);
    if(dh<HOLE_R){
      if(sp<CUP_SPEED*Math.sqrt(k)){sink();return}
      const nx=(ball.x-hole.pin.x)/dh||0,ny=(ball.y-hole.pin.y)/dh||0;ball.vx+=nx*400*dt;ball.vy+=ny*400*dt;
      const ns=Math.hypot(ball.vx,ball.vy)||1;ball.vx*=sp/ns;ball.vy*=sp/ns;
    }
    const f=ROLL[lie]*dt;
    if(sp<=f||sp<2){ball.vx=ball.vy=0;state='ready';aimMark=null;updateHud();emit('stopped',{lie:lie});
      if(lie===S.GREEN)toast(Math.round(dh*hole.m*10)/10+' m from the pin');
      return}
    ball.vx-=ball.vx/sp*f;ball.vy-=ball.vy/sp*f;ball.x+=ball.vx*dt;ball.y+=ball.vy*dt;ball.rx=(ball.rx||0)+ball.vx*dt;ball.ry=(ball.ry||0)+ball.vy*dt;
  }else if(state==='sinking'){
    sinkT+=dt;ball.x+=(hole.pin.x-ball.x)*Math.min(dt*10,1);ball.y+=(hole.pin.y-ball.y)*Math.min(dt*10,1);ball.scale=Math.max(0,1-sinkT*2.5);
    if(sinkT>(reduceMotion?0.6:1.1)){state='done';showEnd()}   // with motion, hold a beat so the cup burst is seen before the card
  }
}
function sink(){const ace=strokes===1;burst('cup',hole.pin.x,hole.pin.y,.8);shake(ace?.6:.3);buzz(ace?[20,50,20,50,60]:[15,60,25]);
  state='sinking';sinkT=0;ball.vx=ball.vy=ball.vz=0;ball.z=0;ball.air=false;updateHud()}

const LINES={
  great:["That one went in like it had a dinner reservation. Back home it\u2019s probably grey and cold, just saying.","Even the palms stopped swaying to watch. Somewhere in Rotterdam, someone is scraping ice off a windscreen."],
  par:["Solid, steady, sunny. That’s more than you can say for the weather back home.","Par in 28 degrees. Your colleagues in the office would like a word."],
  over:["The palms were cheering for you anyway. Tomorrow’s hole is waiting, and so is the beach.","A few extra swings, a few extra minutes in the sun. We’d call that a win."]
};
function scoreName(){return CARDS.scoreName(strokes,hole.par)}
function showEnd(){$('toast').classList.remove('show');clearTimeout(toast._t);   // a "3 m from the pin" toast must not sit on the result card
  emit('holed',{num:hole.num,strokes:strokes,best_m:strokes===1||!isFinite(closest)?0:Math.round(closest*10)/10});   // js/scorecard.js records it first
  const diff=strokes-hole.par,res=CARDS.last;$('endKicker').textContent='Hole '+hole.num+', par '+hole.par;$('endScore').textContent=strokes;$('endName').textContent=scoreName();
  const ctx=[];
  if(res&&res.num===hole.num){
    if(res.prev&&strokes<res.prev)ctx.push('New best today on this hole, down from '+res.prev+'.');
    else if(res.prev===strokes)ctx.push('Same as your best today on this hole.');
    else if(res.prev)ctx.push('Your best today on this hole is still '+res.prev+'.');
    if(res.roundDone){const t=CARDS.totals();ctx.push('You’ve played all '+t.holes+' holes today: '+t.strokes+' strokes, '+CARDS.parWords(t.toPar)+'.')}
  }
  $('endCtx').textContent=ctx.join(' ');$('endCtx').hidden=!ctx.length;
  const pool=diff<0?LINES.great:diff===0?LINES.par:LINES.over;$('endLine').textContent=pool[Math.floor(Math.random()*pool.length)];
  CARDS.render($('endCard'),{current:hole.num});
  // Next: the next hole not played yet today, otherwise simply the next one
  const i0=HOLES.indexOf(hole);let other=(i0+1)%HOLES.length;
  for(let k=1;k<HOLES.length;k++){const j=(i0+k)%HOLES.length;if(!CARDS.best(HOLES[j].num)){other=j;break}}
  $('nextBtn').textContent='Play hole '+HOLES[other].num;$('nextBtn').dataset.hole=other;
  const win=diff<0;$('endOverlay').querySelector('.card').classList.toggle('win',win);
  $('shareBtn').textContent='Share';$('endOverlay').hidden=false;$('nextBtn').focus();if(win)confetti();
  // Build the share picture once the card has settled, so Share can open the share sheet right away
  const job={};shareJob=job;shareFile=null;
  setTimeout(()=>{if(shareJob!==job||!window.BBShare)return;BBShare.make({num:hole.num,par:hole.par,strokes:strokes,name:scoreName(),img:hole.img,url:shareUrl()})
    .then(f=>{if(shareJob===job)shareFile=f}).catch(()=>{})},700);
}
let shareFile=null,shareJob=null;
function shareUrl(){return /^https?:/.test(location.protocol)?location.origin+location.pathname:''}
// Birdie or better: a short confetti burst over the result card. Skipped with reduced motion or effects switched off.
function confetti(){
  if(calm())return;const host=$('endOverlay'),cols=['#E8892B','#F4ECDD','#2563C9','#FFFFFF','#FFD27A'],card=host.querySelector('.card').getBoundingClientRect();
  for(let i=0;i<46;i++){const c=document.createElement('i');c.className='confetto';c.style.background=cols[i%cols.length];
    c.style.left=(card.left+card.width/2+(Math.random()-.5)*80)+'px';c.style.top=(card.top+60)+'px';host.appendChild(c);
    const a=-Math.PI/2+(Math.random()-.5)*2.4,v=160+Math.random()*240,dx=Math.cos(a)*v,dy=Math.sin(a)*v,r=(Math.random()-.5)*720;
    const an=c.animate([{transform:'translate(0,0) rotate(0deg)',opacity:1},{transform:'translate('+dx+'px,'+dy+'px) rotate('+r+'deg)',opacity:1,offset:.4},
      {transform:'translate('+dx*1.4+'px,'+(dy+560)+'px) rotate('+r*2+'deg)',opacity:0}],{duration:1500+Math.random()*800,easing:'cubic-bezier(.2,.7,.4,1)'});
    an.onfinish=()=>c.remove()}
}
$('nextBtn').onclick=()=>{$('endOverlay').hidden=true;startHole(+$('nextBtn').dataset.hole)};
$('againBtn').onclick=()=>{$('endOverlay').hidden=true;startHole(HOLES.indexOf(hole))};
$('mapBtn').onclick=()=>{if(mapMode||look){mapMode=false;look=null}else{mapMode=true}syncMapBtn()};
$('shareBtn').onclick=async()=>{
  const url=shareUrl(),text='I played hole '+hole.num+' at Blue Bay in '+strokes+' ('+scoreName()+'). Can you beat it?'+(url?' '+url:'');
  try{if(await BBShare.share(text,shareFile)==='copied')$('shareBtn').textContent='Copied'}catch(e){}   // closing the share sheet throws AbortError
};

const MAPW=1374,MAPH=1145;
const MARKS=window.BB_DATA.marks,CARD=window.BB_DATA.card,HCP=window.BB_DATA.hcp,TIPS=window.BB_DATA.tips;
// Difficulty in plain words, from the scorecard handicap (1 = hardest hole on the course, 18 = easiest)
function level(n){const h=HCP[n];return h<=6?'Hard':h<=12?'Medium':'Easy'}
function genericTips(n){const lvl={Hard:'One of the toughest holes out here',Medium:'A fair test, right in the middle of the pack',Easy:'One of the more forgiving holes on the course'}[level(n)];
 return["Hole "+n+", par "+CARD[n][0]+". "+lvl+".","I’m still walking this one with the greenkeepers. It’ll be playable soon. For now, try holes 1 to 4, 6 or 7."]}
let dlg={lines:[],i:0,c:0,timer:null};
function typeLine(){clearInterval(dlg.timer);const full=dlg.lines[dlg.i];dlg.c=0;$('dlgMore').hidden=true;if(window.Steffen)Steffen.say(full);
 if(reduceMotion){$('dlgText').textContent=full;lineDone();return}
 $('dlgText').textContent='';dlg.timer=setInterval(()=>{dlg.c+=2;$('dlgText').textContent=full.slice(0,dlg.c);if(window.Steffen)Steffen.speak(full.slice(0,dlg.c));if(dlg.c>=full.length){clearInterval(dlg.timer);dlg.timer=null;lineDone()}},28)}
function lineDone(){$('dlgText').textContent=dlg.lines[dlg.i];$('dlgMore').hidden=dlg.i>=dlg.lines.length-1;$('dlg').setAttribute('aria-label',dlg.i>=dlg.lines.length-1?'Start over':'Next tip')}
function advance(){if(dlg.timer){clearInterval(dlg.timer);dlg.timer=null;lineDone();return}dlg.i=(dlg.i+1)%dlg.lines.length;typeLine()}
$('dlg').addEventListener('click',advance);$('dlg').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();advance()}});
const mapEl=$('courseMap'),layer=$('mapLayer'),marksEl=$('marks');
let mv={s:1,x:0,y:0,min:1},mp=new Map(),mPan=null,mMoved=0,selNum=null;
const markBtns={};
Object.keys(MARKS).forEach(n=>{n=+n;const live=HOLES.some(h=>h.num===n);const b=document.createElement('button');
  b.className='hmark '+(live?'live':'soon');b.textContent=n;b.setAttribute('aria-label','Hole '+n+(live?'':', coming soon'));
  b.addEventListener('click',()=>{if(mMoved>8)return;selectHole(n)});
  b.addEventListener('focus',()=>{const w=mapEl.clientWidth,h=mapEl.clientHeight,x=MARKS[n][0]*mv.s+mv.x,y=MARKS[n][1]*mv.s+mv.y;
    if(x<40||y<90||x>w-40||y>h-40){mv.x+=w/2-x;mv.y+=h/2-y;mapApply()}});
  marksEl.appendChild(b);markBtns[n]=b});
// The map opens centred on the playable holes, zoomed in on narrow screens but never so far that one falls off the edge.
function mapFit(){const w=mapEl.clientWidth,h=mapEl.clientHeight;mv.min=Math.min(w/MAPW,h/MAPH);
  const live=HOLES.map(x=>MARKS[x.num]).filter(Boolean),xs=live.map(m=>m[0]),ys=live.map(m=>m[1]);
  const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys),pad=48,top=130;
  const fit=Math.min((w-pad*2)/Math.max(x1-x0,1),(h-top-pad)/Math.max(y1-y0,1));
  const s=Math.max(mv.min,Math.min(w/MAPW*1.6,h/MAPH,fit));mv.s=s;
  mv.x=w/2-(x0+x1)/2*s;mv.y=top+(h-top-pad)/2-(y0+y1)/2*s;mapApply()}
function mapClamp(){const w=mapEl.clientWidth,h=mapEl.clientHeight,mw=MAPW*mv.s,mh=MAPH*mv.s;
  mv.x=mw<=w?(w-mw)/2:Math.min(0,Math.max(w-mw,mv.x));mv.y=mh<=h?(h-mh)/2:Math.min(0,Math.max(h-mh,mv.y))}
function mapApply(){mapClamp();layer.style.transform='translate('+mv.x+'px,'+mv.y+'px) scale('+mv.s+')';
  for(const n in MARKS){const b=markBtns[n];b.style.left=(MARKS[n][0]*mv.s+mv.x)+'px';b.style.top=(MARKS[n][1]*mv.s+mv.y)+'px'}}
function mapZoom(f,cx,cy){const ns=Math.min(Math.max(mv.s*f,mv.min),mv.min*5);const k=ns/mv.s;mv.x=cx-(cx-mv.x)*k;mv.y=cy-(cy-mv.y)*k;mv.s=ns;mapApply()}
function mmid(){let x=0,y=0;mp.forEach(p=>{x+=p.x;y+=p.y});const r=mapEl.getBoundingClientRect();return{x:x/mp.size-r.left,y:y/mp.size-r.top}}
function mdist(){const a=[...mp.values()];return a.length<2?0:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)}
mapEl.addEventListener('pointerdown',e=>{if(e.target.closest('.sheet,.maphead'))return;mp.set(e.pointerId,{x:e.clientX,y:e.clientY});if(mp.size===1)mMoved=0;mPan={m:mmid(),d:mdist()}});
mapEl.addEventListener('pointermove',e=>{if(!mp.has(e.pointerId))return;mp.set(e.pointerId,{x:e.clientX,y:e.clientY});const m=mmid(),d=mdist();
  mMoved+=Math.hypot(m.x-mPan.m.x,m.y-mPan.m.y);if(mMoved>8)mapHome=null;mv.x+=m.x-mPan.m.x;mv.y+=m.y-mPan.m.y;
  if(mp.size>=2&&mPan.d>0&&d>0){mMoved+=10;mapZoom(d/mPan.d,m.x,m.y)}else mapApply();mPan={m:m,d:d}});
function mUp(e){mp.delete(e.pointerId);if(mp.size)mPan={m:mmid(),d:mdist()}}
mapEl.addEventListener('pointerup',mUp);mapEl.addEventListener('pointercancel',mUp);
mapEl.addEventListener('wheel',e=>{e.preventDefault();mapHome=null;const r=mapEl.getBoundingClientRect();mapZoom(e.deltaY<0?1.12:1/1.12,e.clientX-r.left,e.clientY-r.top)},{passive:false});
function selectHole(n){selNum=n;for(const k in markBtns)markBtns[k].classList.toggle('sel',+k===n);const live=HOLES.some(h=>h.num===n);
  $('sheetTitle').textContent='Hole '+n;$('sheetMeta').textContent='Par '+CARD[n][0]+' · '+Math.round(CARD[n][1]*0.9144)+' m · '+level(n);holeChips(n,live);
  const pi=$('proImg');pi.style.animation='none';void pi.offsetWidth;pi.style.animation='';
  dlg.lines=(TIPS[n]||genericTips(n)).slice();if(live)dlg.lines.splice(1,0,windTip(n));dlg.i=0;
  $('sheetPlay').disabled=!live;$('sheetPlay').textContent=live?'Play':'Soon';$('sheet').hidden=false;typeLine();revealMark(n)}
// The hole card and Steffen cover the lower part of the map: slide the map so the chosen hole stays in sight beside
// them, and slide it back when the card closes (unless the player has moved the map in the meantime).
let mapHome=null;
function glideTo(x,y){const x0=mv.x,y0=mv.y;mv.x=x;mv.y=y;mapClamp();if(Math.abs(mv.x-x0)<1&&Math.abs(mv.y-y0)<1)return;
  mapEl.classList.add('glide');mapApply();clearTimeout(glideTo.t);glideTo.t=setTimeout(()=>mapEl.classList.remove('glide'),400)}
function revealMark(n){const pr=$('proImg').getBoundingClientRect(),sh=$('sheet').querySelector('.dlg').getBoundingClientRect(),mr=mapEl.getBoundingClientRect();
  const x=MARKS[n][0]*mv.s+mv.x,y=MARKS[n][1]*mv.s+mv.y,m=36,top=150,bottom=sh.top-mr.top-m;
  const dy=y>bottom?bottom-y:y<top?top-y:0,ny=y+dy;
  const right=ny>pr.top-mr.top-m&&pr.width?Math.max(pr.left-mr.left-m,m*2):mr.width-m,dx=x<m?m-x:x>right?right-x:0;
  if(!dx&&!dy)return;if(!mapHome)mapHome={x:mv.x,y:mv.y};glideTo(mv.x+dx,mv.y+dy)}
function mapBack(){if(mapHome)glideTo(mapHome.x,mapHome.y);mapHome=null}
function chip(label,value,sub){const li=document.createElement('li'),a=document.createElement('small'),b=document.createElement('b'),c=document.createElement('span');
  a.textContent=label;b.textContent=value;c.textContent=sub;li.append(a,b,c);return li}
function holeChips(n,live){const ul=$('sheetChips');ul.textContent='';ul.hidden=!live;if(!live)return;
  const r=windRead(n),b=CARDS.best(n),par=CARD[n][0];
  ul.append(chip('Wind today',r.kmh+' km/h',windWords(r.along,r.side)),chip('Your best',b||'–',b?CARDS.scoreName(b,par):'Not played today'));
  if(window.BBBoard){const li=chip('Today’s best','…','Leaderboard');ul.append(li);const v=li.querySelector('b'),t=li.querySelector('span');
    BBBoard.top(n).then(top=>{if(selNum!==n)return;v.textContent=top?top.strokes:'–';t.textContent=top?(top.is_me?'That’s you':top.name):'No scores yet'})
      .catch(()=>{if(selNum===n){v.textContent='–';t.textContent='Offline'}})}
}
// Progress on the menu, the map tip and the hole markers, refreshed whenever a hole is finished
function refreshProgress(){const t=CARDS.totals(),ic=$('introCard');
  ic.hidden=!t.played;if(t.played)CARDS.render(ic);
  $('mapTip').textContent=t.played?t.played+' of '+t.holes+' played today, '+CARDS.parWords(t.toPar):'Tap a blue hole to play';
  HOLES.forEach(h=>{const b=markBtns[h.num],s=CARDS.best(h.num);if(!b)return;let g=b.querySelector('.badge');
    b.setAttribute('aria-label','Hole '+h.num+(s?', your best today '+s:''));
    if(!s){if(g)g.remove();return}
    if(!g){g=document.createElement('span');g.className='badge';g.setAttribute('aria-hidden','true');b.appendChild(g)}
    g.textContent=s;g.classList.toggle('under',s<h.par)});
  updateToday()}
addEventListener('bb:card',refreshProgress);
function openMap(){refreshProgress();mapHome=null;state='intro';$('introOverlay').hidden=true;$('endOverlay').hidden=true;$('sheet').hidden=true;mapEl.classList.add('open');mapFit();
  for(const k in markBtns)markBtns[k].classList.remove('sel')}
function closeMap(){mapEl.classList.remove('open');wake();clearInterval(dlg.timer);dlg.timer=null}
$('sheetClose').onclick=()=>{mapBack();$('sheet').hidden=true;clearInterval(dlg.timer);dlg.timer=null;for(const k in markBtns)markBtns[k].classList.remove('sel')};
$('sheetPlay').onclick=()=>{const i=HOLES.findIndex(h=>h.num===selNum);if(i<0)return;closeMap();startHole(i)};
$('openMapBtn').onclick=openMap;$('endMapBtn').onclick=openMap;$('courseBtn').onclick=openMap;
document.querySelectorAll('.loft button').forEach(b=>b.onclick=()=>{loft=+b.dataset.loft;wake();document.querySelectorAll('.loft button').forEach(x=>x.setAttribute('aria-pressed',x===b))});
// Menu from the map: keep the course map behind the menu instead of jumping to a hole.
$('mapMenuBtn').onclick=()=>{refreshProgress();$('sheet').hidden=true;clearInterval(dlg.timer);dlg.timer=null;for(const k in markBtns)markBtns[k].classList.remove('sel');$('introOverlay').hidden=false};
addEventListener('resize',()=>{if(mapEl.classList.contains('open'))mapApply()});

function w2s(x,y){return[(x-cam.x)*scale+W/2,(y-cam.y)*scale+H/2]}
// Centre x for a label of width w, kept 8px inside the canvas so labels near the edge stay readable
function clampLabelX(x,w){return Math.min(Math.max(x,w/2+8),W-w/2-8)}
// Golf ball: hexagonal dimple pattern (rolls with the ball), soft light from the top left, darker rim and a
// small glint. Dimples only from 6px radius up; smaller than that they would read as noise.
const dimples=(()=>{const c=document.createElement('canvas');c.width=14;c.height=24;const x=c.getContext('2d');   // hex grid: 14px between every pair of neighbours
  [[0,0],[14,0],[7,12],[0,24],[14,24]].forEach(([px,py])=>{
    const g=x.createRadialGradient(px+.8,py+.8,0,px,py,5);g.addColorStop(0,'rgba(70,80,95,.22)');g.addColorStop(.7,'rgba(70,80,95,.10)');g.addColorStop(1,'rgba(70,80,95,0)');
    x.fillStyle=g;x.beginPath();x.arc(px,py,5,0,Math.PI*2);x.fill();
    x.fillStyle='rgba(255,255,255,.5)';x.beginPath();x.arc(px-1.5,py-1.5,1.2,0,Math.PI*2);x.fill()});
  return c})();
let dimplePat=null;
function drawBall(x,y,r){
  if(r<=0)return;ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.clip();
  ctx.fillStyle='#F7F7F4';ctx.fillRect(x-r,y-r,r*2,r*2);
  if(r>=6){if(!dimplePat)dimplePat=ctx.createPattern(dimples,'repeat');
    const k=r/50;dimplePat.setTransform(new DOMMatrix().translate(x+(ball.rx||0)*scale,y+(ball.ry||0)*scale).scale(k));
    ctx.fillStyle=dimplePat;ctx.fillRect(x-r,y-r,r*2,r*2);
    const f=ctx.createRadialGradient(x,y,r*.55,x,y,r);f.addColorStop(0,'rgba(247,247,244,0)');f.addColorStop(1,'rgba(247,247,244,.75)');ctx.fillStyle=f;ctx.fillRect(x-r,y-r,r*2,r*2)}   // dimples foreshorten toward the rim
  let g=ctx.createRadialGradient(x-r*.35,y-r*.4,r*.1,x-r*.2,y-r*.25,r*1.25);
  g.addColorStop(0,'rgba(255,255,255,.7)');g.addColorStop(.45,'rgba(255,255,255,0)');g.addColorStop(.78,'rgba(140,150,168,.3)');g.addColorStop(1,'rgba(60,70,95,.65)');
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
  g=ctx.createRadialGradient(x-r*.38,y-r*.42,0,x-r*.38,y-r*.42,r*.32);g.addColorStop(0,'rgba(255,255,255,.95)');g.addColorStop(1,'rgba(255,255,255,0)');
  ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);ctx.restore();
  ctx.strokeStyle='rgba(30,42,99,.35)';ctx.lineWidth=Math.max(1,r*.06);ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.stroke();
}
// Effects in world space, drawn under the ball. Particles fly out on an ease-out curve and fade.
const FX_COL={turf:'86,140,62',sand:'226,204,156',leaves:'60,110,48',rocks:'150,146,138',splash:'235,248,255',cup:'232,137,43'};
function drawFx(dt){
  for(let i=fx.length-1;i>=0;i--){const f=fx[i];f.t+=dt;if(f.t>=f.dur){fx.splice(i,1);continue}
    const u=f.t/f.dur,e=1-Math.pow(1-u,3),p=w2s(f.x,f.y),z=Math.max(scale,.6),col=FX_COL[f.type]||'255,255,255';
    const ring=(r,c,a,w)=>{ctx.strokeStyle='rgba('+c+','+a+')';ctx.lineWidth=w;ctx.beginPath();ctx.ellipse(p[0],p[1],r,r*.7,0,0,Math.PI*2);ctx.stroke()};
    if(f.type==='ring'){ring(BALL_R*z*(1.2+e*2.6),'255,255,255',.75*(1-u),2);continue}
    if(f.type==='splash'||f.type==='cup'){ring(BALL_R*z*(1.5+e*5),f.type==='cup'?'255,255,255':col,.85*(1-u),2.5);ring(BALL_R*z*(1+e*3),col,.9*(1-u),2)}
    const n=f.type==='cup'?12:f.type==='splash'?10:8,reach=BALL_R*z*(f.type==='cup'?5:f.type==='splash'?3.5:2.6);
    for(let j=0;j<n;j++){const a=f.a0+j*Math.PI*2/n+(j%2)*.3,d=reach*e*(.7+(j%3)*.15),lift=Math.sin(u*Math.PI)*reach*.5*(f.type==='cup'?0:1);
      ctx.fillStyle='rgba('+(f.type==='cup'&&j%2?'255,214,120':col)+','+(1-u)+')';
      ctx.beginPath();ctx.arc(p[0]+Math.cos(a)*d,p[1]+Math.sin(a)*d*.7-lift,Math.max(1.5,z*1.6)*(1-u*.5),0,Math.PI*2);ctx.fill()}
  }
}
function roundRect(x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()}
function draw(dt){
  if(!ball)return;
  // Approach zoom: from 60 m in, ease the camera closer so the ball and the pin fill the middle 60% of the
  // screen, up to 2.5x the normal zoom at 15 m or less. Makes the cup and short putts big enough to aim at.
  const pdx=hole.pin.x-ball.x,pdy=hole.pin.y-ball.y,dm=Math.hypot(pdx,pdy)*hole.m;
  let t=Math.min(Math.max((60-dm)/45,0),1);t=t*t*(3-2*t);
  const span=12/hole.m,fitBoth=Math.min(W*0.6/Math.max(Math.abs(pdx),span),H*0.6/Math.max(Math.abs(pdy),span));
  const nearS=baseScale+(Math.min(Math.max(fitBoth,baseScale),baseScale*2.5)-baseScale)*t;
  let tS=nearS,tx=ball.x+pdx*0.5*t,ty=ball.y+pdy*0.5*t;const aim=dragInfo();
  if(mapMode){tS=fitScale;tx=look?look.x:hole.w/2;ty=look?look.y:hole.h/2}
  else if(look&&!(aim&&aim.p>0)){tx=look.x;ty=look.y}
  else if(aim&&state==='ready'&&!window.BB.demoNoZoom){
    const lp=aim.p>0?landing(aim):{x:ball.x,y:ball.y},lx=lp.x,ly=lp.y;
    const x0=Math.min(ball.x,lx,hole.pin.x),x1=Math.max(ball.x,lx,hole.pin.x),y0=Math.min(ball.y,ly,hole.pin.y),y1=Math.max(ball.y,ly,hole.pin.y);
    const need=Math.min((W*0.82)/Math.max(x1-x0,1),((H-190)*0.85)/Math.max(y1-y0,1));
    tS=Math.max(Math.min(nearS,need),fitScale);tx=(x0+x1)/2;ty=(y0+y1)/2;
  }
  const s0=scale,cx0=cam.x,cy0=cam.y;
  scale+=(tS-scale)*(reduceMotion?1:Math.min(dt*5,1));
  const halfW=W/2/scale,halfH=H/2/scale;
  if(look){look.x=Math.min(Math.max(look.x,halfW),hole.w-halfW);look.y=Math.min(Math.max(look.y,halfH),hole.h-halfH);if(hole.w<=W/scale)look.x=hole.w/2;if(hole.h<=H/scale)look.y=hole.h/2}
  const ox=halfW*0.4,oy=halfH*0.3;
  tx=hole.w<=W/scale?hole.w/2:Math.min(Math.max(tx,halfW-ox),hole.w-halfW+ox);
  ty=hole.h<=H/scale?hole.h/2:Math.min(Math.max(ty,halfH-oy),hole.h-halfH+oy);
  const lerp=(reduceMotion||pan||look)?1:Math.min(dt*4,1);cam.x+=(tx-cam.x)*lerp;cam.y+=(ty-cam.y)*lerp;
  // While aiming, the ball, its power ring and labels always stay on screen (clear of the HUD at the top and the
  // buttons at the bottom), even while the zoom is still easing out. The pin may go off screen: the edge arrow shows it.
  if(aim&&aim.p>0&&state==='ready'&&!window.BB.demoNoZoom){
    const mx=Math.min(64,W*.2)/scale,mt=Math.min(140,H*.3)/scale,mb=Math.min(110,H*.25)/scale;
    cam.x=Math.min(Math.max(cam.x,ball.x-halfW+mx),ball.x+halfW-mx);
    cam.y=Math.min(Math.max(cam.y,ball.y-halfH+mb),ball.y+halfH-mt);
  }
  camMoved=Math.abs(scale-s0)>scale*1e-4||Math.abs(cam.x-cx0)*scale>0.1||Math.abs(cam.y-cy0)*scale>0.1;

  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle=hole.bg;ctx.fillRect(0,0,W,H);
  if(trauma>0){trauma=Math.max(0,trauma-1.6*dt);shakeT+=dt;const m=trauma*trauma*10,n=k=>Math.sin(shakeT*41*k+k)*Math.cos(shakeT*23*k);
    ctx.translate(m*n(1),m*n(1.7))}   // the HUD and overlays are HTML, so only the course shakes
  // The hole artwork is painted, not pixel art: blend pixels when zoomed in instead of drawing hard blocks.
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  if(hole.img&&hole.img.complete){const o=w2s(0,0);ctx.drawImage(hole.img,o[0],o[1],hole.w*scale,hole.h*scale)}
  const h=w2s(hole.pin.x,hole.pin.y);
  ctx.fillStyle='#10301c';ctx.beginPath();ctx.ellipse(h[0],h[1]+2*scale,HOLE_R*scale,HOLE_R*scale*.7,0,0,Math.PI*2);ctx.fill();

  const d=aim,b=w2s(ball.x,ball.y);
  if(mapMode&&!(d&&d.p>0)){
    ctx.save();ctx.setLineDash([3,7]);ctx.strokeStyle='rgba(255,255,255,.85)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(b[0],b[1]);ctx.lineTo(h[0],h[1]);ctx.stroke();ctx.restore();
    const lbl=Math.round(Math.hypot(hole.pin.x-ball.x,hole.pin.y-ball.y)*hole.m)+' m to the pin';
    ctx.font='500 '+13*TS+'px Outfit, system-ui, sans-serif';const tw=ctx.measureText(lbl).width+18*TS;
    const mx=(b[0]+h[0])/2,my=(b[1]+h[1])/2;ctx.fillStyle='rgba(30,42,99,.9)';roundRect(mx-tw/2,my-13*TS,tw,26*TS,13*TS);ctx.fill();
    ctx.fillStyle='#F4ECDD';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(lbl,mx,my);
  }
  if(d&&d.p>0&&state==='ready'){
    const putt=isPutt(),dist=predict(d.p);
    const col=d.p<0.6?'#FFFFFF':d.p<0.92?'#E8892B':'#E0443A';
    const lp=landing(d),e=w2s(lp.x,lp.y);
    if(putt){
      ctx.save();ctx.setLineDash([2,9]);ctx.lineCap='round';ctx.lineWidth=4;ctx.strokeStyle=col;ctx.beginPath();ctx.moveTo(b[0],b[1]);ctx.lineTo(b[0]+d.ux*(40+60*d.p),b[1]+d.uy*(40+60*d.p));ctx.stroke();ctx.restore();
    }else{
      ctx.save();ctx.setLineDash([2,8]);ctx.lineCap='round';ctx.lineWidth=2;ctx.strokeStyle='rgba(0,0,0,.25)';ctx.beginPath();ctx.moveTo(b[0],b[1]);{const L0=launch(d);for(let i=1;i<=20;i++){const tt=L0.T*i/20,s=w2s(ball.x+d.ux*L0.hv*tt,ball.y+d.uy*L0.hv*tt);ctx.lineTo(s[0],s[1])}}ctx.stroke();ctx.restore();
      const L=launch(d),hv=L.hv,vz=L.vz,T=L.T;
      const n=Math.max(8,Math.round(Math.hypot(e[0]-b[0],e[1]-b[1])/11));
      for(let i=1;i<n;i++){const tt=T*i/n,x=ball.x+d.ux*hv*tt,y=ball.y+d.uy*hv*tt,z=(vz*tt-G0*tt*tt/2)/hole.k,s=w2s(x,y);
        const rr=2.2+1.6*(z/(vz*vz/(2*G0)/hole.k||1));
        ctx.fillStyle='rgba(30,42,99,.35)';ctx.beginPath();ctx.arc(s[0]+1,s[1]-z*scale+1.5,rr,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=col;ctx.beginPath();ctx.arc(s[0],s[1]-z*scale,rr,0,Math.PI*2);ctx.fill()}
    }
    if(!putt){ctx.save();ctx.setLineDash([4,4]);ctx.strokeStyle=col;ctx.lineWidth=2;ctx.beginPath();ctx.arc(e[0],e[1],Math.max(12,Math.hypot(lp.x-ball.x,lp.y-ball.y)*0.06*scale),0,Math.PI*2);ctx.stroke();ctx.restore()}
    ctx.strokeStyle='rgba(255,255,255,.5)';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(b[0],b[1]);ctx.lineTo(b[0]-d.ux*d.p*60,b[1]-d.uy*d.p*60);ctx.stroke();
    const R=26;ctx.lineWidth=6;ctx.strokeStyle='rgba(30,42,99,.55)';ctx.beginPath();ctx.arc(b[0],b[1],R,0,Math.PI*2);ctx.stroke();
    ctx.strokeStyle=col;ctx.beginPath();ctx.arc(b[0],b[1],R,-Math.PI/2,-Math.PI/2+Math.PI*2*d.p);ctx.stroke();
    const label=d.p>=0.99?'Max':Math.round(d.p*100)+'%';
    ctx.font='600 '+16*TS+'px Fraunces, Georgia, serif';ctx.textAlign='center';ctx.textBaseline='middle';
    const tw=ctx.measureText(label).width+16*TS,px=clampLabelX(b[0],tw);ctx.fillStyle='rgba(30,42,99,.9)';roundRect(px-tw/2,b[1]-R-10-24*TS,tw,24*TS,12*TS);ctx.fill();
    ctx.fillStyle=col==='#FFFFFF'?'#F4ECDD':col;ctx.fillText(label,px,b[1]-R-10-12*TS);
    ctx.font='500 '+12*TS+'px Outfit, system-ui, sans-serif';{const cm=Math.hypot(lp.x-ball.x,lp.y-ball.y)*hole.m,t=putt?'Putt, about '+Math.max(1,Math.round(cm))+' m':LOFTS[loft].n+' shot, ~'+Math.round(cm/5)*5+' m, no wind',cw=ctx.measureText(t).width+14*TS,cx=clampLabelX(b[0],cw),cy=b[1]+R+4+12*TS;
      ctx.fillStyle='rgba(30,42,99,.75)';roundRect(cx-cw/2,cy-10*TS,cw,20*TS,10*TS);ctx.fill();ctx.fillStyle='#FFFFFF';ctx.fillText(t,cx,cy)}
  }
  if(drag&&drag.armed&&!drag.demo&&!drag.kb&&state==='ready'){
    const r=cv.getBoundingClientRect(),sx=drag.sx-r.left,sy=drag.sy-r.top,inZone=d&&d.cancel,k=7;
    ctx.save();ctx.fillStyle=inZone?'rgba(224,68,58,.92)':'rgba(30,42,99,.6)';ctx.beginPath();ctx.arc(sx,sy,inZone?24:20,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#fff';ctx.lineWidth=2.5;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(sx-k,sy-k);ctx.lineTo(sx+k,sy+k);ctx.moveTo(sx+k,sy-k);ctx.lineTo(sx-k,sy+k);ctx.stroke();
    if(inZone){const lbl='Release to cancel';ctx.font='500 '+13*TS+'px Outfit, system-ui, sans-serif';const tw=ctx.measureText(lbl).width+18*TS;
      ctx.fillStyle='rgba(30,42,99,.92)';const lx=clampLabelX(sx,tw);roundRect(lx-tw/2,sy-34-26*TS,tw,26*TS,13*TS);ctx.fill();ctx.fillStyle='#F4ECDD';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(lbl,lx,sy-34-13*TS)}
    ctx.restore();
  }
  if(state==='ready'&&!(d&&d.p>0)){const pr=(reduceMotion||performance.now()>pulseUntil)?0.5:(Math.sin(performance.now()/350)+1)/2;ctx.strokeStyle='rgba(232,137,43,'+(0.45+pr*0.45)+')';ctx.lineWidth=2.5;ctx.beginPath();ctx.arc(b[0],b[1],Math.max(BALL_R*scale*3,26)-6+pr*4,0,Math.PI*2);ctx.stroke()}
  if(state==='moving'||state==='sinking'){
    if(aimMark){const a=w2s(aimMark.x,aimMark.y);ctx.save();ctx.setLineDash([4,4]);ctx.strokeStyle='rgba(255,255,255,.6)';ctx.lineWidth=2;ctx.beginPath();ctx.arc(a[0],a[1],12,0,Math.PI*2);ctx.stroke();ctx.restore()}
    ctx.fillStyle='rgba(255,255,255,.55)';for(const t of trail){const s=w2s(t.x,t.y);ctx.beginPath();ctx.arc(s[0],s[1]-t.z/hole.k*scale,2,0,Math.PI*2);ctx.fill()}
  }
  drawFx(dt);
  if(state!=='done'){
    const zs=ball.z/hole.k;
    const r=BALL_R*scale*(1+zs/320)*ball.scale;
    ctx.fillStyle='rgba(0,0,0,.28)';ctx.beginPath();ctx.ellipse(b[0]+zs*scale*.3,b[1]+zs*scale*.45+2,BALL_R*scale*ball.scale,BALL_R*scale*.7*ball.scale,0,0,Math.PI*2);ctx.fill();
    const by=b[1]-zs*scale;
    if(ball.sq){ball.sqT+=dt;const u=ball.sqT/.24;if(u>=1)ball.sq=0;else{   // squash on landing, then a small overshoot back
      const a=ball.sq*.22*Math.cos(u*Math.PI*1.5)*(1-u);ctx.save();ctx.translate(b[0],by+r);ctx.scale(1+a,1-a);ctx.translate(-b[0],-(by+r))}}
    drawBall(b[0],by,Math.max(r,0));if(ball.sq)ctx.restore();
  }
  if(h[0]<0||h[0]>W||h[1]<0||h[1]>H){
    const ang=Math.atan2(h[1]-H/2,h[0]-W/2),m=34;
    const px=Math.min(Math.max(W/2+Math.cos(ang)*W,m),W-m),py=Math.min(Math.max(H/2+Math.sin(ang)*H,m+70),H-m-40);
    ctx.save();ctx.translate(px,py);ctx.rotate(ang);ctx.fillStyle='rgba(30,42,99,.9)';ctx.beginPath();ctx.arc(0,0,18,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#E8892B';ctx.beginPath();ctx.moveTo(10,0);ctx.lineTo(-5,-7);ctx.lineTo(-5,7);ctx.closePath();ctx.fill();ctx.restore();
  }
  ctx.fillStyle='rgba(255,252,240,.8)';
  for(const f of flakes){f.y+=f.s*dt;f.x+=Math.sin((f.y+f.d*40)/40)*0.3+wind.ax*dt*0.12;f.y+=wind.ay*dt*0.12;if(f.y>H){f.y=-4;f.x=Math.random()*W}if(f.y<-6)f.y=H;if(f.x>W)f.x=0;if(f.x<0)f.x=W;
    ctx.beginPath();ctx.arc(f.x,f.y,f.r,0,Math.PI*2);ctx.fill()}
}
// Small API for js/tutorial.js
window.BB={
  get state(){return state},get hole(){return hole},
  ballScreen(){const r=cv.getBoundingClientRect(),s=w2s(ball.x,ball.y);return{x:s[0]+r.left,y:s[1]+r.top}},
  pinScreen(){const r=cv.getBoundingClientRect(),s=w2s(hole.pin.x,hole.pin.y);return{x:s[0]+r.left,y:s[1]+r.top}},
  demoDrag(dx,dy){wake();const b=this.ballScreen(),l=Math.hypot(dx,dy),k=l>1?(l+CANCEL_R)/l:0;drag={sx:b.x,sy:b.y,cx:b.x+dx*k,cy:b.y+dy*k,demo:true}},
  clearDrag(){drag=null;wake()},
  demoNoZoom:false,
  startHole(num){const i=HOLES.findIndex(h=>h.num===num);if(i>=0){$('introOverlay').hidden=true;closeMap();startHole(i)}},
  get loftEl(){return document.querySelector('.loft')}
};
function loop(now){
  const dt=Math.min(Math.max((now-prev)/1000,0),0.05);prev=now;   // rAF time can trail the wake() time: never step backwards
  if(state==='ready'&&lastState!=='ready')pulseUntil=now+4000;lastState=state;
  try{
    for(let i=0;i<3;i++)step(dt/3);
    if(!mapEl.classList.contains('open'))draw(dt);   // the map covers the canvas
  }catch(err){console.error(err)}   // a drawing error must never freeze the game: the loop below still reschedules
  const busy=state==='moving'||state==='sinking'||fx.length||trauma>0||ball.sq||drag||pts.size||camMoved||flakes.length||now<wakeUntil||(state==='ready'&&now<pulseUntil&&!reduceMotion);
  if(busy)requestAnimationFrame(loop);else running=false;
}
['pointerdown','pointermove','pointerup','pointercancel'].forEach(t=>cv.addEventListener(t,()=>wake()));
if(document.fonts)document.fonts.ready.then(()=>wake());
ball={x:hole.tee.x,y:hole.tee.y,vx:0,vy:0,vz:0,z:0,air:false,scale:1};cam.x=ball.x;cam.y=ball.y;loadImg(hole);resize();updateHud();refreshProgress();wake();
})();
