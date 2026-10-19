import { nativeImage } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { DuplicateCheckItem, DuplicateMatch } from '../../shared/image-duplicates';

interface ImageFingerprint {
  sha256: string;
  dhash: string | null;
  size: number;
  mtimeMs: number;
}

interface IndexRecord extends ImageFingerprint {
  imageFile: string;
}

interface PersistedIndex {
  version: 1;
  records: IndexRecord[];
}

interface LibraryShape {
  memes?: Array<{ imageFile?: string; title?: string }>;
}

const SIMILAR_DISTANCE = 8;

let memesDirectory = '';
let stagingDirectory = '';
let indexFile = '';
let libraryFilePath = '';
let records: IndexRecord[] = [];
let readyPromise: Promise<void> | null = null;

export function initImageIndex(userDataDir: string, memesDir: string, stagingDir: string) {
  memesDirectory = memesDir;
  stagingDirectory = stagingDir;
  indexFile = path.join(userDataDir, 'image-index.json');
  libraryFilePath = path.join(userDataDir, 'library.json');
  records = [];
  readyPromise = null;
}

function isInside(baseDir: string, target: string): boolean {
  const resolved = path.resolve(target);
  return resolved === baseDir || resolved.startsWith(baseDir + path.sep);
}

async function sha256File(filePath: string): Promise<string> {
  const data = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hammingDistance(a: string, b: string): number {
  const left = BigInt(`0x${a}`);
  const right = BigInt(`0x${b}`);
  let bits = left ^ right;
  let distance = 0;
  while (bits !== 0n) {
    distance += Number(bits & 1n);
    bits >>= 1n;
  }
  return distance;
}

function computeDHash(filePath: string): string | null {
  try {
    const source = nativeImage.createFromPath(filePath);
    if (source.isEmpty()) return null;
    const resized = source.resize({ width: 9, height: 8, quality: 'good' });
    const size = resized.getSize();
    const bitmap = resized.toBitmap({ scaleFactor: 1 });
    if (size.width !== 9 || size.height !== 8 || bitmap.length < 9 * 8 * 4) return null;

    const grayscale: number[] = [];
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 9; x += 1) {
        const offset = (y * 9 + x) * 4;
        const b = bitmap[offset];
        const g = bitmap[offset + 1];
        const r = bitmap[offset + 2];
        const a = bitmap[offset + 3] / 255;
        const blendedR = 255 * (1 - a) + r * a;
        const blendedG = 255 * (1 - a) + g * a;
        const blendedB = 255 * (1 - a) + b * a;
        grayscale.push(Math.round((blendedR + blendedG + blendedB) / 3));
      }
    }

    let bits = 0n;
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        bits <<= 1n;
        if (grayscale[y * 9 + x] > grayscale[y * 9 + x + 1]) bits |= 1n;
      }
    }
    return bits.toString(16).padStart(16, '0');
  } catch {
    return null;
  }
}

async function fingerprint(filePath: string): Promise<ImageFingerprint> {
  const stat = await fs.stat(filePath);
  const [sha256, dhash] = await Promise.all([sha256File(filePath), Promise.resolve(computeDHash(filePath))]);
  return { sha256, dhash, size: stat.size, mtimeMs: stat.mtimeMs };
}

async function loadPersisted(): Promise<IndexRecord[]> {
  try {
    const raw = await fs.readFile(indexFile, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedIndex>;
    if (parsed.version !== 1 || !Array.isArray(parsed.records)) return [];
    return parsed.records.filter(
      (record): record is IndexRecord =>
        typeof record.imageFile === 'string' &&
        typeof record.sha256 === 'string' &&
        (record.dhash === null || typeof record.dhash === 'string'),
    );
  } catch {
    return [];
  }
}

async function loadLibraryFiles(): Promise<Set<string>> {
  try {
    const raw = await fs.readFile(libraryFilePath, 'utf8');
    const library = JSON.parse(raw) as LibraryShape;
    return new Set(
      (library.memes ?? [])
        .map((meme) => meme.imageFile)
        .filter((imageFile): imageFile is string => typeof imageFile === 'string'),
    );
  } catch {
    return new Set();
  }
}

async function persist() {
  const payload: PersistedIndex = { version: 1, records };
  const tmp = `${indexFile}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(payload), 'utf8');
  await fs.rename(tmp, indexFile);
}

async function reconcile() {
  const persisted = await loadPersisted();
  const libraryFiles = await loadLibraryFiles();
  const previous = new Map(persisted.map((record) => [record.imageFile, record]));
  const next: IndexRecord[] = [];

  for (const imageFile of libraryFiles) {
    const filePath = path.join(memesDirectory, imageFile);
    if (!isInside(memesDirectory, filePath)) continue;
    const cached = previous.get(imageFile);
    try {
      const stat = await fs.stat(filePath);
      if (
        cached &&
        cached.size === stat.size &&
        Math.trunc(cached.mtimeMs) === Math.trunc(stat.mtimeMs)
      ) {
        next.push(cached);
      } else {
        const details = await fingerprint(filePath);
        next.push({ imageFile, ...details });
      }
    } catch {
      // missing files are omitted
    }
  }

  records = next;
  await persist();
}

async function ensureIndex(): Promise<void> {
  if (!readyPromise) readyPromise = reconcile();
  await readyPromise;
}

async function loadTitles(): Promise<Map<string, string>> {
  try {
    const raw = await fs.readFile(libraryFilePath, 'utf8');
    const library = JSON.parse(raw) as LibraryShape;
    return new Map(
      (library.memes ?? [])
        .filter((meme): meme is { imageFile: string; title?: string } => typeof meme.imageFile === 'string')
        .map((meme) => [meme.imageFile, meme.title ?? meme.imageFile]),
    );
  } catch {
    return new Map();
  }
}

async function checkStagedDuplicates(fileNames: string[]): Promise<DuplicateCheckItem[]> {
  await ensureIndex();
  const titles = await loadTitles();
  const uniqueNames = Array.from(new Set(fileNames));
  const fingerprints = await Promise.all(
    uniqueNames.map(async (fileName): Promise<[string, ImageFingerprint | null]> => {
      const filePath = path.join(stagingDirectory, fileName);
      if (!isInside(stagingDirectory, filePath)) return [fileName, null];
      try {
        return [fileName, await fingerprint(filePath)];
      } catch {
        return [fileName, null];
      }
    }),
  );

  const bySha = new Map<string, IndexRecord[]>();
  for (const record of records) {
    const list = bySha.get(record.sha256) ?? [];
    list.push(record);
    bySha.set(record.sha256, list);
  }

  const firstBySha = new Map<string, string>();
  const stagedDHashes: Array<{ fileName: string; dhash: string }> = [];
  const result: DuplicateCheckItem[] = [];

  for (const [fileName, details] of fingerprints) {
    if (!details) {
      result.push({ fileName, sha256: null, dhash: null, status: 'unique', match: null });
      continue;
    }

    let match: DuplicateMatch | null = null;
    let status: DuplicateCheckItem['status'] = 'unique';
    const exactLibrary = bySha.get(details.sha256)?.[0];

    if (exactLibrary) {
      status = 'exact';
      match = {
        scope: 'library',
        imageFile: exactLibrary.imageFile,
        title: titles.get(exactLibrary.imageFile) ?? exactLibrary.imageFile,
      };
    } else if (firstBySha.has(details.sha256)) {
      status = 'exact';
      match = {
        scope: 'batch',
        imageFile: firstBySha.get(details.sha256)!,
        title: '本次待导入图片',
      };
    } else if (details.dhash) {
      let nearest: { record: IndexRecord; distance: number } | null = null;
      for (const record of records) {
        if (!record.dhash) continue;
        const distance = hammingDistance(details.dhash, record.dhash);
        if (distance <= SIMILAR_DISTANCE && (!nearest || distance < nearest.distance)) {
          nearest = { record, distance };
        }
      }
      if (nearest) {
        status = 'similar';
        match = {
          scope: 'library',
          imageFile: nearest.record.imageFile,
          title: titles.get(nearest.record.imageFile) ?? nearest.record.imageFile,
          distance: nearest.distance,
        };
      }
      if (!nearest) {
        let nearestBatch: { fileName: string; distance: number } | null = null;
        for (const candidate of stagedDHashes) {
          const distance = hammingDistance(details.dhash, candidate.dhash);
          if (distance <= SIMILAR_DISTANCE && (!nearestBatch || distance < nearestBatch.distance)) {
            nearestBatch = { fileName: candidate.fileName, distance };
          }
        }
        if (nearestBatch) {
          status = 'similar';
          match = {
            scope: 'batch',
            imageFile: nearestBatch.fileName,
            title: '本次待导入图片',
            distance: nearestBatch.distance,
          };
        }
      }
    }

    if (!firstBySha.has(details.sha256)) firstBySha.set(details.sha256, fileName);
    if (details.dhash) stagedDHashes.push({ fileName, dhash: details.dhash });

    result.push({
      fileName,
      sha256: details.sha256,
      dhash: details.dhash,
      status,
      match,
    });
  }

  return result;
}

async function addImportedImages(entries: Array<{ imageFile: string; filePath: string }>): Promise<void> {
  await ensureIndex();
  const additions: IndexRecord[] = [];
  for (const entry of entries) {
    const target = path.resolve(entry.filePath);
    if (!isInside(memesDirectory, target)) continue;
    try {
      const details = await fingerprint(target);
      additions.push({ imageFile: entry.imageFile, ...details });
    } catch {
      // skip unavailable imported files
    }
  }
  if (additions.length === 0) return;
  const addedFiles = new Set(additions.map((record) => record.imageFile));
  records = [...records.filter((record) => !addedFiles.has(record.imageFile)), ...additions];
  await persist();
}

async function removeImportedImage(imageFile: string): Promise<void> {
  await ensureIndex();
  const next = records.filter((record) => record.imageFile !== imageFile);
  if (next.length === records.length) return;
  records = next;
  await persist();
}

export { addImportedImages, checkStagedDuplicates, removeImportedImage };
