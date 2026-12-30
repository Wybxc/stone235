use crate::{
    adjudication::{adjudicate, Adjudication},
    game::Position,
    search::{self, SearchOptions},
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
    pub fn search(&self) -> Option<usize> {
        search::search(&self.0, &SearchOptions::standard(&self.0)).map(|r| r.point)
    }
    pub fn winner(&self) -> u8 {
        match adjudicate(&self.0, 200000) {
            Adjudication::FixedWinner(side) => side,
            Adjudication::Unknown => 0,
        }
    }
}
