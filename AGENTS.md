# AGENTS.md — 隐图 QuietView

本文件为在此仓库工作的 AI 编程代理与新贡献者提供上下文、约束与验证步骤。

## 项目概览

- **产品**：隐图 QuietView —— Manifest V3 浏览器扩展（Chrome / Edge 119+），一键隐藏网页媒体并将文字统一为中性灰（`#666666`）。
- **技术栈**：原生 JavaScript（ES2022+，无框架、无构建、无运行时依赖）、原生 CSS、HTML；Node.js ≥ 18 仅用于 `npm run check`。
- **语言**：界面与文档使用简体中文；品牌名固定为「隐图 QuietView」。
- **设计源**：Ardot 文件 <https://ardot.tencent.com/file/760746481587334>（Popup Dark / Light、Logo 128、Logo Small 16）。任何 UI / Logo 改动都应先在 Ardot 更新设计并导出，再同步代码与截图。

## 常用命令

```bash
npm run pack                  # 生成 dist/quietview-chrome-extension-v<version>.zip（仅含运行时文件）
npm run check                 # 零依赖静态检查（manifest、权限、图标、CSP、语法、关键能力、dist zip 一致性等 83 项）
node scripts/check.mjs        # 等价命令

# 本地功能验证页（手动或浏览器自动化）
python -m http.server 8765 --bind 127.0.0.1 --directory tests
# http://127.0.0.1:8765/fixture.html
```

> **每次修改扩展文件后都必须运行 `npm run pack` 重新生成 `dist/` 中的 zip**；`npm run check` 会校验 zip 是否存在、是否只含运行时文件、是否与当前源码一致，过期或缺失会直接失败。

加载扩展：打开 `chrome://extensions` → 开启开发者模式 → 「加载已解压的扩展程序」→ 选择仓库根目录（无需构建）。修改后在扩展卡片点击刷新，并刷新被测页面。

## 硬性约束（不要破坏）

1. **权限最小化**：`manifest.json` 只允许 `permissions: ["storage"]`。不要新增 `host_permissions`、`background`、`scripting`、`webNavigation`、`activeTab`、`tabs` 或 `web_accessible_resources`。
2. **状态单一来源**：`chrome.storage.sync` 的 `hideImages` 与 `hideTextColor` 两个布尔键。popup 只读写 storage，content script 直接读取并监听 `storage.onChanged`；不要重新引入后台消息转发。
3. **只注入样式**：content script 仅操作自己创建的 `<style id="quietview-style">`。禁止改写页面节点的 `src` / `srcset` / `style` / `poster` 等属性，禁止使用 `getComputedStyle` 遍历全页。关闭功能时必须移除 document 与所有已跟踪 Shadow Root 中的样式，并清空 `trackedRoots`。
4. **文字置灰覆盖面**：CSS 必须同时覆盖 `color`、`-webkit-text-fill-color`、`caret-color`、`text-decoration-color`、`::placeholder`、`::marker` 与 `svg text / tspan / textPath` 的 `fill`，这些是真实站点常见的颜色覆盖点。
5. **Shadow DOM**：使用 `chrome.dom.openOrClosedShadowRoot` 穿透 closed root；必须处理嵌套 root、动态挂载（`attachShadow` 不产生 light DOM 变更）、`DOMContentLoaded` / `load` 强制扫描一次；后台标签页暂停定时兜底扫描以省电。
6. **弹窗合规**：遵守 MV3 CSP——无内联 `<script>`、无内联事件属性、无 `eval` / `new Function`、无远程字体/图片/脚本。保持 `role="switch"`、`aria-label`、`aria-live`、`:focus-visible` 与 `prefers-reduced-motion` 支持。
7. **界面一致性**：`popup.css` 的深色/浅色变量、`popup.html` 的结构与 `docs/screenshots/` 中的 Ardot 设计稿保持一致。修改布局、颜色、文案或 Logo 时同步更新设计稿与截图。
8. **零依赖**：不要引入打包器或运行时依赖。新增校验逻辑请写入 `scripts/check.mjs`，仅使用 Node 内置模块。
9. **每次修改都更新 dist zip**：完成任何扩展代码、清单、弹窗或运行时图标改动后，必须运行 `npm run pack`，在 `dist/` 生成更新后的 `quietview-chrome-extension-v<version>.zip`。zip 内只允许包含 `scripts/runtime-files.mjs` 声明的运行时文件（`manifest.json`、`content.js`、`popup.html`、`popup.css`、`popup.js`、`icons/icon16.png`、`icons/icon32.png`、`icons/icon48.png`、`icons/icon128.png`）；不要放入 `tests/`、`scripts/`、`docs/`、`README.md`、`AGENTS.md`、`package.json`、`.git`、`dist/` 或 `icons/icon.svg`。若版本号变化，旧 zip 会自动清理，只保留最新一版。`dist/` 是被 `.gitignore` 忽略的本地构建产物，不提交到 Git。

## 文件地图

| 路径 | 职责 |
| --- | --- |
| `manifest.json` | MV3 清单：权限、命令快捷键、内容脚本、图标、popup 入口 |
| `content.js` | 内容脚本：读取/监听存储、生成并注入 CSS、处理 Shadow DOM、动态节点、样式自愈 |
| `popup.html` / `popup.css` / `popup.js` | 弹窗结构与样式（设计 token）、开关交互、读取/保存状态与错误提示 |
| `icons/` | `icon.svg` 矢量源文件 + `icon16/32/48/128.png`（16px 为简化几何版本） |
| `docs/screenshots/` | 由 Ardot 导出的深色 / 浅色弹窗预览（README 引用） |
| `tests/fixture.html` | 功能验证页：媒体、文字、Shadow DOM、动态内容、容错、iframe |
| `tests/iframe-child.html` | iframe 子页面夹具 |
| `scripts/check.mjs` | 83 项零依赖静态检查（含 dist zip 完整性校验） |
| `scripts/pack.mjs` | 零依赖 zip 打包脚本（`npm run pack`），输出到 `dist/` |
| `scripts/runtime-files.mjs` | 打包白名单与 zip 命名规则（唯一来源） |
| `dist/` | 本地打包产物目录（被 `.gitignore` 忽略），存放最新 zip |
| `package.json` | 仅提供 `pack` / `check` / `test` 脚本 |

## 修改后的验证清单

1. 运行 `npm run pack && npm run check`，确保 `dist/` 中的 zip 已按最新源码重新生成且全部检查通过；如只改了文档/测试等非运行时文件，zip 无需变化（check 只比对运行时文件）。
2. 在浏览器中加载扩展，打开 `tests/fixture.html`，分别验证：
   - 仅「隐藏图片」：`img / svg / canvas / video / picture / 背景图 / 伪元素 / 渐变` 全部不可见，文字颜色保持原样，页面高度不塌陷；Shadow DOM 内图片同样隐藏。
   - 仅「文字置灰」：彩色标题、`-webkit-text-fill-color`、渐变字、链接、按钮、输入框、占位符、`select`、`textarea`、禁用控件、列表、SVG 文本、open / 嵌套 / closed Shadow DOM、iframe 文本全部为 `rgb(102, 102, 102)`。
   - 同时开启：两类效果叠加；关闭后图片、背景、原文字颜色全部恢复，document 与所有 Shadow Root 中不残留 `quietview-style`。
3. 动态与容错：点击「追加动态内容」「给 #late-host 挂载 Shadow Root」「移除注入的 <style>」后，新内容应被正确处理，样式被移除后应自动恢复。
4. 刷新页面：开关状态保持并立即生效；后台标签页加载也应完成 Shadow DOM 样式注入。
5. iframe：默认同源 iframe 与 `srcdoc` iframe 均被处理；用 `?childOrigin=http://127.0.0.1:8766`（8766 端口启动同一目录）验证跨域 iframe。
6. 弹窗：深色 / 浅色两种系统主题下检查「未启用 / 已启用 1 项 / 已启用 2 项」三种状态，与 `docs/screenshots/` 设计稿比对；验证开关、标签点击与键盘操作。

### 使用 browser-skill 自动化的注意事项

- BrowserSkill（`bsk`）**不能操作 `chrome-extension://` 页面**（会报 `browser page cannot be automated on a restricted internal URL`；把扩展页面嵌入 iframe 会触发 `Cannot access a chrome-extension:// URL of different extension`）。页面侧效果用 `bsk` 操作与截图；弹窗页面需通过 CDP 直接打开 `chrome-extension://<id>/popup.html` 并调用 DOM / 截图进行验证。
- 新版 Chrome 品牌版已禁用 `--load-extension`；可通过 CDP 浏览器端点的 `Extensions.loadUnpacked({ path })` 加载未打包扩展。不要对已加载扩展调用 `chrome.runtime.reload()`，否则扩展会被卸载并返回 `ERR_BLOCKED_BY_CLIENT`，需要重启测试浏览器。
- 测试弹窗与内容脚本联动时，可直接打开真实 `popup.html` 标签页并点击开关，再在 `fixture.html` 上用 `bsk` 读取计算样式与截图。

## 设计 Token 速查（`popup.css`）

- 深色：背景 `#0e131b`，卡片 `#141d2a`，激活边框 `#234b49`，强调色 `#2dd4bf`，文字 `#f8fafc` / `#f1f5f9` / `#93a3b8`。
- 浅色：背景 `#f7f8f5`，卡片 `#ffffff`，激活边框 `#b9e7de`，强调色 `#0d9488`，文字 `#0f172a` / `#5b6b7e`。
- 弹窗尺寸：`360 × 340`；卡片高 `88`、圆角 `16`、内边距 `16`；开关 `44 × 26`、滑块 `20`。
- 字体：中文与界面使用系统 UI 字体栈；`Aa` 与快捷键使用 Inter / 系统拉丁字体栈。

## 常见陷阱

- `document_start` 时 `<head>` 可能还不存在：样式先挂到 `document.documentElement`，`<head>` 出现后自动迁移。
- 仅监听 `childList` 无法感知 `attachShadow`（不产生 light DOM 变化），必须有 `DOMContentLoaded` / `load` 扫描与定时兜底。
- 修改 `content.js` 后，扩展管理页的刷新不会更新已打开页面中的旧内容脚本，需要刷新被测页面；无后台脚本意味着无需等待 Service Worker 唤醒。
- 弹窗元素 ID 与 `popup.js` / `scripts/check.mjs` 中的断言相互绑定，重命名时三处同步修改。
