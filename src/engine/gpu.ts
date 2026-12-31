/// <reference types="@webgpu/types" />
import type { PolicyNet } from './generated/stone235'

// Same fixed-point activations and INT8 coefficients as the WASM kernel.
// A thread computes four output channels at 2 intersections.
const kernel = (channels: number, residual: boolean, signed: boolean) => `
@group(0) @binding(0) var<storage,read> x: array<vec4<i32>>;
@group(0) @binding(1) var<storage,read> w: array<vec4<i32>>;
@group(0) @binding(2) var<storage,read_write> outp: array<vec4<i32>>;
${residual ? '@group(0) @binding(3) var<storage,read> skip: array<vec4<i32>>;' : ''}
fn at(board:u32,i:u32)->u32{return board*169u+14u+min(i,120u)+2u*(min(i,120u)/11u);}
fn writePixel(idx:u32,c:u32,v:vec4<i32>){
 let scale=bitcast<vec4<f32>>(w[16u+c]);
 let r=vec4<i32>(floor(vec4<f32>(v)*scale));
 outp[idx]=clamp(r ${residual ? '+skip[idx]' : ''},vec4<i32>(${signed ? -32768 : 0}),vec4<i32>(32767));
}
@compute @workgroup_size(16,4,1)
fn main(@builtin(global_invocation_id) gid:vec3<u32>){
 let c=gid.x;let i=gid.y*2u;
 if(i>=121u){return;}
 let a0=at(gid.z,i+0u)*16u;var s0=w[c];
 let a1=at(gid.z,i+1u)*16u;var s1=w[c];
 for(var j=0u;j<9u;j++){
  let off=(j/3u*13u+j%3u)*16u;
  for(var k=0u;k<${channels / 4}u;k++){
   let pos=32u+(j*${channels / 4}u+k)*64u+c;
   let a=w[pos];let b=w[pos+16u];let d=w[pos+32u];let e=w[pos+48u];
   let q0=x[(a0+off-224u)/16u*${channels / 4}u+k];s0+=a*q0.x+b*q0.y+d*q0.z+e*q0.w;
   let q1=x[(a1+off-224u)/16u*${channels / 4}u+k];s1+=a*q1.x+b*q1.y+d*q1.z+e*q1.w;
  }
 }
 if(i+0u<121u){writePixel(a0+c,c,s0);}
 if(i+1u<121u){writePixel(a1+c,c,s1);}
}`
// Integer F(2x2, 3x3) on the post-ReLU input of a residual layer.
// Fall back to direct convolution when any possible output would not
// fit in a signed 32-bit word before removing the transform scale.
function transformedWeights(raw: Int32Array) {
  const bound = 16384
  for (let o = 0; o < 64; o++) {
    let lo = 0,
      hi = 0
    for (let i = 128 + o; i < raw.length; i += 64) {
      lo -= Math.min(0, raw[i])
      hi += Math.max(0, raw[i])
    }
    if (lo > bound || hi > bound) return
  }
  const out = new Int32Array(128 + 16 * 4096)
  out.set(raw.subarray(0, 128))
  const tile = new Int32Array(12)
  for (let i = 0; i < 4096; i++) {
    for (let j = 0; j < 3; j++) {
      const k = 128 + i + 3 * j * 4096
      const a = raw[k],
        b = raw[k + 4096],
        c = raw[k + 8192]
      tile[4 * j] = 2 * a
      tile[4 * j + 1] = a + b + c
      tile[4 * j + 2] = a - b + c
      tile[4 * j + 3] = 2 * c
    }
    for (let j = 0; j < 4; j++) {
      const a = tile[j],
        b = tile[j + 4],
        c = tile[j + 8],
        k = 128 + i + j * 4096
      out[k] = 2 * a
      out[k + 16384] = a + b + c
      out[k + 32768] = a - b + c
      out[k + 49152] = 2 * c
    }
  }
  return out
}
const tiled = (residual: boolean, signed: boolean) => `
@group(0) @binding(0) var<storage,read> x: array<vec4<i32>>;
@group(0) @binding(1) var<storage,read> w: array<vec4<i32>>;
@group(0) @binding(2) var<storage,read_write> outp: array<vec4<i32>>;
${residual ? '@group(0) @binding(3) var<storage,read> skip: array<vec4<i32>>;' : ''}
var<workgroup> sharedTile: array<vec4<i32>,1024>;
fn pix(n:u32,r:u32,j:u32,c:u32)->vec4<i32>{
 return x[(n*169u+min(12u,r)*13u+min(j,12u))*16u+c];
}
fn transform(n:u32,t:u32,m:u32,c:u32)->vec4<i32>{
 let r=t/6u*2u;let col=t%6u*2u;
 let a=m/4u;let b=m%4u;
 let x0=col+vec4u(0,1,2,1)[b];let x1=col+vec4u(2,2,1,3)[b];
 let y0=r+vec4u(0,1,2,1)[a];let y1=r+vec4u(2,2,1,3)[a];
 let sx=select(-1,1,b==1u);let sy=select(-1,1,a==1u);
 return pix(n,y0,x0,c)+sx*pix(n,y0,x1,c)+sy*(pix(n,y1,x0,c)+sx*pix(n,y1,x1,c));
}
fn row(k:u32,signX:i32)->vec4<i32>{
 return sharedTile[k]+signX*(sharedTile[k+16u]+sharedTile[k+32u]);
}
@compute @workgroup_size(16,16,1)
fn main(@builtin(local_invocation_id) gid:vec3<u32>,@builtin(workgroup_id) wg:vec3<u32>){
 let c=gid.x;let m=gid.y;let n=wg.z;let base=wg.y*4u;
 let s=m*16u+c;
 sharedTile[0u+s]=transform(n,base+0u,m,c);
 sharedTile[256u+s]=transform(n,base+1u,m,c);
 sharedTile[512u+s]=transform(n,base+2u,m,c);
 sharedTile[768u+s]=transform(n,base+3u,m,c);
 workgroupBarrier();
 var s0=vec4i(0);
 var s1=vec4i(0);
 var s2=vec4i(0);
 var s3=vec4i(0);
 for(var j=0u;j<16u;j++){
   let pos=32u+m*1024u+j*64u+c;
   let a=w[pos];let b=w[pos+16u];let d=w[pos+32u];let e=w[pos+48u];
   let u0=sharedTile[0u+m*16u+j];s0+=a*u0.x+b*u0.y+d*u0.z+e*u0.w;
   let u1=sharedTile[256u+m*16u+j];s1+=a*u1.x+b*u1.y+d*u1.z+e*u1.w;
   let u2=sharedTile[512u+m*16u+j];s2+=a*u2.x+b*u2.y+d*u2.z+e*u2.w;
   let u3=sharedTile[768u+m*16u+j];s3+=a*u3.x+b*u3.y+d*u3.z+e*u3.w;
 }
 workgroupBarrier();
 sharedTile[0u+s]=s0;
 sharedTile[256u+s]=s1;
 sharedTile[512u+s]=s2;
 sharedTile[768u+s]=s3;
 workgroupBarrier();

 let t=m/4u;let i=base+t;
 let u=m%2u;let v=m%4u/2u;
 let r=i/6u*2u+v;let col=i%6u*2u+u;
 if(r>=11u||col>=11u){return;}
 let start=t*256u+v*64u+u*16u+c;
 let sx=select(1,-1,u==1u);let sy=select(1,-1,v==1u);
 let z=row(start,sx)+sy*(row(start+64u,sx)+row(start+128u,sx));
 let value=z/4+w[c];
 let idx=(n*169u+14u+r*13u+col)*16u+c;
 let scale=bitcast<vec4<f32>>(w[16u+c]);
 let result=vec4<i32>(floor(vec4<f32>(value)*scale));
 outp[idx]=clamp(result ${residual ? '+skip[idx]' : ''},vec4<i32>(${signed ? -32768 : 0}),vec4<i32>(32767));
}`

const contextShader = `
@group(0) @binding(0) var<storage,read_write> x:array<i32>;
@group(0) @binding(1) var<storage,read> a:array<i32>;
@group(0) @binding(2) var<storage,read> b:array<i32>;
var<workgroup> avg:array<i32,64>;
var<workgroup> hidden:array<i32,64>;
fn index(n:u32,i:u32,c:u32)->u32{return (n*169u+14u+i+2u*(i/11u))*64u+c;}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid:vec3<u32>){
 let c=gid.x;let n=gid.z;
 var sum=0;
 for(var i=0u;i<121u;i++){sum+=x[index(n,i,c)];}
 avg[c]=(sum+60*sign(sum))/121;
 workgroupBarrier();
 var s=a[c];
 for(var j=0u;j<64u;j++){s+=avg[j]*a[128u+j*64u+c];}
 hidden[c]=clamp(i32(floor(f32(s)*bitcast<f32>(a[64u+c]))),0,32767);
 workgroupBarrier();
 s=b[c];
 for(var j=0u;j<64u;j++){s+=hidden[j]*b[128u+j*64u+c];}
 let v=clamp(i32(floor(f32(s)*bitcast<f32>(b[64u+c]))),-32768,32767);
 for(var i=0u;i<121u;i++){let k=index(n,i,c);x[k]=clamp(x[k]+v,0,32767);}
}`
// Return integer policy projections and pooled channels instead of
// reading back the entire padded 13 x 13 x 64 tensor after every batch.
const reduceShader = `
@group(0) @binding(0) var<storage,read> x:array<i32>;
@group(0) @binding(1) var<storage,read> w:array<i32>;
@group(0) @binding(2) var<storage,read_write> y:array<i32>;
fn at(n:u32,i:u32)->u32{return (169u*n+14u+i+2u*(i/11u))*64u;}
@compute @workgroup_size(128)
fn main(@builtin(global_invocation_id) gid:vec3<u32>){
 let i=gid.x;let n=gid.z;
 if(i<121u){
  var dot=0;
  let k=at(n,i);
  for(var c=0u;c<64u;c++){dot+=x[k+c]*w[c];}
  y[185u*n+i]=dot;
 }
 if(i<64u){
  var acc=0;
  for(var j=0u;j<121u;j++){acc+=x[at(n,j)+i];}
  y[185u*n+121u+i]=acc;
 }
}`
const stride = 169 * 64
export async function createGPU(net: PolicyNet) {
  const adapter = await navigator.gpu?.requestAdapter()
  if (!adapter || adapter.info?.isFallbackAdapter) throw Error('No hardware adapter')
  const dev = await adapter.requestDevice()
  let lost = false
  dev.lost.then(() => {
    lost = true
  })
  try {
    const create = (size: number, usage: number) => dev.createBuffer({ size, usage })
    const bytes = 32 * stride * 4
    const storage = GPUBufferUsage.STORAGE
    const boards = Array.from({ length: 3 }, () =>
      create(bytes, storage | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST),
    )
    const outputs = create(32 * 185 * 4, storage | GPUBufferUsage.COPY_SRC)
    const read = create(32 * 185 * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ)
    dev.pushErrorScope('validation')
    const planes = 32,
      depth = net.depth()
    // The compact input uses a different stride. Its padding must never
    // overwrite the hidden layers' zero border.
    const source = create(32 * 169 * planes * 4, storage | GPUBufferUsage.COPY_DST)
    const pipelines = await Promise.all(
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) =>
        dev.createComputePipelineAsync({
          layout: 'auto',
          compute: {
            module: dev.createShaderModule({
              code:
                i > 5
                  ? tiled(i >= 7, i === 8)
                  : i === 5
                    ? reduceShader
                    : i === 4
                      ? contextShader
                      : kernel(i ? 64 : planes, i >= 2, i === 3),
            }),
            entryPoint: 'main',
          },
        }),
      ),
    )
    let last = 1
    const weights = (idx: number, data = net.gpu_layer(idx)) => {
      const buffer = create(data.byteLength, storage | GPUBufferUsage.COPY_DST)
      dev.queue.writeBuffer(buffer, 0, new Int32Array(data))
      return buffer
    }
    const passes = Array.from({ length: depth }, (_, i) => {
      const pooled = i === Math.floor(depth / 2) || i === depth - 1
      const raw = net.gpu_layer(i)
      const win = i > 0 ? transformedWeights(raw) : undefined
      const pipeline = pipelines[(win ? 5 : 0) + (i === 0 ? 0 : i % 2 ? 1 : pooled ? 3 : 2)]
      const w = weights(i, win ?? raw)
      const buffers =
        i === 0
          ? [source, w, boards[1]]
          : i % 2
            ? [boards[last], w, boards[0]]
            : [boards[0], w, boards[3 - last], boards[last]]
      if (i > 0 && i % 2 === 0) last = 3 - last
      const group = dev.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: buffers.map((buffer, binding) => ({
          binding,
          resource: { buffer },
        })),
      })
      const block = [{ pipeline, group, rows: win ? 9 : 16 }]
      if (pooled) {
        const n = depth + 3 + (i === depth - 1 ? 2 : 0)
        const pipe = pipelines[4]
        const entries = [boards[last], weights(n), weights(n + 1)].map((buffer, binding) => ({
          binding,
          resource: { buffer },
        }))
        block.push({
          pipeline: pipe,
          group: dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries }),
          rows: 1,
        })
      }
      return block
    }).flat()
    const policy = create(64 * 4, storage | GPUBufferUsage.COPY_DST)
    dev.queue.writeBuffer(policy, 0, new Int32Array(net.projection()))
    const pipeline = pipelines[5]
    const entries = [boards[last], policy, outputs].map((buffer, binding) => ({
      binding,
      resource: { buffer },
    }))
    passes.push({
      pipeline,
      group: dev.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }),
      rows: 1,
    })
    const error = await dev.popErrorScope()
    if (error) throw error
    return {
      destroy: () => dev.destroy(),
      async infer(input: Float32Array) {
        const n = input.length / 2420
        if (lost || n < 1 || n > 32 || !Number.isInteger(n))
          throw Error('GPU unavailable or invalid batch')
        const size = n * 185 * 4
        const staging = net.inputs(input)
        dev.queue.writeBuffer(
          source,
          0,
          staging.buffer as ArrayBuffer,
          staging.byteOffset,
          staging.byteLength,
        )
        const encoder = dev.createCommandEncoder()
        const pass = encoder.beginComputePass()
        for (const { pipeline, group, rows } of passes) {
          pass.setPipeline(pipeline)
          pass.setBindGroup(0, group)
          pass.dispatchWorkgroups(1, rows, n)
        }
        pass.end()
        encoder.copyBufferToBuffer(outputs, 0, read, 0, size)
        dev.queue.submit([encoder.finish()])
        await read.mapAsync(GPUMapMode.READ, 0, size)
        try {
          if (lost) throw Error('Device lost')
          return net.heads(new Int32Array(read.getMappedRange(0, size)))
        } finally {
          read.unmap()
        }
      },
    }
  } catch (e) {
    dev.destroy()
    throw e
  }
}
