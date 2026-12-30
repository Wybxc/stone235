use super::*;

// Players are zero-based internally. Public color codes are 1 (black), 2 (white).
pub struct Position {
    pub(crate) history: Vec<Board>,
    pub(crate) player: usize,
    passed: u8,
    over: bool,
}
impl Position {
    pub fn initial() -> Self {
        Self {
            history: vec![[0, 0]],
            player: 0,
            passed: 0,
            over: false,
        }
    }
    pub fn replay(moves: &[u8]) -> Option<Self> {
        let mut pos = Self::initial();
        for &i in moves {
            pos.place(i as usize)?;
        }
        Some(pos)
    }
    pub(crate) fn board(&self) -> Board {
        *self.history.last().unwrap()
    }
    pub fn cells(&self) -> Vec<u8> {
        let b = self.board();
        (0..121)
            .map(|i| ((b[0] & bit(i) != 0) as u8) + 2 * ((b[1] & bit(i) != 0) as u8))
            .collect()
    }
    pub fn player(&self) -> u8 {
        self.player as u8 + 1
    }
    pub fn passed(&self) -> u8 {
        self.passed
    }
    pub fn over(&self) -> bool {
        self.over
    }
    pub fn scores(&self) -> [f64; 2] {
        let b = self.board();
        [
            score(b[0]) as f64,
            score(b[1]) as f64 + WHITE_BONUS_X2 as f64 / 2.,
        ]
    }
    fn next(&self, i: usize) -> Option<Board> {
        let b = self.board();
        if self.over || i >= 121 || empty(b) & bit(i) == 0 {
            return None;
        }
        play(b, self.player, i, &self.history)
    }
    fn can_move(&self) -> bool {
        bits(empty(self.board())).any(|i| self.next(i).is_some())
    }
    pub fn place(&mut self, i: usize) -> Option<Vec<u8>> {
        let b = self.next(i)?;
        let taken = self.board()[self.player ^ 1] & !b[self.player ^ 1];
        self.history.push(b);
        self.player ^= 1;
        self.passed = 0;
        self.over = empty(b) == 0;
        if !self.over && !self.can_move() {
            self.passed = self.player();
            self.player ^= 1;
            self.over = !self.can_move();
        }
        Some(bits(taken).map(|j| j as u8).collect())
    }
    fn attacks(&self, b: Board, p: usize) -> u128 {
        bits(empty(b))
            .filter_map(|i| play(b, p, i, &self.history))
            .fold(0, |targets, t| targets | (b[p ^ 1] & !t[p ^ 1]))
    }
    pub fn threats(&self) -> Vec<u8> {
        let b = self.board();
        bits(self.attacks(b, 0) | self.attacks(b, 1))
            .map(|i| i as u8)
            .collect()
    }
    pub fn preview(&mut self, i: usize, check: bool) -> u8 {
        let Some(b) = self.next(i) else { return 0 };
        if !check {
            return 1;
        }
        self.history.push(b);
        let threatened = self.attacks(b, self.player ^ 1) & bit(i) != 0;
        self.history.pop();
        if threatened {
            2
        } else {
            1
        }
    }
}
