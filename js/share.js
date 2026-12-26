// Share card: a 1080x1350 picture of the result (hole artwork, score, today's scorecard) for the phone's share sheet.
// js/game.js builds it while the result card is open, so tapping Share can open the share sheet straight away
// (Safari only allows that directly from the tap). Falls back to sharing or copying text.
(function(){
const W=1080,H=1350,INDIGO='#1E2A63',SAND='#F4ECDD',ORANGE='#E8892B',MUTED='rgba(244,236,221,.62)';
let logo=null;
function loadLogo(){if(logo)return logo;logo=new Promise(res=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>res(null);i.src='assets/blue-bay-logo.webp'});return logo}
function rr(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath()}

// o: {num, par, strokes, name, img (hole artwork), url}
async function make(o){
  const fonts=document.fonts?Promise.all(['600 100px Fraunces','500 40px Outfit'].map(f=>document.fonts.load(f))).catch(()=>{}):null;
  const [lg]=await Promise.all([loadLogo(),fonts]);
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;const c=cv.getContext('2d');
  c.fillStyle=INDIGO;c.fillRect(0,0,W,H);
  // hole artwork across the top, fading into the indigo
  const img=o.img,top=600;if(img&&img.complete&&img.naturalWidth){const s=Math.max(W/img.naturalWidth,top/img.naturalHeight),iw=img.naturalWidth*s,ih=img.naturalHeight*s;
    c.save();c.beginPath();c.rect(0,0,W,top);c.clip();c.drawImage(img,(W-iw)/2,(top-ih)/2,iw,ih);c.restore();const g=c.createLinearGradient(0,top*0.35,0,top);g.addColorStop(0,'rgba(30,42,99,0)');g.addColorStop(1,INDIGO);c.fillStyle=g;c.fillRect(0,0,W,top)}
  const sg=c.createLinearGradient(0,0,0,260);sg.addColorStop(0,'rgba(30,42,99,.55)');sg.addColorStop(1,'rgba(30,42,99,0)');c.fillStyle=sg;c.fillRect(0,0,W,260);
  if(lg){const lw=250,lh=lg.naturalHeight*lw/lg.naturalWidth;c.drawImage(lg,56,48,lw,lh)}
  c.textAlign='center';c.textBaseline='alphabetic';
  c.fillStyle=MUTED;c.font='500 38px Outfit, system-ui, sans-serif';c.fillText(('Hole '+o.num+'  ·  Par '+o.par).toUpperCase(),W/2,660);
  c.fillStyle=SAND;c.font='600 250px Fraunces, Georgia, serif';c.fillText(String(o.strokes),W/2,878);
  // score name, as an orange banner for birdie or better
  c.font='600 66px Fraunces, Georgia, serif';const win=o.strokes<o.par,nw=c.measureText(o.name).width;
  if(win){c.fillStyle=ORANGE;rr(c,W/2-nw/2-40,914,nw+80,94,47);c.fill();c.fillStyle=INDIGO}else c.fillStyle=ORANGE;
  c.fillText(o.name,W/2,983);
  // today's scorecard
  const holes=window.BB_DATA.holes,card=window.BBCard,cw=128,x0=W/2-cw*holes.length/2,y0=1048;
  holes.forEach((h,i)=>{const cx=x0+cw*i+cw/2,b=card&&card.best(h.num);
    if(h.num===o.num){c.fillStyle='rgba(232,137,43,.22)';rr(c,cx-50,y0-6,100,150,20);c.fill()}
    c.fillStyle=MUTED;c.font='500 30px Outfit, system-ui, sans-serif';c.fillText(String(h.num),cx,y0+36);
    c.font='600 50px Fraunces, Georgia, serif';
    if(!b){c.fillStyle=MUTED;c.fillText('–',cx,y0+112);return}
    const d=b-h.par;c.strokeStyle=d<0?ORANGE:SAND;c.lineWidth=3;
    const ring=r=>{c.beginPath();c.arc(cx,y0+95,r,0,Math.PI*2);c.stroke()},box=r=>{c.strokeRect(cx-r,y0+95-r,r*2,r*2)};
    if(d<0){ring(34);if(d<-1)ring(42)}else if(d>0){box(32);if(d>1)box(40)}
    c.fillStyle=d<0?ORANGE:SAND;c.fillText(String(b),cx,y0+112)});
  const t=card&&card.totals();
  c.fillStyle=MUTED;c.font='500 32px Outfit, system-ui, sans-serif';
  if(t&&t.played)c.fillText('Today: '+t.played+' of '+t.holes+' holes, '+card.parWords(t.toPar),W/2,y0+196);
  c.fillStyle=SAND;c.font='500 36px Outfit, system-ui, sans-serif';c.fillText('Can you beat it?'+(o.url?'  '+o.url.replace(/^https?:\/\//,'').replace(/\/$/,''):''),W/2,H-52);
  const blob=await new Promise(res=>{try{cv.toBlob(res,'image/jpeg',0.92)}catch(e){res(null)}});   // a page opened from file:// cannot export its canvas
  return blob?new File([blob],'blue-bay-pin-hole-'+o.num+'.jpg',{type:'image/jpeg'}):null;
}
// Share the picture with the text if the browser can, else the text alone, else copy the text. Returns 'copied' when copied.
async function share(text,file){
  if(file&&navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],text:text});return 'shared'}
  if(navigator.share){await navigator.share({text:text});return 'shared'}
  await navigator.clipboard.writeText(text);return 'copied';
}
window.BBShare={make:make,share:share};
})();
