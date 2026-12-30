const wasmBytes='{{wasm}}'
async function engineFor(seen){
 const {instance}=await WebAssembly.instantiate(Uint8Array.from(atob(wasmBytes),c=>c.charCodeAt(0)))
 const api=instance.exports,n=seen.size,ptr=api.alloc(n)
 const data=new Uint8Array(api.memory.buffer,ptr,n*121)
 let offset=0
 for(const key of seen)for(let j=0;j<121;j++)data[offset++]=key.charCodeAt(j)-48
 return {api,ptr,n}
}
async function accelerated(b,p,seen,iterations=ITERATIONS,stats=null){
 const {api,ptr,n}=await engineFor(seen)
 const packed=api.choose(ptr,n,p,iterations,searchSeed(seen,p))
 const i=packed&255
 if(!play(b,p,i,seen))throw Error('Invalid engine move')
 if(stats)stats.playouts=packed>>>8
 return i
}
// Smaller exhaustive fallback for browsers without WebAssembly.
function verifyEnding(b,p,seen,budget={left:4000},depth=0){
 if(--budget.left<0||depth>=24)return 0
 let moves=legal(b,p,seen)
 if(!moves.length)moves=legal(b,3-p,seen)
 if(!moves.length){
  const v=score(b)
  return v[1]>v[2]?1:2
 }
 let winner=0
 for(const m of moves){
  seen.add(m.key)
  const w=verifyEnding(m.b,3-m.p,seen,budget,depth+1)
  seen.delete(m.key)
  if(!w||winner&&w!==winner)return 0
  winner=w
 }
 return winner
}
async function think(e){
 if(e.data.type==='finish'){
  const {b,p,seen}=e.data
  try{
   const {api,ptr,n}=await engineFor(seen)
   postMessage(api.fixed_winner(ptr,n,p))
  }catch{
   postMessage(b.filter(x=>!x).length<=8?verifyEnding(b,p,seen):0)
  }
  return
 }
 try{postMessage(await accelerated(...e.data))}
 catch(err){console.warn('WASM unavailable',err);postMessage(choose(...e.data))}
}
