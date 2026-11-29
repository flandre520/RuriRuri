import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AnalyzeLibraryImageInput,
  AnalyzeStagedInput,
  SaveTaggerSettingsInput,
  TaggerSettings,
  TaggerTestResult,
  TagSuggestionResult,
} from '../../shared/tagger';
import type {
  QQFacePage,
  QQFacePageQuery,
  QQFaceScanResult,
  QQFaceStageInput,
} from '../../shared/qq-face';
import type { DuplicateCheckItem } from '../../shared/image-duplicates';

const api = {
  loadLibrary: (): Promise<unknown> => ipcRenderer.invoke('library:load'),
  saveLibrary: (data: unknown): Promise<void> => ipcRenderer.invoke('library:save', data),
  pickImages: (): Promise<unknown> => ipcRenderer.invoke('images:pick'),
  stageImages: (filePaths: string[]): Promise<unknown> =>
    ipcRenderer.invoke('images:stage', filePaths),
  checkStagedDuplicates: (fileNames: string[]): Promise<DuplicateCheckItem[]> =>
    ipcRenderer.invoke('images:checkDuplicates', fileNames),
  commitImages: (fileNames: string[]): Promise<string[]> =>
    ipcRenderer.invoke('images:commit', fileNames),
  discardImages: (fileNames: string[]): Promise<void> =>
    ipcRenderer.invoke('images:discard', fileNames),
  deleteImage: (fileName: string): Promise<boolean> =>
    ipcRenderer.invoke('images:delete', fileName),
  copyImageFile: (fileName: string): Promise<'file' | 'image' | null> =>
    ipcRenderer.invoke('images:copy', fileName),
  writeClipboardImage: (dataUrl: string): Promise<boolean> =>
    ipcRenderer.invoke('clipboard:write-image', dataUrl),
  getTaggerSettings: (): Promise<TaggerSettings> => ipcRenderer.invoke('tagger:getSettings'),
  saveTaggerSettings: (
    input: SaveTaggerSettingsInput,
  ): Promise<TaggerSettings> => ipcRenderer.invoke('tagger:saveSettings', input),
  testTaggerProvider: (
    input: SaveTaggerSettingsInput,
  ): Promise<TaggerTestResult> => ipcRenderer.invoke('tagger:testProvider', input),
  analyzeStagedImages: (
    input: AnalyzeStagedInput,
  ): Promise<TagSuggestionResult[]> => ipcRenderer.invoke('tagger:analyzeStaged', input),
  analyzeLibraryImage: (input: AnalyzeLibraryImageInput): Promise<TagSuggestionResult> =>
    ipcRenderer.invoke('tagger:analyzeLibraryImage', input),
  minimizeWindow: (): void => ipcRenderer.send('window:minimize'),
  toggleMaximizeWindow: (): void => ipcRenderer.send('window:toggle-maximize'),
  closeWindow: (): void => ipcRenderer.send('window:close'),
  scanQqFaces: (dbPath: string): Promise<QQFaceScanResult> =>
    ipcRenderer.invoke('qqface:scan', dbPath),
  getQqFacePage: (query: QQFacePageQuery): Promise<QQFacePage> =>
    ipcRenderer.invoke('qqface:page', query),
  stageQqFaces: (input: QQFaceStageInput): Promise<unknown> =>
    ipcRenderer.invoke('qqface:stage', input),
  pickQqDbFile: (): Promise<string | null> => ipcRenderer.invoke('qqface:pick-db'),
  getPathForFile: (file: File): string => webUtils.getPathForFile(file),
};

contextBridge.exposeInMainWorld('memeAPI', api);

export type MemeAPI = typeof api;
