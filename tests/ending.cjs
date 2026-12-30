const fs=require('fs'),src=fs.readFileSync('dist/index.html','utf8').split('<script id="engine">')[1].split('</script>')[0]
eval(src+`
let testSeed=113
function random(){testSeed=(Math.imul(testSeed,1664525)+1013904223)>>>0;return testSeed/4294967296}
;(async()=>{
let verified=0
for(let j=0;j<16;j++){
 let b=new Uint8Array(121),p=1,h=new Set([b.join('')])
 for(let n=0;n<160;n++){
 const moves=legal(b,p,h)
 if(moves.length&&b.filter(x=>!x).length<=5){
 const {api,ptr,n:len}=await engineFor(h)
 const proof=api.fixed_winner(ptr,len,p)
 const exhaustive=verifyEnding(b,p,new Set(h),{left:200000})
 if(proof!==exhaustive)throw Error('winner proof mismatch')
 const result=solve(b,p,new Set(h),-Infinity,Infinity,false,{left:100000})
 const stats={},i=await accelerated(b,p,h,500,stats)
 if(result&&!stats.playouts){
 if(result.i!==i)throw Error('end mismatch')
 verified++;break
 }
 }
 if(moves.length){const m=moves[Math.floor(random()*moves.length)];h.add(m.key);b=m.b}
 p=3-p
 }
}
console.log({verified})
})()
`)
