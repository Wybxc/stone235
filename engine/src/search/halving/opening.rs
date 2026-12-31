// Checkpoints contain the backed-up values of completed elimination rounds.
// No action or statistic from the final 2-way contest is stored. A branch
// that is still in the race MUST build its private tree from the root.
use super::{Board, Edge};

#[derive(Default)]
struct Round {
    // Values in the exact order the candidates entered this round.
    values: Vec<f32>,
    // Relative offsets where a pending leaf forced an early flush. These
    // boundaries matter even if the colliding branch is being restored.
    splits: Vec<u16>,
}

pub(super) fn score(prior: f32, q: f32) -> f32 {
    prior.max(1e-30).ln() + 144. * q
}

fn fingerprint(start: u32, bytes: &[u8]) -> u32 {
    bytes
        .iter()
        .fold(start, |h, &x| (h ^ x as u32).wrapping_mul(16777619))
}

#[derive(Default)]
pub(super) struct Opening {
    stamp: u32,
    snapshots: Vec<Round>,
    restore: usize,
    live: u128,
    stage: usize,
    split: usize,
    splits: Vec<u16>,
    pub(super) restored: usize,
    pub(super) mismatch: bool,
}

impl Opening {
    pub(super) fn new(budget: usize, history: &[Board], player: usize, data: &[u8]) -> Self {
        let mut stamp = (budget * 2 + player) as u32;
        for b in history {
            for bits in b {
                stamp = fingerprint(stamp, &bits.to_le_bytes())
            }
        }
        let mut book = Self {
            stamp,
            ..Self::default()
        };
        if let Some(rows) = book.decode(data) {
            book.restore = rows.len();
            book.snapshots = rows;
        }
        book
    }
    // A checksum binds even a local checkpoint to its full superko history
    // and budget. Invalid or missing entries simply start a fresh search.
    fn decode(&self, data: &[u8]) -> Option<Vec<Round>> {
        let (sum, body) = data.split_at_checked(4)?;
        if fingerprint(self.stamp, body) != u32::from_le_bytes(sum.try_into().ok()?) {
            return None;
        }
        let (&depth, mut buf) = body.split_first()?;
        if !(1..=4).contains(&depth) {
            return None;
        }
        let mut out = Vec::new();
        for k in 0..depth {
            let (q, remaining) = buf.split_at_checked(4 * (32 >> k))?;
            let values: Vec<_> = q
                .chunks_exact(4)
                .map(|b| f32::from_le_bytes(b.try_into().unwrap()))
                .collect();
            if values.iter().any(|v| !v.is_finite() || v.abs() > 1.) {
                return None;
            }
            let (count, rest) = remaining.split_at_checked(2)?;
            let n = u16::from_le_bytes(count.try_into().ok()?) as usize;
            let (raw, remaining) = rest.split_at_checked(2 * n)?;
            let splits: Vec<_> = raw
                .chunks_exact(2)
                .map(|b| u16::from_le_bytes(b.try_into().unwrap()))
                .collect();
            if splits.first() == Some(&0) || splits.windows(2).any(|v| v[0] >= v[1]) {
                return None;
            }
            out.push(Round { values, splits });
            buf = remaining;
        }
        buf.is_empty().then_some(out)
    }
    pub(super) fn stored(&self) -> usize {
        self.snapshots.len()
    }
    pub(super) fn encode(&self, depth: usize) -> Vec<u8> {
        let depth = depth.min(self.snapshots.len());
        if depth == 0 || self.mismatch {
            return vec![];
        }
        let mut data = vec![0, 0, 0, 0, depth as u8];
        for phase in &self.snapshots[..depth] {
            for v in &phase.values {
                data.extend_from_slice(&v.to_le_bytes());
            }
            data.extend_from_slice(&(phase.splits.len() as u16).to_le_bytes());
            for i in &phase.splits {
                data.extend_from_slice(&i.to_le_bytes());
            }
        }
        let h = fingerprint(self.stamp, &data[4..]);
        data[..4].copy_from_slice(&h.to_le_bytes());
        data
    }
    pub(super) fn prepare(&mut self, candidates: &[usize], edges: &[Edge]) {
        if self.restore == 0 {
            return;
        }
        // Determine which trees need to be rebuilt. This never sees a
        // last-round value and cannot determine the move to play.
        let mut order = candidates.to_vec();
        for row in &self.snapshots {
            let mut ranked: Vec<_> = order
                .iter()
                .zip(&row.values)
                .map(|(&i, &q)| (i, score(edges[i].prior, q)))
                .collect();
            ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
            order = ranked[..ranked.len() / 2].iter().map(|p| p.0).collect();
        }
        self.live = order.iter().fold(0u128, |s, &i| s | (1 << i));
    }
    pub(super) fn reused(&self, edge: usize) -> bool {
        self.stage < self.restore && self.live & (1 << edge) == 0
    }
    pub(super) fn before(&mut self, offset: usize) -> bool {
        if self.stage >= self.restore {
            return false;
        }
        let splits = &self.snapshots[self.stage].splits;
        if splits.get(self.split).copied() == Some(offset as u16) {
            self.split += 1;
            return true;
        }
        false
    }
    pub(super) fn collision(&mut self, offset: usize) {
        if self.stage < self.restore {
            self.mismatch = true;
        }
        if self.stage < 4 {
            self.splits.push(offset as u16);
        }
    }
    pub(super) fn value(&mut self, j: usize, fresh: Option<f32>) -> f32 {
        if self.stage >= self.restore {
            return fresh.unwrap();
        }
        let recorded = self.snapshots[self.stage].values[j];
        if let Some(q) = fresh {
            self.mismatch |= recorded.to_bits() != q.to_bits();
        }
        recorded
    }
    pub(super) fn finish(&mut self, values: Vec<f32>) {
        if self.stage < self.restore {
            self.mismatch |= self.snapshots[self.stage].splits.len() != self.split;
        } else {
            let splits = std::mem::take(&mut self.splits);
            self.snapshots.push(Round { values, splits });
        }
        self.stage += 1;
        self.split = 0;
    }
}
