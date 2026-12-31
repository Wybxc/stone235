//! CPU-only self-play with a frozen actor for each batch and TD(lambda)
//! returns. No human games, opening book or benchmark positions are read.
#![allow(dead_code)]
#[allow(unused_imports)]
#[path = "../src/game/mod.rs"]
mod game;
#[path = "../src/search/net.rs"]
mod net;
#[path = "../src/search/policy.rs"]
mod policy;
#[path = "../src/search/tactics.rs"]
mod tactics;

use game::*;
use net::*;
use policy::Map;
struct R(u32);
impl R {
    fn draw(&mut self) -> usize {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.0 = x;
        x as usize
    }
    fn f(&mut self) -> f32 {
        self.draw() as f32 / 4294967296.
    }
}
fn episode(w: &Net, map: &Map, r: &mut R, progress: f32) -> Vec<(Input, f32)> {
    let mut history = vec![[0, 0]];
    let mut p = 0;
    let mut prev = false;
    let mut states = vec![];
    let mut b = [0, 0];
    let explore = 0.35 - 0.25 * progress;
    for _ in 0..240 {
        let mut best = -1e9;
        let mut choice = None;
        let order = map.order(b, p);
        let random = r.f() < explore;
        let mut legal = 0;
        for &(i, g) in order.iter().rev() {
            if let Some(t) = play(b, p, i, &history) {
                let x = input(t, p ^ 1);
                let v = forward(w, &x).0;
                let value = (if p == 0 { v } else { -v })
                    + 0.012 * g as f32
                    + r.f() * (if random { 0.48 } else { 0.055 });
                if value > best {
                    choice = Some((t, x, v));
                    best = value
                }
                legal += 1;
                if legal >= 8 {
                    break;
                }
            }
        }
        if let Some((t, x, v)) = choice {
            states.push((x, v));
            history.push(t);
            b = t;
            prev = false;
        } else if prev {
            break;
        } else {
            prev = true
        }
        p ^= 1;
        if empty(b) == 0 {
            break;
        }
    }
    if history.len() >= 240 {
        return vec![];
    }
    // Values are always from Black's perspective, including forced passes.
    let mut target = margin_x2(b, 0).signum() as f32;
    for (x, v) in states.iter_mut().rev() {
        let before = *v;
        *v = target;
        target = 0.93 * target + 0.07 * before;
        if x[20] > 0.95 {
            target = before
        }
    }
    states
}
fn main() {
    let mut w = [0.; D];
    let mut m = [0.; D];
    let mut v = [0.; D];
    let mut r = R(12071977);
    for a in &mut w {
        *a = (r.f() - 0.5) * 0.46
    }

    let mut data = Vec::new();
    let mut wins = 0;
    let mut count = 0;
    for round in 0..128 {
        let batch = std::thread::scope(|scope| {
            let jobs: Vec<_> = (0..6)
                .map(|j| {
                    let net = &w;
                    scope.spawn(move || {
                        let map = Map::new();
                        let mut r = R(724031 + round * 8329 + j * 3101);
                        (0..12)
                            .map(|_| episode(net, &map, &mut r, round as f32 / 128.))
                            .collect::<Vec<_>>()
                    })
                })
                .collect();
            jobs.into_iter()
                .flat_map(|h| h.join().unwrap())
                .collect::<Vec<_>>()
        });
        for ep in batch {
            if let Some((_, t)) = ep.last() {
                wins += (*t > 0.) as usize;
                count += 1;
                data.extend(ep)
            }
        }
        if data.len() > 80000 {
            data.drain(0..data.len() - 80000);
        }
        let mut loss = 0.;
        for _ in 0..120 {
            let mut grad = [0.; D];
            for _ in 0..128 {
                let (x, y) = &data[r.draw() % data.len()];
                let (out, h) = forward(&w, x);
                let e = out - y;
                loss += e * e;
                let delta = e * (1. - out * out) / 128.;
                grad[D - 1] += delta;
                for k in 0..H {
                    if h[k] > 0. {
                        grad[N * H + k] += delta * h[k];
                        let dh = delta * w[N * H + k];
                        for j in 0..N {
                            grad[j * H + k] += dh * x[j]
                        }
                    }
                }
            }
            for j in 0..D {
                let g = grad[j] + w[j] * 0.00005;
                m[j] = 0.9 * m[j] + 0.1 * g;
                v[j] = 0.999 * v[j] + 0.001 * g * g;
                w[j] -= 0.001 * (1. - 0.6 * round as f32 / 128.) * m[j] / (v[j].sqrt() + 1e-7)
            }
        }
        if (round + 1) % 8 == 0 {
            println!("{} {} {} {}", round + 1, count, wins, loss / 15360.);
        }
    }
    let output = std::env::args()
        .nth(1)
        .expect("pass a new output path for the trained Rust weights");
    use std::io::Write;
    let mut file = std::fs::File::create_new(output).unwrap();
    writeln!(file, "pub const W:[f32;{}]={:?};", D, w).unwrap();
}
