//! Batched self-play for the final training stage only.
mod endgame;
mod features;
#[path = "../engine/src/game/mod.rs"]
#[allow(dead_code)]
mod game;
mod windows;
use features::*;
use game::*;
struct Edge {
    i: usize,
    prior: f32,
    k: usize,
}
struct Node {
    b: Board,
    p: usize,
    n: u32,
    w: f32,
    e: Vec<Edge>,
    prev: usize,
}
impl Node {
    fn new(b: Board, p: usize, prev: usize) -> Self {
        Self {
            b,
            p,
            n: 0,
            w: 0.,
            e: vec![],
            prev,
        }
    }
}
struct Race {
    left: Vec<(usize, f32)>,
    used: usize,
    limit: usize,
}
impl Race {
    fn score(&self, j: usize, tree: &[Node]) -> f32 {
        let k = tree[0].e[j].k;
        if k == 0 {
            return 0.;
        }
        -tree[k].w / tree[k].n as f32
    }
    fn select(&mut self, tree: &[Node], budget: usize, scale: f32) -> usize {
        if self.used == self.limit && self.left.len() > 1 {
            let mut scored = self.left.clone();
            scored.sort_by(|&(a, x), &(b, y)| {
                (y + scale * self.score(b, tree)).total_cmp(&(x + scale * self.score(a, tree)))
            });
            scored.truncate(self.left.len() / 2);
            self.left = scored;
            self.setlimit(budget);
        }
        let j = self.left[self.used % self.left.len()].0;
        self.used += 1;
        j
    }
    fn setlimit(&mut self, b: usize) {
        let n = self.left.len();
        let rounds = n.ilog2() as usize + 1;
        self.limit = if n <= 2 {
            b
        } else {
            self.used + ((b - self.used) / rounds / n).max(1) * n
        };
    }
}
#[derive(Copy, Clone)]
struct Config {
    budget: usize,
    width: usize,
    scale: f32,
    cp: f32,
    fpu: f32,
    temp: f32,
    blend: f32,
    reduce: f32,
}
fn config(k: &str) -> Config {
    let a: Vec<f32> = std::env::var(k)
        .unwrap()
        .split(',')
        .map(|z| z.parse().unwrap())
        .collect();
    Config {
        budget: a[0] as usize,
        width: a[1] as usize,
        scale: a[2],
        cp: a[3],
        fpu: a[4],
        temp: a[5],
        blend: a[6],
        reduce: a[7],
    }
}
pub struct G {
    cfg: Config,
    race: Race,
    scale: f32,
    pos: Position,
    tree: Vec<Node>,
    path: Vec<usize>,
    h: Vec<Board>,
    pending: Option<F>,
    root: F,
    steps: usize,
    moves: Vec<u8>,
    aux: Vec<u8>,
    raw: f32,
    data: Vec<(F, [u16; 121], usize)>,
    rng: u32,
    budget: usize,
    id: usize,
    done: bool,
}
impl G {
    fn new(id: usize, seed: u32) -> Self {
        let cfg = config("STONE235_SEARCH");
        Self {
            cfg,
            race: Race {
                left: vec![],
                used: 0,
                limit: 0,
            },
            scale: cfg.scale,
            pos: Position::initial(),
            tree: vec![],
            path: vec![],
            h: vec![],
            pending: None,
            root: [0; 18],
            steps: 0,
            moves: vec![],
            data: vec![],
            aux: vec![],
            raw: 0.,
            rng: seed + 9137 * id as u32,
            budget: cfg.budget,
            id,
            done: false,
        }
    }
    fn rand(&mut self) -> f32 {
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        (x >> 8) as f32 / 16777216.
    }
    fn back(&mut self, v: f32) {
        let path = &self.path;
        let p = self.tree[*path.last().unwrap()].p;
        for &k in path {
            let t = &mut self.tree[k];
            t.w += if t.p == p { v } else { -v };
            t.n += 1
        }
        self.steps += 1
    }
    fn receive(&mut self, y: &[f32]) {
        let Some(f) = self.pending.take() else { return };
        let id = *self.path.last().unwrap();
        let mut e = Vec::with_capacity(f[14].count_ones() as usize);
        let mut sum = 0.;
        let max = bits(f[14]).map(|i| y[i]).fold(f32::NEG_INFINITY, f32::max);
        for i in bits(f[14]) {
            let prior = ((y[i] - max) * if id == 0 { self.cfg.temp } else { 0.87 }).exp();
            sum += prior;
            e.push(Edge { i, prior, k: 0 })
        }
        for t in &mut e {
            t.prior /= sum;
        }
        if id == 0 {
            self.raw = y[121];
            let want = self.cfg.width;
            let max = want.min(e.len()).min((self.budget / 2).max(1));
            let width = 1usize << max.ilog2();
            let mut pool = vec![];
            for (j, a) in e.iter().enumerate() {
                let z = {
                    let group = (self.id / 2) % 4;
                    let decay = match self.moves.len() {
                        0..=9 if group == 0 => 2.45,
                        0..=9 => 1.62,
                        10..=23 if group == 0 => 1.38,
                        10..=29 => 1.,
                        30..=55 if group == 1 => 0.63,
                        30..=55 => 1.,
                        56..=90 if group == 1 => 0.52,
                        56..=90 => 0.80,
                        _ => 0.45,
                    };
                    -(-self.rand().max(1e-7).ln()).ln() * self.cfg.blend * decay
                };
                pool.push((j, z + a.prior.max(1e-30).ln()))
            }
            pool.sort_by(|a, b| b.1.total_cmp(&a.1));
            pool.truncate(width);
            self.race = Race {
                left: pool,
                used: 0,
                limit: 0,
            };
            self.race.setlimit(self.budget);
        }
        self.tree[id].e = e;
        self.back(y[121]);
    }
    fn advance(&mut self, i: usize) {
        self.pos.place(i).unwrap();
        self.moves.push(i as u8);
        self.tree.clear();
        self.steps = 0;
        assert!(self.moves.len() < 512)
    }
    fn go(&mut self, y: &[f32], x: &mut [f32]) -> bool {
        if self.done {
            return false;
        }
        self.receive(y);
        loop {
            if self.pos.over() {
                self.done = true;
                return false;
            }
            if self.tree.is_empty() {
                self.budget = self.cfg.budget;
                self.scale = self.cfg.scale;
                // Cap randomization. Keep the low-budget rows with a smaller policy weight.
                if self.cfg.budget >= 64 && self.rand() < 0.42 {
                    self.budget = 24;
                    self.scale = self.scale * 0.7;
                }

                let b = self.pos.board();
                let p = self.pos.player;
                if self.budget > 0 && empty(b).count_ones() <= 16 {
                    if let Some((_, i)) = endgame::exact(&self.pos, 30000) {
                        self.advance(i);
                        continue;
                    }
                }
                self.tree.push(Node::new(b, p, 122));
            }
            if self.steps > self.budget {
                let mut v = [0u16; 121];

                let j = self.race.select(&self.tree, self.budget, self.scale);
                let choice = self.tree[0].e[j].i;
                // Improved policy from completed action values, excluding sampling noise
                let mut total = 0.;
                let mut w = 0.;
                for a in &self.tree[0].e {
                    if a.k != 0 {
                        let t = &self.tree[a.k];
                        total -= a.prior * t.w / t.n as f32;
                        w += a.prior
                    }
                }
                let q0 = total / w.max(1e-10) - self.cfg.reduce;
                let mut logits = [-1e8f32; 121];
                let mut top = -1e8f32;
                for a in &self.tree[0].e {
                    let q = if a.k == 0 {
                        q0
                    } else {
                        let t = &self.tree[a.k];
                        -t.w / t.n as f32
                    };
                    logits[a.i] = a.prior.max(1e-30).ln() + self.scale * q;
                    top = top.max(logits[a.i])
                }
                for i in 0..121 {
                    v[i] = (10000. * (logits[i] - top).exp()).round() as u16
                }
                let mut qs = [i16::MIN; 121];
                for a in &self.tree[0].e {
                    if a.k != 0 {
                        let t = &self.tree[a.k];
                        let val = -t.w / t.n as f32;
                        assert!(val.is_finite() && val.abs() <= 1.001);
                        qs[a.i] = (val * 30000.).round() as i16
                    }
                }
                for u in [self.id, self.moves.len(), choice, self.budget] {
                    self.aux.extend((u as u16).to_le_bytes());
                }
                self.aux.extend(self.raw.to_le_bytes());
                for q in qs {
                    self.aux.extend(q.to_le_bytes());
                }
                self.data.push((self.root, v, self.pos.player));
                self.advance(choice);
                continue;
            }
            self.h.clone_from(&self.pos.history);
            self.path.clear();
            let mut id = 0;
            loop {
                self.path.push(id);
                let t = &self.tree[id];
                let (b, p) = (t.b, t.p);
                if t.e.is_empty() {
                    let f = features(b, p, &self.h);
                    if f[14] == 0 {
                        if empty(b) == 0 || t.prev == 121 {
                            self.back(margin_x2(b, p).signum() as f32);
                            break;
                        }
                        let k = self.tree.len();
                        self.tree.push(Node::new(b, p ^ 1, 121));
                        self.tree[id].e.push(Edge {
                            i: 121,
                            k,
                            prior: 1.,
                        });
                        id = k;
                        continue;
                    }
                    if id == 0 {
                        self.root = f
                    }
                    self.pending = Some(f);
                    let free = f[17].count_ones() as f32 / 121.;
                    let d = margin_x2(b, p) as f32 / 40.;
                    for (j, pix) in x.chunks_exact_mut(20).enumerate() {
                        for k in 0..18 {
                            pix[k] = ((f[k] >> j) & 1) as f32
                        }
                        pix[18] = free;
                        pix[19] = d
                    }
                    return true;
                }
                let selected = if id == 0 {
                    self.race.select(&self.tree, self.budget, self.scale)
                } else {
                    let fpu = t.w / t.n as f32 - self.cfg.fpu;
                    let act = |a: &Edge| {
                        if a.k == 0 {
                            fpu
                        } else {
                            let n = &self.tree[a.k];
                            -n.w / n.n as f32
                        }
                    };
                    let max = t.e.iter().map(act).fold(fpu, f32::max);
                    let mut z = 0.;
                    let mut ps = [0.; 121];
                    for (j, a) in t.e.iter().enumerate() {
                        ps[j] = a.prior * ((act(a) - max) * self.cfg.cp).exp();
                        z += ps[j];
                    }
                    let mut top = (-1e9, 0);
                    for (j, a) in t.e.iter().enumerate() {
                        let n = if a.k == 0 { 0 } else { self.tree[a.k].n };
                        let gap = ps[j] - n as f32 * z / t.n as f32;
                        if gap > top.0 {
                            top = (gap, j)
                        }
                    }
                    top.1
                };
                let a = &t.e[selected];
                let (mut k, i) = (a.k, a.i);
                if k == 0 {
                    let m = play(b, p, i, &self.h).unwrap();
                    k = self.tree.len();
                    self.tree.push(Node::new(m, p ^ 1, i));
                    self.tree[id].e[selected].k = k
                }
                if i != 121 {
                    self.h.push(self.tree[k].b)
                }
                id = k;
            }
        }
    }
}

#[no_mangle]
pub extern "C" fn start(n: usize, seed: u32) -> *mut Vec<G> {
    Box::into_raw(Box::new((0..n).map(|i| G::new(i, seed)).collect()))
}
#[no_mangle]
pub unsafe extern "C" fn tick(g: *mut Vec<G>, y: *const f32, x: *mut f32, owner: *mut u8) -> usize {
    let gs = &mut *g;
    let n = gs.len();
    let a = std::slice::from_raw_parts(y, n * 122);
    let b = std::slice::from_raw_parts_mut(x, n * 2420);
    let size = (n + 9) / 10;
    let o = std::slice::from_raw_parts_mut(owner, n);
    std::thread::scope(|s| {
        let mut jobs = vec![];
        for (((gg, ys), xs), os) in gs
            .chunks_mut(size)
            .zip(a.chunks(size * 122))
            .zip(b.chunks_mut(size * 2420))
            .zip(o.chunks_mut(size))
        {
            jobs.push(s.spawn(move || {
                let mut active = 0;
                for (((t, v), u), out) in gg
                    .iter_mut()
                    .zip(ys.chunks(122))
                    .zip(xs.chunks_mut(2420))
                    .zip(os)
                {
                    if t.go(v, u) {
                        *out = 0;
                        active += 1;
                    } else {
                        *out = 2
                    }
                }
                active
            }))
        }
        jobs.into_iter().map(|j| j.join().unwrap()).sum()
    })
}
#[no_mangle]
pub unsafe extern "C" fn finish(g: *mut Vec<G>) {
    let gs = Box::from_raw(g);

    let mut samples = vec![];
    let mut aux = vec![];
    for t in gs.iter() {
        assert!(t.done);
        let b = t.pos.board();
        aux.extend_from_slice(&t.aux);
        for (f, v, p) in &t.data {
            record(&mut samples, f, v, *p, b)
        }
    }
    std::fs::write(format!("out{}.q", std::process::id()), aux).unwrap();
    std::fs::write(format!("out{}.dat", std::process::id()), samples).unwrap();
}
