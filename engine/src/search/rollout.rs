use super::{policy::Map, tactics::captures, value::estimate};
use crate::game::*;
pub(super) struct Rng(pub(super) u32);
impl Rng {
    fn next(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x
    }
}
pub(super) fn rollout(
    map: &Map,
    mut b: Board,
    mut p: usize,
    h: &mut Vec<Board>,
    root: usize,
    rng: &mut Rng,
    mut passed: bool,
    mut seen: Board,
    full: bool,
) -> (f64, bool) {
    let mut pool = [0; 121];
    let mut len = 0;
    for i in bits(empty(b)) {
        pool[len] = i;
        len += 1;
    }
    // Near the end the exact outcome is cheaper and more trustworthy.
    let limit = if !full && len > 26 { 14 } else { 190 };
    for _ in 0..limit {
        if len == 0 {
            return (margin_x2(b, root) as f64 * 0.5, true);
        }
        let a = b[p];
        let c = b[p ^ 1];
        let la = alive(a);
        let lc = alive(c);
        let safe = locked(la) | locked(lc);
        let targets = captures(a, c & !lc) & empty(b);
        let danger = captures(c, a & !la) & empty(b);
        let mut moved = false;
        for n in (1..=len).rev() {
            let mut idx = 0;
            let mut best = -1e9;
            if targets != 0 && n == len && rng.next() & 3 != 0 {
                let i = if rng.next() & 1 == 0 {
                    targets.trailing_zeros() as usize
                } else {
                    127 - targets.leading_zeros() as usize
                };
                idx = pool[..n].iter().position(|&j| j == i).unwrap();
            } else {
                for j in 0..n.min(7) {
                    let k = j + ((rng.next() as u64 * (n - j) as u64) >> 32) as usize;
                    pool.swap(j, k);
                    let i = pool[j];
                    let v = if bit(i) & safe != 0 {
                        -60.
                    } else {
                        map.local(b, p, i)
                            + rng.next() as f64 * (3. / 4294967296.)
                            + if bit(i) & danger != 0 { 6. } else { 0. }
                    };
                    if v > best {
                        idx = j;
                        best = v
                    }
                }
            }
            // A repeated board must contain this stone in this colour.
            let mark = bit(pool[idx]);
            let history = if seen[p] & mark == 0 {
                &[][..]
            } else {
                h.as_slice()
            };
            if let Some(t) = play(b, p, pool[idx], history) {
                seen[p] |= mark;
                len -= 1;
                pool[idx] = pool[len];
                for j in bits(c & !t[p ^ 1]) {
                    pool[len] = j;
                    len += 1;
                }
                h.push(t);
                b = t;
                moved = true;
                break;
            }
            pool.swap(idx, n - 1);
        }
        if !moved && passed {
            return (margin_x2(b, root) as f64 * 0.5, true);
        }
        passed = !moved;
        p ^= 1;
    }
    if full {
        return (estimate(b, root), false);
    }
    let x = super::net::input(b, p);
    let v = super::net::forward(&super::weights::W, &x).0 as f64;
    (if root == 0 { v } else { -v }, false)
}
