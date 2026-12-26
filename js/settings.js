// Settings card: screen shake and confetti, vibration. Kept per device in localStorage.
// js/game.js reads window.BBPrefs when an effect fires; the name on the leaderboard is handled by js/leaderboard.js.
(function(){
const $=id=>document.getElementById(id);
const KEY='bb_prefs',reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let prefs={};try{prefs=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){}
function get(k){return prefs[k]!==false}   // everything is on unless switched off
function set(k,v){prefs[k]=!!v;try{localStorage.setItem(KEY,JSON.stringify(prefs))}catch(e){}}
window.BBPrefs={get:get,set:set};

$('vibeRow').hidden=!('vibrate' in navigator&&matchMedia('(pointer: coarse)').matches);   // Android phones; iPhones have no web vibration
document.querySelectorAll('.switch[data-pref]').forEach(b=>{
  const k=b.dataset.pref,locked=k==='effects'&&reduce;
  const sync=()=>b.setAttribute('aria-checked',String(get(k)&&!locked));
  if(locked){b.disabled=true;$('fxNote').hidden=false}
  sync();b.addEventListener('click',()=>{set(k,!get(k));sync();if(k==='vibrate'&&get(k)&&navigator.vibrate)try{navigator.vibrate(15)}catch(e){}});
});
$('setBtn').addEventListener('click',()=>{$('setOverlay').hidden=false});
$('setClose').addEventListener('click',()=>{$('setOverlay').hidden=true});
addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('setOverlay').hidden)$('setOverlay').hidden=true});
})();
