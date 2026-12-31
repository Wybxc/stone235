// Five-stone windows per intersection. Dimensions use multiples of 1/8.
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
pub fn add_windows(a: &mut [f32]) {
    debug_assert_eq!(a.len(), 121 * 32);
    let mut own = [0i16; 121];
    let mut fixed = [0i16; 121];
    for i in 0..121 {
        let x = &a[i * 32..][..32];
        own[i] = x[0] as i16 + 16 * x[1] as i16;
        fixed[i] = (x[4] + x[8]) as i16 + 16 * (x[5] + x[9]) as i16;
    }
    for l in LINES.iter() {
        let mut s = 0;
        let mut f = 0;
        for &i in l {
            s += own[i];
            f += fixed[i];
        }
        for side in 0..2 {
            let (ours, theirs, dead, secured) = if side == 0 {
                (s % 16, s / 16, f / 16, f % 16)
            } else {
                (s / 16, s % 16, f % 16, f / 16)
            };
            if dead > 0 {
                continue;
            }
            let start = 20 + side * 6;
            for &i in l {
                a[i * 32 + start] += 0.125;
            }
            if theirs == 0 && ours > 0 {
                let j = if secured == 5 { 5 } else { ours.min(4) } as usize;
                for &i in l {
                    a[i * 32 + start + j] += 0.125;
                }
            }
        }
    }
}
#[no_mangle]
pub unsafe extern "C" fn widen(n: usize, x: *const f32, y: *mut f32) {
    let (k, b) = (20, 32);
    let src = std::slice::from_raw_parts(x, n * 121 * k);
    let dst = std::slice::from_raw_parts_mut(y, n * 121 * b);
    let size = (n + n.min(6) - 1) / n.min(6);
    std::thread::scope(|s| {
        for (xs, ys) in src
            .chunks(size * 121 * k)
            .zip(dst.chunks_mut(size * 121 * b))
        {
            s.spawn(move || {
                let mut p = [0f32; 121 * 32];
                for (a, d) in xs.chunks_exact(121 * k).zip(ys.chunks_exact_mut(121 * b)) {
                    p.fill(0.);
                    for (f, v) in a.chunks_exact(k).zip(p.chunks_exact_mut(32)) {
                        v[..20].copy_from_slice(&f[..20]);
                    }
                    add_windows(&mut p);
                    d.copy_from_slice(&p);
                }
            });
        }
    });
}
