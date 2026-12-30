use super::policy::Map;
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
) -> Option<i32> {
    let mut pool = [0; 121];
    let mut len = 0;
    for j in bits(empty(b)) {
        pool[len] = j;
        len += 1
    }
    let mut pass = false;
    for _ in 0..190 {
        if len == 0 {
            return Some(margin_x2(b, root));
        }
        let own = locked(alive(b[p]));
        let opp = locked(alive(b[p ^ 1]));
        let mut moved = false;
        for n in (1..=len).rev() {
            let mut idx = 0;
            let mut best = -1e9;
            for j in 0..n.min(7) {
                let k = j + ((rng.next() as u64 * (n - j) as u64) >> 32) as usize;
                pool.swap(j, k);
                let i = pool[j];
                let v = if bit(i) & own != 0 {
                    -60.
                } else if bit(i) & opp != 0 {
                    -90.
                } else {
                    map.local(b, p, i) + rng.next() as f64 * (3. / 4294967296.)
                };
                if v > best {
                    idx = j;
                    best = v
                }
            }
            if let Some(t) = play(b, p, pool[idx], h) {
                len -= 1;
                pool[idx] = pool[len];
                for j in bits(b[p ^ 1] & !t[p ^ 1]) {
                    pool[len] = j;
                    len += 1
                }
                h.push(t);
                b = t;
                moved = true;
                break;
            }
            pool.swap(idx, n - 1)
        }
        if !moved && pass {
            return Some(margin_x2(b, root));
        }
        pass = !moved;
        p ^= 1;
    }
    None
}
