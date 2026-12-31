"""S18 calibration and INT8 export for the browser."""

import argparse
import hashlib
from pathlib import Path

import numpy as np
from safetensors.numpy import load_file

from data import expand, record, states


def f32(name, review=False):
    d = load_file(name)
    layers = []
    depth = sum(k.startswith("c.") for k in d)
    assert depth % 2 == 1
    for j in range(depth):

        def get(k):
            return d[f"n.{j}.{k}"]

        scale = get("weight") / np.sqrt(get("running_var") + 1.0e-5)
        bias = get("bias") - get("running_mean") * scale
        layers.append((d[f"c.{j}.weight"].reshape(64, -1) * scale[:, None], bias))
    ctx = "pool.0.0.weight" in d
    for layer in ["map", "g", "v"] + (
        [f"pool.{i}.{j}" for i in (0, 1) for j in (0, 2)] if ctx else []
    ):
        size = 1 if layer in ["map", "v"] else 64
        layers.append((d[layer + ".weight"][:size], d[layer + ".bias"][:size]))
    if review:
        # Only the point ownership row and 65 score rows. Leave the two
        # existing heads unchanged, including their calibration arithmetic.
        for key, stop in [("map", 2), ("v", 66)]:
            layers.append((d[key + ".weight"][1:stop], d[key + ".bias"][1:stop]))
    return layers, depth, ctx


def quant(w):
    s = np.maximum(abs(w).max(1) / 127, 1.0e-8).astype("f")
    best = np.full(len(s), np.inf)
    opt = s.copy()
    for c in np.linspace(0.95, 1.01, 25):
        t = s * np.float32(c)
        q = np.clip(np.rint(w / t[:, None]), -127, 127)
        err = ((w - q * t[:, None]) ** 2).sum(1)
        mask = err < best
        opt[mask] = t[mask]
        best[mask] = err[mask]
    s = opt
    q = np.clip(np.rint(w / s[:, None]), -127, 127).astype("i1")
    return s, q


def refined(X, U, W, B):
    X = X.reshape(-1, W.shape[1])
    U = U.reshape(-1, W.shape[1])
    Y = X @ W.T + B
    mu = U.mean(0, dtype="d").astype("f")
    my = Y.mean(0, dtype="d").astype("f")
    centered = U - mu
    cov = (centered.T @ centered).astype("d") / len(U)
    factor = 0.18
    reg = factor * max(1e-3, cov.diagonal().mean())
    cov.flat[:: len(cov) + 1] += reg
    target = (centered.T @ (Y - my)).astype("d") / len(U) + reg * W.T
    w = np.linalg.solve(cov, target).T.astype("f")
    s, q = quant(w)
    for k in range(5):
        resid = target - cov @ (q.T * s)
        for i in np.argsort(-cov.diagonal()):
            old = q[:, i]
            change = np.round(resid[i] / (cov[i, i] * s)).clip(
                -127 - old.astype("i"), 127 - old.astype("i")
            )
            if not np.any(change):
                continue
            q[:, i] = (old + change).astype("i1")
            resid -= np.outer(cov[:, i], change * s)
        v = q.T.astype("d")
        num = (v * target).sum(0)
        denom = (v * (cov @ v)).sum(0)
        ok = (denom > 1e-10) & (num > 1e-10)
        s = np.where(ok, num / np.maximum(denom, 1e-10), s).astype("f")
    qw = q.T * s
    b = my - mu @ qw
    return Y, U @ qw + b, (s, b.astype("f"), q)


def patches(y):
    return (
        np.lib.stride_tricks.sliding_window_view(
            np.pad(y, ((0, 0), (1, 1), (1, 1), (0, 0))), (3, 3), axis=(1, 2)
        )
        .transpose(0, 1, 2, 4, 5, 3)
        .reshape(len(y) * 121, -1)
    )


def calibrated(name, X, output, review=None):
    layers, d, c = f32(name, review is not None)
    result = [None] * len(layers)

    def layer(i, x, u):
        a, b, result[i] = refined(x, u, *layers[i])
        return a, b

    assert (d, c, layers[0][0].shape[1]) == (13, True, 288)
    X = expand(X)
    y = X
    z = np.floor(y * 256 + 0.5) / 256
    for j in range(d):
        if j % 2:
            skip = y
            skipq = z
        y, z = layer(j, patches(y), patches(z))
        y = y.reshape(-1, 11, 11, 64)
        z = np.floor(z.reshape(-1, 11, 11, 64) * 256 + 0.5) / 256
        if j and j % 2 == 0:
            y += skip
            z += skipq
            if c and j in (d // 2, d - 1):
                k = d + 3 + 2 * int(j == d - 1)
                a, b = layer(k, y.mean((1, 2)), np.round(z.mean((1, 2)) * 256) / 256)
                a, b = layer(k + 1, a.clip(0), np.round(b.clip(0) * 256) / 256)
                y += a[:, None, None, :]
                z += np.round(b[:, None, None, :] * 256) / 256
        y = y.clip(0)
        z = z.clip(0, 127.9961)
    layer(d, y, z)
    a, b = layer(d + 1, y.mean((1, 2)), z.mean((1, 2)))
    va, vb = layer(d + 2, a.clip(0), b.clip(0))
    if review is not None:
        layer(-2, y, z)
        layer(-1, a.clip(0), b.clip(0))
    with open(output, "wb") as f:
        f.write(b"S235N" + bytes([1, d, 3]))
        for s, b, q in result[: d + 7]:
            for v in (s, b, q):
                assert np.isfinite(v).all()
                v.tofile(f)
    if review is not None:
        with open(review, "wb") as f:
            f.write(b"S235RVA1")
            f.write(hashlib.sha256(Path(output).read_bytes()).digest())
            for head in result[-2:]:
                for v in head:
                    assert np.isfinite(v).all()
                    v.tofile(f)
    print(
        name,
        "calibration value MAE",
        round(float(abs(np.tanh(va) - np.tanh(vb)).mean()), 6),
        flush=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("weights")
    parser.add_argument("calibration", help="Self-play .dat file")
    parser.add_argument("output")
    parser.add_argument("--review", help="Output a separate pair of replay heads")
    parser.add_argument("--samples", type=int, default=768)
    args = parser.parse_args()
    a = np.memmap(args.calibration, dtype=record, mode="r")
    ids = np.random.default_rng(11785).choice(len(a), args.samples, replace=False)
    calibrated(
        args.weights, states(a[ids]).reshape(-1, 11, 11, 20), args.output, args.review
    )
