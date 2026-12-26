// Today's scorecard: the best score per hole today on this device. It resets at midnight Curaçao time (UTC-4),
// the same day as the wind and the leaderboard. Listens to bb:holed from js/game.js and fires bb:card when it changes.
// Draws the scorecard strip used on the result card and the menu. Loaded before js/game.js, which uses window.BBCard.
(function(){
const KEY='bb_card',HOLES=window.BB_DATA.holes;
const NAMES={'-4':'Condor','-3':'Albatross','-2':'Eagle','-1':'Birdie','0':'Par','1':'Bogey','2':'Double bogey','3':'Triple bogey','4':'Quadruple bogey'};

function dayKey(){return new Date(Date.now()-4*3600e3).toISOString().slice(0,10)}
function scoreName(strokes,par){const d=strokes-par;return strokes===1?'Hole in one':(NAMES[String(d)]||(d+' over par'))}
function parWords(n){return n===0?'level par':Math.abs(n)+(n>0?' over':' under')+' par'}
// Scorecard marks: circle under par, double circle two or more under; square over par, double square two or more over
function mark(strokes,par){const d=strokes-par;return d<=-2?'eagle':d===-1?'birdie':d===0?'par':d===1?'bogey':'double'}

let card=null,last=null;
function load(){let c=null;try{c=JSON.parse(localStorage.getItem(KEY))}catch(e){}
  return c&&c.day===dayKey()&&c.best&&typeof c.best==='object'?c:{day:dayKey(),best:{}}}
function fresh(){if(!card||card.day!==dayKey())card=load();return card}
function save(){try{localStorage.setItem(KEY,JSON.stringify(card))}catch(e){}}
function best(num){return fresh().best[num]||null}
function totals(){const c=fresh();let played=0,strokes=0,par=0;
  HOLES.forEach(h=>{const b=c.best[h.num];if(b){played++;strokes+=b;par+=h.par}});
  return{played:played,strokes:strokes,par:par,toPar:strokes-par,holes:HOLES.length}}

addEventListener('bb:holed',e=>{
  const d=e.detail||{},c=fresh(),prev=c.best[d.num]||null,before=totals().played;
  if(!prev||d.strokes<prev){c.best[d.num]=d.strokes;save()}
  last={num:d.num,strokes:d.strokes,prev:prev,roundDone:!prev&&before===HOLES.length-1};
  dispatchEvent(new CustomEvent('bb:card'));
});

function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;return e}
// opt.current: hole number to highlight
function render(host,opt){
  opt=opt||{};host.textContent='';const c=fresh(),t=totals();
  const tbl=el('table','scard'),cap=el('caption',null,'Today’s scorecard'),head=el('thead'),body=el('tbody');
  const hr=el('tr'),pr=el('tr','par'),yr=el('tr','you');
  hr.appendChild(Object.assign(el('th',null,'Hole'),{scope:'row'}));
  pr.appendChild(Object.assign(el('th',null,'Par'),{scope:'row'}));
  yr.appendChild(Object.assign(el('th',null,'You'),{scope:'row'}));
  HOLES.forEach(h=>{const cur=h.num===opt.current?'cur':'',b=c.best[h.num];
    hr.appendChild(Object.assign(el('th',cur,h.num),{scope:'col'}));
    pr.appendChild(el('td',cur,h.par));
    const td=el('td',cur);
    if(b){td.appendChild(el('span','m '+mark(b,h.par),b));td.appendChild(el('span','sr',', '+scoreName(b,h.par)))}
    else{td.appendChild(el('span','none','–'));td.appendChild(el('span','sr',' not played'))}
    yr.appendChild(td)});
  head.appendChild(hr);body.append(pr,yr);tbl.append(cap,head,body);host.appendChild(tbl);
  host.appendChild(el('p','scsum',t.played?t.played+' of '+t.holes+' holes played today, '+parWords(t.toPar):'No holes played yet today'));
}

window.BBCard={dayKey:dayKey,best:best,totals:totals,render:render,scoreName:scoreName,parWords:parWords,get last(){return last}};
})();
