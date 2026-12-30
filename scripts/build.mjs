import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const testing = process.argv.includes('--test')
const target = 'wasm32-unknown-unknown'
const binary = testing ? '.build/test.wasm' : '.build/core.wasm'
mkdirSync('.build', {recursive:true})
if(process.env.CF_PAGES === '1'){
  execFileSync('sh',['scripts/pages.sh'],{stdio:'inherit'})
  process.env.PATH = process.env.HOME+'/.cargo/bin:'+process.env.PATH
  process.env.RUSTUP_TOOLCHAIN = '1.90.0'
}
execFileSync('rustc', [
  '--target',target,'--crate-type','cdylib','-O','-C','strip=symbols','-C','lto=fat',
  ...(testing ? ['--cfg','testing'] : []),'engine/core.rs','-o',binary
],{stdio:'inherit'})
const bytes = readFileSync(binary)
if(!WebAssembly.validate(bytes)) throw new Error('Invalid WASM module')
if(!testing){
  const read = file => readFileSync('src/'+file,'utf8')
  const bridge = read('worker.js').replace('{{wasm}}',bytes.toString('base64'))
  const parts = {
    styles:read('style.css'),
    strategy:read('strategy.html'),
    engine:read('rules.js')+read('search.js')+bridge,
    app:read('app.js')
  }
  const html = read('index.html').replace(/{{(styles|strategy|engine|app)}}/g,(_,key)=>parts[key])
  mkdirSync('dist',{recursive:true})
  const license=readFileSync('LICENSE','utf8')
  writeFileSync('dist/index.html',html+'\n<!--\n'+license+'\n-->\n')
  writeFileSync('dist/LICENSE.txt',license)
  console.log('Built dist/index.html')
}
