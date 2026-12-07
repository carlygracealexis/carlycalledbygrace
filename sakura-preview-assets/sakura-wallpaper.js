
/* ---- sakura.js ---- */
/* Pixel night sky, cherry trees and falling sakura petals, drawn at low resolution and scaled up crisp. */
(function(){
  var cv=document.getElementById('sakuraBackdrop'), ctx=cv.getContext('2d');
  var bg=document.createElement('canvas'), bctx=bg.getContext('2d');
  var P, W, H, canopy=[], stars=[], petals=[], fallen=[], raf=null, t=0;
  var reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var saved=null; try{saved=localStorage.getItem('ccbg-sakura-preview-petals')}catch(e){}
  var enabled= !reduce && (saved===null || saved==='on');

  function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;var t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
  var BLOSSOM=['#ffd3e6','#ffb3d3','#f78fbb','#e4689e','#ffc4dd'];
  var BARK='#4c2337', BARK_HI='#71395a', BARK_LO='#2a0f1f';

  function px(c,x,y,col){c.fillStyle=col;c.fillRect(x|0,y|0,1,1)}
  function stamp(c,x,y,r,col){c.fillStyle=col;c.fillRect((x-r)|0,(y-r)|0,Math.max(1,r*2)|0,Math.max(1,r*2)|0)}

  function branch(c,R,x,y,ang,len,th,depth,scale){
    var steps=Math.max(2,len|0), ex=x, ey=y;
    for(var i=0;i<steps;i++){
      ang+= (R()-.5)*0.18;
      ex+=Math.cos(ang); ey+=Math.sin(ang);
      var tt=Math.max(.5,th*(1-i/steps*0.35));
      stamp(c,ex,ey,tt,BARK);
      px(c,ex-tt,ey,BARK_HI);
      px(c,ex+tt-1,ey,BARK_LO);
    }
    if(depth<=0||len<4){ bloom(c,R,ex,ey,(6+R()*6)*scale); return; }
    var n=2+(R()<.35?1:0);
    for(var k=0;k<n;k++){
      var a=ang+(k-(n-1)/2)*(0.5+R()*0.35)+(R()-.5)*.25;
      branch(c,R,ex,ey,a,len*(.62+R()*.18),th*.66,depth-1,scale);
    }
    if(depth<3) bloom(c,R,ex,ey,(4+R()*4)*scale);
  }
  function bloom(c,R,cx,cy,r){
    r=Math.max(3,r);
    for(var y=-r;y<=r;y++)for(var x=-r;x<=r;x++){
      var d=Math.sqrt(x*x+y*y)/r + (R()-.5)*.35;
      if(d>1) continue;
      var shade = y<-r*.3 ? (R()<.5?0:4) : (y>r*.4 ? (R()<.6?3:2) : (R()<.5?1:2));
      if(R()<.06) continue;
      px(c,cx+x,cy+y,BLOSSOM[shade]);
      if(R()<.12) canopy.push([cx+x,cy+y]);
    }
    // dark inner shadow pixels for depth
    for(var i=0;i<r*1.5;i++){px(c,cx+(R()-.5)*r,cy+R()*r*.7,'#c94f88')}
  }

  function tree(c,seed,baseX,height,scale,lean){
    var R=rng(seed);
    var th=Math.max(2,3.2*scale);
    // roots
    for(var i=-4;i<=4;i++) stamp(c,baseX+i*scale*1.2,H-1,Math.max(1,(4-Math.abs(i))*scale*.5),BARK_LO);
    branch(c,R,baseX,H,-Math.PI/2+lean,height*.42,th,4,scale);
  }

  function build(){
    var vw=window.innerWidth, vh=window.innerHeight;
    P = vw<600?4:5;
    W=Math.ceil(vw/P); H=Math.ceil(vh/P);
    cv.width=W; cv.height=H; bg.width=W; bg.height=H;
    cv.style.width=vw+'px'; cv.style.height=vh+'px';
    canopy=[]; var R=rng(77);
    var c=bctx; c.clearRect(0,0,W,H);
    stars=[];
    // Keep the original pixel tree and petals; the Study wallpaper supplies the sky.
    var s = vw<600?0.8:1;
    var mainH=Math.min(H*.84,W*.69);
    tree(c,11,Math.round(W*(vw<600?.89:.975)),mainH,s,-0.22);
    if(vw>=760) tree(c,23,Math.round(W*.013),mainH*.71,s*.8,0.28);
    if(petals.length===0) seed();
    draw();
  }

  function spawn(fromTop){
    var p={};
    if(!fromTop && canopy.length){var c=canopy[Math.random()*canopy.length|0]; p.x=c[0]; p.y=c[1];}
    else {p.x=Math.random()*W*1.1; p.y=-3;}
    p.vy=.10+Math.random()*.14; p.vx=-(.04+Math.random()*.14);
    p.ph=Math.random()*6.28; p.amp=.15+Math.random()*.3; p.f=Math.random()*3|0; p.ft=0;
    p.col=Math.random()<.5?0:1;
    return p;
  }
  function seed(){
    petals=[]; var n=Math.round(Math.min(37,W*H/820));
    for(var i=0;i<n;i++){var p=spawn(Math.random()<.35); p.y=Math.random()*H; petals.push(p)}
  }
  var SPR=[[[0,0],[1,0],[0,1],[1,1],[2,1],[1,2],[2,2]],[[0,1],[1,1],[2,1]],[[1,0],[0,1],[1,1],[0,2]]];
  var PC=[['#ffd3e6','#f78fbb'],['#ffb3d3','#e4689e']];
  function drawPetal(p,alpha){
    var s=SPR[p.f], cols=PC[p.col];
    ctx.globalAlpha=alpha==null?1:alpha;
    for(var i=0;i<s.length;i++){ctx.fillStyle=i===s.length-1?cols[1]:cols[0]; ctx.fillRect((p.x+s[i][0])|0,(p.y+s[i][1])|0,1,1)}
    ctx.globalAlpha=1;
  }
  function draw(){
    ctx.clearRect(0,0,W,H);
    ctx.drawImage(bg,0,0);
    // twinkle
    for(var i=0;i<stars.length;i+=7){var s=stars[i]; if(Math.sin(t*.03+s[2]*40)>.85){ctx.fillStyle='#ffffff';ctx.fillRect(s[0],s[1],1,1)}}
    if(!enabled) return;
    for(var j=0;j<fallen.length;j++){var f=fallen[j]; drawPetal(f,Math.max(0,f.life/180))}
    for(var k=0;k<petals.length;k++) drawPetal(petals[k]);
  }
  function step(){
    t++;
    var gust=Math.sin(t*.004)*.12;
    for(var i=0;i<petals.length;i++){
      var p=petals[i];
      p.ph+=.04; p.x+=p.vx+gust+Math.sin(p.ph)*p.amp*.5; p.y+=p.vy+Math.cos(p.ph*1.3)*.04;
      if(++p.ft>14+(i%9)){p.ft=0;p.f=(p.f+1)%3}
      if(p.y>H-3-(i%3)){ if(fallen.length<60){p.life=180; fallen.push({x:p.x,y:p.y,f:0,col:p.col,life:180})} petals[i]=spawn(Math.random()<.25) }
      else if(p.x<-6) petals[i]=spawn(true);
    }
    for(var j=fallen.length-1;j>=0;j--){ if(--fallen[j].life<=0) fallen.splice(j,1) }
    draw();
    raf=requestAnimationFrame(step);
  }
  function start(){ if(!raf && enabled) raf=requestAnimationFrame(step) }
  function stop(){ if(raf){cancelAnimationFrame(raf); raf=null} draw() }

  var rt; window.addEventListener('resize',function(){clearTimeout(rt); rt=setTimeout(function(){petals=[];fallen=[];build()},150)});
  build();
  if(enabled && !reduce) start(); else draw();

  window.StudySakura={
    isOn:function(){return enabled},
    set:function(on, persist=true){enabled=on&&!reduce; if(persist){try{localStorage.setItem('ccbg-sakura-preview-petals',on?'on':'off')}catch(e){}}
      if(enabled){ start() } else stop(); }
  };
})();


const petalBtn=document.getElementById('petalBtn'), motion=matchMedia('(prefers-reduced-motion: reduce)'), focusSwitch=document.getElementById('focusMode');let resumePetals=false;
function petalState(){petalBtn.setAttribute('aria-pressed', String(StudySakura.isOn()));petalBtn.textContent=StudySakura.isOn()?'Petals on':'Petals off';}
petalBtn.addEventListener('click',()=>{if(document.body.classList.contains('focused'))return;StudySakura.set(!StudySakura.isOn());petalState();});
focusSwitch.addEventListener('click',()=>{if(document.body.classList.contains('focused')){resumePetals=StudySakura.isOn();if(resumePetals)StudySakura.set(false,false);petalBtn.hidden=true;}else{petalBtn.hidden=false;if(resumePetals)StudySakura.set(true,false);}petalState();});
if(motion.matches){petalBtn.disabled=true;petalBtn.title='Animations follow your reduced-motion setting.';}petalState();
