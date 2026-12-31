use crate::game::*;

// Count five-cell windows in parallel. A completed line is permanent;
// empty intersections enclosed by live stones are discounted until filled.
fn potential(own: u128, opp: u128, secure: u128) -> f64 {
    let mut total = 0;
    let mut stable = 0;
    let mut four = 0;
    let mut three = 0;
    for (d, m) in DIR {
        let valid = m & (m >> d) & (m >> (2 * d)) & (m >> (3 * d)) & (ALL >> (4 * d));
        let pair = opp | (opp >> d);
        let clear = valid & !(pair | (pair >> (2 * d)) | (opp >> (4 * d)));
        let mut one = 0;
        let mut two = 0;
        let mut three_plus = 0;
        let mut four_plus = 0;
        let mut all = clear;
        for j in 0..5 {
            let x = own >> (j * d);
            four_plus |= three_plus & x;
            three_plus |= two & x;
            two |= one & x;
            one |= x;
            all &= secure >> (j * d);
        }
        total += clear.count_ones() + (one & clear).count_ones() + 2 * (two & clear).count_ones();
        stable += all.count_ones();
        four += (four_plus & clear).count_ones();
        three += (three_plus & clear).count_ones();
    }
    (total + 4 * three + 8 * four + 12 * stable) as f64 / 32.
}
pub(super) fn estimate(b: Board, p: usize) -> f64 {
    let a = b[p];
    let c = b[p ^ 1];
    let la = alive(a);
    let lc = alive(c);
    let ha = locked(la) & empty(b);
    let hc = locked(lc) & empty(b);
    let x = a | ha;
    let y = c | hc;
    let strength = |s: u128, l: u128, z: u128| {
        0.32 * s.count_ones() as f64
            + 0.25 * l.count_ones() as f64
            + 0.12 * z.count_ones() as f64
            + 0.125 * score(s) as f64
    };
    potential(x, y, la | ha) - potential(y, x, lc | hc) + strength(a, la, ha) - strength(c, lc, hc)
        + if p == 0 { -1.5 } else { 1.5 }
}
