const points=Array.from({length:121},(_,i)=>i),axes=[[1,0],[0,1],[1,1],[1,-1]]
const lines=[],pairs=points.map(()=>[]),near=points.map(()=>[])
function at(x,y){return x<0||y<0||x>=11||y>=11?-1:y*11+x}
for(const i of points)for(const [dx,dy] of axes){
 const x=i%11,y=i/11|0,a=at(x-dx,y-dy),b=at(x+dx,y+dy)
 if(a>=0&&b>=0)pairs[i].push([a,b])
 if(a>=0)near[i].push(a)
 if(b>=0)near[i].push(b)
 if(a<0){
  const l=[]
  for(let k=0,j=i;j>=0;j=at(x+dx*++k,y+dy*k))l.push(j)
  if(l.length>=3)lines.push(l)
 }
}
const windows5=lines.flatMap(l=>l.slice(4).map((_,k)=>l.slice(k,k+5)))
function previewThreat(move,seen){
 const after=new Set(seen)
 after.add(move.key)
 for(const j of points)if(!move.b[j]){
  const reply=play(move.b,3-move.p,j,after)
  if(reply?.taken.includes(move.i))return true
 }
 return false
}
function threatenedStones(b,seen){
 const targets=new Set()
 for(const p of [1,2])for(const i of points)if(!b[i]){
  const move=play(b,p,i,seen)
  if(move)for(const captured of move.taken)targets.add(captured)
 }
 return targets
}
function state(b){
 const s=new Uint8Array(121)
 for(const i of points)if(b[i]){
  for(const j of near[i])if(b[j]===b[i]){s[i]=1;break}
 }
 for(const i of points)if(s[i])for(const [a,c] of pairs[i])
  if(b[a]===b[i]&&b[c]===b[i])s[a]=s[i]=s[c]=2
 return s
}
function trapped(b,s,i,p){
 if(s[i]===2)return false
 for(const [a,c] of pairs[i])if(b[a]===p&&b[c]===p&&s[a]&&s[c])return true
 return false
}
function play(b,p,i,seen){
 if(b[i]!==0)return
 const t=b.slice(),q=3-p
 t[i]=p
 let s=state(t),taken=[]
 for(const j of points)if(t[j]===q&&trapped(t,s,j,p))taken.push(j)
 for(const j of taken)t[j]=0
 if(taken.length)s=state(t)
 for(const j of points)if(t[j]===p&&trapped(t,s,j,q))return
 const key=t.join('')
 if(!seen.has(key))return {b:t,key,i,p,taken}
}
const WHITE_BONUS=1.5
function score(b){
 const v=[0,0,WHITE_BONUS]
 for(const w of windows5)if(b[w[0]]&&w.every(i=>b[i]===b[w[0]]))v[b[w[0]]]++
 return v
}
function legal(b,p,seen,one=false){
 const a=[]
 for(const i of points)if(!b[i]){
  const m=play(b,p,i,seen)
  if(m){a.push(m);if(one)break}
 }
 return a
}
