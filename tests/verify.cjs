const fs=require('fs'),src=fs.readFileSync('dist/index.html','utf8').split('<script id="engine">')[1].split('</script>')[0]
const api=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('.build/test.wasm')),{env:{now:()=>performance.now()}}).exports
const ptr=api.alloc(200),buf=new Uint8Array(api.memory.buffer,ptr,24200)
eval(src+`
let testSeed=113
function random(){testSeed=(Math.imul(testSeed,1664525)+1013904223)>>>0;return testSeed/4294967296}
let count=0,cap=0
for(let j=0;j<20;j++){
 let b=new Uint8Array(121),p=1,seen=new Set([b.join('')])
 for(let n=0;n<150;n++){
 const moves=[];let off=0;for(const key of seen){buf.set(Array.from(key,Number),off);off+=121}
 buf.set(new Uint8Array(121))
 if(api.check(ptr,seen.size,p,121)!==2*margin(b,p))throw Error('score')
 for(const i of points)if(!b[i]){
  buf.set(new Uint8Array(121))
  const x=play(b,p,i,seen),y=api.check(ptr,seen.size,p,i)
  if(!!x!==!!y||x&&x.key!==buf.slice(0,121).join(''))throw Error('mismatch '+[j,n,i])
  if(x){
   moves.push(x);cap+=x.taken.length
   buf.set(b,121*seen.size)
   if(api.check(ptr,seen.size+1,p,i))throw Error('repeat')
  }
  count++
 }
 if(moves.length){const m=moves[Math.floor(random()*moves.length)];seen.add(m.key);b=m.b}
 p=3-p
 }
}
console.log({count,cap})
`)
