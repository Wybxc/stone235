use crate::game::*;

// An existing attacker can be the far jaw of a capture. The other jaw
// may already be present but isolated, in which case it needs support.
#[inline(always)]
pub(super) fn flanks(a: u128, weak: u128) -> u128 {
    let mut ends = 0;
    for (d, m) in DIR {
        ends |= (((a & m) << d) & weak & m) << d;
        ends |= (((a >> d) & m & weak) >> d) & m;
    }
    ends
}
#[inline(always)]
pub(super) fn neighbors(a: u128) -> u128 {
    let mut n = 0;
    for (d, m) in DIR {
        n |= ((a & m) << d) | ((a >> d) & m);
    }
    n & ALL
}
pub(super) fn captures(a: u128, weak: u128) -> u128 {
    let ends = flanks(attack(a), weak);
    (ends & neighbors(a)) | neighbors(ends & a)
}

// A short selective negamax: consider actual captures and escapes only.
// Quiet play is the baseline, not a pass added to the legal move set.
fn exchange(b: Board, p: usize, h: &mut Vec<Board>, depth: u8, mut alpha: i32, beta: i32) -> i32 {
    let q = p ^ 1;
    let live = alive(b[p]);
    let other = alive(b[q]);
    let stand = |x: u128, l: u128| 4 * x.count_ones() as i32 + 2 * l.count_ones() as i32;
    let base = stand(b[p], live) - stand(b[q], other);
    if depth == 0 || base >= beta {
        return base;
    }
    alpha = alpha.max(base);
    let attack_points = captures(b[p], b[q] & !other) & empty(b);
    let defend = captures(b[q], b[p] & !live) & empty(b);
    let saves = neighbors(b[p] & !live) & empty(b);
    let mut best = base;
    for i in bits(attack_points)
        .chain(bits(defend & !attack_points))
        .chain(
            bits(saves & !(defend | attack_points))
                .filter(|&j| defend != 0 && alive(b[p] | bit(j)) & !live & b[p] != 0),
        )
        .take(10)
    {
        if let Some(t) = play(b, p, i, h) {
            h.push(t);
            // Deduct the ordinary value of placing a stone.
            let v = -exchange(t, q, h, depth - 1, -beta - 4, -alpha - 4) - 4;
            h.pop();
            best = best.max(v);
            if best >= beta {
                break;
            }
            alpha = alpha.max(best);
        }
    }
    best
}
pub(super) fn prioritize(b: Board, p: usize, h: &mut Vec<Board>, order: &mut [(usize, f64)]) {
    let q = p ^ 1;
    let danger = captures(b[q], b[p] & !alive(b[p])) & empty(b);
    let targets = captures(b[p], b[q] & !alive(b[q])) & empty(b);
    if danger | targets == 0 {
        return;
    }
    let material = 4 * (b[p].count_ones() as i32 - b[q].count_ones() as i32)
        + 2 * (alive(b[p]).count_ones() as i32 - alive(b[q]).count_ones() as i32);
    for (i, w) in order {
        if let Some(t) = play(b, p, *i, h) {
            h.push(t);
            let delta = -exchange(t, q, h, 3, -9999, 9999) - 4 - material;
            h.pop();
            *w += 0.55 * delta.clamp(-16, 16) as f64;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn considers_a_remote_support_move_and_excludes_a_live_victim() {
        // 58 is isolated and 60 already attacks. Reinforcing 58 at 47 takes 59.
        let a = bit(58) | bit(60) | bit(61);
        let c = bit(59);
        let b = [a, c];
        assert_ne!(captures(a, c) & bit(47), 0);
        assert_eq!(play(b, 0, 47, &[b]).unwrap()[1], 0);
        let live = c | bit(48) | bit(70);
        assert_eq!(captures(a, live & !alive(live)), 0);
    }
}
