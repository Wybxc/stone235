// Each entry lists the other two intersections of a triple through i.
const triples=points.map(()=>[])
for(const l of lines)for(let k=2;k<l.length;k++){
 const a=l[k-2],b=l[k-1],c=l[k]
 triples[a].push(b,c);triples[b].push(a,c);triples[c].push(a,b)
}
const coverage=points.map(i=>windows5.filter(w=>w.includes(i)).length)
function forms(b,i,p){
 const a=triples[i]
 for(let j=0;j<a.length;j+=2)if(b[a[j]]===p&&b[a[j+1]]===p)return true
 return false
}
// Two permanent attackers and no possible saving triple, even after captures.
function reserved(b,s,i,p){
 let locked=false
 for(const [a,c] of pairs[i])if(b[a]===p&&b[c]===p&&s[a]===2&&s[c]===2){locked=true;break}
 if(!locked)return false
 const t=triples[i]
 for(let k=0;k<t.length;k+=2){
  const a=t[k],c=t[k+1]
  if(!(b[a]===p&&s[a]===2)&&!(b[c]===p&&s[c]===2))return false
 }
 return true
}
function localPolicy(b,i,p){
 const q=3-p
 let own=0,opp=0
 for(const j of near[i]){
  if(b[j]===p)own++
  if(b[j]===q)opp++
 }
 return coverage[i]*.24+own*1.35+Math.min(opp,2)*.95+
  (own>1&&forms(b,i,p)?4:0)+(opp>1&&forms(b,i,q)?3:0)
}
// Estimate how much each contested intersection can swing the final score.
const bonus=[0,.08,.32,1.35,5]
function priorities(b,p){
 const s=state(b),q=3-p,prob=new Float64Array(121),gain=new Float64Array(121)
 for(const i of points){
  if(b[i])prob[i]=b[i]===p?1:0
  else if(reserved(b,s,i,p))prob[i]=1
  else if(reserved(b,s,i,q))prob[i]=0
  else{
   let x=0
   for(const j of near[i])if(b[j])x+=(b[j]===p?1:-1)*(s[j]===2?1:.55)
   prob[i]=.5+.32*Math.tanh(x*.5)
  }
 }
 for(const w of windows5){
  let a=1,c=1,own=0,opp=0
  for(const i of w){a*=prob[i];c*=1-prob[i];own+=prob[i]===1;opp+=prob[i]===0}
  for(const i of w)if(prob[i]>0&&prob[i]<1)gain[i]+=a/prob[i]+c/(1-prob[i])+(!opp?bonus[own]:0)+(!own?bonus[opp]*.95:0)
 }
 for(const i of points)if(!b[i]){
  if(prob[i]===1||prob[i]===0){gain[i]=-50;continue}
  let save=0,attack=0
  for(const j of near[i]){
   if(b[j]===p&&s[j]<2&&formsAfter(b,j,i,p))save++
   if(b[j]===q&&s[j]<2){
    const k=j+j-i
    if(near[j].includes(k)&&b[k]===p&&s[k])attack++
   }
  }
  gain[i]=Math.round((localPolicy(b,i,p)+gain[i]*1.55+save*2.2+attack*3)*1e8)/1e8
 }
 return gain
}
function formsAfter(b,j,i,p){
 const a=triples[j]
 for(let k=0;k<a.length;k+=2)if((a[k]===i&&b[a[k+1]]===p)||(a[k+1]===i&&b[a[k]]===p))return true
 return false
}
function margin(b,p){
 const v=score(b)
 return v[p]-v[3-p]
}
// Sample a few moves, then try every remaining point before declaring a pass.
const ITERATIONS=65536
function searchSeed(seen,p){
 let x=p
 for(const key of seen)for(let i=0;i<121;i++)x=Math.imul(x^key.charCodeAt(i),16777619)
 return (x>>>0)||1
}
function rollout(b,p,seen,root,random){
 const free=points.filter(i=>!b[i])
 let passed=false,s=state(b)
 for(let step=0;free.length&&step<190;step++){
  let move
  for(let n=free.length;n>0;n--){
   let best=-Infinity,idx=0
   for(let j=0;j<Math.min(7,n);j++){
    const k=j+Math.floor(random()*(n-j)),i=free[k]
    free[k]=free[j];free[j]=i
    const v=reserved(b,s,i,p)?-60:reserved(b,s,i,3-p)?-90:localPolicy(b,i,p)+random()*3
    if(v>best){best=v;idx=j}
   }
   const i=free[idx]
   move=simulate(b,s,p,i,seen)
   if(move){
    free[idx]=free[free.length-1];free.pop()
    for(const j of move.taken.sort((a,b)=>a-b))free.push(j)
    break
   }
   free[idx]=free[n-1];free[n-1]=i
  }
  if(!move&&passed)break
  passed=!move
  if(move){seen.add(move.key);b=move.b;s=move.s}
  p=3-p
  if(step===189)return null
 }
 return margin(b,root)
}
function branch(b,p,key=null,i=-1,prior=1,pass=false){
 return {b,p,key,i,prior,pass,visits:0,sum:0,kids:[],order:null,end:!b.includes(0)}
}
function descend(t,seen){
 if(!t.order){
  const g=priorities(t.b,t.p)
  t.order=points.filter(i=>!t.b[i]).sort((a,b)=>g[b]-g[a])
  t.top=g[t.order[0]];t.g=g;t.next=0
 }
 // Progressive widening keeps replies deep while allowing lower-ranked moves.
 if(t.kids.length<2+Math.sqrt(t.visits)*.78){
  while(t.next<t.order.length){
   const i=t.order[t.next++],m=play(t.b,t.p,i,seen)
   if(!m)continue
   if(!t.kids.length)t.top=t.g[i]
   const prior=Math.round((.06+.94*Math.exp((t.g[i]-t.top)/3.5))*1e10)/1e10
   const child=branch(m.b,3-t.p,m.key,i,prior)
   t.kids.push(child);return child
  }
  if(!t.kids.length){
   if(t.pass){t.end=true;return null}
   t.kids.push(branch(t.b,3-t.p,null,-1,1,true))
  }
 }
 let best=-Infinity,pick
 const explore=Math.sqrt(t.visits+1)*1.1
 for(const c of t.kids){
  const u=c.sum/(c.visits||1)+explore*c.prior/(1+c.visits)
  if(u>best){best=u;pick=c}
 }
 return pick
}
// Exact search for small endings. A capture can reopen the board, so bound node count.
function solve(b,p,seen,alpha,beta,pass,limit,depth=0){
 if(depth>32||limit.left--<=0)return null
 let best=-Infinity,i=-1
 for(const j of points)if(!b[j]){
  const m=play(b,p,j,seen)
  if(!m)continue
  seen.add(m.key)
  const r=solve(m.b,3-p,seen,-beta,-alpha,false,limit,depth+1)
  seen.delete(m.key)
  if(!r)return null
  if(-r.value>best){best=-r.value;i=j}
  alpha=Math.max(alpha,best)
  if(alpha>=beta)break
 }
 if(i>=0)return {value:best,i}
 if(pass||!b.includes(0))return {value:margin(b,p),i}
 const r=solve(b,3-p,seen,-beta,-alpha,true,limit,depth+1)
 return r&&{value:-r.value,i}
}
function choose(b,p,seen,iterations=ITERATIONS,stats=null){
 let x=searchSeed(seen,p)
 function random(){x^=x<<13;x^=x>>>17;x^=x<<5;return (x>>>0)/4294967296}
 const free=b.reduce((n,x)=>n+!x,0)
 if(free<=7){
  const exact=solve(b,p,new Set(seen),-Infinity,Infinity,false,{left:100000})
  if(exact){if(stats)stats.exact=exact.value;return exact.i}
 }
 const root=branch(b,p)
 const scale=Math.max(4,Math.sqrt(free)*2)
 for(let step=0;step<iterations;step++){
  const track=new Set(seen),path=[root]
  let t=root
  while(!t.end){
   const child=descend(t,track)
   if(!child)break
   t=child;path.push(t)
   if(t.key)track.add(t.key)
   if(!t.visits)break
  }
  const diff=t.end?margin(t.b,p):rollout(t.b,t.p,track,p,random)
  if(diff===null)continue
  const reward=Math.round((.72*Math.tanh(diff/scale)+.28*Math.sign(diff))*1e10)/1e10
  for(const node of path){
   node.visits++
   // Each child stores utility from the perspective of the player who moved.
   node.sum+=node.p===p?-reward:reward
  }
 }
 root.kids.sort((a,b)=>b.visits-a.visits||b.prior-a.prior)
 if(stats){stats.playouts=root.visits;stats.top=root.kids.slice(0,5).map(c=>[c.i,c.visits])}
 return root.kids[0]?.i
}
// On a legal board only new attackers can cause captures. After removals,
// opposing attacks can only weaken and all previously live friendly stones stay live.
function simulate(b,s,p,i,seen){
 const q=3-p,t=b.slice(),u=s.slice()
 t[i]=p
 const active=[i]
 for(const j of near[i])if(b[j]===p){
  u[i]=1
  if(!s[j]){u[j]=1;active.push(j)}
 }
 const a=triples[i]
 for(let k=0;k<a.length;k+=2)if(b[a[k]]===p&&b[a[k+1]]===p)u[i]=u[a[k]]=u[a[k+1]]=2
 const taken=[]
 if(u[i])for(const j of active)for(const c of near[j]){
  if(t[c]!==q||u[c]===2)continue
  const d=c+c-j
  if(t[d]===p&&u[d]&&near[c].includes(d))taken.push(c)
 }
 for(const j of taken){t[j]=0;u[j]=0}
 for(const j of taken)for(const c of near[j])if(t[c]===q&&u[c]===1){
  u[c]=0
  for(const d of near[c])if(t[d]===q){u[c]=1;break}
 }
 if(trapped(t,u,i,q))return
 const key=t.join('')
 if(!seen.has(key))return {b:t,s:u,key,taken:taken.length>1?[...new Set(taken)]:taken}
}
