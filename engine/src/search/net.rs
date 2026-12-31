//! Black-perspective afterstate value, trained by examples/train.rs.
use super::tactics::{captures, neighbors};
use crate::game::*;
pub const N: usize = 22;
pub const H: usize = 24;
pub const D: usize = N * H + H + 1;
pub type Input = [f32; N];
pub type Net = [f32; D];
// Permanent structure, attack and control, followed by cumulative
// counts of five-cell windows. All features are invariant under D4.
fn features(b: Board, p: usize) -> [f32; 19] {
    let a = b[p];
    let c = b[p ^ 1];
    let live = alive(a);
    let weak = a & !live;
    let secure = locked(live) & empty(b);
    let x = a | secure;
    let y = c | locked(alive(c)) & empty(b);
    let mut w = [0u32; 7];
    for (d, m) in DIR {
        let valid = m & (m >> d) & (m >> (2 * d)) & (m >> (3 * d)) & (ALL >> (4 * d));
        let z = y | (y >> d);
        let clear = valid & !(z | (z >> (d * 2)) | (y >> (4 * d)));
        let mut u = 0;
        let mut v = 0;
        let mut t = 0;
        let mut f = 0;
        let mut sure = clear;
        for k in 0..5 {
            let a = x >> (k * d);
            f |= t & a;
            t |= v & a;
            v |= u & a;
            u |= a;
            sure &= (live | secure) >> (k * d);
        }
        for (j, mask) in [
            clear,
            clear & u,
            clear & v,
            clear & t,
            clear & f,
            sure,
            valid & x & (x >> d) & (x >> (2 * d)) & (x >> (3 * d)) & (x >> (4 * d)),
        ]
        .iter()
        .enumerate()
        {
            w[j] += mask.count_ones()
        }
    }
    let mid = LEFT * 0b00111111100 & (ALL >> 22) & (ALL << 22);
    let center = LEFT * 0b00001110000 & (ALL >> 44) & (ALL << 44);
    let cnt = |x: u128| x.count_ones() as f32;
    [
        cnt(a) / 6.,
        cnt(live) / 8.,
        cnt(attack(a)) / 6.,
        cnt(secure) / 5.,
        cnt(a & mid) / 6.,
        cnt(a & center) / 4.,
        cnt(neighbors(a) & empty(b)) / 12.,
        cnt(captures(a, c & !alive(c)) & empty(b)) / 3.,
        cnt(weak & neighbors(c)) / 6.,
        cnt(neighbors(live) & empty(b)) / 10.,
        cnt(sandwich(live) & empty(b)) / 6.,
        score(a) as f32 / 8.,
        w[0] as f32 / 32.,
        w[1] as f32 / 32.,
        w[2] as f32 / 24.,
        w[3] as f32 / 16.,
        w[4] as f32 / 12.,
        w[5] as f32 / 8.,
        w[6] as f32 / 8.,
    ]
}
pub fn input(b: Board, next: usize) -> Input {
    let a = features(b, 0);
    let c = features(b, 1);
    let mut x = [0.; N];
    for j in 0..19 {
        x[j] = (a[j] - c[j]).clamp(-4., 4.)
    }
    x[19] = if next == 0 { 1. } else { -1. };
    x[20] = empty(b).count_ones() as f32 / 60. - 1.;
    x[21] = 1.;
    x
}
pub fn forward(w: &Net, x: &Input) -> (f32, [f32; H]) {
    let mut h = [0.; H];
    for j in 0..N {
        for k in 0..H {
            h[k] += x[j] * w[j * H + k]
        }
    }
    let mut value = w[D - 1];
    for k in 0..H {
        h[k] = h[k].max(0.);
        value += h[k] * w[N * H + k]
    }
    (value.tanh(), h)
}
