// Policy and value network with per-output INT8 filters, fixed point activations, INT32 dot products.
// The two backends use the same rounding and the same final heads.
use std::arch::wasm32::*;
use wasm_bindgen::prelude::*;
const CH: usize = 64;
const BOARD: usize = 169 * CH;
const UNIT: f32 = 256.;
struct Layer {
    tiles: Option<Tiles>,
    scale: Vec<f32>,
    bias: Vec<f32>,
    weights: Vec<i16>,
    offset: Vec<i32>,
}

fn pixel(i: usize) -> usize {
    (14 + i + 2 * (i / 11)) * CH
}
fn floats(bytes: &mut &[u8], n: usize) -> Vec<f32> {
    let (part, rest) = bytes.split_at(4 * n);
    *bytes = rest;
    part.chunks_exact(4)
        .map(|x| f32::from_le_bytes(x.try_into().unwrap()))
        .collect()
}
impl Layer {
    fn read(bytes: &mut &[u8], ins: usize, outs: usize) -> Self {
        let scale = floats(bytes, outs);
        let bias = floats(bytes, outs);
        let offset = scale
            .iter()
            .zip(&bias)
            .map(|(s, b)| ((b * UNIT + 0.5) / s).round() as i32)
            .collect();
        let weights: Vec<i16> = bytes[..ins * outs]
            .iter()
            .map(|&b| b as i8 as i16)
            .collect();
        *bytes = &bytes[ins * outs..];
        Self {
            scale,
            bias,
            tiles: Tiles::build(&weights),
            weights,
            offset,
        }
    }
    fn linear(&self, x: &[f32], o: usize) -> f32 {
        self.bias[o]
            + self.weights[o * CH..o * CH + CH]
                .iter()
                .zip(x)
                .map(|(&w, &a)| w as f32 * a)
                .sum::<f32>()
                * self.scale[o]
    }
    // Direct convolution for the input layer and for large activations.
    fn conv(&self, input: &[i16], out: &mut [i16], skip: Option<&[i16]>, signed: bool) {
        if let Some(t) = &self.tiles {
            if t.eligible(input) {
                return t.forward(self, input, out, skip, signed);
            }
        }
        let n = self.weights.len() / CH;
        let dim = n / 9;
        let mut patch = [0i16; 576];
        for i in 0..121 {
            let at = pixel(i);
            for j in 0..9 {
                let src = at - 14 * CH + (j / 3 * 13 + j % 3) * CH;
                patch[j * dim..(j + 1) * dim].copy_from_slice(&input[src..src + dim]);
            }
            for o in (0..CH).step_by(4) {
                let mut acc = [i32x4_splat(0); 4];
                // SAFETY: both arrays contain n elements per row and only complete
                // 8-lane chunks are loaded. v128_load allows unaligned addresses.
                unsafe {
                    let w = self.weights.as_ptr().add(o * n);
                    for j in (0..n / 8 * 8).step_by(8) {
                        let x = v128_load(patch.as_ptr().add(j).cast());
                        for k in 0..4 {
                            let y = v128_load(w.add(k * n + j).cast());
                            acc[k] = i32x4_add(acc[k], i32x4_dot_i16x8(x, y))
                        }
                    }
                }
                for k in 0..4 {
                    let a = acc[k];
                    let c = o + k;
                    let mut v = i32x4_extract_lane::<0>(a)
                        + i32x4_extract_lane::<1>(a)
                        + i32x4_extract_lane::<2>(a)
                        + i32x4_extract_lane::<3>(a)
                        + self.offset[c];
                    for j in n / 8 * 8..n {
                        v += patch[j] as i32 * self.weights[c * n + j] as i32
                    }
                    let u = (v as f32 * self.scale[c]).floor() as i32
                        + skip.map_or(0, |s| s[at + c] as i32);
                    out[at + c] = u.clamp(if signed { -32768 } else { 0 }, 32767) as i16;
                }
            }
        }
    }
}
#[wasm_bindgen]
pub struct PolicyNet {
    layers: Vec<Layer>,
    depth: usize,
}
#[wasm_bindgen]
impl PolicyNet {
    #[wasm_bindgen(constructor)]
    pub fn new(data: &[u8]) -> Self {
        assert_eq!(data.len(), include_bytes!("../../model.int8").len());
        assert_eq!(&data[..6], b"S235N\x01");
        let depth = data[6] as usize;
        assert_eq!(data[7], 3);
        let channels = 32;
        let mut bytes = &data[8..];
        let mut layers = vec![];
        for i in 0..depth + 3 + 4 {
            let ins = if i == 0 {
                9 * channels
            } else if i < depth {
                576
            } else {
                64
            };
            layers.push(Layer::read(
                &mut bytes,
                ins,
                if i == depth || i == depth + 2 { 1 } else { 64 },
            ));
        }
        assert!(bytes.is_empty());
        Self { layers, depth }
    }
    // Both backends consume the same features including the zero border.
    pub fn inputs(&self, x: &[f32]) -> Vec<i32> {
        const ROW: usize = 169 * 32;
        assert_eq!(x.len() % 2420, 0);
        let mut y = vec![0; x.len() / 2420 * ROW];
        for (src, dst) in x.chunks_exact(2420).zip(y.chunks_exact_mut(ROW)) {
            windows::encode(src, dst);
        }
        y
    }
    pub fn depth(&self) -> usize {
        self.depth
    }
    pub fn gpu_layer(&self, index: usize) -> Vec<i32> {
        let l = &self.layers[index];
        let n = l.weights.len() / CH;
        let mut data = l.offset.clone();
        data.extend(l.scale.iter().map(|x| x.to_bits() as i32));
        for j in 0..n {
            for c in 0..64 {
                data.push(l.weights[c * n + j] as i32)
            }
        }
        data
    }
    pub fn projection(&self) -> Vec<i32> {
        self.layers[self.depth]
            .weights
            .iter()
            .map(|&x| x as i32)
            .collect()
    }
    // Transfer just 121 policy dot products and 64 channel sums. The GPU
    // and SIMD paths both accumulate integers before conversion to f32.
    pub fn heads(&self, compact: &[i32]) -> Vec<f32> {
        const ROW: usize = 121 + CH;
        let mut result = Vec::with_capacity(compact.len() / ROW * 122);
        let p = &self.layers[self.depth];
        for b in compact.chunks_exact(ROW) {
            result.extend(
                b[..121]
                    .iter()
                    .map(|&x| p.bias[0] + (x as f32 / UNIT) * p.scale[0]),
            );
            let h = self.value_hidden(&b[121..]);
            result.push(self.layers[self.depth + 2].linear(&h, 0).tanh())
        }
        result
    }
    pub fn infer(&self, x: &[f32]) -> Vec<f32> {
        let mut result = vec![];
        self.for_each_board(x, |b| {
            let mut compact = [0i32; 121 + CH];
            let w = &self.layers[self.depth].weights;
            for i in 0..121 {
                for k in 0..CH {
                    let a = b[pixel(i) + k] as i32;
                    compact[i] += a * w[k] as i32;
                    compact[121 + k] += a;
                }
            }
            result.extend(self.heads(&compact));
        });
        result
    }
}

impl PolicyNet {
    fn value_hidden(&self, sums: &[i32]) -> [f32; CH] {
        let avg = std::array::from_fn::<_, 64, _>(|k| sums[k] as f32 / (121. * UNIT));
        let h = std::array::from_fn::<_, 64, _>(|o| {
            self.layers[self.depth + 1].linear(&avg, o).max(0.)
        });
        h
    }
    fn for_each_board(&self, x: &[f32], mut consume: impl FnMut(&[i16])) {
        let mut a = vec![0; BOARD];
        let mut b = vec![0; BOARD];
        let mut c = vec![0; BOARD];
        let x = self.inputs(x);
        for board in x.chunks_exact(169 * 32) {
            for (src, dst) in board.chunks_exact(32).zip(a.chunks_exact_mut(CH)) {
                for (d, &v) in dst.iter_mut().zip(src) {
                    *d = v as i16;
                }
            }
            self.layers[0].conv(&a, &mut b, None, false);
            for j in (1..self.depth).step_by(2) {
                self.layers[j].conv(&b, &mut a, None, false);
                let ctx = j + 1 == self.depth / 2 || j + 2 == self.depth;
                self.layers[j + 1].conv(&a, &mut c, Some(&b), ctx);
                if ctx {
                    self.pool(
                        &mut c,
                        self.depth + 3 + if j + 2 == self.depth { 2 } else { 0 },
                    );
                }
                std::mem::swap(&mut b, &mut c);
            }
            consume(&b);
        }
    }
    fn pool(&self, a: &mut [i16], start: usize) {
        let mut x = [0i32; 64];
        for i in 0..121 {
            for j in 0..64 {
                x[j] += a[pixel(i) + j] as i32
            }
        }
        for v in &mut x {
            *v = (*v + 60 * v.signum()) / 121;
        }
        for k in 0..2 {
            let l = &self.layers[start + k];
            let mut y = [0i32; 64];
            for j in 0..64 {
                let w = &l.weights[j * 64..(j + 1) * 64];
                let z = l.offset[j] + w.iter().zip(&x).map(|(&t, &u)| t as i32 * u).sum::<i32>();
                y[j] = ((z as f32 * l.scale[j]).floor() as i32)
                    .clamp(if k == 0 { 0 } else { -32768 }, 32767);
            }
            x = y;
        }
        for i in 0..121 {
            for j in 0..64 {
                let v = &mut a[pixel(i) + j];
                *v = (*v as i32 + x[j]).clamp(0, 32767) as i16;
            }
        }
    }
}

mod windows;

mod winograd;
use winograd::Tiles;

// Optional replay-only weights. The first 40 bytes carry the format and
// SHA-256 of the companion policy net. Callers check the digest before use.
#[wasm_bindgen]
pub struct ReviewHeads {
    ownership: Layer,
    score: Layer,
}

#[wasm_bindgen]
impl ReviewHeads {
    #[wasm_bindgen(constructor)]
    pub fn new(data: &[u8]) -> Result<ReviewHeads, JsError> {
        if data.len() != 40 + 66 * (CH + 8) || &data[..8] != b"S235RVA1" {
            return Err(JsError::new("Invalid review weights"));
        }
        let mut bytes = &data[40..];
        Ok(Self {
            ownership: Layer::read(&mut bytes, CH, 1),
            score: Layer::read(&mut bytes, CH, 65),
        })
    }

    // Each row: 65 score probabilities followed by 121 signed ownership
    // estimates, all relative to the mover. Score bin i represents i - 31.5
    // with both tails clipped. Ownership is E[own - opponent], not P(own).
    pub fn infer(&self, net: &PolicyNet, x: &[f32]) -> Vec<f32> {
        let mut result = Vec::with_capacity(x.len() / 2420 * 186);
        net.for_each_board(x, |b| {
            let mut sums = [0i32; CH];
            let mut points = [0f32; 121];
            for (i, point) in points.iter_mut().enumerate() {
                let mut dot = 0;
                for k in 0..CH {
                    let v = b[pixel(i) + k] as i32;
                    sums[k] += v;
                    dot += v * self.ownership.weights[k] as i32;
                }
                *point =
                    (self.ownership.bias[0] + dot as f32 / UNIT * self.ownership.scale[0]).tanh();
            }
            let hidden = net.value_hidden(&sums);
            let logits = std::array::from_fn::<_, 65, _>(|j| self.score.linear(&hidden, j));
            let max = logits.iter().copied().fold(f32::NEG_INFINITY, f32::max);
            let p = logits.map(|v| (v - max).exp());
            let sum = p.iter().sum::<f32>();
            result.extend(p.map(|v| v / sum));
            result.extend(points);
        });
        result
    }
}
