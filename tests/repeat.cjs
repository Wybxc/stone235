const fs=require('fs'),src=fs.readFileSync('dist/index.html','utf8').split('<script id="engine">')[1].split('</script>')[0]
eval(src+`
let testSeed=113
function random(){testSeed=(Math.imul(testSeed,1664525)+1013904223)>>>0;return testSeed/4294967296}
;(async()=>{
 let b=new Uint8Array(121),p=1,h=new Set([b.join('')]),seed=19
 for(let n=0;n<=105;n++){
 if(n%15===0){
 const a={},c={},d={},v=n%45?512:ITERATIONS
 const i=await accelerated(b,p,h,v,a),j=await accelerated(b,p,h,v,c),k=choose(b,p,h,v,d)
 console.log(n,v,i,j,k,a.playouts,c.playouts,d.playouts)
 if(i!==j||a.playouts!==c.playouts||k!==i||a.playouts!==d.playouts)throw Error('diverged')
 }
 const moves=legal(b,p,h);seed=(Math.imul(seed,1664525)+1013904223)>>>0
 if(moves.length){const m=moves[seed%moves.length];h.add(m.key);b=m.b}
 p=3-p
 }
})()
`)
