use super::{
    policy::Map,
    rollout::{rollout, Rng},
    SearchResult,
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
                let prior = 0.06 + 0.94 * ((g - t.top) / 3.5).exp();
                let prior = (prior * 1e10).round() / 1e10;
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
pub(super) fn search(mut h: Vec<Board>, p: usize, iterations: u32, seed: u32) -> SearchResult {
    let b = *h.last().unwrap();
    let free = empty(b).count_ones();
    let mut rng = Rng(seed.max(1));
    let map = Map::new();
    let len = h.len();
    let mut tree = vec![Node::new(b, p, 122, 1.)];
    let mut path = Vec::new();
    let scale = (2. * (free as f64).sqrt()).max(4.);
    for _ in 0..iterations {
        h.truncate(len);
        path.clear();
        path.push(0);
        let mut id = 0;
        while let Some(k) = descend(&mut tree, id, &map, &h) {
            id = k;
            path.push(k);
            let t = &tree[k];
            if t.i < 121 {
                h.push(t.b)
            }
            if t.visits == 0 {
                break;
            }
        }
        let t = &tree[id];
        let diff = if t.done {
            Some(margin_x2(t.b, p))
        } else {
            rollout(&map, t.b, t.p, &mut h, p, &mut rng)
        };
        if let Some(v) = diff {
            let r = 0.72 * (v as f64 * 0.5 / scale).tanh() + 0.28 * v.signum() as f64;
            let r = (r * 1e10).round() / 1e10;
            for &k in &path {
                let c = &mut tree[k];
                c.visits += 1;
                c.total += if c.p == p { -r } else { r }
            }
        }
    }
    let mut best = (0, 0., 121);
    for &k in &tree[0].kids {
        let c = &tree[k];
        if (c.visits, c.prior) > (best.0, best.1) {
            best = (c.visits, c.prior, c.i)
        }
    }
    SearchResult {
        point: best.2,
        playouts: tree[0].visits,
    }
}
