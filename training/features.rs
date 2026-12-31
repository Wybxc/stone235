use crate::game::*;
pub type F = [u128; 18];
// Generate the rule-dependent input planes for a legal position. Outside
// possible captures and repetitions only the newly placed stone can be
// vulnerable: our living stones stay alive and enemy attacks cannot grow.
fn neighbours(x: u128) -> u128 {
    let mut out = 0;
    for (d, mask) in DIR {
        out |= ((x & mask) << d) | ((x >> d) & mask);
    }
    out & ALL
}
fn makes_three(x: u128) -> u128 {
    let mut out = sandwich(x);
    for (d, mask) in DIR {
        let pair = x & mask & (x >> d);
        out |= ((pair & (mask >> d)) << (2 * d)) | ((pair >> d) & mask);
    }
    out
}
pub fn features(b: Board, p: usize, h: &[Board]) -> F {
    let mut f = [0; 18];
    let free = empty(b);
    let mut seen = [0, 0];
    for past in h {
        seen[0] |= past[0];
        seen[1] |= past[1];
    }
    for s in 0..2 {
        let a = b[p ^ s];
        f[s] = a;
        f[2 + s] = attack(a);
        f[4 + s] = alive(a);
        f[8 + s] = locked(f[4 + s]) & free;
    }
    for s in 0..2 {
        let other = 1 - s;
        let live = makes_three(f[s]);
        let exposed = sandwich(f[2 + other]);
        // A newly attacking stone is the move itself or a neighbouring
        // isolated ally. Either must be adjacent to a vulnerable enemy.
        let near = neighbours(f[other] & !f[4 + other]);
        let support = neighbours(near & f[s] & !f[2 + s]);
        // A repeated board must already have had our colour at this point.
        let special = free & (near | support | seen[p ^ s]);
        let mut legal = free & !special & (live | !exposed);
        for i in bits(special) {
            let m = bit(i);
            let past = if seen[p ^ s] & m == 0 { &[] } else { h };
            if let Some(t) = play(b, p ^ s, i, past) {
                legal |= m;
                let take = f[other] & !t[p ^ other];
                if take != 0 {
                    f[12 + s] |= m;
                    f[6 + other] |= take;
                }
            }
        }
        if s == 0 {
            f[14] = legal;
        }
        f[10 + s] = legal & live;
    }
    if h.len() > 1 {
        let t = h[h.len() - 2];
        f[15] = (b[0] | b[1]) & !(t[0] | t[1])
    }
    if p == 0 {
        f[16] = ALL
    }
    f[17] = free;
    f
}
pub fn record(out: &mut Vec<u8>, f: &F, v: &[u16; 121], p: usize, b: Board) {
    for x in f {
        out.extend(x.to_le_bytes())
    }
    for x in v {
        out.extend(x.to_le_bytes())
    }
    out.extend(b[p].to_le_bytes());
    out.extend(b[p ^ 1].to_le_bytes());
    out.extend(margin_x2(b, p).to_le_bytes())
}
