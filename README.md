# UnchartedPath

用于游戏公司 AI 游戏制作测试的四幕像素动作冒险。项目以 **TypeScript + Three.js + Vite** 实现，将探索、护树、破壁和战友救援串成一段完整旅程，最终交付为可离线运行的 **单文件 HTML**。

![四幕职业攻击与游戏画面](docs/images/gameplay-overview.png)

## 游戏内容

| 幕次 | 场景与职业 | 核心目标 | 攻击表现 |
| --- | --- | --- | --- |
| 第一幕 | 迷雾破局 · 迷雾学者 | 收集 20 枚成长碎片，驱散红雾 | 举杖、星辉光环与星尘扩散 |
| 第二幕 | 荒野护树 · 武道家 | 拦截来敌，让愿望树吸收 15 个灵魂 | 前冲连打、拳影与金色气功波 |
| 第三幕 | 破壁拓荒 · 森林德鲁伊 | 获取 12 点能量，击破三层高墙 | 自然法杖重砸与藤蔓突刺 |
| 第四幕 | 战地庸医 · 医疗职业 | 救起四名队友，协同破盾并击败两阶段 Boss | 生命电击链、除颤电击与毒奶注射 |

角色采用程序生成的 32×32 像素贴图，身体攻击帧与武器分开呈现，每次攻击播放 0.25 秒动作。提灯、拳套、根甲和除颤器逐幕解锁，装备效果会带入后续章节。

四名队友分别为剑士、猎人、学者和舞娘，拥有独立 FSM：倒地待援 → 自主清怪 → 集火 Boss，终局进入庆祝状态。它们会追击小怪、保持职业攻击距离、闪避红圈，并形成半圆阵型持续削盾。舞娘提供治疗与支援，倒地队友由玩家救起。

游戏还包含危急恢复补给、暂停与重开、三段记忆锁定的 DMW 终章，以及通过 Web Audio 合成的音效。

## 开始游戏

直接试玩：下载 [Releases 中的 UnchartedPath.html](https://github.com/tutict/UnchartedPath/releases/latest/download/UnchartedPath.html)，然后用浏览器打开即可。下方步骤用于从源码开发和重新构建。

开发与验证环境为 **Node.js 24.22.1、pnpm 11.25.0**。

```sh
git clone https://github.com/tutict/UnchartedPath.git
cd UnchartedPath
pnpm install --frozen-lockfile
pnpm dev
```

打开终端显示的本地地址即可游玩。

### 生成离线成品

```sh
pnpm build
node tests/singlefile-package.mjs
```

构建后得到 `dist/index.html`，双击文件即可开始，无需服务器、CDN 或网络。脚本、样式和运行资源都在 HTML 中；角色与武器贴图由代码生成。浏览器需要启用 WebGL 2 和硬件加速。

## 操作说明

| 操作 | PC | 触控界面 |
| --- | --- | --- |
| 移动 | WASD / 方向键；设置中可切换鼠标跟随 | 虚拟摇杆 |
| A：攻击、救援、破壁、注射 | 鼠标左键 / J | A 按钮 |
| B：冲刺、战术烟雾 | 鼠标右键 / K / 空格 / B | B 按钮 |
| 暂停、继续 | Esc / 右上角暂停按钮 | 右上角暂停按钮 |

第三幕能量满后，守门兵会清场并停止刷新。沿金色箭头走向北侧光圈，用 **A 重击**依次击破三层墙；B 可用于冲刺接近。

第四幕先面向倒地队友按 A 救援。队友会自主清怪、避险并协同削盾；靠近破防 Boss 后按 A 注射。B 的战术烟雾可用于隐匿和避险。

设置中可调整音量、PC 移动方式和虚拟手柄显隐。“流畅 Low”会降低高分屏渲染分辨率。图形上下文丢失时战斗暂停，恢复后可继续；浏览器返回缓存恢复时保留暂停状态。

## 验证

```sh
# 54 项逻辑与资源生命周期测试
pnpm test

# TypeScript 检查与单文件构建
pnpm build
node tests/singlefile-package.mjs
```

### 三浏览器验收

先运行 `pnpm dev`，在另一个终端执行：

```sh
pnpm test:browsers
```

验收需要本机安装 Chrome、Edge、Firefox，并提前生成 `dist/index.html`。Chrome、Edge 由 Playwright 控制；Firefox 使用原生 WebDriver BiDi。脚本覆盖离线启动、键鼠、音效解锁、暂停/重开、图形恢复、浏览器返回、四职业动作、队友协作、完整通关、逐幕帧耗时、资源循环和触控输入模拟。

也可以分别运行完整通关或补充检查：

```sh
node tests/final-browser-qa.mjs --playthrough-only
node tests/final-browser-qa.mjs --supplemental-only
```

`PLAYTEST_BROWSERS` 可筛选浏览器，如 `chrome,edge`；`FIREFOX_EXECUTABLE` 可覆盖 Firefox 路径。当前 Firefox 默认路径面向 Windows。测试截图与原始报告生成在 `output/playwright/`。

2026-12-03 的 Windows 实测结果：

| 浏览器 | 版本 | 离线完整通关 | 最低逐幕平均 RAF FPS | 最高逐幕 p95 |
| --- | --- | ---: | ---: | ---: |
| Chrome | 158.0.8127.107 | 163 秒 | 232.3 | 4.30 ms |
| Edge | 158.0.4370.45 | 163 秒 | 231.8 | 4.30 ms |
| Firefox | 161.0.1 | 162 秒 | 67.0 | 29.16 ms |

三个浏览器均完成四幕、救援 4/4、装备 4/4 和 DMW，记录中无游戏网络请求或控制台错误。预热后的五轮资源检查没有持续增长。以上帧节奏来自指定本机环境，RAF 间隔并非独立 GPU 执行耗时；触控模拟不代表实体手机验收。自动路线读取目标遥测，时长不代表人工新手体验。

详细证据与测试边界见 [三浏览器验收报告](docs/browser-compatibility.md)。

## 代码结构

```text
src/
  core/       游戏生命周期、输入、设置、成长与装备
  entities/   玩家动作与队友 FSM
  systems/    四幕玩法、攻击、敌人、恢复与终章
  scene/      Three.js 场景、镜头与图形资源管理
  ui/         HUD、设置、虚拟手柄与 DMW
  utils/      程序化像素贴图生成
  visual/     环境、迷雾、粒子、轨迹与目标指引
tests/        逻辑测试与浏览器验收
scripts/      可选录屏与剪辑工具
docs/         实施和验收记录
```

游戏只依赖 Three.js 作为运行时库；TypeScript、Vite、单文件插件和 Playwright 用于开发、构建及测试。构建产物、录屏视频、临时编码器与原始验收输出不进入仓库。

可选录屏工具为 `scripts/record-gameplay.mjs` 和 `scripts/edit-gameplay.mjs`。剪辑需要全局 `ffmpeg`，也可通过 `FFMPEG_PATH` 指定编码器；它不参与游戏运行或构建。生成的视频已按交付要求清理，需要使用时重新录制。
