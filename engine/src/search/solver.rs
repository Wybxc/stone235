use crate::game::*;
pub(super) fn solve(
    b: Board,
    p: usize,
    h: &mut Vec<Board>,
    mut alpha: i32,
    beta: i32,
    pass: bool,
    remaining: &mut usize,
    d: usize,
) -> Option<(i32, usize)> {
    if d > 32 || *remaining == 0 {
        return None;
    }
    *remaining -= 1;
    let mut best = (-999, 121);
    for j in bits(empty(b)) {
        if let Some(t) = play(b, p, j, h) {
            h.push(t);
            let r = solve(t, p ^ 1, h, -beta, -alpha, false, remaining, d + 1);
            h.pop();
            let value = -r?.0;
            if value > best.0 {
                best = (value, j)
            }
            alpha = alpha.max(value);
            if alpha >= beta {
                break;
            }
        }
    }
    if best.1 < 121 {
        return Some(best);
    }
    if pass || empty(b) == 0 {
        return Some((margin_x2(b, p), 121));
    }
    Some((
        -solve(b, p ^ 1, h, -beta, -alpha, true, remaining, d + 1)?.0,
        121,
    ))
}
