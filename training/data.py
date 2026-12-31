"""Self-play record layout, feature expansion and training targets."""

import ctypes as ct
from pathlib import Path

import numpy as np

dll = ct.CDLL(str(Path(__file__).with_name("selfplay.so")))
dll.widen.argtypes = [ct.c_size_t, ct.c_void_p, ct.c_void_p]
dll.widen.restype = None


def expand(x):
    x = np.ascontiguousarray(x, dtype="f")
    assert x.shape[-1] == 20 and x.size == len(x) * 121 * x.shape[-1] and len(x) > 0
    y = np.empty((*x.shape[:-1], x.shape[-1] + 12), "f")
    dll.widen(len(x), x.ctypes.data, y.ctypes.data)
    return y


record = np.dtype(
    [("x", "u1", (18, 16)), ("v", "<u2", 121), ("end", "u1", (2, 16)), ("z", "<i4")]
)
detail = np.dtype(
    [
        ("gid", "<u2"),
        ("ply", "<u2"),
        ("choice", "<u2"),
        ("budget", "<u2"),
        ("raw", "<f4"),
        ("q", "<i2", 121),
    ]
)
lines = np.array(
    [
        [i + d * k for k in range(5)]
        for d in [1, 11, 10, 12]
        for i in range(121)
        if i + d * 4 < 121 and (d == 11 or (i % 11 >= 4 if d == 10 else i % 11 <= 6))
    ],
    dtype="i",
)


def unpack(x):
    return np.unpackbits(x, axis=2, bitorder="little")[:, :, :121].astype("f")


def prior(y):
    p = y.astype("f") ** 1.25
    return p / p.sum(1, keepdims=True)


def states(a):
    x = unpack(a["x"]).transpose(0, 2, 1)

    def score(b):
        return (b[:, lines].sum(2) == 5).sum(1)

    d = score(x[:, :, 0]) - score(x[:, :, 1]) + 1.5 * (1 - 2 * x[:, 0, 16])
    out = np.empty((len(a), 121, 20), "f")
    out[:, :, :18] = x
    out[:, :, 18] = x[:, :, 17].mean(1)[:, None]
    out[:, :, 19] = d[:, None] / 20
    return out


def next_same(a):
    return np.r_[a[1:] == a[:-1], False]


def field(a, b, d, p):
    q = b["q"].astype("f") / 30000.0
    valid = b["q"] != -32768
    assert np.isfinite(q).all() and valid.any(1).all()
    assert valid[np.arange(len(q)), b["choice"]].all()
    # An improved (noise-free) estimate of the root value from the visited branches.
    pol = p * valid
    pol /= pol.sum(1, keepdims=True).clip(1e-20)
    assert (abs(pol.sum(1) - 1) < 1e-5).all()
    root = (q * pol).sum(1)
    gain = np.where(valid, (q - root[:, None]).clip(-0.8, 0.6), -2.0)
    same = next_same(b["gid"])
    direct = same & np.r_[np.diff(b["ply"]) == 1, False]
    op = np.roll(p, -1, axis=0) * direct[:, None]
    # The game can pass. Reorient future labels by the recorded color.
    color = 1 - 2 * (a["x"][:, 16, 0] > 0).astype("f")
    terminal = 0.60 * np.sign(d) + 0.40 * np.tanh(d / 10)
    target = np.empty(len(q), "f")
    for i in reversed(range(len(q))):
        if not same[i]:
            target[i] = terminal[i]
        else:
            nxt = i + 1
            boot = (0.18 * root[nxt] + 0.82 * target[nxt]) * color[nxt] * color[i]
            target[i] = boot
    target = 0.20 * root + 0.80 * target
    wt = np.where(b["budget"] < 48, 0.45, 1.4)
    return target, wt, gain, op


def prepare(path):
    planes = 32
    a = np.fromfile(path + ".dat", dtype=record)
    b = np.fromfile(path + ".q", dtype=detail)
    if not len(a) or len(a) != len(b):
        raise ValueError("Incomplete replay: " + path)
    d = a["z"].astype("f") / 2
    pol = prior(a["v"])
    td, wt, gain, op = field(a, b, d, pol)
    z = np.stack([d, td, wt], 1).astype("f")
    x = np.empty((len(a), 121, planes + 4), "f2")
    for i in range(0, len(a), 2048):
        sl = slice(i, i + 2048)
        s = states(a[sl])
        s = expand(s)
        y = unpack(a["end"][sl])
        x[sl, :, :planes] = s
        x[sl, :, planes] = pol[sl]
        x[sl, :, planes + 1] = y[:, 0] - y[:, 1]
        x[sl, :, planes + 2] = gain[sl]
        x[sl, :, planes + 3] = op[sl]
    return x, z
