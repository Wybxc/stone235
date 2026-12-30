mod mcts;
mod policy;
mod rollout;
mod solver;
use crate::game::*;

#[derive(Debug, PartialEq)]
pub struct SearchResult {
    pub point: usize,
    pub playouts: u32,
}
pub struct SearchOptions {
    pub iterations: u32,
    pub seed: u32,
    pub solve_budget: usize,
}

impl SearchOptions {
    pub fn standard(pos: &Position) -> Self {
        let mut seed = pos.player() as u32;
        for b in &pos.history {
            for i in 0..121 {
                let code = 48 + (b[0] & bit(i) != 0) as u32 + 2 * (b[1] & bit(i) != 0) as u32;
                seed = (seed ^ code).wrapping_mul(16777619);
            }
        }
        Self {
            iterations: 65536,
            seed: seed.max(1),
            solve_budget: 100000,
        }
    }
}

pub fn solve(pos: &Position, mut budget: usize) -> Option<(i32, usize)> {
    solver::solve(
        pos.board(),
        pos.player,
        &mut pos.history.clone(),
        -999,
        999,
        false,
        &mut budget,
        0,
    )
}
pub fn search(pos: &Position, options: &SearchOptions) -> Option<SearchResult> {
    if pos.over() || options.iterations == 0 {
        return None;
    }
    if empty(pos.board()).count_ones() <= 7 {
        if let Some((_, point)) = solve(pos, options.solve_budget) {
            return Some(SearchResult { point, playouts: 0 });
        }
    }
    Some(mcts::search(
        pos.history.clone(),
        pos.player,
        options.iterations,
        options.seed,
    ))
}
pub fn fast_move(pos: &Position) -> Option<usize> {
    let b = pos.board();
    policy::Map::new()
        .order(b, pos.player)
        .into_iter()
        .rev()
        .find(|&(i, _)| play(b, pos.player, i, &pos.history).is_some())
        .map(|(i, _)| i)
}
