const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')

;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const p=await browser.newPage({viewport:{width:390,height:844}})
  const errors=[]
  p.on('pageerror',err=>errors.push(err.message))
  await p.goto(process.argv[2]||pathToFileURL('dist/index.html').href)
  const click=id=>p.click('#'+id)
  const key=k=>p.keyboard.press(k)
  const snapshot=()=>p.evaluate(()=>[current.key,historyList.length,player,over,paused,seen.size,$('turn').textContent])
  assert.deepEqual(await p.locator('strong').allTextContents(),['0','1.5'])
  assert.equal(await p.locator('.row small').last().textContent(),'白方 +1.5')
  assert.ok((await p.locator('#rules li').last().textContent()).includes('五连得分。 每组连续五子得1分，允许重复计数。白方补偿1分，平局白胜。'))
  assert.ok(await p.isDisabled('#review'))
  await click('board')
  await click('review')
  assert.ok(await p.evaluate(()=>!job&&replay.index===1))
  await key('Home')
  await click('board')
  await key('Control+z')
  assert.ok(await p.evaluate(()=>replay.index===0&&historyList.length===2&&!job))
  await key('Escape')
  assert.ok(await p.evaluate(()=>!!job&&replay===null))
  await p.evaluate(()=>{start('bot','bot');run(true);put(60);run(true)})
  await click('review')
  await click('first')
  await click('returnGame')
  assert.ok(await p.evaluate(()=>paused&&!job&&current.i===60))
  // Play a deterministic, legal game, including captures, through to the end.
  const playGame=seed=>p.evaluate(seed=>{
   start('human','human')
   let firstCapture=0
   while(!over&&historyList.length<300){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const a=legal(current.b,player,seen)
    put(a[seed%a.length].i)
    if(!firstCapture&&current.taken.length)firstCapture=historyList.length-1
   }
   if(!over||!firstCapture)throw Error('Expected a completed game with captures')
   return firstCapture
  },seed)
  for(const [seed,scores,winner] of [[7,['22','21.5'],'黑方胜'],[13,['24','24.5'],'白方胜']]){
   await playGame(seed)
   assert.deepEqual(await p.locator('strong').allTextContents(),scores)
   assert.equal(await p.textContent('#turn'),winner)
  }
  const capture=await playGame(99)
  const final=await snapshot()
  await click('danger')
  await click('review')
  await p.locator('#progress').evaluate((slider,n)=>{
   slider.value=n
   slider.dispatchEvent(new Event('input'))
  },capture)
  assert.ok((await p.textContent('#turn')).includes('提'))
  await key('ArrowLeft')
  assert.ok(await p.evaluate(n=>replay.index===n-1,capture))
  await click('next')
  await click('last')
  await click('autoplay')
  await p.waitForFunction(()=>replay.index>=1)
  await click('autoplay')
  assert.ok(await p.evaluate(()=>replay.clock===null))
  await click('first')
  assert.deepEqual(await p.locator('strong').allTextContents(),['0','1.5'])
  await p.setViewportSize({width:1280,height:820})
  await key('End')
  await click('previous')
  await click('autoplay')
  await p.waitForFunction(()=>replay.clock===null)
  await click('returnGame')
  assert.deepEqual(await snapshot(),final)
  assert.deepEqual(errors,[])
  console.log('Replay passed:',final[1]-1,'moves')
 }finally{await browser.close()}
})()
