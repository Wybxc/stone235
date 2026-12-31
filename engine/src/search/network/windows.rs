// Five-stone windows per intersection. One count is 1/8, or 32 fixed-point units.
pub const fn windows() -> [[usize; 5]; 252] {
    let mut w = [[0; 5]; 252];
    let mut n = 0;
    let mut k = 0;
    while k < 4 {
        let d = [1, 11, 10, 12][k];
        let mut i = 0;
        while i + d * 4 < 121 {
            if d == 11 || (d == 10 && i % 11 >= 4) || (d != 10 && i % 11 <= 6) {
                w[n] = [i, i + d, i + 2 * d, i + 3 * d, i + 4 * d];
                n += 1;
            }
            i += 1;
        }
        k += 1;
    }
    assert!(n == 252);
    w
}
const LINES: [[usize; 5]; 252] = windows();
use std::arch::wasm32::*;

const fn start(i: usize) -> usize {
    (14 + i + 2 * (i / 11)) * 32
}

// Existing features are boolean except free/121 and twice-margin/40.
// At 256 units none can land on a half-integer, so nearest matches the
// original, scalar quantizer. dst is a zeroed, padded 13x13 board.
pub(super) fn encode(raw: &[f32], dst: &mut [i32]) {
    assert_eq!(raw.len(), 121 * 20);
    assert_eq!(dst.len(), 169 * 32);
    let mut occ = [0i32; 121];
    for (i, src) in raw.chunks_exact(20).enumerate() {
        let cell = &mut dst[start(i)..][..32];
        // One 4-lane load and store for each group of four features.
        // The chunks contain exactly 20 inputs and at least 20 outputs.
        for j in (0..20).step_by(4) {
            unsafe {
                let v = v128_load(src.as_ptr().add(j).cast());
                let q = f32x4_nearest(f32x4_mul(v, f32x4_splat(256.)));
                v128_store(cell.as_mut_ptr().add(j).cast(), i32x4_trunc_sat_f32x4(q))
            }
        }
        // Pack own, enemy, secure own and secure enemy as four nibbles.
        // Fewer than 16 stones can be counted in any window.
        occ[i] = (cell[0] >> 8) + (cell[1] >> 4) + cell[4] + cell[8] + ((cell[5] + cell[9]) << 4);
    }
    for &[a, b, c, d, e] in &LINES {
        let count = occ[a] + occ[b] + occ[c] + occ[d] + occ[e];
        let own = count & 15;
        let enemy = (count >> 4) & 15;
        let secured = (count >> 8) & 15;
        let blocked = (count >> 12) & 15;
        let points = [a, b, c, d, e].map(start);
        for (index, ours, theirs, held, dead) in [
            (20, own, enemy, secured, blocked),
            (26, enemy, own, blocked, secured),
        ] {
            if dead > 0 {
                continue;
            }
            for i in points {
                dst[i + index] += 32;
            }
            if theirs == 0 && ours > 0 {
                let j = if held == 5 { 5 } else { ours.min(4) as usize };
                for i in points {
                    dst[i + index + j] += 32;
                }
            }
        }
    }
}
