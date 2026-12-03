# CHECKPOINT-001

- Checkpoint Status: ready
- Mode: Lightweight
- Recorder: 当前父任务，单一实现负责人兼 Supervisor/Integrator
- Date: 2026-12-03
- Repository: `C:/Users/tutic/IdeaProjects/UnchartedPath`
- Branch: `main`
- Pre-commit baseline HEAD: `040d41afefd6791c52114d68f5ffb9391af5c95b`
- Recovery boundary: 本文件所属的阶段提交；恢复时以 `git log -1` 和实际工作区状态确认提交边界。
- Work owner: `docs/superpowers/plans/2026-12-03-attacks-companions.md` 的 Task 6（最新实玩反馈）及此前未完成实机检查；无现有原生 Goal。

## 当前授权与目标

用户要求四职业攻击、队友 AI、HTML 单文件流畅，并选择审批恢复后继续验收。用户提供 06:43 实玩截图，要求减少需要击杀的数量、满能量后的破壁指引、PC 左右键 A/B。最新指令“到这里先做个提交吧”明确授权将当前累积改动做成本地阶段提交，当前停在此边界，真实通关/FPS/操作验证保留为后续工作。授权包含本地可逆实现、测试及此次本地提交，未授权推送或发布。恢复时必须重新检查最新用户指令和工具权限；本检查点不授予额外权限。

## 已完成及证据

最新减少清怪、逐层指引和鼠标组合状态修复已落盘，`pnpm test` 54/54、构建、静态单文件检查及 `git diff --check` 通过。2026-12-03 提交前再次执行 `pnpm test`，54/54 通过，`pnpm build` 退出码 0。单文件 810578 字节。此前功能/性能问题及本轮鼠标组合问题已修复并独立复验。

最新摘要为 `docs/usability-feedback.md`；此前功能/性能记录仍保留。第二幕 15 个灵魂、第三幕 12 点能量与满后清场，第四幕每波 2/存活最多 8；指引与两种移动模式下的鼠标 A/B 通过逻辑检查。1.1 秒攻击间隔模拟可通关，不是人工时长。此前资源计量和较早截图也不是最新 FPS/实机验证。

当前产物 `dist/index.html` SHA-256：`57c0a8234e03d108e4d3a3c0f6d9f089f90c7a64cf9953b093ccd47a6e04878e`。

## 工作区边界

此次阶段提交包含当前累积的 `src/`、`tests/`、`docs/` 改动及本检查点，包括像素角色、职业攻击、队友 AI、性能调整、WallGuide、鼠标 A/B 和减少清怪。`dist/`、`output/playwright/`、`node_modules/` 为忽略的生成文件，不纳入提交。恢复时先查看实际 `git status`，不要重置或清理。

## 阻塞与未完成检查

工具的自动审批服务持续通信解码失败，明确表示动作未执行，不是“不安全”判定。单独提交 Chromium 验收、应用内浏览器只读替代，以及用户答复继续后的再次检查均失败。不得绕过审批或在输入/服务状态未改变时反复重试。

未完成：新指引画面、原生鼠标组合操作、最新离线完整通关与 180–300 秒常规体验、逐幕 FPS 目标、GPU 稳定性、移动端、暂停/重开。当前 `usability-qa.mjs` 因同一审批通信错误未执行；代码和较早记录不替代最新实机验证。

## 唯一主恢复点

在用户确认审批服务已恢复或工具状态有明确变化后，先检查当前指令、工作区、依赖和构建产物。需要本机捆绑 Playwright、Chromium 和正常审批；本轮已观察 `http://127.0.0.1:5173/` 返回 200，恢复时重新确认，必要时启动本地 dev server。

在仓库根目录执行 **`node tests/usability-qa.mjs`**，用正常受审批工具启动浏览器。期望退出码 0，实际验证两种 PC 移动模式的左右键组合、三层破壁标记与完成隐藏，生成 `output/playwright/usability/verification.json` 和三张指引截图。它是组件检查，不是人工通关时长。若仍出现审批通信错误，停止并报告服务未恢复，不盲目重试。

随后设置可用 PLAYWRIGHT_MODULE 路径运行离线 `playthrough.mjs`（3–5 分钟目标及原 FPS 阈值），再完成其余实机检查和记录。这是后续工作，不是第二个恢复点；不得用模拟或旧截图代替实测。
