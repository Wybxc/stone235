use crate::game::*;
use std::collections::HashMap;
#[derive(Clone, Copy)]
enum Bound {
    Exact,
    Lower,
    Upper,
}
#[derive(Clone, Copy)]
struct Entry {
    score: i32,
    best: usize,
    bound: Bound,
}
struct Endgame {
    left: usize,
    memo: HashMap<(Board, usize, bool), Entry>,
}
// Overestimate all future enemy attackers while our current stones stay
// put. A point locked by our live stones cannot hold a legal enemy stone.
fn danger(x: u128) -> u128 {
    let potential = ALL & !x & !locked(alive(x));
    sandwich(attack(potential))
}
// The first capture of any current stone would require a sandwich from
// this superset, even if several stones were removed on the same turn.
fn permanent(b: Board) -> bool {
    (0..2).all(|p| b[p] & !alive(b[p]) & danger(b[p]) == 0)
}
// Empty intersections where one stone would complete a run of three.
fn completes(x: u128) -> u128 {
    let mut mask = 0;
    for (d, m) in DIR {
        let pair = x & m & (x >> d);
        mask |= (pair >> d) & m;
        mask |= ((pair << d) & m) << d;
        mask |= ((x & m) << d) & (x >> d) & m;
    }
    mask & ALL & !x
}
// Called only after the existing stones have been proved permanent.
// A new stone under permanent attack must join a live triple immediately.
// Grow an upper bound on all such stones, ignoring whose turn it is.
fn reachable(b: Board, p: usize) -> u128 {
    let free = empty(b);
    let forced = free & sandwich(attack(b[p ^ 1]));
    let mut x = b[p] | (free & !forced);
    while forced & !x != 0 {
        let more = completes(x) & forced;
        if more == 0 {
            break;
        }
        x |= more;
    }
    x & free
}
struct Territory {
    possible: Board,
    safe: Board,
    fixed: Board,
}
impl Territory {
    fn new(b: Board) -> Self {
        let possible = [reachable(b, 0), reachable(b, 1)];
        // If an exclusive point can always be occupied and its stone
        // cannot be captured, it has to be filled before the game ends.
        let safe: Board = std::array::from_fn(|p| {
            let q = p ^ 1;
            possible[p] & (!sandwich(attack(b[q] | possible[q])) | completes(b[p]))
        });
        let fixed = std::array::from_fn(|p| b[p] | (safe[p] & !possible[p ^ 1]));
        Self {
            possible,
            safe,
            fixed,
        }
    }
}
// Only disputed points remain. Deferring an exclusive move cannot hurt:
// a player can take a disputed point now and substitute the postponed
// move when they would have taken it later. All exclusive points will
// be filled eventually, because neither player can voluntarily pass.
fn draft(
    b: Board,
    p: usize,
    free: u128,
    mut a: i32,
    beta: i32,
    left: &mut usize,
) -> Option<(i32, usize)> {
    *left = left.checked_sub(1)?;
    if free == 0 {
        return Some((margin_x2(b, p), 121));
    }
    let mut best = (-999, 121);
    for i in bits(free) {
        let mut c = b;
        c[p] |= bit(i);
        let v = -draft(c, p ^ 1, free ^ bit(i), -beta, -a, left)?.0;
        if v > best.0 {
            best = (v, i);
        }
        a = a.max(v);
        if a >= beta {
            break;
        }
    }
    Some(best)
}
impl Endgame {
    fn visit(
        &mut self,
        b: Board,
        p: usize,
        h: &mut Vec<Board>,
        a: i32,
        beta: i32,
        pass: bool,
        d: usize,
    ) -> Option<(i32, usize)> {
        if d > 40 {
            return None;
        }
        self.left = self.left.checked_sub(1)?;
        let free = empty(b);
        if free == 0 {
            return Some((margin_x2(b, p), 121));
        }
        let stable = permanent(b);
        let mut reach = None;
        // Never cache arbitrary boards under positional superko. If all stones
        // are permanent, every future board contains this board. No earlier
        // board could have contained it: the permanent stones would have been
        // present ever since and the last move here could not have added one.
        if stable {
            if let Some(v) = self.memo.get(&(b, p, pass)) {
                if match v.bound {
                    Bound::Exact => true,
                    Bound::Lower => v.score >= beta,
                    Bound::Upper => v.score <= a,
                } {
                    return Some((v.score, v.best));
                }
            }
            let t = Territory::new(b);
            let [x, y] = t.possible;
            let filled = t.fixed;
            let dispute = x & y;
            // When the legal sets can only shrink by occupation, play out
            // only the disputed points. Both sides' exclusive points are fixed.
            if t.safe == t.possible && dispute.count_ones() <= 8 {
                if dispute == 0 {
                    return Some((
                        margin_x2(filled, p),
                        bits(t.possible[p]).next().unwrap_or(121),
                    ));
                }
                return draft(filled, p, dispute, a, beta, &mut self.left);
            }
            // Let one side have every remaining opportunity and give
            // the other only points it cannot be prevented from taking.
            let mut hi = filled;
            hi[p] |= t.possible[p];
            let mut lo = filled;
            lo[p ^ 1] |= t.possible[p ^ 1];
            let upper = margin_x2(hi, p);
            if upper <= a {
                return Some((upper, 121));
            }
            let lower = margin_x2(lo, p);
            if lower >= beta {
                return Some((lower, 121));
            }
            reach = Some((t.possible[p], dispute))
        }
        let mut best = (-999, 121);
        let mut alpha = a;
        let (possible, priority) =
            reach.unwrap_or_else(|| (free & !locked(alive(b[p ^ 1])), !locked(alive(b[p]))));
        for i in bits(possible & priority).chain(bits(possible & !priority)) {
            if let Some(t) = play(b, p, i, h) {
                h.push(t);
                let r = self.visit(t, p ^ 1, h, -beta, -alpha, false, d + 1);
                h.pop();
                let v = -r?.0;
                if v > best.0 {
                    best = (v, i);
                }
                alpha = alpha.max(v);
                if alpha >= beta {
                    break;
                }
            }
        }
        if best.1 == 121 {
            best.0 = if pass {
                margin_x2(b, p)
            } else {
                -self.visit(b, p ^ 1, h, -beta, -alpha, true, d + 1)?.0
            }
        }
        if stable && self.memo.len() < 32768 {
            let bound = if best.0 >= beta {
                Bound::Lower
            } else if best.0 <= a {
                Bound::Upper
            } else {
                Bound::Exact
            };
            self.memo.insert(
                (b, p, pass),
                Entry {
                    score: best.0,
                    best: best.1,
                    bound,
                },
            );
        }
        Some(best)
    }
}
pub(super) fn exact(pos: &Position, budget: usize) -> Option<(i32, usize)> {
    let mut e = Endgame {
        left: budget,
        memo: HashMap::new(),
    };
    e.visit(
        pos.board(),
        pos.player,
        &mut pos.history.clone(),
        -999,
        999,
        false,
        0,
    )
}
