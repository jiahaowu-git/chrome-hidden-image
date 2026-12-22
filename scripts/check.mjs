#!/usr/bin/env node
/**
 * 隐图 QuietView · 零依赖静态检查脚本
 * 用法：npm run check （等价于 node scripts/check.mjs）
 */
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { inflateRawSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from './pack.mjs';
import { RUNTIME_FILES, zipFileName } from './runtime-files.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const passes = [];
let checks = 0;

function record(ok, label, detail = '') {
  checks += 1;
  if (ok) {
    passes.push(label);
  } else {
    failures.push(detail ? `${label} — ${detail}` : label);
  }
}

function read(relPath) {
  const full = join(ROOT, relPath);
  if (!existsSync(full)) return null;
  return readFileSync(full, 'utf8');
}

function fileExists(relPath) {
  const full = join(ROOT, relPath);
  return existsSync(full) && statSync(full).isFile();
}

/**
 * 读取并校验 zip（仅支持本仓库 pack.mjs 生成的标准 deflate/UTF-8 压缩包）。
 * @param {string} zipPath
 * @returns {Map<string, Buffer>}
 */
function readZipEntries(zipPath) {
  const buf = readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('找不到 ZIP 结束记录');
  const total = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let n = 0; n < total; n += 1) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) throw new Error('ZIP 中央目录损坏');
    const method = buf.readUInt16LE(offset + 10);
    const expectedCrc = buf.readUInt32LE(offset + 16);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const size = buf.readUInt32LE(offset + 24);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`ZIP 本地文件头损坏：${name}`);
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? Buffer.from(raw) : inflateRawSync(raw);
    if (data.length !== size || crc32(data) !== expectedCrc) throw new Error(`ZIP 条目校验失败：${name}`);
    entries.set(name, data);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function pngSize(relPath) {
  const full = join(ROOT, relPath);
  if (!existsSync(full)) return null;
  const buf = readFileSync(full);
  const signature = '89504e470d0a1a0a';
  if (buf.length < 24 || buf.subarray(0, 8).toString('hex') !== signature) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/* 1. manifest 校验 */
let manifest = null;
const manifestRaw = read('manifest.json');
try {
  manifest = JSON.parse(manifestRaw ?? '');
  record(true, 'manifest.json 为合法 JSON');
} catch (err) {
  record(false, 'manifest.json 为合法 JSON', err.message);
}

if (manifest) {
  record(manifest.manifest_version === 3, '使用 Manifest V3');
  record(/^\d+\.\d+\.\d+$/.test(manifest.version ?? ''), 'version 为合法 semver', manifest.version);
  record(typeof manifest.name === 'string' && manifest.name.length > 0 && manifest.name.length <= 75, 'name 长度合法（≤75）');
  record(typeof manifest.description === 'string' && manifest.description.length > 0 && manifest.description.length <= 132, 'description 长度合法（≤132）');
  record(
    Array.isArray(manifest.permissions) && manifest.permissions.length === 1 && manifest.permissions[0] === 'storage',
    '权限最小化：仅申请 storage',
    JSON.stringify(manifest.permissions)
  );
  record(!manifest.host_permissions, '未申请 host_permissions');
  record(!manifest.background, '无后台 Service Worker（storage 为单一状态源）');
  record(!manifest.web_accessible_resources, '未向网页暴露内部资源');
  record(manifest.minimum_chrome_version === '119', '最低 Chrome 版本为 119（支持 match_origin_as_fallback）');

  record(manifest.action?.default_popup === 'popup.html' && fileExists('popup.html'), 'popup 入口存在');
  record(typeof manifest.action?.default_title === 'string' && manifest.action.default_title.length > 0, 'action 默认标题已设置');

  const iconSizes = ['16', '32', '48', '128'];
  for (const size of iconSizes) {
    const rel = manifest.icons?.[size];
    record(Boolean(rel) && fileExists(rel), `icons.${size} 存在`);
    if (rel && fileExists(rel)) {
      const dim = pngSize(rel);
      record(dim?.width === Number(size) && dim?.height === Number(size), `${rel} 尺寸为 ${size}×${size}`, dim ? `${dim.width}×${dim.height}` : '非 PNG');
    }
    const actionRel = manifest.action?.default_icon?.[size];
    record(Boolean(actionRel) && fileExists(actionRel), `action.default_icon.${size} 存在`);
  }
  record(fileExists('icons/icon.svg'), '保留矢量 Logo 源文件 icons/icon.svg');

  const cs = manifest.content_scripts?.[0];
  record(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length === 1, '仅声明一个内容脚本入口');
  if (cs) {
    record(Array.isArray(cs.js) && cs.js.every((file) => fileExists(file)), '内容脚本文件存在', JSON.stringify(cs.js));
    record(Array.isArray(cs.matches) && cs.matches.includes('<all_urls>'), '内容脚本匹配 <all_urls>');
    record(cs.run_at === 'document_start', '内容脚本在 document_start 注入');
    record(cs.all_frames === true, '内容脚本注入所有 frame');
    record(cs.match_about_blank === true && cs.match_origin_as_fallback === true, '支持 about:blank / srcdoc / blob 等动态 frame');
  }

  record(
    manifest.commands?._execute_action?.suggested_key?.default === 'Alt+Shift+H',
    '已声明打开面板快捷键 Alt+Shift+H'
  );
}

/* 2. 源码语法校验 */
const jsFiles = ['content.js', 'popup.js', 'scripts/check.mjs'];
for (const file of jsFiles) {
  if (!fileExists(file)) {
    record(false, `${file} 存在`);
    continue;
  }
  const res = spawnSync(process.execPath, ['--check', join(ROOT, file)], { encoding: 'utf8' });
  record(res.status === 0, `${file} 语法检查通过`, (res.stderr || '').trim().split('\n')[0]);
}

/* 3. popup 结构、CSP 与无障碍 */
const popupHtml = read('popup.html') ?? '';
const popupCss = read('popup.css') ?? '';
const popupJs = read('popup.js') ?? '';
record(popupHtml.includes('href="popup.css"') && fileExists('popup.css'), 'popup.html 引用 popup.css');
record(popupHtml.includes('src="popup.js"') && fileExists('popup.js'), 'popup.html 引用 popup.js');
record(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(popupHtml), 'popup.html 无内联脚本（符合 MV3 CSP）');
record(!/\son[a-z]+\s*=/i.test(popupHtml), 'popup.html 无内联事件处理器');
record(!/https?:\/\//i.test(popupHtml + popupCss + popupJs), '弹窗不加载任何远程资源');
record(!/\beval\s*\(|new\s+Function\s*\(/.test(contentJsSafe()), '扩展脚本不使用 eval / new Function');

function contentJsSafe() {
  return read('content.js') ?? '';
}

for (const id of ['toggle-hide-images', 'toggle-hide-text-color', 'status-chip', 'status-text', 'footer-note', 'footer-note-text', 'card-images', 'card-text']) {
  record(popupHtml.includes(`id="${id}"`), `popup.html 包含 #${id}`);
  record(popupJs.includes(`'${id}'`), `popup.js 绑定 #${id}`);
}
record(/role="switch"/.test(popupHtml) && /aria-label=/.test(popupHtml), '开关具备 role="switch" 与可访问名称');
record(/aria-live="polite"/.test(popupHtml), '状态区域支持 aria-live 播报');
record(/prefers-color-scheme:\s*light/.test(popupCss), 'popup.css 支持浅色模式');
record(/prefers-reduced-motion/.test(popupCss), 'popup.css 尊重 prefers-reduced-motion');
record(/color-scheme:\s*dark/.test(popupCss), 'popup.css 声明 color-scheme');

/* 4. 内容脚本关键能力与一致性 */
const contentJs = read('content.js') ?? '';
record(!/getComputedStyle/.test(contentJs), '内容脚本不调用 getComputedStyle（避免强制重排）');
record(/chrome\.storage|ext\.storage/.test(contentJs) && /\.onChanged\.addListener/.test(contentJs), '内容脚本直接监听 storage.onChanged');
record(/openOrClosedShadowRoot/.test(contentJs), '支持穿透 closed shadow root');
record(/MutationObserver/.test(contentJs), '使用 MutationObserver 处理动态内容');
record(/hideImages/.test(contentJs) && /hideTextColor/.test(contentJs), '内容脚本使用 hideImages / hideTextColor 存储键');
record(/#666666/.test(contentJs), '文字置灰色值为 #666666');
record(/-webkit-text-fill-color/.test(contentJs) && /::placeholder/.test(contentJs) && /svg text/.test(contentJs), '置灰覆盖 text-fill-color、占位符与 SVG 文本');
record(/background-image:\s*none/.test(contentJs), '隐藏图片覆盖 CSS 背景图');
record(!/\.innerHTML\s*=/.test(contentJs + popupJs), '扩展脚本不使用 innerHTML 写入');
record(!/document\.write\s*\(/.test(contentJs), '内容脚本不使用 document.write');

/* 5. dist 打包产物校验（确保 zip 已随源码更新） */
const distDir = join(ROOT, 'dist');
const distZips = existsSync(distDir) ? readdirSync(distDir).filter((file) => file.toLowerCase().endsWith('.zip')) : [];
record(existsSync(distDir) && distZips.length === 1, 'dist 目录存在且仅包含一个 zip', distZips.length ? `发现 ${distZips.length} 个 zip` : '缺少 zip，请运行 npm run pack');

const expectedZipName = manifest ? zipFileName(manifest.version) : '';
record(distZips.length === 1 && distZips[0] === expectedZipName, `dist 压缩包名称与版本一致（${expectedZipName}）`, distZips.join(', '));

let zipEntries = null;
let zipParseError = '';
if (distZips.length === 1) {
  try {
    zipEntries = readZipEntries(join(distDir, distZips[0]));
  } catch (err) {
    zipParseError = err.message;
  }
}
record(zipEntries !== null, 'dist 压缩包可正常读取', zipParseError || '未找到唯一 zip，请运行 npm run pack');

if (zipEntries) {
  const expectedSet = new Set(RUNTIME_FILES);
  const names = [...zipEntries.keys()];
  const missing = RUNTIME_FILES.filter((rel) => !zipEntries.has(rel));
  const extra = names.filter((name) => !expectedSet.has(name));
  record(missing.length === 0 && extra.length === 0, 'dist 压缩包仅包含运行时文件', `缺少：${missing.join(', ') || '无'}；多余：${extra.join(', ') || '无'}`);

  const mismatched = [];
  for (const rel of RUNTIME_FILES) {
    if (!zipEntries.has(rel) || !fileExists(rel)) continue;
    if (!readFileSync(join(ROOT, rel)).equals(zipEntries.get(rel))) mismatched.push(rel);
  }
  record(mismatched.length === 0 && missing.length === 0, 'dist 压缩包内容与当前源码一致', mismatched.length ? `已过期：${mismatched.join(', ')}（请运行 npm run pack）` : '压缩包缺少运行时文件（请运行 npm run pack）');
} else {
  record(false, 'dist 压缩包仅包含运行时文件', '未找到可读取的 zip，请运行 npm run pack');
  record(false, 'dist 压缩包内容与当前源码一致', '未找到可读取的 zip，请运行 npm run pack');
}

/* 6. 测试夹具与文档资源 */
record(fileExists('tests/fixture.html') && fileExists('tests/iframe-child.html'), '功能验证页 tests/fixture.html 存在');
record(fileExists('docs/screenshots/popup-dark.png') && fileExists('docs/screenshots/popup-light.png'), '设计稿截图 docs/screenshots 存在');
record(fileExists('README.md'), 'README.md 存在');
record(fileExists('AGENTS.md'), 'AGENTS.md 存在');
record(!fileExists('background.js'), '旧的 background.js 已移除');
record(!fileExists('images/transparent.png'), '未使用的 images/transparent.png 已移除');

/* 输出结果 */
if (failures.length === 0) {
  console.log(`✓ QuietView 检查全部通过（${checks} 项）`);
  process.exit(0);
} else {
  console.error(`✗ QuietView 检查失败：${failures.length} / ${checks} 项未通过`);
  for (const item of failures) console.error(`  - ${item}`);
  process.exit(1);
}
