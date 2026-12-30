const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome'})
 try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(process.argv[2]||pathToFileURL('dist/index.html').href)
  assert.equal(await page.getAttribute('header a','href'),'https://github.com/Wybxc/stone235')
  assert.equal(await page.locator('#strategy h3').count(),7)
  assert.equal(await page.locator('#strategy h4').count(),11)
  for(const width of [320,375,390,768,1280]){
   await page.setViewportSize({width,height:800})
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('h1').offsetHeight<55))
   await page.getByRole('button',{name:'棋理'}).click()
   await page.selectOption('#chapters','0')
   assert.ok(await page.evaluate(()=>[...document.querySelectorAll('#strategy article,#strategy .head')].every(x=>x.scrollWidth<=x.clientWidth)))
   for(let i=1;i<7;i++){
    await page.selectOption('#chapters',String(i))
    assert.ok(await page.locator('#strategy h3').nth(i).evaluate(h=>{
     const a=h.parentElement.getBoundingClientRect(),r=h.getBoundingClientRect()
     return r.top>=a.top-1&&r.bottom<=a.bottom
    }))
   }
   await page.keyboard.press('Escape')
   await page.getByRole('button',{name:'规则'}).click()
   await page.click('#rules button')
  }
  assert.deepEqual(errors,[])
  console.log('Seven chapters, navigation and header passed at five widths')
 }finally{await browser.close()}
})()
