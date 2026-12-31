use super::*;
// Exact integer F(2x2,3x3) using the filter transform 2G on both axes.
// The inverse is scaled by four. All arithmetic in between is modulo 2^32.
const TILES: usize = 36;
const TAPS: usize = 16;
const PAD: usize = 13;
pub(super) struct Tiles {
    kernels: Vec<i16>,
    limit: i16,
}
fn filter([a, b, c]: [i16; 3]) -> [i16; 4] {
    [2 * a, a + b + c, a - b + c, 2 * c]
}
#[inline(always)]
fn input4([a, b, c, d]: [v128; 4]) -> [v128; 4] {
    [
        i16x8_sub(a, c),
        i16x8_add(b, c),
        i16x8_sub(c, b),
        i16x8_sub(b, d),
    ]
}
#[inline(always)]
fn invert([a, b, c, d]: [v128; 4]) -> [v128; 2] {
    [i32x4_add(a, i32x4_add(b, c)), i32x4_sub(i32x4_sub(b, c), d)]
}
#[inline(always)]
fn reduce4(a: v128, b: v128, c: v128, d: v128) -> v128 {
    let left = i32x4_add(
        i32x4_shuffle::<0, 2, 4, 6>(a, b),
        i32x4_shuffle::<1, 3, 5, 7>(a, b),
    );
    let right = i32x4_add(
        i32x4_shuffle::<0, 2, 4, 6>(c, d),
        i32x4_shuffle::<1, 3, 5, 7>(c, d),
    );
    i32x4_add(
        i32x4_shuffle::<0, 2, 4, 6>(left, right),
        i32x4_shuffle::<1, 3, 5, 7>(left, right),
    )
}
impl Tiles {
    pub(super) fn build(w: &[i16]) -> Option<Self> {
        if w.len() != 9 * CH * CH {
            return None;
        }
        let mut k = vec![0; TAPS * CH * CH];
        let mut limit = 8191;
        for o in 0..CH {
            let f = &w[o * 9 * CH..][..9 * CH];
            let s: i32 = f.iter().map(|v| v.abs() as i32).sum();
            limit = limit.min(((1 << 29) - 1) / s.max(1));
            for i in 0..CH {
                let p: [[i16; 4]; 3] = std::array::from_fn(|r| {
                    filter(std::array::from_fn(|c| f[i + CH * (3 * r + c)]))
                });
                for c in 0..4 {
                    for (r, v) in filter([p[0][c], p[1][c], p[2][c]]).into_iter().enumerate() {
                        k[((r * 4 + c) * CH + o) * CH + i] = v;
                    }
                }
            }
        }
        Some(Self {
            kernels: k,
            limit: limit as i16,
        })
    }
    // Only residual convolutions, after ReLU. Skip the fast path if a
    // transformed input or a recovered (scaled) dot product could overflow.
    pub(super) fn eligible(&self, x: &[i16]) -> bool {
        let mut m = i16x8_splat(0);
        for j in (0..BOARD).step_by(8) {
            m = i16x8_max(m, unsafe { v128_load(x.as_ptr().add(j).cast()) });
        }
        !v128_any_true(i16x8_gt(m, i16x8_splat(self.limit)))
    }
    pub(super) fn forward(
        &self,
        layer: &Layer,
        x: &[i16],
        y: &mut [i16],
        skip: Option<&[i16]>,
        signed: bool,
    ) {
        let mut inp = vec![0i16; TAPS * TILES * CH];
        let mut transformed = vec![i32x4_splat(0); TAPS * TILES * (CH / 4)];
        // All input edges are padded with zeros. Only the last external row
        // and column of the last tile extend beyond the padded board.
        unsafe {
            for t in 0..TILES {
                let u = t / 6 * 2;
                let v = t % 6 * 2;
                for i in (0..CH).step_by(8) {
                    let first: [[v128; 4]; 4] = std::array::from_fn(|r| {
                        input4(std::array::from_fn(|c| {
                            if u + r < PAD && v + c < PAD {
                                v128_load(x.as_ptr().add(((u + r) * PAD + v + c) * CH + i).cast())
                            } else {
                                i16x8_splat(0)
                            }
                        }))
                    });
                    for c in 0..4 {
                        let z = input4(std::array::from_fn(|r| first[r][c]));
                        for r in 0..4 {
                            v128_store(
                                inp.as_mut_ptr()
                                    .add(((4 * r + c) * TILES + t) * CH + i)
                                    .cast(),
                                z[r],
                            );
                        }
                    }
                }
            }
            for j in 0..TAPS {
                for o in (0..CH).step_by(4) {
                    let w = self.kernels.as_ptr().add((j * CH + o) * CH);
                    for t in (0..TILES).step_by(4) {
                        let q = inp.as_ptr().add((j * TILES + t) * CH);
                        let mut a = [[i32x4_splat(0); 4]; 4];
                        for i in (0..CH).step_by(8) {
                            let ws: [v128; 4] =
                                std::array::from_fn(|k| v128_load(w.add(k * CH + i).cast()));
                            for r in 0..4 {
                                let z = v128_load(q.add(r * CH + i).cast());
                                for k in 0..4 {
                                    a[r][k] = i32x4_add(a[r][k], i32x4_dot_i16x8(z, ws[k]));
                                }
                            }
                        }
                        for r in 0..4 {
                            let [a, b, c, d] = a[r];
                            transformed[((t + r) * 16 + o / 4) * TAPS + j] = reduce4(a, b, c, d)
                        }
                    }
                }
            }
            for t in 0..TILES {
                for o in (0..CH).step_by(4) {
                    let q = transformed.as_ptr().add((t * 16 + o / 4) * TAPS);
                    let row: [[v128; 2]; 4] =
                        std::array::from_fn(|r| invert(std::array::from_fn(|c| *q.add(4 * r + c))));
                    let bias = v128_load(layer.offset.as_ptr().add(o).cast());
                    let scale = v128_load(layer.scale.as_ptr().add(o).cast());
                    for c in 0..2 {
                        let col = invert(std::array::from_fn(|r| row[r][c]));
                        for r in 0..2 {
                            let u = t / 6 * 2 + r;
                            let v = t % 6 * 2 + c;
                            if u >= 11 || v >= 11 {
                                continue;
                            }
                            let at = pixel(11 * u + v) + o;
                            let dot = i32x4_add(bias, i32x4_shr(col[r], 2));
                            let val = i32x4_trunc_sat_f32x4(f32x4_floor(f32x4_mul(
                                f32x4_convert_i32x4(dot),
                                scale,
                            )));
                            let val = if let Some(s) = skip {
                                i32x4_add(val, load_four_signed(s.as_ptr().add(at)))
                            } else {
                                val
                            };
                            let val = if signed {
                                val
                            } else {
                                i32x4_max(val, i32x4_splat(0))
                            };
                            let v = i16x8_narrow_i32x4(val, val);
                            v128_store64_lane::<0>(v, y.as_mut_ptr().add(at).cast());
                        }
                    }
                }
            }
        }
    }
}
#[inline(always)]
unsafe fn load_four_signed(ptr: *const i16) -> v128 {
    i32x4_extend_low_i16x8(v128_load64_zero(ptr.cast()))
}
