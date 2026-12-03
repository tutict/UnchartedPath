# 像素英雄重制收尾计划

> **For agentic workers:** Use superpowers:executing-plans to finish the existing implementation and record observed checks here.

**Goal:** 完成上个对话已授权的 32×32 像素角色重制，并交付可离线运行的单文件。

**Architecture:** 沿用 `PixelArtGenerator.ts` 的程序化像素网格和 Three.js Sprite 管线。修正已观察到的神官面部遮挡；通过真实 Canvas / WebGL 检查贴图、动作、接触阴影和纹理缓存。

**Tech Stack:** TypeScript、Three.js、Vite、现有捆绑 Playwright。

**Spec:** 2026-12-03 上个对话 `升级装备传承与守水晶玩法` 中的 “Octopath-Style Pixel Hero Upgrade”，当前请求明确要求继续完成。

## 约束与模式

- LoopPilot Lightweight；单一实现负责人，范围为现有角色重制的收尾。
- 主角和四名队友为 32×32、1px 暗紫外描边、高光和暗部，主角每职业两帧。
- 保留提灯、红头带与拳套、木冠嫩叶与长弓、医疗箱与电击器的职业辨识。
- 左右 UV 翻转、0.12 小跳、±0.05 摆动和地面 Y=0.02 接触阴影。
- 倒地、救起、第二阶段再次倒地及结局使用一致的队友职业。
- 保留当前工作区的玩法改动，无新增运行时依赖；当前请求未授权提交、推送或发布。

## Task 1：恢复与基线

- [x] 读取上个对话的实际请求和未完成动作，核对当前文件。
- [x] 核对安装的 lp 与 LoopPilot SHA-256；安装根目录不是 Git checkout。
- [x] `pnpm test`：27/27 通过。
- [x] `pnpm build`：通过；`dist/index.html` 单文件。
- [x] 现有视觉 QA 与断网冒烟通过；截图显示神官高领遮住脸部。

## Task 2：面部修正与角色验收

**Files:** `src/utils/PixelArtGenerator.ts`、`tests/pixel-hero-qa.mjs`。

- [x] 用真实 Canvas 复现神官眼睛被高领覆盖。
- [x] 调整神官身体与头部绘制层次，让脸部在衣领上方可见。
- [x] 检查所有角色尺寸、锐利采样、描边、分帧与职业差异。
- [x] 检查四职业右向站立、左向迈步、小跳与接触阴影，保存实机截图。
- [x] 检查转身不改变已有残影；缩放后阴影仍在地面；重复换装资源数稳定；释放角色纹理。

## Task 3：交付验证

- [x] 全量行为测试、构建、视觉 QA、移动端、暂停重开和断网单文件检查。
- [x] 按 Spec、Standards、Implementation Quality、Verification & Evidence 四轴复核角色相关 diff。
- [x] 保存验收结果；角色预览为 `output/playwright/hero-sprites.png`，单文件为 `dist/index.html`。

## 当前证据与恢复事实

- 分支 `main`，恢复时 HEAD `040d41afefd6791c52114d68f5ffb9391af5c95b`；工作区已有前一对话的未提交改动。
- 浏览器在默认文件沙箱内启动返回 `spawn EPERM`；通过工具授权运行现有本地 Playwright 后成功。这是验证环境限制。
- 收尾范围已完成；最终证据及复核见 `docs/pixel-hero-verification.md`。
- 角色资源和动作由单一负责人实现；按 requesting-code-review 的要求做了一次只读独立复核，无阻断发现。最终交付证据由父任务在所有复验完成后核对。
