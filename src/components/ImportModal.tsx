import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Upload,
  Sparkles,
  Plus,
  Check,
  Image as ImageIcon,
  Loader2,
  Clock,
  AlertTriangle,
  FolderOpen,
} from 'lucide-react';
import { CategoryItem, MemeItem } from '../types/meme';
import { MemeArt } from './MemeArt';
import type { StagedImage } from '../types/global';
import type { SuggestedTag, TaggerSettings } from '../../shared/tagger';
import type { DuplicateCheckItem } from '../../shared/image-duplicates';
import type {
  QQFacePageItem,
  QQFaceScanResult,
  QQFaceTypeFilter,
} from '../../shared/qq-face';
import {
  commitImages,
  createAnalysisThumbnailDataUrl,
  discardImages,
  formatFileSize,
  imageUrl,
  loadImageSize,
  memeTypeFromFileName,
  pickImages,
  stageDroppedFiles,
  stagingUrl,
} from '../lib/storage';

type AnalysisStatus = 'idle' | 'queued' | 'loading' | 'ready' | 'error'

interface QqResume {
  page: number
  filter: QQFaceTypeFilter
}

// Survives modal close/reopen for the lifetime of this renderer instance
let qqResumeAfterImport: QqResume | null = null

const QQ_DB_PATH_KEY = 'ruriruri_qq_db_path'

interface AcceptedSuggestedTag extends SuggestedTag {
  accepted: boolean
}

interface StagedFile extends StagedImage {
  title: string
  titleTouched: boolean
  aiTitle: string
  selected: boolean
  checkingDuplicate: boolean
  duplicate: DuplicateCheckItem | null
  analysisStatus: AnalysisStatus
  suggestedTags: AcceptedSuggestedTag[]
  analysisError?: string
}

interface ImportModalProps {
  categories: CategoryItem[];
  allTags: string[];
  onClose: () => void;
  onAddMeme: (meme: MemeItem) => void;
  onAddMemes: (memes: MemeItem[]) => void;
  droppedFiles?: File[];
  onDroppedFilesConsumed?: () => void;
}

interface TagInputWithSuggestionsProps {
  value: string;
  onValueChange: (v: string) => void;
  onAdd: (tag: string) => void;
  selectedTags: string[];
  candidates: string[];
  placeholder: string;
  plusButton?: boolean;
}

const TagInputWithSuggestions: React.FC<TagInputWithSuggestionsProps> = ({
  value,
  onValueChange,
  onAdd,
  selectedTags,
  candidates,
  placeholder,
  plusButton = false,
}) => {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);

  const suggestions = useMemo(() => {
    const selectedSet = new Set(selectedTags.map((t) => t.toLowerCase()));
    const query = value.trim().replace(/^#+/, '').toLowerCase();
    return candidates
      .filter((t) => !selectedSet.has(t.toLowerCase()))
      .filter((t) => query === '' || t.toLowerCase().includes(query))
      .slice(0, 30);
  }, [candidates, selectedTags, value]);

  const open = focused && suggestions.length > 0;

  const updateRect = () => {
    if (inputRef.current) setRect(inputRef.current.getBoundingClientRect());
  };

  useLayoutEffect(() => {
    if (open) updateRect();
  }, [open, value]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [open]);

  const spaceBelow = rect ? window.innerHeight - rect.bottom - 12 : 0;
  const spaceAbove = rect ? rect.top - 12 : 0;
  const dropUp = spaceBelow < 180 && spaceAbove > spaceBelow;
  const menuStyle: React.CSSProperties | undefined = rect
    ? {
        left: rect.left,
        width: rect.width,
        ...(dropUp
          ? { bottom: window.innerHeight - rect.top + 4, maxHeight: Math.min(320, spaceAbove) }
          : { top: rect.bottom + 4, maxHeight: Math.min(320, Math.max(120, spaceBelow)) }),
      }
    : undefined;

  return (
    <div className="flex gap-1.5">
      <input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        onFocus={() => {
          setFocused(true);
          updateRect();
        }}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onAdd(value);
          }
        }}
        placeholder={placeholder}
        className="flex-1 px-2.5 py-1 text-xs bg-stone-50 border border-stone-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-500"
      />
      {open && menuStyle &&
        createPortal(
          <div
            style={menuStyle}
            className="fixed z-[70] overflow-y-auto bg-white border border-stone-200 rounded-lg shadow-xl py-1"
          >
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onAdd(s);
                  inputRef.current?.focus();
                }}
                className="w-full text-left px-2.5 py-1 text-xs text-stone-700 hover:bg-teal-50 hover:text-teal-800 truncate"
              >
                #{s}
              </button>
            ))}
          </div>,
          document.body,
        )}
      <button
        type="button"
        onClick={() => onAdd(value)}
        className="px-2 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-md"
      >
        {plusButton ? <Plus className="w-3.5 h-3.5" /> : '添加'}
      </button>
    </div>
  );
};

export const ImportModal: React.FC<ImportModalProps> = ({
  categories,
  allTags,
  onClose,
  onAddMeme,
  onAddMemes,
  droppedFiles = [],
  onDroppedFilesConsumed,
}) => {
  const [activeTab, setActiveTab] = useState<'upload' | 'generator' | 'qq'>('generator');

  // Generator form states
  const [template, setTemplate] = useState('capybara_bath');
  const [caption, setCaption] = useState('心平气和 享受当下');
  const [title, setTitle] = useState('自制水豚静心梗图');
  const [selectedCategory, setSelectedCategory] = useState('pets');
  const [bgTone, setBgTone] = useState<'teal' | 'warm-amber' | 'mint' | 'peach' | 'warm-cream'>('warm-amber');
  const [memeType, setMemeType] = useState<'png' | 'gif'>('gif');
  const [tags, setTags] = useState<string[]>(['摸鱼', '佛系', '自制']);
  const [newTagInput, setNewTagInput] = useState('');

  // Upload tab states
  const [stagedFiles, setStagedFiles] = useState<StagedFile[]>([]);
  const [uploadedCategory, setUploadedCategory] = useState(categories[0]?.id || 'all');
  const [uploadedTags, setUploadedTags] = useState<string[]>([]);
  const [newUploadTagInput, setNewUploadTagInput] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [taggerSettings, setTaggerSettings] = useState<TaggerSettings | null>(null);
  // QQ face library states
  const [qqDbPath, setQqDbPath] = useState<string>(() => {
    try {
      return localStorage.getItem(QQ_DB_PATH_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [qqScan, setQqScan] = useState<QQFaceScanResult | null>(null);
  const [qqPage, setQqPage] = useState<QQFacePageItem[]>([]);
  const [qqPageNo, setQqPageNo] = useState(1);
  const [qqFilter, setQqFilter] = useState<QQFaceTypeFilter>('all');
  const [qqTotal, setQqTotal] = useState(0);
  const [qqLoading, setQqLoading] = useState(false);
  const [qqStaging, setQqStaging] = useState(false);
  const [qqSelected, setQqSelected] = useState<Set<number>>(new Set());
  const [qqPageInput, setQqPageInput] = useState('1');
  const qqResumeRef = useRef(false);
  const stagedRef = useRef<StagedFile[]>([]);
  stagedRef.current = stagedFiles;

  // Discard every still-staged file when the modal closes
  useEffect(() => {
    return () => {
      const fileNames = stagedRef.current.map((f) => f.fileName);
      if (fileNames.length > 0) void discardImages(fileNames);
    };
  }, []);

  useEffect(() => {
    window.memeAPI?.getTaggerSettings().then(setTaggerSettings).catch(() => setTaggerSettings(null));
  }, []);

  useEffect(() => {
    if (droppedFiles.length === 0) return
    let cancelled = false
    setActiveTab('upload')
    ;(async () => {
      const staged = await stageDroppedFiles(droppedFiles)
      if (cancelled) return
      const settings = taggerSettings ?? await window.memeAPI?.getTaggerSettings().catch(() => null)
      if (!cancelled && settings) setTaggerSettings(settings)
      if (!cancelled) void processStagedImages(staged, false)
      onDroppedFilesConsumed?.()
    })()
    return () => {
      cancelled = true
    }
  }, [droppedFiles])

  const QQ_PAGE_SIZE = 60

  const qqTotalPages = Math.max(1, Math.ceil(qqTotal / QQ_PAGE_SIZE))

  useEffect(() => {
    setQqPageInput(String(qqPageNo))
  }, [qqPageNo])

  const commitQqPageInput = () => {
    const n = Number.parseInt(qqPageInput, 10)
    if (Number.isFinite(n)) {
      setQqPageNo(Math.min(qqTotalPages, Math.max(1, n)))
    } else {
      setQqPageInput(String(qqPageNo))
    }
  }

  const loadQqPage = async (page: number, filter: QQFaceTypeFilter) => {
    if (!window.memeAPI) return
    if (!qqDbPath) {
      setQqPage([])
      setQqTotal(0)
      return
    }
    setQqLoading(true)
    try {
      const result = await window.memeAPI.getQqFacePage({
        dbPath: qqDbPath,
        page,
        pageSize: QQ_PAGE_SIZE,
        filter,
      })
      setQqPage(result.items)
      setQqTotal(result.total)
    } finally {
      setQqLoading(false)
    }
  }

  const pickQqDb = async () => {
    if (!window.memeAPI) return
    const picked = await window.memeAPI.pickQqDbFile()
    if (picked) {
      setQqDbPath(picked)
      try {
        localStorage.setItem(QQ_DB_PATH_KEY, picked)
      } catch {
        // ignore persistence failures
      }
    }
  }

  // Reset scan results and paging whenever the chosen database changes
  useEffect(() => {
    setQqScan(null)
    setQqPage([])
    setQqTotal(0)
    setQqPageNo(1)
    setQqSelected(new Set())
  }, [qqDbPath])

  useEffect(() => {
    if (activeTab !== 'qq' || !window.memeAPI || !qqDbPath) return
    if (!qqScan) void window.memeAPI.scanQqFaces(qqDbPath).then(setQqScan).catch(() => undefined)
  }, [activeTab, qqScan, qqDbPath])

  useEffect(() => {
    if (activeTab !== 'qq') return
    void loadQqPage(qqPageNo, qqFilter)
  }, [activeTab, qqPageNo, qqFilter, qqDbPath])

  // After a successful import in a previous modal instance, reopen on the next page
  useEffect(() => {
    if (activeTab !== 'qq' || qqResumeRef.current) return
    qqResumeRef.current = true
    const resume = qqResumeAfterImport
    qqResumeAfterImport = null
    if (resume) {
      setQqFilter(resume.filter)
      setQqPageNo(resume.page)
    }
  }, [activeTab])

  const toggleQqSelect = (index: number) => {
    setQqSelected((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const toggleQqSelectPage = () => {
    setQqSelected((prev) => {
      const next = new Set(prev)
      const pageIndexes = qqPage.map((item) => item.index)
      const allSelected = pageIndexes.length > 0 && pageIndexes.every((index) => next.has(index))
      if (allSelected) pageIndexes.forEach((index) => next.delete(index))
      else pageIndexes.forEach((index) => next.add(index))
      return next
    })
  }

  const changeQqFilter = (filter: QQFaceTypeFilter) => {
    setQqFilter(filter)
    setQqPageNo(1)
  }

  const handleImportQq = async () => {
    if (!window.memeAPI || qqSelected.size === 0 || qqStaging || !qqDbPath) return
    setQqStaging(true)
    try {
      const staged = await window.memeAPI.stageQqFaces({
        dbPath: qqDbPath,
        indexes: [...qqSelected],
      })
      const fresh = await processStagedImages(staged, true)
      if (fresh.length > 0) {
        const nextPage = Math.min(qqPageNo + 1, qqTotalPages)
        qqResumeAfterImport = { page: nextPage, filter: qqFilter }
        setQqPageNo(nextPage)
        setActiveTab('upload')
        setQqSelected(new Set())
      }
    } finally {
      setQqStaging(false)
    }
  }

  const characterTemplates = [
    { id: 'capybara_bath', name: '水豚泡汤', defaultCaption: '心平气和 享受当下' },
    { id: 'cat_crying', name: '破防小猫', defaultCaption: '这班是一天也不想上了' },
    { id: 'shiba_shock', name: '震惊柴犬', defaultCaption: '我直接好家伙！' },
    { id: 'sloth_coffee', name: '咖啡树懒', defaultCaption: '早起等于直接失智' },
    { id: 'duck_thumbsup', name: '点赞黄鸭', defaultCaption: '稳如老狗 绝对妥当' },
    { id: 'panda_bamboo', name: '干饭熊猫', defaultCaption: '没有什么是一顿饭解决不了的' },
    { id: 'tea_pepe', name: '淡定品茶', defaultCaption: '看戏吃瓜 悠闲自在' },
    { id: 'keyboard_warrior', name: '疯狂对线', defaultCaption: '按键已冒火 重构就现在' },
    { id: 'hamster_confused', name: '迷茫仓鼠', defaultCaption: '我是谁？我在哪？' },
    { id: 'heart_cat', name: '比心萌猫', defaultCaption: '超级喜欢你 ❤️' },
  ];

  const handleSelectTemplate = (tempId: string) => {
    setTemplate(tempId);
    const found = characterTemplates.find((t) => t.id === tempId);
    if (found) {
      setCaption(found.defaultCaption);
      setTitle(`自制${found.name}梗图`);
    }
  };

  const handleAddTag = (tagToAdd: string) => {
    const clean = tagToAdd.trim().replace(/^#/, '');
    if (clean && !tags.includes(clean)) {
      setTags([...tags, clean]);
      setNewTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((t) => t !== tagToRemove));
  };

  const handleAddUploadTag = (tagToAdd: string) => {
    const clean = tagToAdd.trim().replace(/^#/, '');
    if (clean && !uploadedTags.includes(clean)) {
      setUploadedTags([...uploadedTags, clean]);
      setNewUploadTagInput('');
    }
  };

  const buildVocabulary = (settings: TaggerSettings) => {
    return Array.from(
      new Set(
        [...settings.vocabulary, ...allTags]
          .map((tag) => tag.trim().replace(/^#+/, '').trim())
          .filter(Boolean),
      ),
    )
  }

  const analysisInFlightRef = useRef<Set<string>>(new Set())

  const analyzeFiles = async (fileNames: string[], activeSettings = taggerSettings) => {
    const memeAPI = window.memeAPI
    if (!activeSettings?.enabled || !memeAPI || fileNames.length === 0) return

    const vocabulary = buildVocabulary(activeSettings)
    const concurrency = Math.min(
      8,
      Math.max(1, activeSettings.maxConcurrency ?? 2),
    )

    const queue = fileNames.filter((fileName) => !analysisInFlightRef.current.has(fileName))
    if (queue.length === 0) return
    queue.forEach((fileName) => analysisInFlightRef.current.add(fileName))

    setStagedFiles((prev) =>
      prev.map((file) =>
        queue.includes(file.fileName)
          ? { ...file, analysisStatus: 'queued', analysisError: undefined }
          : file,
      ),
    )

    const applyResult = (fileName: string, result?: { status: 'ready' | 'error'; title?: string; tags: { tag: string; confidence: number; known: boolean }[]; error?: string }) => {
      setStagedFiles((prev) =>
        prev.map((file) => {
          if (file.fileName !== fileName || !result) return file
          const aiTitle = result.title ?? ''
          return {
            ...file,
            analysisStatus: result.status,
            aiTitle,
            title: !file.titleTouched && aiTitle ? aiTitle : file.title,
            suggestedTags: result.tags.map((tag) => ({ ...tag, accepted: tag.known })),
            analysisError: result.error,
          }
        }),
      )
    }

    const runOne = async (fileName: string) => {
      setStagedFiles((prev) =>
        prev.map((file) =>
          file.fileName === fileName ? { ...file, analysisStatus: 'loading' } : file,
        ),
      )
      try {
        let imageDataUrl: string | undefined
        try {
          imageDataUrl = await createAnalysisThumbnailDataUrl(fileName)
        } catch {
          imageDataUrl = undefined
        }
        const results = await memeAPI.analyzeStagedImages({
          images: [{ fileName, imageDataUrl }],
          vocabulary,
        })
        applyResult(fileName, results[0])
      } catch (error) {
        applyResult(fileName, {
          status: 'error',
          tags: [],
          error: error instanceof Error ? error.message : '识别失败',
        })
      } finally {
        analysisInFlightRef.current.delete(fileName)
      }
    }

    const workers = Array.from({ length: concurrency }, async () => {
      for (;;) {
        const next = queue.shift()
        if (!next) return
        await runOne(next)
      }
    })
    await Promise.all(workers)
  }

  const toggleSuggestedTag = (fileName: string, tag: string) => {
    setStagedFiles((prev) =>
      prev.map((file) => {
        if (file.fileName !== fileName) return file
        return {
          ...file,
          suggestedTags: file.suggestedTags.map((item) =>
            item.tag === tag ? { ...item, accepted: !item.accepted } : item,
          ),
        }
      }),
    )
  }

  const pendingAnalysisCount = stagedFiles.filter(
    (file) => file.selected && (file.analysisStatus === 'idle' || file.analysisStatus === 'error'),
  ).length
  const selectedCount = stagedFiles.filter((file) => file.selected).length
  const checkingDuplicateCount = stagedFiles.filter((file) => file.checkingDuplicate).length
  const exactDuplicateCount = stagedFiles.filter((file) => file.duplicate?.status === 'exact').length
  const similarCount = stagedFiles.filter((file) => file.duplicate?.status === 'similar').length
  const allStagedSelected = stagedFiles.length > 0 && selectedCount === stagedFiles.length
  const unacceptedNewTagCount = stagedFiles.reduce(
    (count, file) => count + file.suggestedTags.filter((tag) => !tag.known && !tag.accepted).length,
    0,
  )

  const acceptAllNewTags = () => {
    setStagedFiles((prev) =>
      prev.map((file) => ({
        ...file,
        suggestedTags: file.suggestedTags.map((tag) =>
          tag.known ? tag : { ...tag, accepted: true },
        ),
      })),
    )
  }

  const appendStaged = (incoming: StagedImage[]) => {
    if (incoming.length === 0) return []
    const known = new Set(stagedRef.current.map((file) => file.fileName))
    const freshFiles = incoming
      .filter((item) => !known.has(item.fileName))
      .map((item): StagedFile => ({
        ...item,
        title: item.suggestedName,
        titleTouched: false,
        aiTitle: '',
        selected: true,
        checkingDuplicate: true,
        duplicate: null,
        analysisStatus: 'idle',
        suggestedTags: [],
      }))
    if (freshFiles.length === 0) return []
    setStagedFiles((prev) => [...prev, ...freshFiles])
    return freshFiles
  }

  const checkDuplicates = async (
    fileNames: string[],
    freshFileNames: string[],
    settings: TaggerSettings | null,
    forceAnalyze: boolean,
  ): Promise<DuplicateCheckItem[]> => {
    const memeAPI = window.memeAPI
    if (!memeAPI) return []
    const freshSet = new Set(freshFileNames)
    try {
      const results = await memeAPI.checkStagedDuplicates(fileNames)
      const resultByFile = new Map(results.map((item) => [item.fileName, item]))
      setStagedFiles((prev) =>
        prev.map((file) => {
          const result = resultByFile.get(file.fileName)
          if (!result) return file.checkingDuplicate && freshSet.has(file.fileName)
            ? { ...file, checkingDuplicate: false }
            : file
          const isFresh = freshSet.has(file.fileName) && file.checkingDuplicate
          return {
            ...file,
            selected: isFresh && result.status === 'exact' ? false : file.selected,
            checkingDuplicate: false,
            duplicate: result.status === 'unique' ? null : result,
          }
        }),
      )
      if (settings?.enabled && (settings.autoAnalyze || forceAnalyze)) {
        const analysisFiles = results
          .filter((item) => item.status !== 'exact' && freshSet.has(item.fileName))
          .map((item) => item.fileName)
        if (analysisFiles.length > 0) void analyzeFiles(analysisFiles, settings)
      }
      return results
    } catch {
      setStagedFiles((prev) =>
        prev.map((file) =>
          freshSet.has(file.fileName) ? { ...file, checkingDuplicate: false } : file,
        ),
      )
      if (settings?.enabled && (settings.autoAnalyze || forceAnalyze)) {
        void analyzeFiles(freshFileNames, settings)
      }
      return []
    }
  }

  const processStagedImages = async (incoming: StagedImage[], forceAnalyze: boolean) => {
    const fresh = appendStaged(incoming)
    if (fresh.length === 0 || !window.memeAPI) return fresh
    const settings = taggerSettings ?? (await window.memeAPI.getTaggerSettings().catch(() => null))
    if (settings && !taggerSettings) setTaggerSettings(settings)
    const allNames = Array.from(
      new Set([...stagedRef.current.map((file) => file.fileName), ...fresh.map((file) => file.fileName)]),
    )
    await checkDuplicates(
      allNames,
      fresh.map((file) => file.fileName),
      settings,
      forceAnalyze,
    )
    return fresh
  }

  const handlePickFiles = async () => {
    const picked = await pickImages();
    await processStagedImages(picked, false);
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length === 0) return;
    const staged = await stageDroppedFiles(files);
    await processStagedImages(staged, false);
  };

  const handleRemoveStaged = (fileName: string) => {
    setStagedFiles((prev) => prev.filter((f) => f.fileName !== fileName));
    void discardImages([fileName]);
  };

  const toggleStagedSelected = (fileName: string) => {
    setStagedFiles((prev) =>
      prev.map((file) =>
        file.fileName === fileName ? { ...file, selected: !file.selected } : file,
      ),
    )
  }

  const toggleSelectAllStaged = () => {
    const selectable = stagedFiles.filter((file) => !file.checkingDuplicate)
    const allSelected = selectable.length > 0 && selectable.every((file) => file.selected)
    setStagedFiles((prev) =>
      prev.map((file) =>
        file.checkingDuplicate ? file : { ...file, selected: !allSelected },
      ),
    )
  }

  const handleTitleChange = (fileName: string, value: string) => {
    setStagedFiles((prev) =>
      prev.map((f) =>
        f.fileName === fileName ? { ...f, title: value, titleTouched: true } : f,
      ),
    );
  };

  const handleSaveGeneratorMeme = () => {
    const newMeme: MemeItem = {
      id: `m_${Date.now()}`,
      title: title.trim() || '自制表情',
      category: selectedCategory,
      tags: tags.length > 0 ? tags : ['自制'],
      type: memeType,
      aspectRatio: 1.1,
      width: 360,
      height: 396,
      fileSize: memeType === 'gif' ? '380 KB' : '160 KB',
      isFavorite: true,
      usageCount: 1,
      createdAt: new Date().toISOString().slice(0, 10),
      svgType: template,
      caption: caption.trim(),
      bgTone: bgTone,
    };
    onAddMeme(newMeme);
    onClose();
  };

  const handleSaveUploads = async () => {
    const selectedFiles = stagedFiles.filter((file) => file.selected && !file.checkingDuplicate)
    if (selectedFiles.length === 0 || isSaving) return;
    setIsSaving(true);
    try {
      const fileNames = selectedFiles.map((f) => f.fileName);
      const committed = new Set(await commitImages(fileNames));
      const ready = selectedFiles.filter((f) => committed.has(f.fileName));

      const newMemes: MemeItem[] = [];
      for (const staged of ready) {
        const { width, height } = await loadImageSize(imageUrl(staged.fileName));
        const suggestedTags = staged.suggestedTags
          .filter((tag) => tag.accepted)
          .map((tag) => tag.tag.trim().replace(/^#+/, '').trim())
        const tags = Array.from(
          new Set(
            [...uploadedTags, ...suggestedTags]
              .map((tag) => tag.trim().replace(/^#+/, '').trim())
              .filter(Boolean),
          ),
        )
        newMemes.push({
          id: staged.id,
          title: staged.title.trim() || staged.suggestedName,
          category: uploadedCategory,
          tags: tags.length > 0 ? tags : ['日常'],
          type: memeTypeFromFileName(staged.fileName),
          aspectRatio: height / width,
          width,
          height,
          fileSize: formatFileSize(staged.size),
          isFavorite: false,
          usageCount: 0,
          createdAt: new Date().toISOString().slice(0, 10),
          imageFile: staged.fileName,
        });
      }

      setStagedFiles((prev) => prev.filter((f) => !committed.has(f.fileName)));
      if (newMemes.length > 0) onAddMemes(newMemes);
      if (stagedFiles.length <= committed.size) onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs select-none">
      <div
        className="relative w-full max-w-2xl bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with segmented tabs */}
        <div className="px-6 py-4 border-b border-stone-200/80 flex items-center justify-between bg-[#FAF8F5]/80">
          <div className="flex items-center gap-3">
            <div className="p-1.5 rounded-lg bg-teal-100/80 text-teal-700">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-stone-800">导入与制作新表情</h3>
              <p className="text-[11px] text-stone-500">支持自制高颜值梗图或上传本地图片</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-stone-400 hover:text-stone-700 rounded-full hover:bg-stone-200/50 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="px-6 pt-3 flex gap-2 border-b border-stone-100">
          <button
            onClick={() => setActiveTab('generator')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all ${
              activeTab === 'generator'
                ? 'border-teal-600 text-teal-800'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            ✨ 梗图工坊 (快速自制)
          </button>
          <button
            onClick={() => setActiveTab('upload')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all ${
              activeTab === 'upload'
                ? 'border-teal-600 text-teal-800'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            📁 本地文件导入
          </button>
          <button
            onClick={() => setActiveTab('qq')}
            className={`pb-2.5 px-3 text-xs font-semibold border-b-2 transition-all ${
              activeTab === 'qq'
                ? 'border-teal-600 text-teal-800'
                : 'border-transparent text-stone-500 hover:text-stone-800'
            }`}
          >
            🐧 QQ 表情库
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {activeTab === 'generator' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Left Column: Live Preview */}
              <div className="flex flex-col items-center justify-center p-4 bg-[#FAF7F2] rounded-xl border border-stone-200">
                <span className="text-[11px] text-stone-400 mb-2 font-medium">实时效果预览</span>
                <div className="w-full max-w-[200px]">
                  <MemeArt
                    type={template}
                    caption={caption}
                    aspectRatio={1.1}
                    bgTone={bgTone}
                    isAnimated={memeType === 'gif'}
                  />
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <span className="text-[11px] text-stone-500 font-medium">色调风格：</span>
                  <div className="flex gap-1.5">
                    {(['teal', 'warm-amber', 'mint', 'peach', 'warm-cream'] as const).map(
                      (tone) => (
                        <button
                          key={tone}
                          onClick={() => setBgTone(tone)}
                          className={`w-5 h-5 rounded-full border transition-all ${
                            bgTone === tone ? 'ring-2 ring-teal-500 scale-110' : 'opacity-70'
                          } ${
                            tone === 'teal'
                              ? 'bg-teal-500 border-teal-600'
                              : tone === 'warm-amber'
                              ? 'bg-amber-400 border-amber-500'
                              : tone === 'mint'
                              ? 'bg-emerald-400 border-emerald-500'
                              : tone === 'peach'
                              ? 'bg-rose-300 border-rose-400'
                              : 'bg-stone-200 border-stone-400'
                          }`}
                        />
                      )
                    )}
                  </div>
                </div>
              </div>

              {/* Right Column: Customization Controls */}
              <div className="space-y-3.5">
                {/* Pick Character Template */}
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                    选择表情角色模板
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-1 border border-stone-200 rounded-lg bg-stone-50/50">
                    {characterTemplates.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectTemplate(item.id)}
                        className={`px-2 py-1.5 rounded-md text-xs text-left transition-all ${
                          template === item.id
                            ? 'bg-teal-600 text-white font-medium shadow-2xs'
                            : 'bg-white text-stone-700 hover:bg-stone-100 border border-stone-200/60'
                        }`}
                      >
                        {item.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Caption Input */}
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                    表情金句 / 配文
                  </label>
                  <input
                    type="text"
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    placeholder="输入配文 (如：今晚不加班)..."
                    className="w-full px-2.5 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                  />
                </div>

                {/* Category & Tags */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                      分类
                    </label>
                    <select
                      value={selectedCategory}
                      onChange={(e) => setSelectedCategory(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                      格式
                    </label>
                    <select
                      value={memeType}
                      onChange={(e) => setMemeType(e.target.value as 'gif' | 'png')}
                      className="w-full px-2 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                    >
                      <option value="gif">GIF 动图 (微动)</option>
                      <option value="png">PNG 静态贴纸</option>
                    </select>
                  </div>
                </div>

                {/* Tag Input */}
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                    标签
                  </label>
                  <div className="flex flex-wrap gap-1 mb-1.5">
                    {tags.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 bg-teal-50 text-teal-800 border border-teal-200 rounded font-medium"
                      >
                        #{t}
                        <button
                          type="button"
                          onClick={() => handleRemoveTag(t)}
                          className="hover:text-teal-900"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                  <TagInputWithSuggestions
                    value={newTagInput}
                    onValueChange={setNewTagInput}
                    onAdd={handleAddTag}
                    selectedTags={tags}
                    candidates={allTags}
                    placeholder="回车快速添加标签..."
                  />
                </div>
              </div>
            </div>
          ) : activeTab === 'upload' ? (
            /* Upload file tab */
            <div className="space-y-4">
              <button
                type="button"
                onClick={handlePickFiles}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOver(true);
                }}
                onDragLeave={() => setIsDragOver(false)}
                onDrop={handleDrop}
                className={`w-full border-2 border-dashed rounded-xl p-8 flex flex-col items-center justify-center cursor-pointer transition-colors ${
                  isDragOver
                    ? 'border-teal-500 bg-teal-50'
                    : 'border-stone-300 hover:border-teal-500 bg-stone-50 hover:bg-teal-50/40'
                }`}
              >
                <Upload className="w-8 h-8 text-teal-600 mb-2" />
                <span className="text-xs font-semibold text-stone-700">
                  点击选择文件，或直接拖放图片到此处
                </span>
                <span className="text-[11px] text-stone-400 mt-1">
                  支持多选 GIF / PNG / JPG / WebP，图片会复制到表情库目录
                </span>
              </button>

              {stagedFiles.length > 0 && taggerSettings?.enabled && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-stone-500">
                    词表标签默认采用，虚线新词需点击采纳
                  </span>
                  <button
                    type="button"
                    onClick={() => void analyzeFiles(stagedFiles
                      .filter((file) => file.selected && file.duplicate?.status !== 'exact')
                      .filter((file) => file.analysisStatus === 'idle' || file.analysisStatus === 'error')
                      .map((file) => file.fileName))}
                    disabled={pendingAnalysisCount === 0}
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-lg border border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100 disabled:opacity-40 shrink-0"
                  >
                    <Sparkles className="w-3 h-3" />
                    AI 识别全部{pendingAnalysisCount > 0 ? ` (${pendingAnalysisCount})` : ''}
                  </button>
                </div>
              )}

              {stagedFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-[11px] text-stone-600">
                    <input
                      type="checkbox"
                      checked={allStagedSelected}
                      onChange={toggleSelectAllStaged}
                      className="w-3.5 h-3.5 accent-teal-600"
                    />
                    <span>全选</span>
                    <span className="text-stone-400">已选 {selectedCount}/{stagedFiles.length}</span>
                    {checkingDuplicateCount > 0 && (
                      <span className="ml-auto flex items-center gap-1 text-teal-700">
                        <Loader2 className="w-3 h-3 animate-spin" />
                        正在查重 {checkingDuplicateCount} 张
                      </span>
                    )}
                  </div>
                  {exactDuplicateCount > 0 && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-[11px] text-rose-700">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {exactDuplicateCount} 张图片已存在，已自动取消勾选；仍可手动勾选强制导入
                    </div>
                  )}
                  {similarCount > 0 && (
                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-[11px] text-amber-800">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      {similarCount} 张图片疑似与已有图片相似，请确认是否导入
                    </div>
                  )}
                </div>
              )}

              {/* Staged file list */}
              {stagedFiles.length > 0 && (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {stagedFiles.map((file) => (
                    <div
                      key={file.fileName}
                      className={`flex items-center gap-3 p-2 rounded-lg border ${
                        file.duplicate?.status === 'exact'
                          ? 'bg-rose-50/70 border-rose-200'
                          : file.duplicate?.status === 'similar'
                            ? 'bg-amber-50/70 border-amber-200'
                            : 'bg-stone-50 border-stone-200'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={file.selected}
                        disabled={file.checkingDuplicate}
                        onChange={() => toggleStagedSelected(file.fileName)}
                        className="w-4 h-4 accent-teal-600 shrink-0 disabled:opacity-50"
                      />
                      <img
                        src={stagingUrl(file.fileName)}
                        alt={file.suggestedName}
                        className="w-11 h-11 object-contain rounded bg-white border border-stone-200 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="relative">
                          <input
                            type="text"
                            value={file.title}
                            onChange={(e) => handleTitleChange(file.fileName, e.target.value)}
                            placeholder={file.analysisStatus === 'loading' ? 'AI 正在命名…' : '表情名称'}
                            className={`w-full px-2 py-1 pr-6 text-xs font-medium text-stone-800 bg-white border rounded-md focus:outline-none focus:border-teal-500 ${
                              file.aiTitle && !file.titleTouched
                                ? 'border-violet-300 bg-violet-50/40'
                                : 'border-stone-200'
                            }`}
                          />
                          {file.aiTitle && !file.titleTouched && (
                            <span
                              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex text-violet-500 pointer-events-none"
                              title="AI 根据图中文字生成"
                            >
                              <Sparkles className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 mt-1">
                          <span className="text-[10px] text-stone-400 font-mono">
                            {file.fileName.split('.').pop()?.toUpperCase()} · {formatFileSize(file.size)}
                          </span>
                          {file.checkingDuplicate && (
                            <span className="ml-auto flex items-center gap-1 text-[10px] text-stone-400">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              查重中
                            </span>
                          )}
                          {taggerSettings?.enabled &&
                            !file.checkingDuplicate &&
                            file.selected &&
                            file.duplicate?.status !== 'exact' &&
                            file.analysisStatus === 'idle' && (
                            <button
                              type="button"
                              onClick={() => void analyzeFiles([file.fileName])}
                              className="ml-auto flex items-center gap-0.5 text-[10px] font-semibold text-teal-700 hover:text-teal-900"
                            >
                              <Sparkles className="w-3 h-3" />
                              识别
                            </button>
                          )}
                          {file.analysisStatus === 'queued' && (
                            <span className="ml-auto flex items-center gap-1 text-[10px] text-stone-400">
                              <Clock className="w-3 h-3" />
                              排队中
                            </span>
                          )}
                          {file.analysisStatus === 'loading' && (
                            <span className="ml-auto flex items-center gap-1 text-[10px] text-teal-700">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              识别中
                            </span>
                          )}
                          {file.analysisStatus === 'error' && (
                            <button
                              type="button"
                              onClick={() => void analyzeFiles([file.fileName])}
                              className="ml-auto text-[10px] font-semibold text-rose-600 hover:text-rose-800"
                            >
                              重试
                            </button>
                          )}
                        </div>
                        {file.checkingDuplicate ? (
                          <p className="flex items-center gap-1 text-[10px] text-stone-400 mt-1">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            正在检查重复图片…
                          </p>
                        ) : file.duplicate?.status === 'exact' ? (
                          <p
                            className={`flex items-center gap-1 text-[10px] mt-1 truncate ${
                              file.selected ? 'text-amber-700' : 'text-rose-600'
                            }`}
                            title={file.duplicate.match?.title}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            {file.duplicate.match?.scope === 'batch'
                              ? '本次列表中已存在相同图片'
                              : `图片已存在：${file.duplicate.match?.title ?? ''}`}
                            {file.selected && '（已手动选择）'}
                          </p>
                        ) : file.duplicate?.status === 'similar' ? (
                          <p
                            className="flex items-center gap-1 text-[10px] text-amber-700 mt-1 truncate"
                            title={file.duplicate.match?.title}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            {file.duplicate.match?.scope === 'batch'
                              ? '疑似与本次另一张图片相似'
                              : `疑似相似：${file.duplicate.match?.title ?? ''}`}
                          </p>
                        ) : null}
                        {file.analysisStatus === 'ready' && file.suggestedTags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1.5">
                            {file.suggestedTags.map((tag) => (
                              <button
                                key={tag.tag}
                                type="button"
                                onClick={() => toggleSuggestedTag(file.fileName, tag.tag)}
                                title={tag.known ? '词表标签' : 'AI 建议新词，点击采纳'}
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                                  tag.accepted
                                    ? tag.known
                                      ? 'bg-teal-600 text-white border-teal-600'
                                      : 'bg-violet-600 text-white border-violet-600'
                                    : tag.known
                                      ? 'bg-teal-50 text-teal-700 border-teal-200'
                                      : 'bg-white text-violet-700 border-violet-300 border-dashed'
                                }`}
                              >
                                #{tag.tag}
                              </button>
                            ))}
                          </div>
                        )}
                        {file.analysisStatus === 'error' && file.analysisError && (
                          <p className="text-[10px] text-rose-600 mt-1 truncate">{file.analysisError}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveStaged(file.fileName)}
                        className="p-1.5 text-stone-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors shrink-0"
                        title="移除"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                    所属分类（批量应用）
                  </label>
                  <select
                    value={uploadedCategory}
                    onChange={(e) => setUploadedCategory(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                    标签（批量应用）
                  </label>
                  <TagInputWithSuggestions
                    value={newUploadTagInput}
                    onValueChange={setNewUploadTagInput}
                    onAdd={handleAddUploadTag}
                    selectedTags={uploadedTags}
                    candidates={allTags}
                    placeholder="回车添加标签..."
                    plusButton
                  />
                </div>
              </div>

              {uploadedTags.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {uploadedTags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 bg-teal-50 text-teal-800 border border-teal-200 rounded font-medium"
                    >
                      #{t}
                      <button
                        type="button"
                        onClick={() => setUploadedTags(uploadedTags.filter((x) => x !== t))}
                        className="hover:text-teal-900"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {stagedFiles.length === 0 && (
                <div className="flex items-center gap-2 text-[11px] text-stone-400">
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>尚未选择文件，导入后图片会持久保存，重启应用也不会丢失</span>
                </div>
              )}
            </div>
          ) : (
            /* QQ custom face library tab */
            <div className="space-y-3">
              {/* Database path picker */}
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white min-w-0">
                  <FolderOpen className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  <input
                    readOnly
                    value={qqDbPath}
                    placeholder="未选择 QQ 表情数据库（CustomFace.db）"
                    className="flex-1 min-w-0 bg-transparent text-[11px] text-stone-700 placeholder-stone-400 outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void pickQqDb()}
                  className="shrink-0 px-3 py-1.5 text-[11px] font-semibold rounded-lg border border-teal-600 text-teal-700 hover:bg-teal-50 transition-colors"
                >
                  选择文件…
                </button>
              </div>

              {!qqDbPath ? (
                <div className="h-[360px] flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-stone-300 bg-white/50 text-center px-6">
                  <FolderOpen className="w-8 h-8 text-stone-300" />
                  <div className="text-xs text-stone-500 leading-relaxed">
                    请先选择 QQ 自定义表情数据库
                    <br />
                    通常位于
                    <span className="font-mono text-stone-600">
                      QQ 安装目录\Tencent Files\QQ号\CustomFace.db
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void pickQqDb()}
                    className="px-3 py-1.5 text-[11px] font-semibold rounded-lg bg-teal-600 hover:bg-teal-700 text-white"
                  >
                    选择 CustomFace.db
                  </button>
                </div>
              ) : (
                <>
              {qqScan && !qqScan.available && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11px] text-rose-700">
                  无法读取 QQ 表情库：{qqScan.error}
                  <div className="mt-1 font-mono text-rose-500 break-all">{qqScan.path}</div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[11px] text-stone-500">
                  {qqScan?.available ? (
                    <>
                      共 <span className="font-semibold text-teal-700">{qqScan.total}</span> 张（JPG{' '}
                      {qqScan.counts.jpg} · GIF {qqScan.counts.gif} · PNG {qqScan.counts.png}）
                    </>
                  ) : (
                    '正在扫描 QQ 表情库…'
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {([
                    ['all', '全部'],
                    ['gif', 'GIF'],
                    ['jpg', 'JPG'],
                    ['png', 'PNG'],
                  ] as Array<[QQFaceTypeFilter, string]>).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => changeQqFilter(value)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                        qqFilter === value
                          ? 'bg-teal-600 text-white border-teal-600'
                          : 'bg-white text-stone-500 border-stone-200 hover:border-teal-400'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative min-h-[300px]">
                {qqLoading && (
                  <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/60 rounded-xl">
                    <span className="flex items-center gap-1.5 text-xs text-teal-700">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      读取缩略图…
                    </span>
                  </div>
                )}
                {qqPage.length > 0 ? (
                  <div className="grid grid-cols-6 gap-2 max-h-[380px] overflow-y-auto pr-1">
                    {qqPage.map((item) => {
                      const selected = qqSelected.has(item.index);
                      return (
                        <button
                          key={item.index}
                          type="button"
                          onClick={() => toggleQqSelect(item.index)}
                          title={`QQ表情_${String(item.ordinal).padStart(5, '0')}`}
                          className={`group relative aspect-square rounded-lg border overflow-hidden bg-white transition-all ${
                            selected
                              ? 'border-teal-500 ring-2 ring-teal-400/50'
                              : 'border-stone-200 hover:border-teal-400'
                          }`}
                        >
                          {item.thumbnailDataUrl ? (
                            <img
                              src={item.thumbnailDataUrl}
                              alt=""
                              loading="lazy"
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <span className="absolute inset-0 flex items-center justify-center text-[10px] text-stone-300 font-mono">
                              {item.ext.toUpperCase()}
                            </span>
                          )}
                          {item.ext === 'gif' && (
                            <span className="absolute left-1 top-1 px-1 rounded bg-stone-900/70 text-white text-[9px] font-bold">
                              GIF
                            </span>
                          )}
                          {selected && (
                            <span className="absolute right-1 top-1 w-4 h-4 rounded-full bg-teal-600 text-white flex items-center justify-center">
                              <Check className="w-2.5 h-2.5" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  !qqLoading &&
                  qqScan?.available && (
                    <div className="h-[300px] flex items-center justify-center text-xs text-stone-400">
                      该筛选下没有表情
                    </div>
                  )
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleQqSelectPage}
                    disabled={qqPage.length === 0}
                    className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 disabled:opacity-40"
                  >
                    全选本页
                  </button>
                  <span className="text-[11px] text-stone-500">
                    已选 <span className="font-semibold text-teal-700">{qqSelected.size}</span> 张
                  </span>
                  {qqSelected.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setQqSelected(new Set())}
                      className="text-[11px] text-stone-400 hover:text-stone-600"
                    >
                      清空选择
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQqPageNo((p) => Math.max(1, p - 1))}
                    disabled={qqPageNo <= 1 || qqLoading}
                    className="px-2 py-1 text-[11px] rounded-md border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <div className="flex items-center gap-1 text-[11px] text-stone-500">
                    <input
                      type="number"
                      min={1}
                      max={qqTotalPages}
                      value={qqPageInput}
                      disabled={qqLoading}
                      onChange={(e) => setQqPageInput(e.target.value)}
                      onBlur={commitQqPageInput}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                      title="输入页码后按回车跳转"
                      className="w-12 px-1 py-0.5 text-center text-[11px] rounded-md border border-stone-200 text-stone-700 focus:outline-none focus:border-teal-500 disabled:opacity-40 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span>/ {qqTotalPages}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setQqPageNo((p) =>
                        p < qqTotalPages ? p + 1 : p,
                      )
                    }
                    disabled={qqPageNo >= qqTotalPages || qqLoading}
                    className="px-2 py-1 text-[11px] rounded-md border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-40"
                  >
                    下一页
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleImportQq()}
                    disabled={qqSelected.size === 0 || qqStaging}
                    title="抽取选中表情到暂存区，并自动进行 AI 命名与打标签"
                    className="ml-1 flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-700 disabled:bg-stone-300 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg"
                  >
                    {qqStaging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    {taggerSettings?.enabled
                      ? `导入并 AI 识别${qqSelected.size > 0 ? ` (${qqSelected.size})` : ''}`
                      : `仅导入${qqSelected.size > 0 ? ` (${qqSelected.size})` : ''}`}
                  </button>
                </div>
              </div>
              <p className="text-[10px] text-stone-400">
                缩略图与原图均直接从 QQ 表情库只读抽取，不会修改 QQ 数据；导入后可在“本地文件导入”页审核名称和标签。
              </p>
                </>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="px-6 py-3.5 bg-stone-50 border-t border-stone-200/80 flex items-center justify-between gap-2">
            {activeTab === 'upload' && stagedFiles.length > 0 && (
              <span className="text-[11px] text-stone-500">
                待导入 <span className="font-semibold text-teal-700">{selectedCount}</span> / {stagedFiles.length} 个文件
                {exactDuplicateCount > 0 && <span className="text-rose-500 ml-1">· {exactDuplicateCount} 个重复</span>}
              </span>
            )}
            {activeTab === 'qq' && (
              <span className="text-[11px] text-stone-500">
                QQ 表情库已选 <span className="font-semibold text-teal-700">{qqSelected.size}</span> 张
              </span>
            )}
            {!(activeTab === 'upload' && stagedFiles.length > 0) && activeTab !== 'qq' && <span />}
          <div className="flex items-center gap-2">
            {activeTab === 'upload' && unacceptedNewTagCount > 0 && (
              <button
                onClick={acceptAllNewTags}
                className="px-3 py-1.5 text-xs font-medium text-violet-700 bg-violet-50 border border-violet-200 hover:bg-violet-100 rounded-lg transition-colors"
                title="采纳所有 AI 返回的新标签"
              >
                采纳全部新词（{unacceptedNewTagCount}）
              </button>
            )}
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-200/60 rounded-lg transition-colors"
            >
              取消
            </button>
            {activeTab === 'generator' ? (
              <button
                onClick={handleSaveGeneratorMeme}
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-2xs hover:shadow transition-all"
              >
                确认加入表情库
              </button>
            ) : activeTab === 'upload' ? (
              <button
                onClick={handleSaveUploads}
                disabled={selectedCount === 0 || checkingDuplicateCount > 0 || isSaving}
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 disabled:bg-stone-300 disabled:cursor-not-allowed text-white text-xs font-semibold rounded-lg shadow-2xs hover:shadow transition-all flex items-center gap-1.5"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isSaving
                  ? '导入中...'
                  : checkingDuplicateCount > 0
                    ? `正在查重 ${checkingDuplicateCount} 张…`
                    : `导入 ${selectedCount > 0 ? selectedCount : ''} 个表情`.trim()}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
