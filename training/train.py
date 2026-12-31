"""Final E56 run. The E learner consumes the same replay as H, K and I."""

import argparse
import ctypes as ct
import os
import tomllib
from functools import lru_cache
from pathlib import Path

import numpy as np
import torch

from data import dll, prepare
from model import Residual, dev, restore, save
from optimize import fit

CONFIG = tomllib.loads(Path(__file__).with_name("final.toml").read_text())
ptr = ct.c_void_p
dll.start.argtypes = [ct.c_size_t, ct.c_uint32]
dll.start.restype = ptr
dll.tick.argtypes = [ptr] * 4
dll.tick.restype = ct.c_size_t
dll.finish.argtypes = [ptr]
dll.finish.restype = None


def play(tag, teacher, r):
    s = CONFIG["search"]
    cap = s["odd" if r % 2 else "even"]
    args = (
        cap["budget"],
        s["width"],
        cap["scale"],
        s["cp"],
        s["fpu"],
        s["temp"],
        cap["noise"],
        s["reduce"],
    )
    os.environ["STONE235_SEARCH"] = ",".join(map(str, args))
    n = CONFIG["games"]
    infer = restore(teacher).fuse()
    x = np.zeros((n, 11, 11, 20), "f")
    y = np.zeros((n, 122), "f")
    owner = np.zeros(n, "u1")
    games = dll.start(n, CONFIG["play_seed"] + r * CONFIG["play_stride"])
    print("Self-play", tag, teacher, n, args, flush=True)
    while count := dll.tick(games, y.ctypes.data, x.ctypes.data, owner.ctypes.data):
        if count * 5 >= n * 4:
            y = infer(x)
        else:
            ids = np.flatnonzero(owner < 2)
            assert len(ids) == count
            size = min(n, (count + 63) // 64 * 64)
            y[ids] = infer(x[np.resize(ids, size)])[:count]
        assert y.flags.c_contiguous and y.dtype == np.float32 and y.shape == (n, 122)
    dll.finish(games)
    for suffix in (".q", ".dat"):
        os.replace(f"out{os.getpid()}" + suffix, tag + suffix)


@lru_cache(maxsize=8)
def replay(tag):
    x, z = prepare(tag)
    start = CONFIG["holdout"]
    if start >= len(z):
        raise ValueError(f"Not enough rows in {tag}")
    return x[start:], z[start:]


def train(fresh=False):
    first = CONFIG["start"]
    if fresh:
        for key, blocks in [("h", 6), ("k", 4), ("i", 6)]:
            name = f"{key}{first - 1}"
            if not Path(name + ".safetensors").exists():
                save(Residual(blocks), name)
    for r in range(first, CONFIG["end"] + 1):
        # The replay numbering precedes this stage and is offset by two.
        tag = f"self{r + 2}"
        teacher = CONFIG["teachers"][r - first] + str(r - 1)
        if not Path(tag + ".dat").exists():
            play(tag, teacher, r)
        start = r + 3 - CONFIG["window"]
        if fresh:
            start = max(start, first + 2)
        parts = [replay(f"self{j}") for j in range(start, r + 3)]
        data = [
            torch.from_numpy(np.concatenate(chunk)).to(dev) for chunk in zip(*parts)
        ]
        del parts
        for key, steps in CONFIG["steps"].items():
            name = f"{key}{r}"
            if Path(name + ".safetensors").exists():
                continue
            parent = "i" if key == "e" and r == first else key
            fit(
                restore(parent + str(r - 1)),
                name,
                data,
                steps,
                CONFIG["rate_micros"] * 1e-6,
                CONFIG["fit_seed"] + r,
                **CONFIG["loss"],
            )
        del data
        if dev != "cpu":
            getattr(torch, dev).empty_cache()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument(
        "--fresh",
        action="store_true",
        help="Start without the historical weights or replay",
    )
    args = parser.parse_args()
    args.directory.mkdir(parents=True, exist_ok=True)
    os.chdir(args.directory)
    mode = "fresh" if args.fresh else "continuation"
    marker = Path("mode.txt")
    if marker.exists() and marker.read_text() != mode:
        parser.error("Use a separate run directory")
    if not marker.exists() and args.fresh and any(Path(".").iterdir()):
        parser.error("Fresh runs need an empty directory")
    if not args.fresh:
        required = [f"{key}48.safetensors" for key in "hki"] + [
            f"self{i}.{ext}" for i in range(44, 51) for ext in ("dat", "q")
        ]
        missing = [name for name in required if not Path(name).is_file()]
        if missing:
            parser.error("Missing inputs: " + ", ".join(missing))
    marker.write_text(mode)
    train(args.fresh)
