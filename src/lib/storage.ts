import { MemeItem, CategoryItem, MemeType } from '../types/meme';
import type { LibraryData, StagedImage } from '../types/global';

const MEMES_KEY = 'ruriruri_memes';
const CATEGORIES_KEY = 'ruriruri_categories';
const RECENT_KEY = 'ruriruri_recent';
const LEGACY_MEMES_KEY = 'memeflow_memes';
const LEGACY_CATEGORIES_KEY = 'memeflow_categories';

export const isDesktop = typeof window !== 'undefined' && !!window.memeAPI;

export function imageUrl(fileName: string): string {
  return `memefile://image/${encodeURIComponent(fileName)}`;
}

export function stagingUrl(fileName: string): string {
  return `memefile://staging/${encodeURIComponent(fileName)}`;
}

export function memeTypeFromFileName(fileName: string): MemeType {
  const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'gif' || ext === 'png' || ext === 'webp' || ext === 'svg' || ext === 'jpg' || ext === 'jpeg') {
    return ext === 'jpeg' ? 'jpg' : (ext as MemeType);
  }
  return 'png';
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (1024 * 1024 * 0.1)) / 10} MB`;
}

export function loadImageSize(
  url: string,
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0) {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      } else {
        resolve({ width: 400, height: 400 });
      }
    };
    img.onerror = () => resolve({ width: 400, height: 400 });
    img.src = url;
  });
}

export async function createAnalysisThumbnailDataUrl(fileName: string): Promise<string> {
  const sourceUrl = stagingUrl(fileName);
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = sourceUrl;
  });

  const longest = Math.max(image.naturalWidth, image.naturalHeight);
  const scale = longest > 1024 ? 1024 / longest : 1;
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('图片解码失败');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

function migrateLegacyLocalStorage() {
  const migrations: Array<[string, string]> = [
    [LEGACY_MEMES_KEY, MEMES_KEY],
    [LEGACY_CATEGORIES_KEY, CATEGORIES_KEY],
  ];
  for (const [legacyKey, nextKey] of migrations) {
    if (localStorage.getItem(nextKey) === null) {
      const legacyValue = localStorage.getItem(legacyKey);
      if (legacyValue !== null) localStorage.setItem(nextKey, legacyValue);
    }
  }
}

export async function loadLibrary(): Promise<LibraryData | null> {
  if (window.memeAPI) {
    return window.memeAPI.loadLibrary();
  }
  migrateLegacyLocalStorage();
  const memesRaw = localStorage.getItem(MEMES_KEY);
  const categoriesRaw = localStorage.getItem(CATEGORIES_KEY);
  if (!memesRaw && !categoriesRaw) return null;
  return {
    memes: memesRaw ? (JSON.parse(memesRaw) as MemeItem[]) : [],
    categories: categoriesRaw ? (JSON.parse(categoriesRaw) as CategoryItem[]) : [],
    recentIds: JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') as string[],
  };
}

export async function saveLibrary(
  memes: MemeItem[],
  categories: CategoryItem[],
  recentIds: string[] = [],
): Promise<void> {
  if (window.memeAPI) {
    await window.memeAPI.saveLibrary({ memes, categories, recentIds });
    return;
  }
  localStorage.setItem(MEMES_KEY, JSON.stringify(memes));
  localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories));
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds));
}

export async function pickImages(): Promise<StagedImage[]> {
  if (!window.memeAPI) return [];
  return window.memeAPI.pickImages();
}

export async function stageDroppedFiles(files: File[]): Promise<StagedImage[]> {
  if (!window.memeAPI) return [];
  const paths = files
    .map((file) => window.memeAPI!.getPathForFile(file))
    .filter((p) => !!p);
  if (paths.length === 0) return [];
  return window.memeAPI.stageImages(paths);
}

export async function commitImages(fileNames: string[]): Promise<string[]> {
  if (!window.memeAPI) return [];
  return window.memeAPI.commitImages(fileNames);
}

export async function discardImages(fileNames: string[]): Promise<void> {
  if (!window.memeAPI || fileNames.length === 0) return;
  await window.memeAPI.discardImages(fileNames);
}

export async function deleteImageFile(fileName?: string): Promise<void> {
  if (!window.memeAPI || !fileName) return;
  await window.memeAPI.deleteImage(fileName);
}

function rasterizeSvgToPng(svg: SVGSVGElement, bgColor = '#FAF7F2'): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const clone = svg.cloneNode(true) as SVGSVGElement;
      const vb = svg.viewBox?.baseVal;
      const vbWidth = vb && vb.width > 0 ? vb.width : 200;
      const vbHeight = vb && vb.height > 0 ? vb.height : 200;
      const scale = Math.max(2, Math.ceil(600 / vbWidth));
      const width = Math.round(vbWidth * scale);
      const height = Math.round(vbHeight * scale);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('width', String(width));
      clone.setAttribute('height', String(height));
      const xml = new XMLSerializer().serializeToString(clone);
      const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(null);
          ctx.fillStyle = bgColor;
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = svgUrl;
    } catch {
      resolve(null);
    }
  });
}

export type CopyResult = 'image' | 'file' | 'text' | 'fail';

export async function copyMemeToClipboard(
  meme: MemeItem,
  sourceEl?: HTMLElement | null,
): Promise<CopyResult> {
  // 1. Real imported image file: real file drop (keeps GIF animation) + first-frame bitmap
  if (meme.imageFile && window.memeAPI) {
    const mode = await window.memeAPI.copyImageFile(meme.imageFile);
    if (mode === 'file' || mode === 'image') return mode;
  }

  // 2. SVG factory meme: rasterize the visible vector art to PNG
  if (!meme.imageFile) {
    const scope = sourceEl?.closest('.meme-copy-scope');
    const svg = scope?.querySelector<SVGSVGElement>('.meme-art svg');
    if (svg) {
      const dataUrl = await rasterizeSvgToPng(svg);
      if (dataUrl) {
        if (window.memeAPI) {
          const ok = await window.memeAPI.writeClipboardImage(dataUrl);
          if (ok) return 'image';
        } else {
          try {
            const blob = await (await fetch(dataUrl)).blob();
            await navigator.clipboard.write([
              new ClipboardItem({ 'image/png': blob }),
            ]);
            return 'image';
          } catch {
            // fall through to text copy
          }
        }
      }
    }
  }

  // 3. Fallback: descriptive text
  try {
    await navigator.clipboard.writeText(
      `[表情包: ${meme.title}${meme.caption ? ` - ${meme.caption}` : ''}]`,
    );
    return 'text';
  } catch {
    return 'fail';
  }
}
