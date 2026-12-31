mod mcts;
mod net;
mod policy;
mod rollout;
mod solver;
mod tactics;
mod value;
mod weights;
use crate::game::*;
pub use mcts::Engine;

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

pub fn solve(pos: &Position, budget: usize) -> Option<(i32, usize)> {
    solver::exact(pos, budget)
}
pub fn search(pos: &Position, options: &SearchOptions) -> Option<SearchResult> {
    Engine::default().search(pos, options)
}
pub fn fast_move(pos: &Position) -> Option<usize> {
    let b = pos.board();
    policy::Map::new()
        .rank(b, pos.player, true)
        .into_iter()
        .rev()
        .find(|&(i, _)| play(b, pos.player, i, &pos.history).is_some())
        .map(|(i, _)| i)
}

#[cfg(target_arch = "wasm32")]
pub mod halving;
#[cfg(target_arch = "wasm32")]
pub mod network;
