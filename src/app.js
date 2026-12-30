const $=id=>document.getElementById(id),board=$('board'),ctx=board.getContext('2d'),paper=document.createElement('canvas')
const workerURL=URL.createObjectURL(new Blob([$('engine').textContent+'\nonmessage=think'],{type:'text/javascript'}))
let historyList,controllers,seen,current,player,over,pass,job,timer,mark=-1,hover=-1,paused=false,hints=false
let showDanger=false,threats=new Set()
function refreshThreats(){
 threats=showDanger&&!over?threatenedStones(current.b,seen):new Set()
}
$('danger').onclick=()=>{
 showDanger=!showDanger
 $('danger').setAttribute('aria-checked',String(showDanger))
 refreshThreats();paint()
}
function cancel(){
 clearTimeout(timer)
 if(job)job.terminate()
 job=null;mark=hover=-1
}
function isBot(side=player){return controllers[side]==='bot'}
function sameMode(){return controllers[1]===controllers[2]}
function openNewGame(){
 const form=$('settings')
 form.elements.black.value=controllers[1]
 form.elements.white.value=controllers[2]
 $('newgame').showModal()
}
$('settings').onsubmit=e=>{
 e.preventDefault()
 const fields=e.currentTarget.elements
 start(fields.black.value,fields.white.value)
}
function start(black='human',white='bot'){
 $('newgame').close()
 controllers=[null,black,white]
 historyList=[{b:new Uint8Array(121),key:'0'.repeat(121),i:-1,p:2}]
 run()
}
function back(){
 let n=historyList.length-1
 if(!n)return
 if(!sameMode())while(n>0&&isBot(historyList[n].p))n--
 historyList.length=Math.max(1,n)
 run(true)
}
function run(stop=false){
 cancel()
 hints=false
 current=historyList.at(-1)
 seen=new Set(historyList.map(m=>m.key))
 player=3-current.p;pass=0
 over=!current.b.includes(0)
 if(!over&&!legal(current.b,player,seen,true).length){
  pass=player;player=3-player
  over=!legal(current.b,player,seen,true).length
 }
 paused=stop&&isBot()&&!over
 const automatic=sameMode()&&isBot()
 const side=player===1?'黑方':'白方'
 const status=paused?'已暂停':automatic?side+'思考中':sameMode()?side+'落子':isBot()?'电脑思考中':'轮到你'
 const v=score(current.b)
 $('count').textContent='第 '+(historyList.length-(over?1:0))+' 手'
 $('turn').textContent=over?(v[1]===v[2]?'和棋':v[1]>v[2]?'黑方胜':'白方胜'):
 (pass?(pass===1?'黑':'白')+'方停着 · ':'')+status
 document.querySelectorAll('.row').forEach((el,j)=>{
  el.classList.toggle('active',!over&&player===j+1)
  el.querySelector('b').textContent=isBot(j+1)?'电脑':sameMode()?'玩家':'你'
  el.querySelector('strong').textContent=v[j+1]
 })
 $('undo').disabled=historyList.length===1
 $('resume').hidden=over||(!paused&&!automatic)
 $('resume').textContent=paused?'继续':'暂停'
 $('hint').hidden=!$('resume').hidden
 $('hint').disabled=over||isBot()
 board.style.cursor=over||isBot()?'default':'pointer'
 refreshThreats();paint();analyze()
}
function suggest(){
 if(over||isBot())return
 hints=!hints
 cancel();paint()
 analyze()
}
function analyze(){
 $('hint').setAttribute('aria-pressed',hints)
 $('hint').querySelector('span').textContent=hints?'计算中…':'AI 推荐'
 if(over||paused||job||(!isBot()&&!hints))return
 const t=performance.now(),w=job=new Worker(workerURL)
 w.onmessage=e=>{
  if(job!==w)return
  w.terminate()
  if(!isBot()){job=null;mark=e.data;$('hint').querySelector('span').textContent='隐藏推荐';paint()}
  else timer=setTimeout(()=>{if(job===w)put(e.data)},Math.max(0,520-performance.now()+t))
 }
 w.postMessage([current.b,player,seen])
}
function put(i){
 const m=play(current.b,player,i,seen)
 if(m){historyList.push(m);run()}
}
function locate(e){
 const r=board.getBoundingClientRect(),x=(e.clientX-r.left)*12/r.width-1,y=(e.clientY-r.top)*12/r.height-1
 return Math.hypot(x-Math.round(x),y-Math.round(y))<.49?at(Math.round(x),Math.round(y)):-1
}
board.onclick=e=>{if(!over&&!isBot())put(locate(e))}
board.onpointerdown=e=>{
 if(e.pointerType==='touch'&&showDanger&&e.isPrimary&&!over&&!isBot()){
  hover=locate(e);paint()
 }
}
board.onpointerup=board.onpointercancel=e=>{
 if(e.pointerType==='touch'&&hover!==-1){hover=-1;paint()}
}
board.onpointermove=e=>{
 if(over||isBot()||(e.pointerType==='touch'&&(!showDanger||!e.isPrimary)))return
 const i=locate(e)
 if(hover!==i){hover=i;paint()}
}
board.onpointerleave=()=>{hover=-1;paint()}
document.onkeydown=e=>{
 if(document.querySelector('dialog[open]'))return
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();back();return}
 if(over||isBot()||e.target!==board)return
 if(e.key==='Enter'){put(hover);return}
 const delta={ArrowRight:[1,0],ArrowLeft:[-1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key]
 if(delta){e.preventDefault();const j=hover<0?60:at(hover%11+delta[0],(hover/11|0)+delta[1]);if(j>=0)hover=j;paint()}
}
let seed=182
function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
function dot(c,x,y,r,f){
 c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=f;c.fill()
}
function gradient(g,colors){colors.forEach((s,i)=>g.addColorStop(i/(colors.length-1),s));return g}
function wood(){
 seed=123
 const n=board.width=board.height=paper.width=paper.height=Math.round(board.clientWidth*Math.max(2,devicePixelRatio))
 const c=paper.getContext('2d')
 c.scale(n/1200,n/1200)
 c.fillStyle=gradient(c.createLinearGradient(0,0,960,1250),['#e6af68','#f6d396','#eabd7a','#f2c988','#d89b52'])
 c.fillRect(0,0,1200,1200)
 for(let k=0;k<3300;k++){
  let y=rand()*1280-40
  c.beginPath();c.moveTo(0,y)
  for(let x=0;x<=1200;x+=10)c.lineTo(x,y+5*Math.sin(x/137+y/38)+11*Math.sin(x/430+y/73)+rand()*1.4)
  c.strokeStyle=rand()<.5?'#7138080a':'#fffade19';c.lineWidth=rand()**5*7+.5;c.stroke()
 }
 for(const [d,w,col] of [[3,6,'#ffefbfaa'],[25,2,'#93591c88'],[31,1,'#fff0baa6']]){
  c.beginPath();c.roundRect(d,d,1200-2*d,1200-2*d,18);c.strokeStyle=col;c.lineWidth=w;c.stroke()
 }
 c.strokeStyle='#563414';c.lineWidth=2
 for(let v=100;v<=1100;v+=100){
  c.beginPath();c.moveTo(v,100);c.lineTo(v,1100);c.moveTo(100,v);c.lineTo(1100,v);c.stroke()
 }
 for(const [x,y] of [[3,3],[9,3],[6,6],[3,9],[9,9]])dot(c,x*100,y*100,8,'#4c2b10')
}
function paint(){
 ctx.setTransform(1,0,0,1,0,0);ctx.drawImage(paper,0,0)
 ctx.scale(board.width/1200,board.width/1200)
 for(const i of points){
  const x=100*(i%11+1),y=100*((i/11|0)+1),p=current.b[i]
  if(!p&&i===mark){
   dot(ctx,x,y,34,'#fff6cf99');ctx.strokeStyle='#b72e17';ctx.lineWidth=6;ctx.stroke();dot(ctx,x,y,10,'#b72e17')
  }
  if(!p&&i!==hover)continue
  const preview=p?null:play(current.b,player,i,seen)
  if(!p&&!preview){
   ctx.strokeStyle='#b12c17';ctx.lineWidth=6;ctx.beginPath();ctx.moveTo(x-16,y-16);ctx.lineTo(x+16,y+16);ctx.moveTo(x-16,y+16);ctx.lineTo(x+16,y-16);ctx.stroke();continue
  }
  ctx.save()
  if(!p)ctx.globalAlpha=.4
  ctx.shadowColor='#36180088';ctx.shadowBlur=board.width/120;ctx.shadowOffsetY=board.width/160
  dot(ctx,x,y,44,gradient(ctx.createRadialGradient(x-14,y-18,1,x-5,y-7,53),(p||player)===1?['#777674','#383736','#1c1c1b','#090909','#393733']:['#fff','#fffefa','#f4f3ed','#d4cec3','#b9b2a5']))
  ctx.restore()
  if(threats.has(i)||(preview&&showDanger&&previewThreat(preview,seen))){
   ctx.save()
   ctx.strokeStyle=p===1?'#ff9971':'#be321c';ctx.lineWidth=p?6:8
   ctx.beginPath()
   for(let k=0;k<4;k++){
    const a=k*Math.PI/2
    ctx.moveTo(x+32*Math.cos(a-.56),y+32*Math.sin(a-.56))
    ctx.arc(x,y,32,a-.56,a+.56)
   }
   ctx.stroke();ctx.restore()
  }
  if(i===current.i)dot(ctx,x,y,8,p===1?'#ff7651':'#ba331d')
 }
}
function landscape(c,mini){
 const w=c.clientWidth,h=c.clientHeight
 if(!w||!h)return
 c.width=w*2;c.height=h*2
 const a=c.getContext('2d');a.scale(2,2)
 seed=mini?45:67
 if(mini){
  dot(a,w*.68,h*.31,Math.min(w*.082,h*.19),'#c34a32')
  a.strokeStyle='#423d32';a.lineWidth=1.3
  for(const [x,y,r] of [[.28,.27,8],[.37,.18,6],[.43,.32,5]]){
   a.beginPath();a.moveTo(w*x-r,h*y-r*.45);a.quadraticCurveTo(w*x,h*y-r*.2,w*x,h*y+2);a.quadraticCurveTo(w*x+2,h*y-r*.55,w*x+r,h*y-r*.6);a.stroke()
  }
 }
 for(let k=0;k<5;k++){
  let noise=0
  const f=mini?1:2,base=mini?.54+k*.097:.73+k*.067
  const g=a.createLinearGradient(0,h*(base-.2),0,h*(base+.09))
  g.addColorStop(0,mini?'#343e39':'#887756');g.addColorStop(1,'#b8b29b00')
  a.fillStyle=g
  for(let x=0;x<w;x+=.5){
   const t=x/w
   noise=.93*noise+rand()-.5
   const y=h*(base+.092*Math.sin(t*9*f+k*4)+.039*Math.sin(t*23*f+k*3)+.019*Math.cos(t*51*f+k)+.009*Math.sin(t*135*f)+ (mini?0:.26*Math.sin(t*3.14)))+noise
   a.globalAlpha=(mini?.42+k*.117:.17)*(.75+rand()*.25)*(mini?Math.min(1,t*6,(1-t)*6):1)
   a.fillRect(x,y,.6,h)
  }
 }
}
function resize(){wood();landscape($('land'),false);landscape($('art'),true);if(current)paint()}
window.onresize=resize
resize();start()
