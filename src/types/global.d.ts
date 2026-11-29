import type { MemeItem, CategoryItem, MemeType } from './meme';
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

export interface StagedImage {
  id: string;
  fileName: string;
  size: number;
  suggestedName: string;
}

export interface LibraryData {
  memes: MemeItem[];
  categories: CategoryItem[];
  recentIds?: string[];
}

export interface MemeAPI {
  loadLibrary: () => Promise<LibraryData | null>;
  saveLibrary: (data: LibraryData) => Promise<void>;
  pickImages: () => Promise<StagedImage[]>;
  stageImages: (filePaths: string[]) => Promise<StagedImage[]>;
  checkStagedDuplicates: (fileNames: string[]) => Promise<DuplicateCheckItem[]>;
  commitImages: (fileNames: string[]) => Promise<string[]>;
  discardImages: (fileNames: string[]) => Promise<void>;
  deleteImage: (fileName: string) => Promise<boolean>;
  copyImageFile: (fileName: string) => Promise<'file' | 'image' | null>;
  writeClipboardImage: (dataUrl: string) => Promise<boolean>;
  getTaggerSettings: () => Promise<TaggerSettings>;
  saveTaggerSettings: (input: SaveTaggerSettingsInput) => Promise<TaggerSettings>;
  testTaggerProvider: (input: SaveTaggerSettingsInput) => Promise<TaggerTestResult>;
  analyzeStagedImages: (input: AnalyzeStagedInput) => Promise<TagSuggestionResult[]>;
  analyzeLibraryImage: (input: AnalyzeLibraryImageInput) => Promise<TagSuggestionResult>;
  minimizeWindow: () => void;
  toggleMaximizeWindow: () => void;
  closeWindow: () => void;
  scanQqFaces: (dbPath: string) => Promise<QQFaceScanResult>;
  getQqFacePage: (query: QQFacePageQuery) => Promise<QQFacePage>;
  stageQqFaces: (input: QQFaceStageInput) => Promise<StagedImage[]>;
  pickQqDbFile: () => Promise<string | null>;
  getPathForFile: (file: File) => string;
}

declare global {
  interface Window {
    memeAPI?: MemeAPI;
  }
}
