"""Final 32-plane residual model and NHWC training weights."""

import os
from copy import deepcopy

import torch
import torch.nn as nn
import torch.nn.functional as F
from safetensors.torch import load_file, save_file

from data import expand, lines

dev = os.environ.get("DEVICE", "musa")
if dev == "musa":
    import torch_musa  # noqa: F401
if dev not in ("musa", "cuda", "cpu"):
    raise ValueError(dev)
torch.set_num_threads(3)
torch.manual_seed(5119)
dtype = torch.float32 if dev == "cpu" else torch.float16


class Residual(nn.Module):
    def __init__(self, blocks=6):
        super().__init__()
        planes, heads = 32, 12
        self.depth = 2 * blocks + 1
        self.c = nn.ModuleList(
            nn.Conv2d(planes if j == 0 else 64, 64, 3, padding=1, bias=False)
            for j in range(self.depth)
        )
        self.n = nn.ModuleList(nn.BatchNorm2d(64) for j in range(self.depth))
        self.map = nn.Linear(64, heads)
        self.g = nn.Linear(64, 64)
        self.v = nn.Linear(64, 66)
        self.l = nn.Linear(40, 3)
        self.pool = nn.ModuleList(
            [
                nn.Sequential(nn.Linear(64, 64), nn.ReLU(), nn.Linear(64, 64))
                for j in range(2)
            ]
        )
        for f in self.pool:
            nn.init.zeros_(f[-1].weight)
            nn.init.zeros_(f[-1].bias)
        self.idx = torch.tensor(lines.reshape(-1), dtype=torch.long, device=dev)

    def forward(self, x, fast=False):
        x = x.permute(0, 3, 1, 2)
        for j in range(self.depth):
            if j % 2:
                skip = x
            x = self.c[j](x)
            if not fast:
                x = self.n[j](x)
            if j and j % 2 == 0:
                x = x + skip
                if j in (self.depth // 2, self.depth - 1):
                    x = (
                        x
                        + self.pool[int(j == self.depth - 1)](x.mean((2, 3)))[
                            :, :, None, None
                        ]
                    )
            x = F.relu(x)
        y = self.map(x.permute(0, 2, 3, 1).reshape(-1, 121, 64))
        v = self.v(F.relu(self.g(x.mean((2, 3)))))
        if fast:
            return torch.cat([y[:, :, 0], v[:, :1].tanh()], 1).float()
        main = (
            y[:, :, 0],
            v[:, 0].tanh(),
            v[:, 1:],
            y[:, :, 1].tanh(),
            self.l(torch.index_select(y[:, :, 2:10], 1, self.idx).reshape(-1, 252, 40)),
        )
        return (*main, y[:, :, 10], y[:, :, 11])

    def fuse(self):
        m = deepcopy(self).eval().cpu()
        for j in range(self.depth):
            m.c[j] = nn.utils.fuse_conv_bn_eval(m.c[j], m.n[j])
        m = m.to(dev, dtype=dtype, memory_format=torch.channels_last)

        @torch.no_grad()
        def infer(x):
            x = expand(x)
            return m(torch.from_numpy(x).to(dev, dtype=dtype), True).cpu().numpy()

        return infer


def restore(name):
    d = load_file(name + ".safetensors")
    blocks = (sum(k.startswith("c.") for k in d) - 1) // 2
    m = Residual(blocks)
    m.load_state_dict(
        {k: (v.permute(0, 3, 1, 2) if v.dim() == 4 else v) for k, v in d.items()}
    )
    return m.to(dev, memory_format=torch.channels_last)


def save(m, name):
    temporary = name + ".safetensors.partial"
    save_file(
        {
            k: (v.permute(0, 2, 3, 1) if v.dim() == 4 else v).contiguous().cpu()
            for k, v in m.state_dict().items()
            if "num_batches" not in k
        },
        temporary,
    )
    os.replace(temporary, name + ".safetensors")
