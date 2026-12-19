import {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  net,
  protocol,
  shell,
  clipboard,
  nativeImage,
  ClipboardItem,
  type NativeImage,
} from 'electron';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFilePaths } from 'electron-clipboard-ex';
import {
  analyzeLibraryImage,
  analyzeStagedImages,
  getTaggerSettings,
  initTagger,
  saveTaggerSettings,
  testTaggerProvider,
} from './tagger';
import { initQqFaces, registerQqFaceIpc } from './qqFaces';
import {
  addImportedImages,
  checkStagedDuplicates,
  initImageIndex,
  removeImportedImage,
} from './imageIndex';
import type {
  AnalyzeLibraryImageInput,
  AnalyzeStagedInput,
  SaveTaggerSettingsInput,
} from '../../shared/tagger';

const execFileAsync = promisify(execFile);

app.setName('RuriRuri');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.memeflow.app');
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'memefile',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

const ALLOWED_EXTENSIONS = new Set(['.gif', '.png', '.jpg', '.jpeg', '.webp']);

const MIME_TYPES: Record<string, string> = {
  '.gif': 'image/gif',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

let memesDir = '';
let stagingDir = '';
let libraryFile = '';
let mainWindow: BrowserWindow | null = null;

function resolveIconPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(__dirname, '../../resources/icon.png');
}

function initPaths() {
  const userData = app.getPath('userData');
  memesDir = path.join(userData, 'memes');
  stagingDir = path.join(userData, 'staging');
  libraryFile = path.join(userData, 'library.json');
}

async function ensureDirs() {
  await fs.mkdir(memesDir, { recursive: true });
  await fs.rm(stagingDir, { recursive: true, force: true });
  await fs.mkdir(stagingDir, { recursive: true });
}

async function migrateLegacyUserData(userData: string) {
  await fs.mkdir(userData, { recursive: true });
  const appData = app.getPath('appData');
  const legacyRoots = ['MemeFlow', 'memeflow']
    .map((name) => path.join(appData, name))
    .filter((candidate) => path.resolve(candidate).toLowerCase() !== path.resolve(userData).toLowerCase());

  for (const legacyRoot of legacyRoots) {
    try {
      const stat = await fs.stat(legacyRoot);
      if (!stat.isDirectory()) continue;
      for (const entry of ['library.json', 'tagger-settings.json', 'memes']) {
        const source = path.join(legacyRoot, entry);
        const target = path.join(userData, entry);
        try {
          await fs.cp(source, target, { recursive: true, force: false, errorOnExist: false });
        } catch {
          continue;
        }
      }
    } catch {
      continue;
    }
  }
}

function resolveInside(baseDir: string, fileName: string): string | null {
  const resolved = path.resolve(baseDir, fileName);
  if (resolved !== baseDir && !resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

export interface StagedImage {
  id: string;
  fileName: string;
  size: number;
  suggestedName: string;
}

async function stageFiles(filePaths: string[]): Promise<StagedImage[]> {
  const result: StagedImage[] = [];
  for (const src of filePaths) {
    const ext = path.extname(src).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) continue;
    let size = 0;
    try {
      const stat = await fs.stat(src);
      if (!stat.isFile()) continue;
      size = stat.size;
    } catch {
      continue;
    }
    const id = crypto.randomUUID();
    const fileName = `${id}${ext}`;
    try {
      await fs.copyFile(src, path.join(stagingDir, fileName));
    } catch {
      continue;
    }
    result.push({ id, fileName, size, suggestedName: path.basename(src, ext) });
  }
  return result;
}

async function commitImages(fileNames: string[]): Promise<string[]> {
  const committed: string[] = [];
  const indexed: Array<{ imageFile: string; filePath: string }> = [];
  for (const fileName of fileNames) {
    const from = resolveInside(stagingDir, fileName);
    const to = resolveInside(memesDir, fileName);
    if (!from || !to) continue;
    try {
      await fs.rename(from, to);
      committed.push(fileName);
      indexed.push({ imageFile: fileName, filePath: to });
    } catch {
      // ignore files that were discarded or already committed
    }
  }
  if (indexed.length > 0) await addImportedImages(indexed);
  return committed;
}

async function discardImages(fileNames: string[]) {
  for (const fileName of fileNames) {
    const target = resolveInside(stagingDir, fileName);
    if (!target) continue;
    await fs.rm(target, { force: true });
  }
}

async function deleteImage(fileName: string) {
  const target = resolveInside(memesDir, fileName);
  if (!target) return false;
  await fs.rm(target, { force: true });
  await removeImportedImage(fileName);
  return true;
}

async function writeImageToClipboard(image: NativeImage): Promise<boolean> {
  if (image.isEmpty()) return false;
  const png = image.toPNG();
  const blob = new Blob([png], { type: 'image/png' });
  await clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return true;
}

// Atomically place BOTH a real file drop (CF_HDROP, keeps GIF animation when
// pasted into Explorer/QQ/WeChat) and a first-frame bitmap (Paint/bitmap-only
// targets) on the clipboard, exactly like QQ does.
async function copyFileWithBitmapWindows(target: string): Promise<boolean> {
  const safePath = target.replace(/'/g, "''");
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    `$p = '${safePath}'`,
    '$img = [System.Drawing.Image]::FromFile($p)',
    'try {',
    '  $d = New-Object System.Windows.Forms.DataObject',
    '  $c = New-Object System.Collections.Specialized.StringCollection',
    '  [void]$c.Add($p)',
    '  $d.SetFileDropList($c)',
    '  $d.SetImage($img)',
    '  [System.Windows.Forms.Clipboard]::SetDataObject($d, $true)',
    '} finally { $img.Dispose() }',
  ].join('; ');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 15000 },
    );
    return true;
  } catch {
    return false;
  }
}

async function copyImageFile(
  fileName: string,
): Promise<'file' | 'image' | false> {
  const target = resolveInside(memesDir, fileName);
  if (!target) return false;

  if (process.platform === 'win32') {
    const ok = await copyFileWithBitmapWindows(target);
    if (ok) return 'file';
    // Fallback 1: native file drop only (Explorer/QQ still receive the real GIF)
    try {
      const written = writeFilePaths([target]);
      if (Array.isArray(written) && written.length > 0) return 'file';
    } catch {
      // fall through to bitmap-only copy
    }
  }

  // Fallback 2: bitmap only
  try {
    return (await writeImageToClipboard(nativeImage.createFromPath(target))) ? 'image' : false;
  } catch {
    return false;
  }
}

async function writeImageDataUrl(dataUrl: string): Promise<boolean> {
  try {
    return await writeImageToClipboard(nativeImage.createFromDataURL(dataUrl));
  } catch {
    return false;
  }
}

async function saveLibrary(data: unknown) {
  const tmp = `${libraryFile}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data), 'utf8');
  await fs.rename(tmp, libraryFile);
}

async function loadLibrary(): Promise<unknown | null> {
  try {
    const text = await fs.readFile(libraryFile, 'utf8');
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function registerIpc() {
  ipcMain.handle('library:load', () => loadLibrary());
  ipcMain.handle('library:save', (_event, data) => saveLibrary(data));

  ipcMain.handle('images:pick', async () => {
    if (!mainWindow) return [];
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择要导入的表情图片',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片', extensions: ['gif', 'png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (result.canceled) return [];
    return stageFiles(result.filePaths);
  });

  ipcMain.handle('images:stage', (_event, filePaths: string[]) => stageFiles(filePaths ?? []));
  ipcMain.handle('images:checkDuplicates', (_event, fileNames: string[]) =>
    checkStagedDuplicates(fileNames ?? []),
  );
  ipcMain.handle('images:commit', (_event, fileNames: string[]) => commitImages(fileNames ?? []));
  ipcMain.handle('images:discard', (_event, fileNames: string[]) => discardImages(fileNames ?? []));
  ipcMain.handle('images:delete', (_event, fileName: string) => deleteImage(fileName));
  ipcMain.handle('images:copy', (_event, fileName: string) => copyImageFile(fileName));
  ipcMain.handle('clipboard:write-image', (_event, dataUrl: string) => writeImageDataUrl(dataUrl));
  ipcMain.handle('tagger:getSettings', () => getTaggerSettings());
  ipcMain.handle('tagger:saveSettings', (_event, input: SaveTaggerSettingsInput) =>
    saveTaggerSettings(input),
  );
  ipcMain.handle('tagger:testProvider', (_event, input: SaveTaggerSettingsInput) =>
    testTaggerProvider(input),
  );
  ipcMain.handle('tagger:analyzeStaged', (_event, input: AnalyzeStagedInput) =>
    analyzeStagedImages(input),
  );
  ipcMain.handle('tagger:analyzeLibraryImage', (_event, input: AnalyzeLibraryImageInput) =>
    analyzeLibraryImage(input, memesDir),
  );
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:toggle-maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow?.close());
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('shell:open-path', (_event, target: string) => shell.openPath(target));
  registerQqFaceIpc();
}

function registerProtocol() {
  protocol.handle('memefile', async (request) => {
    try {
      const url = new URL(request.url);
      const baseDir = url.host === 'staging' ? stagingDir : memesDir;
      const fileName = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
      const resolved = resolveInside(baseDir, fileName);
      if (!resolved) return new Response('forbidden', { status: 403 });
      const ext = path.extname(resolved).toLowerCase();
      const headers = {
        'cache-control': 'no-store',
        'access-control-allow-origin': '*',
      };
      if (
        url.host === 'image' && url.searchParams.has('thumbnail') &&
        (ext === '.jpg' || ext === '.jpeg' || ext === '.png') &&
        (process.platform === 'win32' || process.platform === 'darwin')
      ) {
        try {
          const thumbnail = await nativeImage.createThumbnailFromPath(resolved, { width: 384, height: 384 });
          if (!thumbnail.isEmpty()) {
            const png = ext === '.png';
            const bytes = png ? thumbnail.toPNG() : thumbnail.toJPEG(88);
            return new Response(bytes, {
              headers: { ...headers, 'content-type': png ? 'image/png' : 'image/jpeg' },
            });
          }
        } catch {
          // The system thumbnail provider may not support this image.
        }
      }
      const file = await net.fetch(pathToFileURL(resolved).href, { signal: request.signal });
      if (!file.ok) return new Response('not found', { status: 404 });
      return new Response(file.body, {
        headers: {
          ...headers,
          'content-type': MIME_TYPES[ext] ?? 'application/octet-stream',
        },
      });
    } catch {
      return new Response('not found', { status: 404 });
    }
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#FAF8F5',
    title: 'RuriRuri',
    icon: resolveIconPath(),
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(async () => {
  initPaths();
  await migrateLegacyUserData(app.getPath('userData'));
  initTagger(app.getPath('userData'), stagingDir);
  initQqFaces(stagingDir);
  initImageIndex(app.getPath('userData'), memesDir, stagingDir);
  await ensureDirs();
  registerIpc();
  registerProtocol();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
