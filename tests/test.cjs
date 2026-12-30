const assert=require('node:assert/strict')
const src=require('fs').readFileSync('dist/index.html','utf8').split('<script id="engine">')[1].split('</script>')[0]
eval(src+`
let testSeed=113
function random(){testSeed=(Math.imul(testSeed,1664525)+1013904223)>>>0;return testSeed/4294967296}
const make=(a=[],c=[])=>{let b=new Uint8Array(121);for(let i of a)b[i]=1;for(let i of c)b[i]=2;return b}
assert.equal(windows5.length,252)
assert.deepEqual(score(make(points)),[0,252,1.5])
assert.deepEqual(score(make()),[0,0,1.5])
assert.deepEqual(score(make([],[0,1,2,3,4])),[0,0,2.5])
assert.equal(margin(make(),1),-1.5)
assert.equal(margin(make(),2),1.5)
assert.equal(margin(make([0,1,2,3,4]),1),-0.5)
assert.equal(margin(make([0,1,2,3,4,5]),1),0.5)
assert.equal(score(make(points.slice(0,11)))[1],7)
assert.equal(score(make([36,48,60,72,84,40,50,70,80]))[1],2)
const go=(a,c,i)=>play(make(a,c),1,i,new Set())
assert.deepEqual(go([57,58,62,63,49],[59,61],60).taken,[59,61])
assert.deepEqual(go([57,58,62,63,49],[59,61,48,70],60).taken,[61])
assert.equal(go([],[58,59,61,62],60),undefined)
assert.ok(go([49,71],[58,59,61,62],60))
assert.equal(play(make(),1,0,new Set([make([0]).join('')])),undefined)
const preview=go([0,1],[57,58,49],59)
const previous=new Set([make([0,1],[57,58,49]).join('')])
assert(previewThreat(preview,previous))
assert.equal(previous.size,1)
assert(!previewThreat(go([48,70],[57,58,49],59),previous))
assert(!previewThreat(go([0,1],[57,58,49],120),previous))
const forbidden=new Set(legal(preview.b,2,previous).filter(m=>m.taken.includes(59)).map(m=>m.key))
assert(!previewThreat(preview,forbidden))
const danger=make([57,58,62,63,49],[59,61])
assert.deepEqual([...threatenedStones(danger,new Set())].filter(i=>danger[i]===2).sort(),[59,61])
assert(!threatenedStones(make([57,58,62,63,49],[59,61,48,70]),new Set()).has(59))
const blocked=new Set(legal(danger,1,new Set()).filter(m=>m.taken.length).map(m=>m.key))
assert(!threatenedStones(danger,blocked).has(59))
assert(threatenedStones(make([59,61],[57,58,62,63,49]),new Set()).has(59))
for(let trial=0;trial<20;trial++){
 let b=make(),seen=new Set([b.join('')]),p=1,pass=0
 while(!pass||pass<2){
 const moves=legal(b,p,seen)
 if(!moves.length)pass++
 else{
 pass=0
 const m=moves[Math.floor(random()*moves.length)]
 b=m.b;seen.add(m.key)
 const s=state(b)
 for(const j of points)if(b[j])assert.ok(!trapped(b,s,j,3-b[j]))
 }
 p=3-p
 }
}
console.log('all checks passed')
`)
