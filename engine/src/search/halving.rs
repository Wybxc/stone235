// Sequential halving at the root, improved policy matching in the tree.
// Higher budgets allow more than one outstanding evaluation per candidate.
// Batch boundaries depend only on the tree, never on GPU or CPU throughput.
use crate::game::*;
use std::collections::HashMap;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;
mod memory;
mod opening;
use memory::{Frontier, Prior};
use opening::Opening;
type F = [u128; 18];
// Generate the rule-dependent input planes for a legal position. Outside
// possible captures and repetitions only the newly placed stone can be
// vulnerable: our living stones stay alive and enemy attacks cannot grow.
fn neighbours(x: u128) -> u128 {
    let mut out = 0;
    for (d, mask) in DIR {
        out |= ((x & mask) << d) | ((x >> d) & mask);
    }
    out & ALL
}
fn makes_three(x: u128) -> u128 {
    let mut out = sandwich(x);
    for (d, mask) in DIR {
        let pair = x & mask & (x >> d);
        out |= ((pair & (mask >> d)) << (2 * d)) | ((pair >> d) & mask);
    }
    out
}
fn features(b: Board, p: usize, h: &[Board]) -> F {
    let mut f = [0; 18];
    let free = empty(b);
    let mut seen = [0, 0];
    for past in h {
        seen[0] |= past[0];
        seen[1] |= past[1];
    }
    for s in 0..2 {
        let a = b[p ^ s];
        f[s] = a;
        f[2 + s] = attack(a);
        f[4 + s] = alive(a);
        f[8 + s] = locked(f[4 + s]) & free;
    }
    for s in 0..2 {
        let other = 1 - s;
        let live = makes_three(f[s]);
        let exposed = sandwich(f[2 + other]);
        // A newly attacking stone is the move itself or a neighbouring
        // isolated ally. Either must be adjacent to a vulnerable enemy.
        let near = neighbours(f[other] & !f[4 + other]);
        let support = neighbours(near & f[s] & !f[2 + s]);
        // A repeated board must already have had our colour at this point.
        let special = free & (near | support | seen[p ^ s]);
        let mut legal = free & !special & (live | !exposed);
        for i in bits(special) {
            let m = bit(i);
            let past = if seen[p ^ s] & m == 0 { &[] } else { h };
            if let Some(t) = play(b, p ^ s, i, past) {
                legal |= m;
                let take = f[other] & !t[p ^ other];
                if take != 0 {
                    f[12 + s] |= m;
                    f[6 + other] |= take;
                }
            }
        }
        if s == 0 {
            f[14] = legal;
        }
        f[10 + s] = legal & live;
    }
    if h.len() > 1 {
        let t = h[h.len() - 2];
        f[15] = (b[0] | b[1]) & !(t[0] | t[1])
    }
    if p == 0 {
        f[16] = ALL
    }
    f[17] = free;
    f
}
// Gumbel sampling is confined to the lower levels. The same history always
// produces the same sample, including after undo or during replay.
fn random(seed: &mut u32) -> f32 {
    let mut x = *seed;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *seed = x;
    ((x >> 9) as f32 + 0.5) / 8388608.
}
#[derive(Default)]
struct Node {
    after: Board,
    initial: f32,
    visits: u32,
    pending: u32,
    sum: f32,
    edges: Vec<Edge>,
}
// Each edge has an immutable prior and one word for its move and child.
// Points 0..120 and pass (121) fit in seven bits. Index zero is the root,
// which cannot be a child. Even two new nodes per visit fit in 25 bits.
struct Edge {
    prior: f32,
    link: u32,
}
impl Edge {
    fn new(point: usize, prior: f32) -> Self {
        debug_assert!(point <= 121);
        Self {
            prior,
            link: point as u32,
        }
    }
    fn point(&self) -> usize {
        (self.link & 127) as usize
    }
    fn child(&self) -> Option<usize> {
        let id = (self.link >> 7) as usize;
        (id != 0).then_some(id)
    }
    fn connect(&mut self, id: usize) {
        assert!(id > 0 && id < (1 << 25));
        debug_assert!(self.child().is_none());
        self.link |= (id as u32) << 7;
    }
}

// The two stone sets determine attacks, life, locks, score and empty points.
// The mover's legal set determines its captures and live moves. For the other
// side only legal live moves or captures contribute. At those points the
// board alone determines which of these effects occur. The remaining inputs
// are the last move and the side, stored above the 121 board bits.
// Equality is tested on the full key even when hashes collide. Never reuse
// legality or search statistics: each path checks its own superko history.
type InputKey = [u128; 5];
fn input_key(f: &F, p: usize) -> InputKey {
    [
        f[0],
        f[1],
        f[14],
        f[11] | f[13],
        f[15] | ((p as u128) << 121),
    ]
}
type Evaluations = HashMap<InputKey, usize>;
enum Source {
    New,
    Local(usize),
    Previous(Prior),
}
struct Leaf {
    source: Source,
    path: Vec<usize>,
    legal: u128,
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Halving {
    temperature: f32,
    seed: u32,
    root: Board,
    history: Vec<Board>,
    player: usize,
    tree: Vec<Node>,
    candidates: Vec<usize>,
    pending: Vec<Leaf>,
    evaluations: Option<Evaluations>,
    parallel: bool,
    remaining: usize,
    round: usize,
    round_size: usize,
    prior_visits: usize,
    book: Option<Opening>,
    previous: Frontier,
    transferred: usize,
    answer: Option<usize>,
    finalists: Option<[f32; 4]>,
}
impl Halving {
    pub(crate) fn new(pos: &Position, budget: usize, temperature: f32, seed: u32) -> Self {
        let root = pos.board();
        let answer = if budget > 0 && empty(root).count_ones() <= 16 {
            super::solve(pos, 100000).map(|x| x.1)
        } else {
            None
        };
        Self {
            temperature,
            seed: seed.max(1),
            root,
            history: pos.history.clone(),
            player: pos.player,
            tree: vec![Node::default()],
            candidates: vec![],
            pending: vec![],
            evaluations: (budget >= 1024).then(|| Evaluations::with_capacity(budget)),
            parallel: budget >= 1024,
            remaining: budget,
            round: 0,
            round_size: 0,
            prior_visits: 0,
            book: None,
            previous: Frontier::default(),
            transferred: 0,
            answer,
            finalists: None,
        }
    }
    fn value(&self, e: &Edge) -> f32 {
        let node = &self.tree[e.child().unwrap()];
        -node.sum / node.visits as f32
    }
    fn back(&mut self, path: &[usize], mut value: f32) {
        for &id in path.iter().rev() {
            let t = &mut self.tree[id];
            t.visits += 1;
            t.sum += value;
            value = -value;
        }
    }

    // For each edge, compare the desired probability after policy improvement
    // to the empirical visit fraction. Unexpanded actions inherit a discounted
    // estimate from the parent. Subtracting the maximum avoids large exponents.
    fn select(&self, id: usize) -> usize {
        let t = &self.tree[id];
        if t.edges.len() == 1 {
            return 0;
        }
        let fpu = t.sum / t.visits as f32 - 0.035;
        let mut best = fpu;
        for e in &t.edges {
            if e.child().is_some_and(|k| self.tree[k].visits != 0) {
                best = best.max(self.value(e));
            }
        }
        // Every unvisited action has the same first-play value. Its
        // factor is independent of the prior and only needs one exp.
        let unseen = ((fpu - best) * 16.0).exp();
        let mut mass = [0.; 121];
        let mut total = 0.;
        for (p, e) in mass.iter_mut().zip(&t.edges) {
            let factor = if e.child().is_some_and(|k| self.tree[k].visits != 0) {
                ((self.value(e) - best) * 16.0).exp()
            } else {
                unseen
            };
            *p = e.prior * factor;
            total += *p;
        }
        let mut top = (f32::NEG_INFINITY, 0);
        for (j, e) in t.edges.iter().enumerate() {
            let n = e
                .child()
                .map_or(0, |k| self.tree[k].visits + self.tree[k].pending);
            let gap = mass[j] - n as f32 * total / (t.visits + t.pending) as f32;
            if gap > top.0 {
                top = (gap, j)
            }
        }
        top.1
    }
    // Preserve the exact branch history for superko. A pass changes the
    // viewpoint but does not insert a duplicate board into the history.
    fn descend(&mut self, first: usize, out: &mut Vec<f32>) -> bool {
        let (mut b, mut p) = (self.root, self.player);
        let len = self.history.len();
        let mut path = Vec::with_capacity(16);
        path.push(0);
        let mut passed = false;
        loop {
            let id = *path.last().unwrap();
            if self.tree[id].edges.is_empty() {
                if self.tree[id].pending != 0 {
                    // A collision ends this batch. The same candidate is retried
                    // after the first evaluation has been backed up.
                    self.history.truncate(len);
                    return false;
                }
                let f = features(b, p, &self.history);
                if f[14] != 0 {
                    // The root uses a different prior exponent and is never reused.
                    let mut source = Source::New;
                    if let Some(memo) = self.evaluations.as_mut().filter(|_| id != 0) {
                        let key = input_key(&f, p);
                        let first = *memo.entry(key).or_insert(id);
                        if first != id {
                            source = Source::Local(first);
                        } else if !self.previous.items.is_empty() {
                            if let Some(old) = self.previous.items.remove(&key) {
                                self.transferred += 1;
                                source = Source::Previous(old);
                            }
                        }
                    }
                    if matches!(source, Source::New) {
                        let free = f[17].count_ones() as f32 / 121.;
                        let d = margin_x2(b, p) as f32 / 40.;
                        // Shift in fixed-width blocks so the hot loop needs no
                        // variable 128-bit shifts or per-element allocation checks.
                        for start in [0, 64] {
                            let planes = f.map(|v| (v >> start) as u64);
                            let mut row = [0.0; 20];
                            row[18] = free;
                            row[19] = d;
                            for i in 0..64.min(121 - start) {
                                for j in 0..18 {
                                    row[j] = ((planes[j] >> i) & 1) as u32 as f32;
                                }
                                out.extend_from_slice(&row);
                            }
                        }
                    }
                    for &k in &path {
                        self.tree[k].pending += 1
                    }
                    self.pending.push(Leaf {
                        path,
                        legal: f[14],
                        source,
                    });
                    break;
                }
                if passed || empty(b) == 0 {
                    self.back(&path, margin_x2(b, p).signum() as f32);
                    break;
                }
                self.tree[id].edges.push(Edge::new(121, 1.));
            }
            let j = if id == 0 { first } else { self.select(id) };
            let edge = &self.tree[id].edges[j];
            passed = edge.point() == 121;
            // Edges stay private to one path. Replay the board already
            // checked for this history, including all simultaneous captures.
            let k = match edge.child() {
                Some(k) => {
                    b = self.tree[k].after;
                    k
                }
                None => {
                    if !passed {
                        b = play(b, p, edge.point(), &self.history).unwrap();
                    }
                    let k = self.tree.len();
                    self.tree.push(Node {
                        after: b,
                        ..Node::default()
                    });
                    self.tree[id].edges[j].connect(k);
                    k
                }
            };
            if !passed {
                self.history.push(b);
            }
            p ^= 1;
            path.push(k)
        }
        self.history.truncate(len);
        true
    }
    // Equal samples per candidate allow disjoint subtrees to be evaluated
    // in parallel. Re-rank by the log prior plus backed-up action value.
    fn finish_round(&mut self) {
        let n = self.candidates.len();
        let mut values = Vec::with_capacity(n);
        let mut ranked = Vec::with_capacity(n);
        for (j, &i) in self.candidates.iter().enumerate() {
            let e = &self.tree[0].edges[i];
            let fresh = e.child().map(|_| self.value(e));
            let q = match self.book.as_mut() {
                Some(book) if n > 2 => book.value(j, fresh),
                _ => fresh.unwrap(),
            };
            values.push(q);
            ranked.push((i, opening::score(e.prior, q)));
        }
        if let Some(book) = self.book.as_mut().filter(|_| n > 2) {
            book.finish(values);
        }
        self.prior_visits += self.round_size / n;
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        if n == 2 && self.book.is_some() {
            let first = &self.tree[0].edges[ranked[0].0];
            let second = &self.tree[0].edges[ranked[1].0];
            self.finalists = Some([
                first.point() as f32,
                second.point() as f32,
                self.value(first) - self.value(second),
                ranked[0].1 - ranked[1].1,
            ]);
        }
        self.candidates = ranked[..(n / 2).max(1)].iter().map(|pair| pair.0).collect();
    }
    // Even cache hits wait until the same logical batch ends. Resolve
    // pending leaves in order, including repeated inputs within one batch.
    fn receive(&mut self, results: &[f32]) {
        let mut rows = results.chunks_exact(122);
        for leaf in std::mem::take(&mut self.pending) {
            for &k in &leaf.path {
                self.tree[k].pending -= 1
            }
            let id = *leaf.path.last().unwrap();
            if !matches!(leaf.source, Source::New) {
                // Reuse the original policy, never a visit, child or tree link.
                let (value, edges) = match &leaf.source {
                    Source::Local(source) => {
                        let src = &self.tree[*source];
                        debug_assert!(src.visits > 0);
                        (src.initial, &src.edges)
                    }
                    Source::Previous(prior) => (prior.value, &prior.edges),
                    Source::New => unreachable!(),
                };
                let edges = edges
                    .iter()
                    .map(|e| Edge::new(e.point(), e.prior))
                    .collect();
                self.tree[id].initial = value;
                self.tree[id].edges = edges;
                self.back(&leaf.path, value);
                continue;
            }
            let y = rows.next().unwrap();
            self.tree[id].initial = y[121];
            let max = bits(leaf.legal)
                .map(|i| y[i])
                .fold(f32::NEG_INFINITY, f32::max);
            let edges = &mut self.tree[id].edges;
            edges.reserve(leaf.legal.count_ones() as usize);
            let mut sum = 0.;
            for point in bits(leaf.legal) {
                let prior = ((y[point] - max) * if id == 0 { 1. } else { 0.87 }).exp();
                sum += prior;
                edges.push(Edge::new(point, prior))
            }
            for e in edges.iter_mut() {
                e.prior /= sum
            }
            if id == 0 {
                if self.temperature > 0. {
                    let mut top = (-1e9, 0);
                    for e in edges.iter() {
                        let g = -(-random(&mut self.seed).ln()).ln();
                        let score = e.prior.max(1e-30).ln() + self.temperature * g;
                        if score > top.0 {
                            top = (score, e.point())
                        }
                    }
                    self.answer = Some(top.1);
                    return;
                }
                let mut indices: Vec<_> = (0..edges.len()).collect();
                indices.sort_by(|&a, &b| edges[b].prior.total_cmp(&edges[a].prior));
                let width = 1usize
                    << indices
                        .len()
                        .min((self.remaining / 4).clamp(8, 32))
                        .min((self.remaining / 2).max(1))
                        .ilog2();
                indices.truncate(width);
                if width != 32 {
                    self.book = None;
                }
                if let Some(book) = self.book.as_mut() {
                    book.prepare(&indices, edges);
                }
                self.candidates = indices;
            }
            let value = y[121];
            self.back(&leaf.path, value);
        }

        assert!(rows.next().is_none() && rows.remainder().is_empty());
    }
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Halving {
    pub fn resume_opening(&mut self, data: &[u8]) {
        if self.remaining >= 1024
            && self.history.len() <= 20
            && self.tree[0].visits == 0
            && self.pending.is_empty()
        {
            self.book = Some(Opening::new(
                self.remaining,
                &self.history,
                self.player,
                data,
            ))
        }
    }
    // Winner, runner-up, value gap and log-ranking gap after equal visits.
    pub fn finalists(&self) -> Vec<f32> {
        self.finalists.map(Vec::from).unwrap_or_default()
    }
    pub fn recorded_rounds(&self) -> usize {
        self.book.as_ref().map_or(0, |b| b.stored())
    }
    pub fn checkpoint(&self, rounds: usize) -> Vec<u8> {
        self.book
            .as_ref()
            .map_or_else(Vec::new, |b| b.encode(rounds))
    }
    pub fn restored(&self) -> usize {
        self.book.as_ref().map_or(0, |b| b.restored)
    }
    pub fn expanded(&self) -> usize {
        self.tree[0].visits.saturating_sub(1) as usize
    }
    pub fn rejected(&self) -> bool {
        self.book.as_ref().is_some_and(|b| b.mismatch)
    }
    pub fn point(&self) -> Option<usize> {
        self.answer
    }
    // Consume policy logits plus one value per requested input, then
    // return the next batch. Passes, terminal leaves and repeated inputs need no inference.
    pub fn step(&mut self, results: &[f32]) -> Vec<f32> {
        self.receive(results);
        let mut out = Vec::new();
        while self.answer.is_none() {
            if self.tree[0].visits == 0 {
                self.descend(0, &mut out);
                break;
            }
            if self.round == 0 {
                if self.tree[0].visits > 1 {
                    self.finish_round();
                    if self.rejected() {
                        return vec![];
                    }
                }
                let n = self.candidates.len();
                if self.remaining == 0 || n == 1 {
                    self.answer = Some(self.tree[0].edges[self.candidates[0]].point());
                    break;
                }
                self.round = if n <= 2 {
                    self.remaining
                } else {
                    // Each surviving move gets at least one visit. Leave the
                    // last two candidates all remaining simulations.
                    let rounds = n.ilog2() as usize + 1;
                    (self.remaining / rounds / n).max(1) * n
                };
                self.round_size = self.round;
            }
            let n = self.candidates.len();
            let size = if self.parallel && n < 16 {
                // Explore each branch sequentially before allowing additional
                // outstanding visits. They affect counts but do not invent values.
                // All candidates get equally many visits before a round
                // starts. A partial sweep cannot increment the minimum.
                let visits = self.prior_visits + (self.round_size - self.round) / n;
                (n * (1 + visits / 16)).min(16)
            } else {
                n
            };
            out.reserve(size.min(self.round) * 2420);
            for _ in 0..size.min(self.round) {
                let j = (n - self.round % n) % n;
                let offset = self.round_size - self.round;
                let edge = self.candidates[j];
                if self.book.as_mut().is_some_and(|b| b.before(offset)) {
                    break;
                }
                if let Some(b) = self.book.as_mut().filter(|b| b.reused(edge)) {
                    // Its already completed visits are represented by the
                    // checkpoint. Do not create fictitious visits in the tree.
                    b.restored += 1;
                } else if !self.descend(edge, &mut out) {
                    debug_assert!(!self.pending.is_empty());
                    if let Some(b) = self.book.as_mut() {
                        b.collision(offset);
                    }
                    break;
                }
                self.remaining -= 1;
                self.round -= 1;
            }
            if !out.is_empty() {
                break;
            }
            if !self.pending.is_empty() {
                self.receive(&[]);
            }
        }
        out
    }
}
