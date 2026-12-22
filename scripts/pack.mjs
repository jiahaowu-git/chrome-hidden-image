#!/usr/bin/env node
/**
 * 隐图 QuietView · 零依赖打包脚本
 * 用法：npm run pack （等价于 node scripts/pack.mjs）
 *
 * 输出：dist/quietview-chrome-extension-v<version>.zip
 * 仅包含 scripts/runtime-files.mjs 中声明的运行时文件，不包含测试、脚本、文档与配置。
 */
import { deflateRawSync } from 'node:zlib';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RUNTIME_FILES, zipFileName } from './runtime-files.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = join(ROOT, 'dist');

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const dosDate = ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { dosTime, dosDate };
}

/**
 * 生成标准 ZIP（deflate 压缩，UTF-8 文件名）。
 * @param {{name: string, data: Buffer}[]} entries
 * @param {Date} date
 * @returns {Buffer}
 */
export function createZip(entries, date = new Date()) {
  const { dosTime, dosDate } = toDosDateTime(date);
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const compressed = deflateRawSync(data, { level: 9 });
    const checksum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localChunks.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralChunks.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirectory, eocd]);
}

export function buildRuntimeEntries(rootDir = ROOT) {
  return RUNTIME_FILES.map((relPath) => {
    const fullPath = join(rootDir, relPath);
    if (!existsSync(fullPath)) {
      throw new Error(`缺少运行时文件：${relPath}`);
    }
    return { name: relPath, data: readFileSync(fullPath) };
  });
}

export function pack(rootDir = ROOT) {
  const manifest = JSON.parse(readFileSync(join(rootDir, 'manifest.json'), 'utf8'));
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version || '')) {
    throw new Error('manifest.json 中的 version 不是合法 semver');
  }
  const distDir = join(rootDir, 'dist');
  mkdirSync(distDir, { recursive: true });

  // 清理旧压缩包，保证 dist 中只保留最新一版
  for (const file of readdirSync(distDir)) {
    if (file.toLowerCase().endsWith('.zip')) rmSync(join(distDir, file));
  }

  const entries = buildRuntimeEntries(rootDir);
  const zipBuffer = createZip(entries);
  const outName = zipFileName(manifest.version);
  const outPath = join(distDir, outName);
  writeFileSync(outPath, zipBuffer);
  return { outPath, outName, entries, zipBuffer };
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  try {
    const { outPath, entries, zipBuffer } = pack(ROOT);
    console.log(`✓ 已生成 dist 压缩包：${outPath}`);
    console.log(`  文件数：${entries.length}，压缩包大小：${zipBuffer.length} 字节`);
    for (const entry of entries) console.log(`   - ${entry.name} (${entry.data.length} B)`);
  } catch (err) {
    console.error('✗ 打包失败：' + err.message);
    process.exit(1);
  }
}
