use super::{
    policy::Map,
    rollout::{rollout, Rng},
    solve, tactics, SearchOptions, SearchResult,
};
use crate::game::*;
struct Node {
    b: Board,
    p: usize,
    i: usize,
    prior: f64,
    visits: u32,
    total: f64,
    kids: Vec<usize>,
    order: Option<Vec<(usize, f64)>>,
    top: f64,
    done: bool,
}
impl Node {
    fn new(b: Board, p: usize, i: usize, prior: f64) -> Self {
        Self {
            b,
            p,
            i,
            prior,
            visits: 0,
            total: 0.,
            kids: vec![],
            order: None,
            top: 0.,
            done: empty(b) == 0,
        }
    }
}
fn prior(g: f64, top: f64) -> f64 {
    let weight = 0.06 + 0.94 * ((g - top) / 3.5).exp();
    (weight * 1e10).round() / 1e10
}
fn descend(tree: &mut Vec<Node>, id: usize, map: &Map, h: &[Board]) -> Option<usize> {
    let t = &mut tree[id];
    let b = t.b;
    let p = t.p;
    if t.done {
        return None;
    }
    if (t.kids.len() as f64) < 2. + (t.visits as f64).sqrt() * 0.78 {
        let order = t.order.get_or_insert_with(|| map.order(b, p));
        while let Some((i, g)) = order.pop() {
            if let Some(m) = play(b, p, i, h) {
                if t.kids.is_empty() {
                    t.top = g
                }
                let prior = prior(g, t.top);
                let k = tree.len();
                tree[id].kids.push(k);
                tree.push(Node::new(m, p ^ 1, i, prior));
                return Some(k);
            }
        }
        if t.kids.is_empty() {
            if t.i == 121 {
                t.done = true;
                return None;
            }
            let k = tree.len();
            tree[id].kids.push(k);
            tree.push(Node::new(b, p ^ 1, 121, 1.));
            return Some(k);
        }
    }
    let explore = (t.visits as f64 + 1.).sqrt() * 1.1;
    let mut best = -1e9;
    let mut pick = None;
    for &k in &tree[id].kids {
        let c = &tree[k];
        let u = c.total / c.visits.max(1) as f64 + explore * c.prior / (1. + c.visits as f64);
        if u > best {
            best = u;
            pick = Some(k)
        }
    }
    pick
}
#[derive(Default)]
pub struct Engine {
    history: Vec<Board>,
    nodes: Vec<Node>,
    reused: u32,
    full_rollout: bool,
}
// Copy only descendants of the actual line, remapping arena indices.
fn retain(nodes: &mut [Node], id: usize, out: &mut Vec<Node>) -> usize {
    let n = out.len();
    let mut node = std::mem::replace(&mut nodes[id], Node::new([0, 0], 0, 0, 0.));
    let mut kids = std::mem::take(&mut node.kids);
    out.push(node);
    for k in &mut kids {
        *k = retain(nodes, *k, out)
    }
    out[n].kids = kids;
    n
}
impl Engine {
    pub fn traditional() -> Self {
        Self {
            full_rollout: true,
            ..Self::default()
        }
    }
    pub fn reused(&self) -> u32 {
        self.reused
    }
    fn follow(&self, h: &[Board], p: usize) -> Option<usize> {
        if self.nodes.is_empty() || h.len() <= self.history.len() || !h.starts_with(&self.history) {
            return None;
        }
        let mut id = 0;
        for b in &h[self.history.len()..] {
            if let Some(&pass) = self.nodes[id]
                .kids
                .iter()
                .find(|&&k| self.nodes[k].i == 121)
            {
                id = pass
            }
            id = *self.nodes[id]
                .kids
                .iter()
                .find(|&&k| self.nodes[k].b == *b)?;
        }
        if self.nodes[id].p != p {
            id = *self.nodes[id]
                .kids
                .iter()
                .find(|&&k| self.nodes[k].i == 121)?
        }
        Some(id)
    }
    pub fn search(&mut self, pos: &Position, options: &SearchOptions) -> Option<SearchResult> {
        self.reused = 0;
        if pos.over() || options.iterations == 0 {
            return None;
        }
        if empty(pos.board()).count_ones() <= 11 {
            if let Some((_, point)) = solve(pos, options.solve_budget) {
                self.nodes.clear();
                return Some(SearchResult { point, playouts: 0 });
            }
        }
        let mut h = pos.history.clone();
        let p = pos.player;
        let (iterations, seed) = (options.iterations, options.seed);
        let b = *h.last().unwrap();
        let free = empty(b).count_ones();
        let mut rng = Rng(seed.max(1));
        let map = Map::new();
        let len = h.len();
        let mut tree = Vec::new();
        if let Some(id) = self.follow(&h, p) {
            // Bound retained work even for long, nearly forced sequences.
            if self.nodes[id].visits <= iterations {
                retain(&mut self.nodes, id, &mut tree);
            } else {
                tree.push(Node::new(b, p, 122, 1.));
            }
            self.reused = tree[0].visits;
        } else {
            tree.push(Node::new(b, p, 122, 1.))
        }
        self.nodes = Vec::new();
        self.history.clone_from(&h);
        let mut order = map.order(b, p);
        tactics::prioritize(b, p, &mut h, &mut order);
        let baseline = super::value::estimate(b, p);
        for (i, weight) in &mut order {
            if let Some(after) = play(b, p, *i, &h) {
                *weight += 0.45 * (super::value::estimate(after, p) - baseline);
            }
        }
        order.sort_unstable_by(|x, y| x.1.total_cmp(&y.1).then(y.0.cmp(&x.0)));
        if !tree[0].kids.is_empty() {
            let top = order
                .iter()
                .rev()
                .find(|&&(i, _)| play(b, p, i, &h).is_some())
                .unwrap()
                .1;
            tree[0].top = top;
            order.retain(|&(i, w)| {
                if let Some(&k) = tree[0].kids.iter().find(|&&k| tree[k].i == i) {
                    tree[k].prior = prior(w, top);
                    false
                } else {
                    true
                }
            });
        }
        tree[0].order = Some(order);
        let mut path = Vec::new();
        let prefix = h.iter().fold([0, 0], |a, b| [a[0] | b[0], a[1] | b[1]]);
        let scale = (2. * (free as f64).sqrt()).max(4.);
        for _ in 0..iterations {
            h.truncate(len);
            path.clear();
            path.push(0);
            let mut seen = prefix;
            let mut id = 0;
            while let Some(k) = descend(&mut tree, id, &map, &h) {
                id = k;
                path.push(k);
                let t = &tree[k];
                if t.i < 121 {
                    seen[t.p ^ 1] |= bit(t.i);
                    h.push(t.b)
                }
                if t.visits == 0 {
                    break;
                }
            }
            let t = &tree[id];
            let (v, terminal) = if t.done {
                (margin_x2(t.b, p) as f64 * 0.5, true)
            } else {
                rollout(
                    &map,
                    t.b,
                    t.p,
                    &mut h,
                    p,
                    &mut rng,
                    t.i == 121,
                    seen,
                    self.full_rollout,
                )
            };
            let r = if terminal {
                0.38 * (v / scale).tanh() + 0.62 * v.signum()
            } else if self.full_rollout {
                (v / (scale * 0.48)).tanh()
            } else {
                v
            };
            let r = (r * 1e10).round() / 1e10;
            for &k in &path {
                let c = &mut tree[k];
                c.visits += 1;
                c.total += if c.p == p { -r } else { r }
            }
        }
        let mut best = (0, 0., 121);
        for &k in &tree[0].kids {
            let c = &tree[k];
            if (c.visits, c.prior) > (best.0, best.1) {
                best = (c.visits, c.prior, c.i)
            }
        }
        self.nodes = tree;
        Some(SearchResult {
            point: best.2,
            playouts: iterations,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reuse_requires_the_played_history_and_adds_the_full_budget() {
        let pos = Position::initial();
        let opt = SearchOptions {
            iterations: 512,
            seed: 7,
            solve_budget: 0,
        };
        let mut e = Engine::default();
        let first = e.search(&pos, &opt).unwrap().point;
        let mut next = Position::initial();
        next.place(first).unwrap();
        let second = e.search(&next, &opt).unwrap();
        assert!(e.reused() > 0);
        assert_eq!(e.nodes[0].visits, opt.iterations + e.reused());
        assert!(next.place(second.point).is_some());
        let mut branch = Position::initial();
        branch.place((first + 1) % 121).unwrap();
        branch.place(first).unwrap();
        assert_eq!(
            e.search(&branch, &opt),
            Engine::default().search(&branch, &opt)
        );
        assert_eq!(e.reused(), 0);
    }

    #[test]
    fn exact_endgame_and_budget_fallback() {
        let moves: Vec<u8> = include_str!("../../../tests/fixtures/endgame.json")
            .trim()
            .trim_matches(&['[', ']'][..])
            .split(',')
            .map(|x| x.trim().parse().unwrap())
            .collect();
        let mut pos = Position::replay(&moves).unwrap();
        while empty(pos.board()).count_ones() > 10 {
            pos.place(crate::search::fast_move(&pos).unwrap()).unwrap();
        }
        assert!(empty(pos.board()).count_ones() > 7);
        let mut opt = SearchOptions {
            iterations: 128,
            seed: 1,
            solve_budget: 100000,
        };
        let mut e = Engine::default();
        let exact = e.search(&pos, &opt).unwrap();
        assert_eq!(exact.playouts, 0);
        assert_eq!(exact.point, solve(&pos, opt.solve_budget).unwrap().1);
        opt.solve_budget = 0;
        let fallback = e.search(&pos, &opt).unwrap();
        assert_eq!(fallback.playouts, opt.iterations);
        assert!(pos.place(fallback.point).is_some());
    }
}
