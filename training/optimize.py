"""One round of training with eight board symmetries and an EMA."""

import time
from copy import deepcopy

import numpy as np
import torch
import torch.nn.functional as F

from model import dev, save

sym = np.array(
    [
        np.rot90(q, k).reshape(-1)
        for q in (np.arange(121).reshape(11, 11), np.arange(121).reshape(11, 11).T)
        for k in range(4)
    ]
)


def fit(m, tag, data, steps, lr, seed, td=0.55, aux=0.28, look=0.12, margin=0.4):
    X, Z = data
    k = m.c[0].in_channels
    stride = X.shape[-1]
    mask_at = stride - 4
    assert mask_at >= k
    print(
        "FIELD",
        tag,
        steps,
        lr,
        len(Z),
        sum(p.numel() for p in m.parameters()),
        [td, aux, look, margin],
        flush=True,
    )
    rng = np.random.default_rng(seed)
    params = list(m.parameters())
    opt = torch.optim.AdamW(params, lr=lr, weight_decay=0.0003)
    avg = deepcopy(m).eval().requires_grad_(False)
    t = time.monotonic()
    m.train()
    for i in range(steps):
        rows = rng.integers(len(Z), size=(256, 1))
        cols = sym[rng.integers(8, size=256)]
        idx = torch.from_numpy((rows * 121 + cols).reshape(-1)).to(dev)
        a = X.view(-1, stride).index_select(0, idx).view(-1, 121, stride)
        y = Z.index_select(0, torch.from_numpy(rows.ravel()).to(dev)).T.contiguous()
        d, q, pw = y.unbind(0)
        x = a[:, :, :k].reshape(-1, 11, 11, k).contiguous()
        with torch.autocast(device_type=dev, dtype=torch.float16, enabled=dev != "cpu"):
            pred = m(x.float() if dev == "cpu" else x)
        p, v, s, o, l, g, fut = [z.float() for z in pred]
        p = p - (1 - a[:, :, 14]) * 100
        line_sum = a[:, :, mask_at + 1].index_select(1, m.idx).view(-1, 252, 5).sum(2)
        targets = (line_sum == 5).long() + 2 * (line_sum == -5).long()
        pol = -(F.log_softmax(p, 1) * a[:, :, mask_at]).sum(1)
        vt = (1.0 - margin) * d.sign() + margin * (d / 10).tanh()
        vt = vt * (1 - td) + td * q
        ce = F.cross_entropy
        loss = (
            (pol * pw).mean()
            + 1.1 * ((v - vt) ** 2).mean()
            + 0.22 * ce(s, (d.floor() + 32).clamp(0, 64).long())
            + 0.72 * ((o - a[:, :, mask_at + 1]) ** 2).mean()
            + 0.90 * ce(l.reshape(-1, 3), targets.flatten())
        )
        if aux:
            # Delta is relative to the noise-free search value. Center on visited moves.
            u = a[:, :, mask_at + 2].float()
            mask = (u > -1).float()
            count = mask.sum(1).clamp_min(1.0)
            err = g - u * 4.0
            err = err - ((err * mask).sum(1) / count)[:, None]
            loss = loss + aux * ((err.square() * mask).sum(1) / count).mean()
        if look:
            loss = (
                loss
                - look * (F.log_softmax(fut, 1) * a[:, :, mask_at + 3]).sum(1).mean()
            )
        opt.param_groups[0]["lr"] = lr * min(
            1.0, (i + 20) / 60.0, 0.35 + (1 - i / steps) * 2.0
        )
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(params, 2.0)
        opt.step()
        if (i + 1) % 10 == 0:
            with torch.no_grad():
                for a0, b0 in zip(avg.parameters(), m.parameters()):
                    a0.lerp_(b0, 0.10)
                for a0, b0 in zip(avg.buffers(), m.buffers()):
                    if a0.dtype == torch.float32:
                        a0.lerp_(b0, 0.12)
        if (i + 1) % 400 == 0 or i + 1 == steps:
            loss = float(loss.detach().cpu().item())
            assert np.isfinite(loss)
            print(
                "loss",
                tag,
                i + 1,
                round(time.monotonic() - t, 1),
                round(loss, 4),
                flush=True,
            )
            m.train()
    save(avg, tag)
    return avg
