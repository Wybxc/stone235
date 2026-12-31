# E56 训练复现

这里只保留已发布模型的最后一次训练（第 49 至 56 轮）。原实验使用 MTT S4000，在已有权重和自对弈样本上继续训练。仓库不包含训练检查点、棋谱和校准集。已有的 [INT8 模型](../engine/model.int8) 供网页推理，缺少训练辅助头与批归一化统计，无法直接接续原实验。

## 环境与运行

从仓库根目录进入 `training/`。需要 Python 3.11 以上、稳定版 Rust 和 PyTorch。原平台需预装相互兼容的 PyTorch 与 torch_musa。使用 CUDA 时安装对应的 PyTorch，在下面命令中将 `DEVICE` 改为 `cuda`。用 `cpu` 可以在小规模下检查流程，完整训练用时较长。

```sh
cd training
python -m pip install numpy safetensors
sh build.sh
DEVICE=musa python -u train.py runs/new --fresh
python quantize.py runs/new/e56.safetensors runs/new/self58.dat runs/new/model.int8 --review runs/new/review.int8
```

`--fresh` 用随机权重启动同一套训练流程，前七轮逐步填满回放窗口。示例使用末轮自对弈数据作校准。它可以独立运行，训练起点和校准集与原实验不同，不能据此期待相同的权重或棋力。

在相同目录、相同配置下重跑命令可以跳过已完成的自对弈批次和训练分支。更改配置请换一个空目录。运行产物默认放在示例的 `runs/` 下，不参与网页构建。

## 按原实验接续

将下列自备文件放入 `runs/original/`。

- `h48.safetensors`、`i48.safetensors`、`k48.safetensors`。卷积核按输出通道、行、列、输入通道排列。
- `self44.dat` 至 `self50.dat` 和每个同名的 `.q` 文件。每条局面与搜索统计按行对应，二进制布局见 [data.py](data.py)。
- `sp6.dat`。原始量化校准集，只在导出时读取。

```sh
DEVICE=musa python -u train.py runs/original
python quantize.py runs/original/e56.safetensors runs/original/sp6.dat runs/original/model.int8 --review runs/original/review.int8
```

## 最后八轮

[final.toml](final.toml) 给出轮次、种子、搜索和优化配置。[train.py](train.py) 把原先并行的训练任务按轮顺序执行。每轮由上一轮的一个模型为双方生成 704 局，所有分支使用相同的回放样本。E 分支从 I48 分出，只学习，不参与生成对局。

| 轮次 | 49 | 50 | 51 | 52 | 53 | 54 | 55 | 56 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 自对弈模型 | H48 | I49 | K50 | I51 | H52 | I53 | K54 | I55 |
| 新样本批次 | 51 | 52 | 53 | 54 | 55 | 56 | 57 | 58 |
| 常规访问量 | 384 | 512 | 384 | 512 | 384 | 512 | 384 | 512 |

1. [自对弈](selfplay.rs) 复用项目棋规。根节点加入 Gumbel 噪声并逐轮淘汰候选，42% 的着手将预算降至 24。去掉探索噪声后生成策略标签。至多剩 16 个空点时尝试精确求解，已解出的着手不写入训练样本。
2. [数据](data.py) 取最近八批，每批留出前 4,096 个位置。第 49 轮使用第 44 至 51 批，第 56 轮使用第 51 至 58 批。每步随机抽取 256 个位置并做棋盘八向对称变换。
3. [网络](model.py) 使用 32 个输入平面、64 通道和两处全局池化反馈。H、I、E 各有 6 个残差块，K 有 4 个。E 的训练参数共 488,457 个。
4. [优化](optimize.py) 每轮重新建立 AdamW，学习率峰值为 0.00006。H、K 每轮各更新 900 次，I 更新 1,800 次，E 更新 3,600 次。除策略与价值外，还学习分差、终盘归属、五连、分支优势与对手下一手。每 10 步更新一次指数移动平均，作为下一轮起点。
5. [导出](quantize.py) 取 E56 的轮内移动平均，将分差和终盘归属头单独导出到 `review.int8`，丢弃其余辅助头，融合卷积与批归一化。从校准集按种子 11785 抽取 768 个位置，采用 0.18 倍协方差对角均值的正则项，迭代 5 次修正整数权重与缩放系数，打包为 INT8。

已发布模型为 490,648 字节，SHA-256 为 `40265e63b35f5a63e9f514a2101a81930eee942c6e08dd3c6ceb0ed46fa12b5f`。该摘要可核对原权重的导出结果。重新训练时，设备和数值库的差异可能改变采样和后续棋谱。

如需使用新模型，同时替换仓库内的 `engine/model.int8` 和 `engine/review.int8` 后在根目录运行 `npm run book` 重算开局库，再运行 `npm run build`。训练脚本不会自动覆盖现有模型。
