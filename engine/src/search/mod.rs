mod finish;
mod solver;
use crate::game::*;

pub fn solve(pos: &Position, budget: usize) -> Option<(i32, usize)> {
    solver::exact(pos, budget)
}
pub fn fast_move(pos: &Position) -> Option<usize> {
    let b = pos.board();
    finish::Map::new()
        .rank(b, pos.player)
        .into_iter()
        .rev()
        .find(|&(i, _)| play(b, pos.player, i, &pos.history).is_some())
        .map(|(i, _)| i)
}

#[cfg(target_arch = "wasm32")]
pub mod halving;
#[cfg(target_arch = "wasm32")]
pub mod network;
