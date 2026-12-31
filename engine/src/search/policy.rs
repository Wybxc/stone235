use crate::game::*;
use std::array;
pub(super) struct Map {
    near: [u128; 121],
    windows: Vec<[usize; 5]>,
    coverage: [f64; 121],
}
impl Map {
    pub(super) fn new() -> Self {
        let mut map = Self {
            near: [0; 121],
            windows: vec![],
            coverage: [0.; 121],
        };
        for i in 0..121 {
            for (d, m) in DIR {
                if m & bit(i) == 0 || i + d >= 121 {
                    continue;
                }
                map.near[i] |= bit(i + d);
                map.near[i + d] |= bit(i);
                if i + 4 * d < 121 && (0..4).all(|k| m & bit(i + k * d) != 0) {
                    let w = array::from_fn(|k| i + k * d);
                    for j in w {
                        map.coverage[j] += 0.24
                    }
                    map.windows.push(w);
                }
            }
        }
        map
    }
    pub(super) fn local(&self, b: Board, p: usize, i: usize) -> f64 {
        let a = b[p];
        let c = b[p ^ 1];
        let n = self.near[i];
        let u = (a & n).count_ones();
        let v = (c & n).count_ones();
        self.coverage[i]
            + u as f64 * 1.35
            + v.min(2) as f64 * 0.95
            + (if u >= 2 && alive(a | bit(i)) & bit(i) != 0 {
                4.
            } else {
                0.
            })
            + (if v >= 2 && alive(c | bit(i)) & bit(i) != 0 {
                3.
            } else {
                0.
            })
    }
    pub(super) fn order(&self, b: Board, p: usize) -> Vec<(usize, f64)> {
        self.rank(b, p, false)
    }
    // Auto-finish is replayed on both peers and must preserve the original order.
    pub(super) fn rank(&self, b: Board, p: usize, legacy: bool) -> Vec<(usize, f64)> {
        let a = b[p];
        let c = b[p ^ 1];
        let la = alive(a);
        let lc = alive(c);
        let home = a | locked(la);
        let away = c | locked(lc);
        let mut prob = [0.; 121];
        let mut gain = [0.; 121];
        for i in 0..121 {
            prob[i] = if bit(i) & a != 0 {
                1.
            } else if bit(i) & c != 0 {
                0.
            } else if bit(i) & home != 0 {
                1.
            } else if bit(i) & away != 0 {
                0.
            } else {
                let weight = |v: u128, l: u128| {
                    let n = self.near[i];
                    (n & v).count_ones() as f64 * 0.55 + (n & l).count_ones() as f64 * 0.45
                };
                0.5 + 0.32 * ((weight(a, la) - weight(c, lc)) * 0.5).tanh()
            };
        }
        let bonus = [0., 0.08, 0.32, 1.35, 5., 0.];
        for w in &self.windows {
            let (mut x, mut y, mut u, mut v) = (1., 1., 0, 0);
            for &j in w {
                let z = prob[j];
                x *= z;
                y *= 1. - z;
                u += (z == 1.) as usize;
                v += (z == 0.) as usize
            }
            for &j in w {
                let z = prob[j];
                if z > 0. && z < 1. {
                    gain[j] += x / z
                        + y / (1. - z)
                        + if v == 0 { bonus[u] } else { 0. }
                        + if u == 0 { bonus[v] * 0.95 } else { 0. };
                }
            }
        }
        let mut out = Vec::with_capacity(empty(b).count_ones() as usize);
        for i in bits(empty(b)) {
            let g = if bit(i) & (home | away) != 0 {
                -50.
            } else {
                let save = (alive(a | bit(i)) & a & !la & self.near[i]).count_ones();
                if legacy {
                    let threat =
                        (sandwich(attack(a) | bit(i)) & c & !lc & self.near[i]).count_ones();
                    self.local(b, p, i) + gain[i] * 1.55 + save as f64 * 2.2 + threat as f64 * 3.
                } else {
                    let threat = (sandwich(attack(a | bit(i))) & c & !lc).count_ones();
                    self.local(b, p, i) + gain[i] * 1.15 + save as f64 * 2.2 + threat as f64 * 5.
                }
            };
            out.push((i, (g * 1e8).round() / 1e8))
        }
        out.sort_unstable_by(|x, y| x.1.total_cmp(&y.1).then(y.0.cmp(&x.0)));
        out
    }
}
