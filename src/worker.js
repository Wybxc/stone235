const wasmBytes='{{wasm}}'
async function accelerated(b,p,seen,iterations=ITERATIONS,stats=null){
 const {instance}=await WebAssembly.instantiate(Uint8Array.from(atob(wasmBytes),c=>c.charCodeAt(0)))
 const api=instance.exports,n=seen.size,ptr=api.alloc(n)
 const data=new Uint8Array(api.memory.buffer,ptr,n*121)
 let offset=0
 for(const key of seen)for(let j=0;j<121;j++)data[offset++]=key.charCodeAt(j)-48
 const packed=api.choose(ptr,n,p,iterations,searchSeed(seen,p))
 const i=packed&255
 if(!play(b,p,i,seen))throw Error('Invalid engine move')
 if(stats)stats.playouts=packed>>>8
 return i
}
async function think(e){
 try{postMessage(await accelerated(...e.data))}
 catch(err){console.warn('WASM unavailable',err);postMessage(choose(...e.data))}
}
