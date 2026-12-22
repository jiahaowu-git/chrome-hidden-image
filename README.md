# 隐图 QuietView

> 一键隐藏网页中的图片与视觉媒体，并将文字统一为中性灰。减少视觉干扰，保护阅读隐私。

<p>
  <img src="icons/icon128.png" alt="隐图 QuietView 图标" width="88" height="88" />
</p>

| 深色模式 | 浅色模式 |
| --- | --- |
| ![深色模式弹窗](docs/screenshots/popup-dark.png) | ![浅色模式弹窗](docs/screenshots/popup-light.png) |

## 简介

**隐图 QuietView** 是一个零依赖、无后台 Service Worker 的 Manifest V3 浏览器扩展（适用于 Chromium 119+ 的 Chrome / Edge）。

- **隐藏图片**：隐藏网页里的 `<img>`、`<picture>`、内联 `<svg>`、`<canvas>`、`<video>` 画面、`[role="img"]`、图片型 `<object>`/`<embed>`，并移除元素与伪元素的 CSS `background-image`（含渐变背景）。
- **文字置灰**：将页面文字统一为 `#666666`，覆盖 `color`、`-webkit-text-fill-color`、表单控件、`::placeholder`、`::marker`、光标与下划线颜色，以及 SVG `<text>` 的 `fill`。
- **保持布局**：通过 `visibility: hidden` 而不是 `display: none` 隐藏媒体，页面不会发生塌陷或跳动。
- **全场景生效**：支持 `document_start` 早期注入、动态内容、嵌套 Shadow DOM、closed shadow root、iframe（含 `srcdoc` 与 `about:blank`）。
- **即时同步**：状态保存在 `chrome.storage.sync`，弹窗写入后所有标签页、frame、Shadow Root 立即更新；关闭后彻底移除注入样式，不留痕迹。
- **自适应界面**：弹窗自动跟随系统深色 / 浅色模式，支持键盘操作、`prefers-reduced-motion` 与 `aria-live` 状态播报。

## 安装

1. 克隆或下载本仓库。
2. 打开 Chrome / Edge 的 `chrome://extensions`（Edge 为 `edge://extensions`）。
3. 打开右上角「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择本仓库根目录。
5. 可将「隐图 QuietView」固定到工具栏，点击图标打开面板。

> 要求 Chromium **119 及以上**（依赖 `match_origin_as_fallback` 与 `chrome.dom.openOrClosedShadowRoot`）。完整回归在 Chromium 153 上完成，Edge 与更早版本未单独运行。

## 使用

- 点击工具栏图标打开弹窗，通过两个开关独立控制「隐藏图片」与「文字置灰」。
- 按 `Alt + Shift + H` 可快速打开面板（可在 `chrome://extensions/shortcuts` 自定义）。
- 设置通过 `chrome.storage.sync` 同步，切换标签页、刷新页面或新开页面都会自动沿用当前状态。

## 界面与设计

界面与图标先在设计工具 **Ardot** 中完成，再落地为原生 HTML / CSS：

- 设计稿：<https://ardot.tencent.com/file/760746481587334>（Popup 深色 / 浅色 + App Icon 128 / Small 16）
- 图标源文件：`icons/icon.svg`，并导出 `16 / 32 / 48 / 128` PNG。16px 使用简化几何版本，保证小尺寸清晰可辨。

| 角色 | 深色 | 浅色 |
| --- | --- | --- |
| 背景 | `#0e131b` | `#f7f8f5` |
| 卡片 | `#141d2a` / 边框 `#234b49` | `#ffffff` / 边框 `#b9e7de` |
| 主强调色 | `#2dd4bf` | `#0d9488` |
| 标题 / 正文 | `#f8fafc` / `#f1f5f9` | `#0f172a` / `#0f172a` |
| 辅助文字 | `#93a3b8` | `#5b6b7e` |

所有颜色、圆角、间距均以 CSS 变量维护在 `popup.css` 中。

## 权限与隐私

| 项目 | 说明 |
| --- | --- |
| 权限 | 仅 `storage` |
| 主机权限 | 无 `host_permissions` |
| 后台脚本 | 无 |
| 内容脚本 | 在 `<all_urls>` 的页面与 iframe 中于 `document_start` 运行，用于注入样式；这是自动生效所必需的 |
| 数据收集 | 无网络请求、无统计、无远程代码；设置仅保存在浏览器同步存储中 |

> 注：浏览器内置页面（`chrome://*`、扩展商店、PDF 查看器等）不允许扩展注入内容脚本，因此无法生效。`file://` 本地文件需在扩展详情中手动开启「允许访问文件网址」。

## 工作原理

```
┌──────────────┐  chrome.storage.sync.set   ┌──────────────────────────┐
│    popup     │ ──────────────────────────▶ │  chrome.storage.sync     │
│ (仅展示/写入) │ ◀────────────────────────── │  hideImages/hideTextColor │
└──────────────┘     storage.onChanged      └────────────┬─────────────┘
                                                          │ onChanged
                     ┌────────────────────────────────────┼─────────────────────────────┐
                     ▼                                    ▼                             ▼
               顶层文档内容脚本                     iframe 内容脚本                 Shadow Root 样式
          <style id="quietview-style">       独立读取同一状态并注入           open / nested / closed
```

1. **无后台脚本**：弹窗直接写入 `chrome.storage.sync`，各 frame 的内容脚本各自读取初始值并监听 `storage.onChanged`，省去消息转发、frame 枚举与动态注入逻辑。
2. **组合式 CSS 注入**：每个根只维护一个 `<style id="quietview-style">`，其内容由「隐藏图片」与「文字置灰」两段 CSS 组合而成；状态变化时原地更新文本，关闭时移除。
3. **零页面改写**：不再保存 / 还原 `img.src`、`srcset`、`poster` 或内联样式，也不会调用 `getComputedStyle` 遍历元素，避免强制重排与破坏页面状态。
4. **Shadow DOM 覆盖**：通过 `MutationObserver` 捕获新增节点中的 shadow host，`chrome.dom.openOrClosedShadowRoot` 穿透 closed shadow root；在 `DOMContentLoaded` / `load` 时强制扫描一次，并以 1.5s 低开销兜底扫描捕获页面脚本延迟 `attachShadow` 的场景（后台标签页自动暂停定时扫描）。
5. **样式自愈**：页面移除或替换注入的 `<style>`、`<head>` 时，`MutationObserver` 会立即重新注入。

## 目录结构

```
.
├─ manifest.json            # MV3 清单（仅 storage 权限）
├─ content.js               # 内容脚本：状态同步 + CSS 注入 + Shadow DOM / 动态兜底
├─ popup.html / popup.css / popup.js   # 弹窗界面与交互
├─ icons/                   # icon.svg 源文件与 16/32/48/128 PNG
├─ docs/screenshots/        # 设计稿导出的弹窗预览图
├─ tests/                   # 功能验证页（fixture.html / iframe-child.html）
├─ scripts/
│  ├─ check.mjs             # 零依赖静态检查（83 项）
│  ├─ pack.mjs              # 零依赖 zip 打包脚本
│  └─ runtime-files.mjs     # 打包白名单与 zip 命名规则
├─ dist/                    # 本地打包产物（不提交 Git）：quietview-chrome-extension-v<version>.zip
├─ AGENTS.md                # 面向 AI 编程代理的协作说明
└─ package.json             # 仅包含 pack / check / test 脚本，无运行时依赖
```

## 开发与检查

无需构建步骤，修改源码后在扩展管理页点击「刷新」即可。自动化回归环境为 Chromium 153（Chrome for Testing）+ BrowserSkill 0.7.1；页面侧行为由 BrowserSkill 直接操作与截图验证，扩展弹窗因浏览器自动化限制通过 CDP 打开 `chrome-extension://<id>/popup.html` 验证。

```bash
# 打包扩展（生成 dist/quietview-chrome-extension-v<version>.zip，仅含运行时文件）
npm run pack

# 静态检查（manifest、权限、图标尺寸、CSP、语法、关键能力、dist zip 一致性等 83 项）
npm run check

# 启动本地功能验证页
python -m http.server 8765 --bind 127.0.0.1 --directory tests
# 打开 http://127.0.0.1:8765/fixture.html
```

### 打包与分发

- 每次修改扩展文件后运行 `npm run pack`，会在 `dist/` 生成最新的 `quietview-chrome-extension-v<version>.zip`（旧 zip 自动清理）。`dist/` 与 `*.zip` 已被 `.gitignore` 忽略，属于本地构建产物，不会提交到 Git。
- zip 内只包含运行所需文件：`manifest.json`、`content.js`、`popup.html`、`popup.css`、`popup.js`、`icons/icon16/32/48/128.png`，不包含测试、脚本、文档、配置或图标源文件。
- 在 Chrome 中使用「打包扩展程序」：先解压 zip，打开 `chrome://extensions` → 开发者模式 → 「打包扩展程序」→ 选择解压后的目录（首次会生成 `.crx` 与 `.pem` 私钥，请妥善保存私钥）；也可以直接上传 zip 到 Chrome Web Store 开发者后台，或解压后通过「加载已解压的扩展程序」加载。
- `npm run check` 会校验 `dist/` 中 zip 的文件清单与内容是否和当前源码一致；忘记重新打包会导致检查失败。

`tests/fixture.html` 覆盖：`img` / `svg` / `canvas` / `video` / `picture`、内联与样式表背景图、伪元素背景、CSS 渐变、各类文字着色（含 `-webkit-text-fill-color`、占位符、表单、SVG 文本）、open / 嵌套 / closed Shadow DOM、动态插入、延迟挂载 Shadow Root、样式被移除后的自愈、同源与 srcdoc iframe。追加 `?childOrigin=http://127.0.0.1:8766` 并在 8766 端口启动同一目录即可验证跨域 iframe。

## 2.0.0 更新日志

- 全新品牌与视觉：更名为「隐图 QuietView」，重做 Logo、弹窗深色 / 浅色双主题与开关动效。
- 重构状态架构：移除 `background.js` 与消息广播，改为 `storage` 单一数据源 + 内容脚本直接监听。
- 权限收敛：从 `storage / activeTab / scripting / webNavigation + <all_urls> host_permissions` 收敛为仅 `storage`。
- 修复：`<head>` 尚未创建时样式可能注入失败；仅开启「文字置灰」时新 Shadow Root 不会被处理；添加节点自身为 shadow host 时被遗漏；关闭功能后 `img.src` / 内联 `backgroundImage` 还原可能覆盖页面后续样式。
- 修复：`-webkit-text-fill-color`、`::placeholder`、表单控件、SVG 文本 `fill` 等漏网颜色；`body` / 自定义元素的背景图遗漏。
- 性能：移除每次 DOM 变化时对所有元素调用 `getComputedStyle` 与 500ms 全量轮询，改为事件驱动 + 1.5s 轻量兜底扫描。
- 体验：弹窗实时反映状态（未启用 / 已启用 N 项），支持保存失败回滚提示、跨窗口状态同步与 `Alt+Shift+H` 快捷键。
- 工程化：新增零依赖检查脚本、功能验证页、README 与 AGENTS.md；新增 `npm run pack` 在 `dist/` 生成仅含运行时文件的发布 zip；移除未使用的 `images/transparent.png`。

## 已知限制

- 仅隐藏视觉媒体（图片 / 视频画面 / 画布），不暂停视频播放与音频。
- 隐藏图片模式会同时移除 CSS 渐变背景；仅开启该模式时，纯渐变裁切文字（`color: transparent`）可能随背景一起不可见，同时开启「文字置灰」后会恢复为灰色可见文字。
- 浏览器内置页面与受保护页面无法注入内容脚本。
