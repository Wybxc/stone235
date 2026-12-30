# 二攻三活五得棋

[在线对弈](https://stone235.pages.dev/) · 11 路棋盘，黑先白后。白方补偿1分，平局白胜。

实时计分、终局、回放和 AI 评估统一按白方加 1.5 分计算。五连得分为整数，因此黑方原始得分至少领先 2 分才能获胜。

二连可攻，三连则活。由两枚具备攻击能力的棋子对向夹击，可以提走非活子。终局按五连计分，允许重叠。完整棋规见游戏内「规则」。

「新局」中可分别为黑方和白方选择玩家或电脑。支持同屏双人、人机对战和电脑自对弈。双人和电脑自对弈时逐手悔棋，人机对战时回到玩家上次落子前。电脑自对弈可随时暂停，悔棋后点击「继续」恢复。

对局中和终局后均可打开「回放」。拖动进度条、用左右方向键逐手查看，或点击播放。Home 和 End 跳转到开局和最新一手，Esc 返回原局。回放期间暂停电脑，退出后恢复进入前的状态。回放仅保留本局未悔掉的历史，刷新或开始新局后清空。

支持单次 AI 推荐和受攻提示。电脑与推荐均在 Web Worker 中运行。每手固定 65,536 轮 MCTS，剩余不超过 7 个空点时先尝试精确搜索，上限为 100,000 个节点。棋局历史和行棋方决定随机种子。

## 本地构建

需要 Node.js 20 或更新版本，以及通过 rustup 安装的稳定版 Rust。无需第三方 npm 依赖。

```sh
rustup target add wasm32-unknown-unknown
npm run build
```

直接打开 `dist/index.html` 即可离线游玩。构建时会把样式、脚本和 WebAssembly 嵌入页面。

## 开发与测试

- `src/index.html`、`src/style.css`、`src/app.js` 管理界面和交互。
- `src/rules.js` 负责落子、提子、禁着、计分与受攻判定。
- `engine/core.rs` 是 Rust 搜索引擎，`src/worker.js` 加载 WASM，`src/search.js` 提供 JavaScript 备用搜索。
- `npm test` 运行规则测试、两套引擎的逐手对照及残局验证。
- `npm run test:repeat` 检查固定预算下的搜索可重复性，耗时较长。
- 可选的浏览器测试需要 Playwright 和 Chrome。构建后运行 `node tests/modes.cjs`，检查四种对弈组合、暂停和悔棋。运行 `node tests/replay.cjs` 验证对局中及终局后的历史回放。

## Cloudflare Pages

生产分支为 `main`，根目录执行 `npm run build`，发布目录为 `dist`。推送到生产分支后由 Pages 构建部署。

## 棋理

网页顶部的「棋理」收录《二攻三活五得棋·棋理》全文，可按目录跳转至七个章节。正文保存在 [src/strategy.html](src/strategy.html)，随网页一同构建，支持离线阅读。

## 开源协议

本项目采用 [Apache License 2.0](LICENSE)。
