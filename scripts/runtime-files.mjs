/**
 * 扩展运行时文件清单（按顺序写入 dist zip）。
 * 只包含扩展运行所必需的文件；测试、脚本、文档、配置与图标源文件不进入压缩包。
 */
export const RUNTIME_FILES = Object.freeze([
  'manifest.json',
  'content.js',
  'popup.html',
  'popup.css',
  'popup.js',
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png',
]);

export function zipFileName(version) {
  return `quietview-chrome-extension-v${version}.zip`;
}
