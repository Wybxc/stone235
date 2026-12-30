use std::array;
const ALL: u128 = (1 << 121) - 1;
const LEFT: u128 = ALL / 2047;
const RIGHT: u128 = LEFT << 10;
const DIR: [(usize, u128); 4] = [
    (1, ALL ^ RIGHT),
    (11, ALL),
    (10, ALL ^ LEFT),
    (12, ALL ^ RIGHT),
];
type Board = [u128; 2];
fn bit(i: usize) -> u128 {
    1 << i
}
fn bits(mut a: u128) -> impl Iterator<Item = usize> {
    std::iter::from_fn(move || {
        if a == 0 {
            return None;
        }
        let i = a.trailing_zeros();
        a &= a - 1;
        Some(i as usize)
    })
}
fn empty(b: Board) -> u128 {
    ALL & !(b[0] | b[1])
}
#[inline(always)]
fn attack(x: u128) -> u128 {
    let mut a = 0;
    for (d, m) in DIR {
        let pair = x & m & (x >> d);
        a |= pair | (pair << d);
    }
    a
}
#[inline(always)]
fn sandwich(x: u128) -> u128 {
    let mut a = 0;
    for (d, m) in DIR {
        a |= ((x & m) << d) & (x >> d) & m;
    }
    a
}
#[inline(always)]
fn alive(x: u128) -> u128 {
    let mut a = 0;
    for (d, m) in DIR {
        let mid = ((x & m) << d) & (x >> d) & m & x;
        a |= mid | (mid >> d) | (mid << d);
    }
    a
}
fn score(x: u128) -> i32 {
    let mut n = 0;
    for (d, m) in DIR {
        let two = x & m & (x >> d);
        let four = two & m & (m >> d) & (two >> (2 * d));
        n += (four & (two >> (3 * d))).count_ones() as i32;
    }
    n
}
// Store utility in half-points for exact comparisons in the endgame.
const WHITE_BONUS_X2: i32 = 3;
fn margin_x2(b: Board, p: usize) -> i32 {
    (2 * (score(b[0]) - score(b[1])) - WHITE_BONUS_X2) * if p == 0 { 1 } else { -1 }
}
fn locked(live: u128) -> u128 {
    sandwich(live) & !alive(ALL ^ live)
}
fn play(mut b: Board, p: usize, i: usize, h: &[Board]) -> Option<Board> {
    let q = p ^ 1;
    b[p] |= bit(i);
    let victims = sandwich(attack(b[p])) & b[q];
    if victims != 0 {
        b[q] &= !(victims & !alive(b[q]));
    }
    if sandwich(attack(b[q])) & b[p] & !alive(b[p]) != 0 || h.contains(&b) {
        None
    } else {
        Some(b)
    }
}
struct Map {
    near: [u128; 121],
    windows: Vec<[usize; 5]>,
    coverage: [f64; 121],
}
impl Map {
    fn new() -> Self {
        let mut map = Self {
            near: [0; 121],
            windows: vec![],
            coverage: [0.; 121],
        };
        for i in 0..121 {
            for (d, m) in DIR {
                if m & bit(i) == 0 || i + d >= 121 {
                    continue;
                }
                map.near[i] |= bit(i + d);
                map.near[i + d] |= bit(i);
                if i + 4 * d < 121 && (0..4).all(|k| m & bit(i + k * d) != 0) {
                    let w = array::from_fn(|k| i + k * d);
                    for j in w {
                        map.coverage[j] += 0.24
                    }
                    map.windows.push(w);
                }
            }
        }
        map
    }
    fn local(&self, b: Board, p: usize, i: usize) -> f64 {
        let a = b[p];
        let c = b[p ^ 1];
        let n = self.near[i];
        let u = (a & n).count_ones();
        let v = (c & n).count_ones();
        self.coverage[i]
            + u as f64 * 1.35
            + v.min(2) as f64 * 0.95
            + (if u >= 2 && alive(a | bit(i)) & bit(i) != 0 {
                4.
            } else {
                0.
            })
            + (if v >= 2 && alive(c | bit(i)) & bit(i) != 0 {
                3.
            } else {
                0.
            })
    }
    fn order(&self, b: Board, p: usize) -> Vec<(usize, f64)> {
        let a = b[p];
        let c = b[p ^ 1];
        let la = alive(a);
        let lc = alive(c);
        let home = a | locked(la);
        let away = c | locked(lc);
        let mut prob = [0.; 121];
        let mut gain = [0.; 121];
        for i in 0..121 {
            prob[i] = if bit(i) & a != 0 {
                1.
            } else if bit(i) & c != 0 {
                0.
            } else if bit(i) & home != 0 {
                1.
            } else if bit(i) & away != 0 {
                0.
            } else {
                let weight = |v: u128, l: u128| {
                    let n = self.near[i];
                    (n & v).count_ones() as f64 * 0.55 + (n & l).count_ones() as f64 * 0.45
                };
                0.5 + 0.32 * ((weight(a, la) - weight(c, lc)) * 0.5).tanh()
            };
        }
        let bonus = [0., 0.08, 0.32, 1.35, 5., 0.];
        for w in &self.windows {
            let (mut x, mut y, mut u, mut v) = (1., 1., 0, 0);
            for &j in w {
                let z = prob[j];
                x *= z;
                y *= 1. - z;
                u += (z == 1.) as usize;
                v += (z == 0.) as usize
            }
            for &j in w {
                let z = prob[j];
                if z > 0. && z < 1. {
                    gain[j] += x / z
                        + y / (1. - z)
                        + if v == 0 { bonus[u] } else { 0. }
                        + if u == 0 { bonus[v] * 0.95 } else { 0. };
                }
            }
        }
        let mut out = Vec::new();
        for i in bits(empty(b)) {
            let g = if bit(i) & (home | away) != 0 {
                -50.
            } else {
                let save = (alive(a | bit(i)) & a & !la & self.near[i]).count_ones();
                let threat = (sandwich(attack(a) | bit(i)) & c & !lc & self.near[i]).count_ones();
                self.local(b, p, i) + gain[i] * 1.55 + save as f64 * 2.2 + threat as f64 * 3.
            };
            out.push((i, (g * 1e8).round() / 1e8))
        }
        out.sort_unstable_by(|x, y| x.1.total_cmp(&y.1).then(y.0.cmp(&x.0)));
        out
    }
}
struct Rng(u32);
impl Rng {
    fn next(&mut self) -> u32 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x
    }
}
fn rollout(
    map: &Map,
    mut b: Board,
    mut p: usize,
    h: &mut Vec<Board>,
    root: usize,
    rng: &mut Rng,
) -> Option<i32> {
    let mut pool = [0; 121];
    let mut len = 0;
    for j in bits(empty(b)) {
        pool[len] = j;
        len += 1
    }
    let mut pass = false;
    for _ in 0..190 {
        if len == 0 {
            return Some(margin_x2(b, root));
        }
        let own = locked(alive(b[p]));
        let opp = locked(alive(b[p ^ 1]));
        let mut moved = false;
        for n in (1..=len).rev() {
            let mut idx = 0;
            let mut best = -1e9;
            for j in 0..n.min(7) {
                let k = j + ((rng.next() as u64 * (n - j) as u64) >> 32) as usize;
                pool.swap(j, k);
                let i = pool[j];
                let v = if bit(i) & own != 0 {
                    -60.
                } else if bit(i) & opp != 0 {
                    -90.
                } else {
                    map.local(b, p, i) + rng.next() as f64 * (3. / 4294967296.)
                };
                if v > best {
                    idx = j;
                    best = v
                }
            }
            if let Some(t) = play(b, p, pool[idx], h) {
                len -= 1;
                pool[idx] = pool[len];
                for j in bits(b[p ^ 1] & !t[p ^ 1]) {
                    pool[len] = j;
                    len += 1
                }
                h.push(t);
                b = t;
                moved = true;
                break;
            }
            pool.swap(idx, n - 1)
        }
        if !moved && pass {
            return Some(margin_x2(b, root));
        }
        pass = !moved;
        p ^= 1;
    }
    None
}
fn solve(
    b: Board,
    p: usize,
    h: &mut Vec<Board>,
    mut alpha: i32,
    beta: i32,
    pass: bool,
    remaining: &mut usize,
    d: usize,
) -> Option<(i32, usize)> {
    if d > 32 || *remaining == 0 {
        return None;
    }
    *remaining -= 1;
    let mut best = (-999, 121);
    for j in bits(empty(b)) {
        if let Some(t) = play(b, p, j, h) {
            h.push(t);
            let r = solve(t, p ^ 1, h, -beta, -alpha, false, remaining, d + 1);
            h.pop();
            let value = -r?.0;
            if value > best.0 {
                best = (value, j)
            }
            alpha = alpha.max(value);
            if alpha >= beta {
                break;
            }
        }
    }
    if best.1 < 121 {
        return Some(best);
    }
    if pass || empty(b) == 0 {
        return Some((margin_x2(b, p), 121));
    }
    Some((
        -solve(b, p ^ 1, h, -beta, -alpha, true, remaining, d + 1)?.0,
        121,
    ))
}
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
fn search(mut h: Vec<Board>, p: usize, iterations: u32, seed: u32) -> u32 {
    let b = *h.last().unwrap();
    let free = empty(b).count_ones();
    if free <= 7 {
        if let Some((_, i)) = solve(b, p, &mut h, -999, 999, false, &mut 100_000, 0) {
            return i as u32;
        }
    }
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
    (tree[0].visits.min(0xffffff) << 8) | best.2 as u32
}
#[no_mangle]
pub extern "C" fn alloc(n: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; n * 121].into_boxed_slice()) as *mut u8
}
fn read(ptr: *const u8, n: usize) -> Vec<Board> {
    unsafe { std::slice::from_raw_parts(ptr, n * 121) }
        .chunks_exact(121)
        .map(|s| {
            let mut b = [0, 0];
            for (i, &x) in s.iter().enumerate() {
                if x != 0 {
                    b[(x - 1) as usize] |= bit(i)
                }
            }
            b
        })
        .collect()
}
#[no_mangle]
pub extern "C" fn choose(ptr: *const u8, n: usize, p: usize, iterations: u32, seed: u32) -> u32 {
    search(read(ptr, n), p - 1, iterations, seed)
}
#[cfg(testing)]
#[no_mangle]
pub extern "C" fn check(ptr: *mut u8, n: usize, p: usize, i: usize) -> i32 {
    let h = read(ptr, n);
    let b = h[n - 1];
    if i == 121 {
        return margin_x2(b, p - 1);
    }
    if let Some(t) = play(b, p - 1, i, &h) {
        for j in 0..121 {
            unsafe { *ptr.add(j) = ((t[0] & bit(j) != 0) as u8) + 2 * ((t[1] & bit(j) != 0) as u8) }
        }
        1
    } else {
        0
    }
}

// A proof must cover both players' mistakes as well as optimal play.
struct Proof {
    memo: std::collections::HashMap<(Board, usize), i32>,
    remaining: usize,
    captures: usize,
}
impl Proof {
    fn winner(&mut self, h: &mut Vec<Board>, p: usize, depth: usize, quiet: bool) -> i32 {
        let b = *h.last().unwrap();
        if quiet {
            if let Some(&w) = self.memo.get(&(b, p)) {
                return w;
            }
        }
        if self.remaining == 0 || depth >= 40 {
            return 0;
        }
        self.remaining -= 1;
        let before = self.captures;
        let mut result = 0;
        for side in [p, p ^ 1] {
            for i in bits(empty(b)) {
                if let Some(next) = play(b, side, i, h) {
                    let capture = next[side ^ 1] != b[side ^ 1];
                    self.captures += capture as usize;
                    h.push(next);
                    let w = self.winner(h, side ^ 1, depth + 1, quiet && !capture);
                    h.pop();
                    if w == 0 || (result != 0 && result != w) {
                        return 0;
                    }
                    result = w;
                }
            }
            if result != 0 {
                break; // Only try the other side on a forced pass.
            }
        }
        if result == 0 {
            result = if margin_x2(b, 0) > 0 { 1 } else { 2 };
        }
        // With no captures before or below this node, move order cannot
        // affect superko. Even a first capture adds a stone absent in every
        // ancestor since the root, so it cannot be hidden by that path.
        if quiet && before == self.captures {
            self.memo.insert((b, p), result);
        }
        result
    }
}
#[no_mangle]
pub extern "C" fn fixed_winner(ptr: *const u8, n: usize, p: usize) -> i32 {
    let mut h = read(ptr, n);
    let b = h[n - 1];
    // Existing fives are permanent. Give the opponent every point outside
    // our permanent triples for an upper bound even if captures occur.
    for side in 0..2 {
        let mut worst = b;
        worst[side ^ 1] = ALL ^ alive(b[side]);
        if margin_x2(worst, side) > 0 {
            return side as i32 + 1;
        }
    }
    if empty(b).count_ones() > 18 {
        return 0;
    }
    Proof {
        memo: std::collections::HashMap::new(),
        remaining: 200_000,
        captures: 0,
    }.winner(&mut h, p - 1, 0, true)
}
