use super::{Edge, Evaluations, Halving, InputKey, Node};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

// Each entry contains the immutable evaluation of one non-root input.
// All visits, move legality, children and carried history stay in their
// original search. Root priors use exponent 1 rather than 0.87.
pub(super) struct Prior {
    pub(super) value: f32,
    pub(super) edges: Vec<Edge>,
}

#[wasm_bindgen]
#[derive(Default)]
pub struct Frontier {
    pub(super) items: HashMap<InputKey, Prior>,
}
#[wasm_bindgen]
impl Frontier {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }
    pub fn size(&self) -> usize {
        self.items.len()
    }
}
impl Frontier {
    pub(super) fn retain(
        &mut self,
        tree: &mut [Node],
        index: &mut Evaluations,
        point: usize,
        cap: usize,
    ) {
        self.items.clear();
        if cap == 0 {
            return;
        }
        // Breadth first over the actual move so less likely continuations
        // and positions far down the previous tree cannot evict replies.
        let Some(seed) = tree[0]
            .edges
            .iter()
            .find(|e| e.point() == point)
            .and_then(Edge::child)
        else {
            return;
        };
        let mut ids = vec![seed];
        let mut read = 0;
        while read < ids.len() && ids.len() < cap {
            let id = ids[read];
            read += 1;
            ids.extend(tree[id].edges.iter().filter_map(Edge::child));
        }
        let mut keep = vec![false; tree.len()];
        for &id in ids.iter().take(cap) {
            keep[id] = true;
        }
        for (key, id) in index.drain() {
            if !keep[id] {
                continue;
            }
            let n = &mut tree[id];
            self.items.insert(
                key,
                Prior {
                    value: n.initial,
                    edges: std::mem::take(&mut n.edges),
                },
            );
        }
    }
}

#[wasm_bindgen]
impl Halving {
    pub fn attach(&mut self, previous: &mut Frontier) {
        std::mem::swap(&mut self.previous, previous);
    }
    pub fn keep(&mut self, target: &mut Frontier, limit: usize) {
        if let (Some(point), Some(ref mut memo)) = (self.answer, &mut self.evaluations) {
            target.retain(&mut self.tree, memo, point, limit.min(32768));
        }
    }
    pub fn transferred(&self) -> usize {
        self.transferred
    }
}
