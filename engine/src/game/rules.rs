use super::board::*;
#[inline(always)]
pub(crate) fn attack(x: u128) -> u128 {
    let mut a = 0;
    for (d, m) in DIR {
        let pair = x & m & (x >> d);
        a |= pair | (pair << d);
    }
    a
}
#[inline(always)]
pub(crate) fn sandwich(x: u128) -> u128 {
    let mut a = 0;
    for (d, m) in DIR {
        a |= ((x & m) << d) & (x >> d) & m;
    }
    a
}
#[inline(always)]
pub(crate) fn alive(x: u128) -> u128 {
    let mut a = 0;
    for (d, m) in DIR {
        let mid = ((x & m) << d) & (x >> d) & m & x;
        a |= mid | (mid >> d) | (mid << d);
    }
    a
}
pub(crate) fn score(x: u128) -> i32 {
    let mut n = 0;
    for (d, m) in DIR {
        let two = x & m & (x >> d);
        let four = two & m & (m >> d) & (two >> (2 * d));
        n += (four & (two >> (3 * d))).count_ones() as i32;
    }
    n
}
// Store utility in half-points for exact comparisons in the endgame.
pub(crate) const WHITE_BONUS_X2: i32 = 3;
pub(crate) fn margin_x2(b: Board, p: usize) -> i32 {
    (2 * (score(b[0]) - score(b[1])) - WHITE_BONUS_X2) * if p == 0 { 1 } else { -1 }
}
pub(crate) fn locked(live: u128) -> u128 {
    sandwich(live) & !alive(ALL ^ live)
}
pub(crate) fn play(mut b: Board, p: usize, i: usize, h: &[Board]) -> Option<Board> {
    let q = p ^ 1;
    b[p] |= bit(i);
    let victims = sandwich(attack(b[p])) & b[q];
    if victims != 0 {
        b[q] &= !(victims & !alive(b[q]));
    }
    if sandwich(attack(b[q])) & b[p] & !alive(b[p]) != 0 || h.contains(&b) {
        None
    } else {
        Some(b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn stones(points: &[usize]) -> u128 {
        points.iter().fold(0, |b, &i| b | bit(i))
    }
    #[test]
    fn simultaneous_capture_respects_crossing_live_lines_and_superko() {
        let black = stones(&[57, 58, 62, 63, 49]);
        let b = [black, stones(&[59, 61])];
        let next = play(b, 0, 60, &[]).unwrap();
        assert_eq!(next, [black | bit(60), 0]);
        assert!(play(b, 0, 60, &[next, b]).is_none());
        let live = stones(&[48, 59, 70]);
        assert_eq!(play([black, live | bit(61)], 0, 60, &[]).unwrap()[1], live);
    }
    #[test]
    fn suicide_is_checked_after_removing_opponents() {
        let white = stones(&[58, 59, 61, 62]);
        assert!(play([0, white], 0, 60, &[]).is_none());
        assert!(play([stones(&[49, 71]), white], 0, 60, &[]).is_some());
        let black = stones(&[48, 70, 49]);
        assert_eq!(
            play([black, white], 0, 60, &[]).unwrap()[1],
            white & !bit(59)
        );
    }
    #[test]
    fn overlapping_fives_never_wrap_at_an_edge() {
        assert_eq!(score(stones(&[8, 9, 10, 11, 12])), 0);
        assert_eq!(score(stones(&[36, 48, 60, 72, 84, 96, 40, 50, 70, 80])), 3);
        assert_eq!(score(ALL), 252);
    }
}
