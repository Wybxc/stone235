use crate::game::*;
#[derive(Debug, PartialEq, Eq)]
pub enum Adjudication {
    FixedWinner(u8),
    Unknown,
}
// A proof must cover both players' mistakes as well as optimal play.
struct Proof {
    memo: std::collections::HashMap<(Board, usize), i32>,
    remaining: usize,
    captures: usize,
}
impl Proof {
    fn winner(&mut self, h: &mut Vec<Board>, p: usize, depth: usize, quiet: bool) -> i32 {
        let b = *h.last().unwrap();
        if quiet {
            if let Some(&w) = self.memo.get(&(b, p)) {
                return w;
            }
        }
        if self.remaining == 0 || depth >= 40 {
            return 0;
        }
        self.remaining -= 1;
        let before = self.captures;
        let mut result = 0;
        for side in [p, p ^ 1] {
            for i in bits(empty(b)) {
                if let Some(next) = play(b, side, i, h) {
                    let capture = next[side ^ 1] != b[side ^ 1];
                    self.captures += capture as usize;
                    h.push(next);
                    let w = self.winner(h, side ^ 1, depth + 1, quiet && !capture);
                    h.pop();
                    if w == 0 || (result != 0 && result != w) {
                        return 0;
                    }
                    result = w;
                }
            }
            if result != 0 {
                break; // Only try the other side on a forced pass.
            }
        }
        if result == 0 {
            result = if margin_x2(b, 0) > 0 { 1 } else { 2 };
        }
        // With no captures before or below this node, move order cannot
        // affect superko. Even a first capture adds a stone absent in every
        // ancestor since the root, so it cannot be hidden by that path.
        if quiet && before == self.captures {
            self.memo.insert((b, p), result);
        }
        result
    }
}
pub fn adjudicate(position: &Position, budget: usize) -> Adjudication {
    let mut h = position.history.clone();
    let p = position.player;
    let b = position.board();
    // Existing fives are permanent. Give the opponent every point outside
    // our permanent triples for an upper bound even if captures occur.
    for side in 0..2 {
        let mut worst = b;
        worst[side ^ 1] = ALL ^ alive(b[side]);
        if margin_x2(worst, side) > 0 {
            return Adjudication::FixedWinner(side as u8 + 1);
        }
    }
    if empty(b).count_ones() > 18 {
        return Adjudication::Unknown;
    }
    let winner = Proof {
        memo: std::collections::HashMap::new(),
        remaining: budget,
        captures: 0,
    }
    .winner(&mut h, p, 0, true);
    if winner == 0 {
        Adjudication::Unknown
    } else {
        Adjudication::FixedWinner(winner as u8)
    }
}
