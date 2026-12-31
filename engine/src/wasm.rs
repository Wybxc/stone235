use crate::{
    adjudication::{adjudicate, Adjudication},
    game::Position,
    search,
};
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Game(Position);
#[wasm_bindgen]
impl Game {
    #[wasm_bindgen(constructor)]
    pub fn new(moves: &[u8]) -> Result<Game, JsError> {
        Position::replay(moves)
            .map(Game)
            .ok_or_else(|| JsError::new("Illegal history"))
    }
    pub fn cells(&self) -> Vec<u8> {
        self.0.cells()
    }
    pub fn scores(&self) -> Vec<f64> {
        self.0.scores().to_vec()
    }
    pub fn player(&self) -> u8 {
        self.0.player()
    }
    pub fn passed(&self) -> u8 {
        self.0.passed()
    }
    pub fn over(&self) -> bool {
        self.0.over()
    }
    pub fn place(&mut self, i: usize) -> Option<Vec<u8>> {
        self.0.place(i)
    }
    pub fn preview(&mut self, i: usize, check: bool) -> u8 {
        self.0.preview(i, check)
    }
    pub fn threats(&self) -> Vec<u8> {
        self.0.threats()
    }
    pub fn fast_move(&self) -> Option<usize> {
        search::fast_move(&self.0)
    }
    // Side-to-move margin in half points and one optimal move.
    // An exhausted budget is unknown, never a zero margin.
    pub fn solve(&self, budget: usize) -> Vec<i32> {
        search::solve(&self.0, budget)
            .map(|(margin, point)| vec![margin, point as i32])
            .unwrap_or_default()
    }
    pub fn winner(&self) -> u8 {
        match adjudicate(&self.0, 200000) {
            Adjudication::FixedWinner(side) => side,
            Adjudication::Unknown => 0,
        }
    }

    pub fn halving(
        &self,
        budget: usize,
        temperature: f32,
        seed: u32,
    ) -> Option<search::halving::Halving> {
        if self.0.over()
            || budget > 65536
            || (budget != 0 && !budget.is_power_of_two())
            || !(0.0..=8.0).contains(&temperature)
            || (budget != 0 && temperature > 0.)
        {
            return None;
        }
        Some(search::halving::Halving::new(
            &self.0,
            budget,
            temperature,
            seed,
        ))
    }
}
