import { app, dialog, ipcMain, nativeImage } from 'electron';
import crypto from 'node:crypto';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { OleCompoundFile, type OleDirectoryEntry } from './oleCompound';
import type {
  QQFaceExt,
  QQFaceItemMeta,
  QQFacePage,
  QQFacePageQuery,
  QQFaceScanResult,
  QQFaceStageInput,
} from '../../shared/qq-face';

const IMAGE_EXTS: ReadonlySet<string> = new Set(['jpg', 'gif', 'png']);
const MAGIC: Record<QQFaceExt, Buffer> = {
  jpg: Buffer.from([0xff, 0xd8, 0xff]),
  gif: Buffer.from('GIF8', 'ascii'),
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
};

interface QQFaceItem extends QQFaceItemMeta {
  entry: OleDirectoryEntry;
  thumbEntry: OleDirectoryEntry | null;
}

interface Catalog {
  file: OleCompoundFile;
  items: QQFaceItem[];
  counts: Record<QQFaceExt, number>;
}

let stagingDirectory = '';
let catalogPath = '';
let catalogPromise: Promise<Catalog | null> | null = null;

export function initQqFaces(stagingDir: string) {
  stagingDirectory = stagingDir;
}

function extOf(name: string): QQFaceExt | null {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  return IMAGE_EXTS.has(ext) ? (ext as QQFaceExt) : null;
}

async function openCatalogAt(dbPath: string): Promise<Catalog | null> {
  try {
    await fs.access(dbPath);
  } catch {
    return null;
  }
  const file = await OleCompoundFile.open(dbPath);
  const entryByName = new Map<string, OleDirectoryEntry>();
  for (const entry of file.entries) entryByName.set(entry.name, entry);

  const originals = file.entries
    .filter((entry) => entry.type === 2)
    .map((entry) => {
      const ext = extOf(entry.name);
      if (!ext) return null;
      const stem = entry.name.slice(0, entry.name.lastIndexOf('.'));
      const thumbEntry = entryByName.get(`${stem}fix.bmp`) ?? null;
      return { entry, ext, thumbEntry };
    })
    .filter((item): item is { entry: OleDirectoryEntry; ext: QQFaceExt; thumbEntry: OleDirectoryEntry | null } => item !== null)
    .sort((a, b) => a.entry.index - b.entry.index);

  const items: QQFaceItem[] = originals.map((item, ordinal) => ({
    index: item.entry.index,
    ordinal: ordinal + 1,
    name: item.entry.name,
    ext: item.ext,
    size: item.entry.size,
    entry: item.entry,
    thumbEntry: item.thumbEntry,
  }));

  const counts: Record<QQFaceExt, number> = { jpg: 0, gif: 0, png: 0 };
  for (const item of items) counts[item.ext] += 1;
  return { file, items, counts };
}

async function ensureCatalog(dbPath: string): Promise<Catalog> {
  const normalized = dbPath ? path.resolve(dbPath) : '';
  if (!normalized) throw new Error('请先选择 QQ 自定义表情数据库（CustomFace.db）');
  if (catalogPromise && catalogPath === normalized) {
    const cached = await catalogPromise;
    if (cached) return cached;
  } else if (catalogPromise && catalogPath !== normalized) {
    // Switching database: release the previous file handle first
    const previous = await catalogPromise.catch(() => null);
    await previous?.file.close().catch(() => undefined);
    catalogPromise = null;
  }
  if (!catalogPromise) {
    catalogPath = normalized;
    catalogPromise = openCatalogAt(normalized);
  }
  const catalog = await catalogPromise;
  if (!catalog) {
    catalogPromise = null;
    catalogPath = '';
    throw new Error(`未找到或无法读取 QQ 自定义表情数据库：${normalized}`);
  }
  return catalog;
}

async function scanQqFaces(dbPath: string): Promise<QQFaceScanResult> {
  const normalized = dbPath ? path.resolve(dbPath) : '';
  if (!normalized) {
    return {
      available: false,
      path: '',
      total: 0,
      counts: { jpg: 0, gif: 0, png: 0 },
      error: '请先选择 QQ 自定义表情数据库（CustomFace.db）',
    };
  }
  try {
    const catalog = await ensureCatalog(normalized);
    return {
      available: true,
      path: normalized,
      total: catalog.items.length,
      counts: catalog.counts,
    };
  } catch (error) {
    return {
      available: false,
      path: normalized,
      total: 0,
      counts: { jpg: 0, gif: 0, png: 0 },
      error: error instanceof Error ? error.message : '读取 QQ 表情库失败',
    };
  }
}

function filteredItems(catalog: Catalog, filter: QQFacePageQuery['filter']): QQFaceItem[] {
  return filter === 'all' ? catalog.items : catalog.items.filter((item) => item.ext === filter);
}

async function thumbnailDataUrl(catalog: Catalog, item: QQFaceItem): Promise<string | null> {
  if (!item.thumbEntry) return null;
  try {
    const buffer = await catalog.file.readStream(item.thumbEntry);
    if (buffer.subarray(0, 8).equals(MAGIC.png)) {
      return `data:image/png;base64,${buffer.toString('base64')}`;
    }
    if (buffer.subarray(0, 2).toString('ascii') === 'BM') {
      const keyed = keyMagentaBmp(buffer);
      if (keyed) return `data:image/png;base64,${keyed.toString('base64')}`;
      return `data:image/bmp;base64,${buffer.toString('base64')}`;
    }
    return null;
  } catch {
    return null;
  }
}

// QQ BMP thumbnails are uncompressed 24/32bpp and use magenta (#FF00FF) as the
// transparency key. Decode manually, key the magenta to alpha, and emit PNG.
export function keyMagentaBmp(buffer: Buffer): Buffer | null {
  if (buffer.length < 54) return null;
  const dataOffset = buffer.readUInt32LE(10);
  const dibSize = buffer.readUInt32LE(14);
  if (dibSize < 40) return null;
  const width = buffer.readInt32LE(18);
  const rawHeight = buffer.readInt32LE(22);
  const bpp = buffer.readUInt16LE(28);
  const compression = buffer.readUInt32LE(30);
  if (width <= 0 || rawHeight === 0 || (bpp !== 24 && bpp !== 32) || compression !== 0) return null;
  const height = Math.abs(rawHeight);
  const topDown = rawHeight < 0;
  const bytesPerPixel = bpp / 8;
  const rowSize = Math.floor((bpp * width + 31) / 32) * 4;
  if (dataOffset + rowSize * height > buffer.length) return null;

  const out = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const srcRow = topDown ? y : height - 1 - y;
    const rowStart = dataOffset + srcRow * rowSize;
    const dstStart = y * width * 4;
    for (let x = 0; x < width; x += 1) {
      const src = rowStart + x * bytesPerPixel;
      const B = buffer[src];
      const G = buffer[src + 1];
      const R = buffer[src + 2];
      const distance = Math.max(255 - R, G, 255 - B);
      let alpha = 255;
      if (distance <= 40) alpha = 0;
      else if (distance < 90) alpha = Math.round(((distance - 40) / 50) * 255);
      const dst = dstStart + x * 4;
      out[dst] = Math.round((B * alpha) / 255);
      out[dst + 1] = Math.round((G * alpha) / 255);
      out[dst + 2] = Math.round((R * alpha) / 255);
      out[dst + 3] = alpha;
    }
  }
  return nativeImage.createFromBitmap(out, { width, height }).toPNG();
}

async function getQqFacePage(query: QQFacePageQuery): Promise<QQFacePage> {
  const pageSize = Math.min(120, Math.max(1, query.pageSize || 60));
  const page = Math.max(1, query.page || 1);
  const catalog = await ensureCatalog(query.dbPath ?? '');
  const all = filteredItems(catalog, query.filter);
  const slice = all.slice((page - 1) * pageSize, page * pageSize);
  const items = await Promise.all(
    slice.map(async (item) => ({
      index: item.index,
      ordinal: item.ordinal,
      name: item.name,
      ext: item.ext,
      size: item.size,
      thumbnailDataUrl: await thumbnailDataUrl(catalog, item),
    })),
  );
  return { items, total: all.length, page, pageSize };
}

function isInside(baseDir: string, target: string): boolean {
  const resolved = path.resolve(target);
  return resolved === baseDir || resolved.startsWith(baseDir + path.sep);
}

async function stageQqFaces(input: QQFaceStageInput): Promise<
  Array<{ id: string; fileName: string; size: number; suggestedName: string }>
> {
  const indexes = Array.isArray(input?.indexes) ? input.indexes : [];
  if (indexes.length === 0) return [];
  const catalog = await ensureCatalog(input?.dbPath ?? '');
  const wanted = new Set(indexes);
  const selected = catalog.items.filter((item) => wanted.has(item.index));
  const staged: Array<{ id: string; fileName: string; size: number; suggestedName: string }> = [];

  for (const item of selected) {
    try {
      const buffer = await catalog.file.readStream(item.entry);
      if (!buffer.subarray(0, MAGIC[item.ext].length).equals(MAGIC[item.ext])) continue;
      const id = crypto.randomUUID();
      const fileName = `${id}.${item.ext}`;
      const target = path.join(stagingDirectory, fileName);
      if (!isInside(stagingDirectory, target)) continue;
      await fs.writeFile(target, buffer);
      staged.push({
        id,
        fileName,
        size: buffer.length,
        suggestedName: `QQ表情_${String(item.ordinal).padStart(5, '0')}`,
      });
    } catch {
      // skip damaged or locked streams
    }
  }
  return staged;
}

export function registerQqFaceIpc() {
  ipcMain.handle('qqface:scan', (_event, dbPath: string) => scanQqFaces(dbPath ?? ''));
  ipcMain.handle('qqface:page', (_event, query: QQFacePageQuery) => getQqFacePage(query));
  ipcMain.handle('qqface:stage', (_event, input: QQFaceStageInput) => stageQqFaces(input));
  ipcMain.handle('qqface:pick-db', async (event) => {
    const result = await dialog.showOpenDialog({
      title: '选择 QQ 自定义表情数据库',
      defaultPath: path.join(app.getPath('documents'), 'Tencent Files'),
      filters: [
        { name: 'QQ 自定义表情数据库 (CustomFace.db)', extensions: ['db'] },
        { name: '所有文件', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });
}
