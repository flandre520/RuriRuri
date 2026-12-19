import React, { useState, useMemo, useEffect } from 'react';
import { MemeItem, CategoryItem, isSystemCategory, type MemeEdit } from './types/meme';
import { INITIAL_CATEGORIES, INITIAL_MEMES } from './data/mockMemes';

const RECENT_LIMIT = 100;

// Older AI results stored comma-joined labels as one tag; split them apart.
function splitJoinedTags(tags: string[]): string[] {
  const result: string[] = [];
  for (const tag of tags) {
    for (const piece of tag.split(/[,，、;；]+/)) {
      const clean = piece.replace(/^#+/, '').replace(/[#]+$/g, '').trim();
      if (clean && !result.includes(clean)) result.push(clean);
    }
  }
  return result;
}

function ensureRecentCategory(cats: CategoryItem[]): CategoryItem[] {  if (cats.some((c) => c.id === 'recent')) return cats;
  const recentCat: CategoryItem = {
    id: 'recent',
    name: '最近使用',
    icon: 'History',
    count: 0,
    color: '#7C3AED',
  };
  const favIndex = cats.findIndex((c) => c.id === 'fav');
  if (favIndex === -1) return [recentCat, ...cats];
  const next = [...cats];
  next.splice(favIndex + 1, 0, recentCat);
  return next;
}
import { DesktopHeader } from './components/DesktopHeader';
import { Sidebar } from './components/Sidebar';
import { WaterfallGrid } from './components/WaterfallGrid';
import { MemeDetailModal } from './components/MemeDetailModal';
import { ImageLightbox } from './components/ImageLightbox';
import { ImportModal } from './components/ImportModal';
import { BatchActionBar } from './components/BatchActionBar';
import { ShortcutsModal } from './components/ShortcutsModal';
import { SettingsModal } from './components/SettingsModal';
import { Toast } from './components/Toast';
import { loadLibrary, saveLibrary, deleteImageFile, copyMemeToClipboard } from './lib/storage';

export default function App() {
  const [categories, setCategories] = useState<CategoryItem[]>(
    () => ensureRecentCategory(INITIAL_CATEGORIES),
  );
  const [memes, setMemes] = useState<MemeItem[]>(INITIAL_MEMES);
  const [recentIds, setRecentIds] = useState<string[]>([]);
  const [hydrated, setHydrated] = useState<boolean>(false);

  // Load saved library (library.json on desktop, localStorage in browser), one-time migration
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const data = await loadLibrary();
      if (cancelled) return;
      if (data) {
        if (Array.isArray(data.memes)) {
          setMemes(
            data.memes.map((m) =>
              m.tags.some((t) => /[,，、;；]/.test(t)) ? { ...m, tags: splitJoinedTags(m.tags) } : m,
            ),
          );
        }
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setCategories(ensureRecentCategory(data.categories));
        }
        if (Array.isArray(data.recentIds)) {
          const validIds = new Set((data.memes ?? []).map((m) => m.id));
          setRecentIds(
            data.recentIds.filter((id) => validIds.has(id)).slice(0, RECENT_LIMIT),
          );
        }
      }
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // UI state
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [imageTypeFilter, setImageTypeFilter] = useState<'all' | 'jpg' | 'png' | 'gif'>('all');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [columnCount, setColumnCount] = useState<number>(4);
  const [isBatchMode, setIsBatchMode] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Modals & Popups
  const [inspectingMemeId, setInspectingMemeId] = useState<string | null>(null);
  const inspectingMeme = inspectingMemeId
    ? memes.find((meme) => meme.id === inspectingMemeId)
    : undefined;
  const [previewingMeme, setPreviewingMeme] = useState<MemeItem | null>(null);
  const [isImportOpen, setIsImportOpen] = useState<boolean>(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [droppedFiles, setDroppedFiles] = useState<File[]>([]);

  // Clipboard & Toast feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string>('');
  const [isToastVisible, setIsToastVisible] = useState<boolean>(false);

  // Persist library (debounced)
  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      void saveLibrary(memes, categories, recentIds);
    }, 300);
    return () => clearTimeout(timer);
  }, [memes, categories, recentIds, hydrated]);

  // Open the local-file import flow when images are dropped onto the main window
  useEffect(() => {
    const isSupportedImage = (file: File) => {
      const supportedTypes = new Set(['image/gif', 'image/png', 'image/jpeg', 'image/webp']);
      return supportedTypes.has(file.type) || /\.(gif|png|jpe?g|webp)$/i.test(file.name);
    };

    const preventDefault = (event: DragEvent) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };

    const handleDrop = (event: DragEvent) => {
      event.preventDefault();
      if (isImportOpen) return;
      const files = Array.from(event.dataTransfer?.files ?? []).filter(isSupportedImage);
      if (files.length === 0) return;
      setDroppedFiles(files);
      setIsImportOpen(true);
    };

    window.addEventListener('dragover', preventDefault);
    window.addEventListener('drop', handleDrop);
    return () => {
      window.removeEventListener('dragover', preventDefault);
      window.removeEventListener('drop', handleDrop);
    };
  }, [isImportOpen]);

  // Keyboard shortcut listener (Cmd+K / Ctrl+K, Esc)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        const searchInput = document.querySelector('input[type="text"]') as HTMLInputElement;
        if (searchInput) searchInput.focus();
      } else if (e.key === 'Escape') {
        if (previewingMeme) setPreviewingMeme(null);
        else if (inspectingMemeId) setInspectingMemeId(null);
        else if (isSettingsOpen) setIsSettingsOpen(false);
        else if (isImportOpen) setIsImportOpen(false);
        else if (isShortcutsOpen) setIsShortcutsOpen(false);
        else if (isBatchMode) {
          setIsBatchMode(false);
          setSelectedIds([]);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [inspectingMemeId, isImportOpen, isShortcutsOpen, isSettingsOpen, isBatchMode, previewingMeme]);

  // Compute all unique tags with count
  const allTagsWithCounts = useMemo(() => {
    const map = new Map<string, number>();
    memes.forEach((m) => {
      m.tags.forEach((tag) => {
        map.set(tag, (map.get(tag) || 0) + 1);
      });
    });
    return Array.from(map.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count);
  }, [memes]);

  const uniqueTagsList = useMemo(() => {
    return allTagsWithCounts.map((t) => t.tag);
  }, [allTagsWithCounts]);

  const tagFrequency = useMemo(() => new Map(allTagsWithCounts.map((t) => [t.tag, t.count])), [allTagsWithCounts]);

  // Only the open detail view needs co-occurrence counts for its current tags.
  const inspectedTags = inspectingMeme?.tags;
  const tagCooccurrence = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    if (!inspectedTags?.length) return map;
    for (const tag of inspectedTags) map.set(tag, new Map());
    memes.forEach((m) => {
      if (!m.tags.some((tag) => map.has(tag))) return;
      const uniq = new Set(m.tags);
      uniq.forEach((a) => {
        const row = map.get(a);
        if (!row) return;
        uniq.forEach((b) => {
          if (a !== b) row.set(b, (row.get(b) ?? 0) + 1);
        });
      });
    });
    return map;
  }, [memes, inspectedTags]);

  // Dynamic category count calculation
  const updatedCategories = useMemo(() => {
    return categories.map((cat) => {
      let count = 0;
      if (cat.id === 'all') {
        count = memes.length;
      } else if (cat.id === 'fav') {
        count = memes.filter((m) => m.isFavorite).length;
      } else if (cat.id === 'gif') {
        count = memes.filter((m) => m.type === 'gif').length;
      } else if (cat.id === 'recent') {
        const validIds = new Set(memes.map((m) => m.id));
        count = recentIds.filter((id) => validIds.has(id)).length;
      } else {
        count = memes.filter((m) => m.category === cat.id).length;
      }
      return { ...cat, count };
    });
  }, [categories, memes, recentIds]);

  // Real user categories (system views like all/fav/recent/gif excluded)
  const realCategories = useMemo(
    () => categories.filter((c) => !isSystemCategory(c.id)),
    [categories],
  );

  // Filtered Memes logic
  const filteredMemes = useMemo(() => {
    // "最近使用" keeps the LRU queue order (newest first)
    const sourceMemes =
      activeCategory === 'recent'
        ? recentIds
            .map((id) => memes.find((m) => m.id === id))
            .filter((m): m is MemeItem => Boolean(m))
        : memes;

    return sourceMemes.filter((meme) => {
      // Category filter
      if (activeCategory === 'fav' && !meme.isFavorite) return false;
      if (activeCategory === 'gif' && meme.type !== 'gif') return false;
      if (
        activeCategory !== 'all' &&
        activeCategory !== 'fav' &&
        activeCategory !== 'gif' &&
        activeCategory !== 'recent' &&
        meme.category !== activeCategory
      ) {
        return false;
      }

      // Selected Tags filter (must match all selected tags)
      if (selectedTags.length > 0) {
        const hasAllTags = selectedTags.every((st) => meme.tags.includes(st));
        if (!hasAllTags) return false;
      }

      // Image type filter
      if (imageTypeFilter !== 'all' && meme.type !== imageTypeFilter) return false;

      // Search Query filter
      if (searchQuery.trim()) {
        const query = searchQuery.trim().toLowerCase();
        if (query.startsWith('#')) {
          const tagTarget = query.slice(1);
          const matchesTag = meme.tags.some((t) => t.toLowerCase().includes(tagTarget));
          if (!matchesTag) return false;
        } else {
          const matchesTitle = meme.title.toLowerCase().includes(query);
          const matchesCaption = meme.caption?.toLowerCase().includes(query) || false;
          const matchesAnyTag = meme.tags.some((t) => t.toLowerCase().includes(query));
          if (!matchesTitle && !matchesCaption && !matchesAnyTag) return false;
        }
      }

      return true;
    });
  }, [memes, recentIds, activeCategory, selectedTags, searchQuery, imageTypeFilter]);

  // Helper: Trigger visual Toast notification
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setIsToastVisible(true);
    setTimeout(() => {
      setIsToastVisible(false);
    }, 2400);
  };

  // Action: Copy Meme image to clipboard
  const handleCopyMeme = async (meme: MemeItem, sourceEl?: HTMLElement | null) => {
    setCopiedId(meme.id);
    setTimeout(() => setCopiedId(null), 2000);

    // Bump usage count
    setMemes((prev) =>
      prev.map((m) => (m.id === meme.id ? { ...m, usageCount: m.usageCount + 1 } : m))
    );

    const result = await copyMemeToClipboard(meme, sourceEl);
    if (result === 'file') {
      showToast(`「${meme.title}」已复制，粘贴到聊天发送动图，或粘贴到文件夹保存`);
    } else if (result === 'image') {
      showToast(`「${meme.title}」图片已复制，直接 Ctrl+V 粘贴即可！`);
    } else if (result === 'text') {
      showToast(`已复制「${meme.title}」的文本信息`);
    } else {
      showToast(`复制失败，请重试`);
    }

    // Record into the "最近使用" LRU queue only for real image copies
    if (result === 'file' || result === 'image') {
      setRecentIds((prev) =>
        [meme.id, ...prev.filter((id) => id !== meme.id)].slice(0, RECENT_LIMIT),
      );
    }
  };

  // Action: Toggle Favorite
  const handleToggleFavorite = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setMemes((prev) =>
      prev.map((m) => (m.id === id ? { ...m, isFavorite: !m.isFavorite } : m))
    );
  };

  // Action: Add new custom Category
  const handleAddCategory = (name: string, icon: string) => {
    const newId = `cat_${Date.now()}`;
    const newCategory: CategoryItem = {
      id: newId,
      name,
      icon,
      count: 0,
      color: '#0D9488',
    };
    setCategories((prev) => [...prev, newCategory]);
    setActiveCategory(newId);
    showToast(`已新建分类「${name}」`);
  };

  // Action: Add New Meme
  const handleAddMeme = (newMeme: MemeItem) => {
    setMemes((prev) => [newMeme, ...prev]);
    showToast(`已成功添加「${newMeme.title}」到表情库！`);
  };

  // Action: Add multiple memes (bulk image import)
  const handleAddMemes = (newMemes: MemeItem[]) => {
    setMemes((prev) => [...newMemes, ...prev]);
    showToast(`已成功导入 ${newMemes.length} 个表情到表情库！`);
  };

  // Action: Update Meme
  const handleUpdateMeme = (id: string, edit: MemeEdit) => {
    setMemes((prev) => prev.map((meme) => (meme.id === id ? { ...meme, ...edit } : meme)));
    showToast('表情信息已更新');
  };

  // Action: Delete Meme
  const handleDeleteMeme = (id: string) => {
    const target = memes.find((m) => m.id === id);
    setMemes((prev) => prev.filter((m) => m.id !== id));
    setRecentIds((prev) => prev.filter((rid) => rid !== id));
    if (target?.imageFile) void deleteImageFile(target.imageFile);
    showToast('表情已移出表情库');
  };

  // Action: Rename custom Category
  const handleRenameCategory = (id: string, name: string) => {
    const clean = name.trim();
    if (!clean || isSystemCategory(id)) return;
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, name: clean } : c)));
    showToast('分类已重命名');
  };

  // Action: Delete custom Category (only allowed when it contains no memes)
  const handleDeleteCategory = (id: string) => {
    if (isSystemCategory(id)) return;
    const cat = categories.find((c) => c.id === id);
    const count = memes.filter((m) => m.category === id).length;
    if (count > 0) {
      showToast(`「${cat?.name ?? '该分类'}」下还有 ${count} 个表情，请先移走或删除后再删除分类`);
      return;
    }
    if (!confirm(`确定删除空分类「${cat?.name ?? ''}」吗？`)) return;
    setCategories((prev) => prev.filter((c) => c.id !== id));
    if (activeCategory === id) setActiveCategory('all');
    showToast('分类已删除');
  };

  // Action: Toggle Tag filter
  const handleToggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  // Action: Clear all filters
  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedTags([]);
    setActiveCategory('all');
  };

  // Batch actions
  const handleToggleSelectMeme = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    setSelectedIds(filteredMemes.map((m) => m.id));
  };

  const handleBatchFavorite = () => {
    setMemes((prev) =>
      prev.map((m) => (selectedIds.includes(m.id) ? { ...m, isFavorite: true } : m))
    );
    showToast(`已将 ${selectedIds.length} 个表情加入常用收藏`);
    setSelectedIds([]);
  };

  const handleBatchDelete = () => {
    if (confirm(`确定要批量删除已选中的 ${selectedIds.length} 个表情吗？`)) {
      const removedFiles = memes
        .filter((m) => selectedIds.includes(m.id) && m.imageFile)
        .map((m) => m.imageFile as string);
      setMemes((prev) => prev.filter((m) => !selectedIds.includes(m.id)));
      setRecentIds((prev) => prev.filter((rid) => !selectedIds.includes(rid)));
      removedFiles.forEach((fileName) => void deleteImageFile(fileName));
      showToast(`已删除 ${selectedIds.length} 个表情`);
      setSelectedIds([]);
    }
  };

  const handleBatchMoveCategory = (catId: string) => {
    setMemes((prev) =>
      prev.map((m) => (selectedIds.includes(m.id) ? { ...m, category: catId } : m))
    );
    const catName = categories.find((c) => c.id === catId)?.name || '目标分类';
    showToast(`已将选中的表情移入「${catName}」`);
    setSelectedIds([]);
  };

  const handleBatchAddTag = (tag: string) => {
    const clean = tag.trim().replace(/^#/, '');
    setMemes((prev) =>
      prev.map((m) => {
        if (selectedIds.includes(m.id) && !m.tags.includes(clean)) {
          return { ...m, tags: [...m.tags, clean] };
        }
        return m;
      })
    );
    showToast(`已为选中表情追加标签 #${clean}`);
  };

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#FAF8F5] text-stone-800">
      {/* Toast Feedback */}
      <Toast message={toastMessage} isVisible={isToastVisible} />

      {/* Top Desktop Navigation & Controls Bar */}
      <DesktopHeader
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        columnCount={columnCount}
        onColumnCountChange={setColumnCount}
        isBatchMode={isBatchMode}
        onToggleBatchMode={() => {
          setIsBatchMode(!isBatchMode);
          if (isBatchMode) setSelectedIds([]);
        }}
        onOpenImport={() => setIsImportOpen(true)}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        selectedCount={selectedIds.length}
        totalFilteredCount={filteredMemes.length}
        allTags={uniqueTagsList}
        selectedTags={selectedTags}
        onToggleTag={handleToggleTag}
        imageTypeFilter={imageTypeFilter}
        onImageTypeFilterChange={setImageTypeFilter}
      />

      {/* Main App Workspace: Left Sidebar + Center Waterfall Grid */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Sidebar */}
        <Sidebar
          categories={updatedCategories}
          activeCategory={activeCategory}
          onSelectCategory={setActiveCategory}
          onAddCategory={handleAddCategory}
          onRenameCategory={handleRenameCategory}
          onDeleteCategory={handleDeleteCategory}
          allTags={allTagsWithCounts}
          selectedTags={selectedTags}
          onToggleTag={handleToggleTag}
          onClearTags={() => setSelectedTags([])}
          totalMemesCount={memes.length}
        />

        {/* Center Canvas: Waterfall Preview Flow */}
        <main className="flex-1 overflow-y-auto relative flex flex-col bg-[#FAF8F5]">
          {/* Active View Header Bar */}
          <div className="px-6 py-3 border-b border-stone-200/60 bg-[#FAF8F5]/95 backdrop-blur-md flex items-center justify-between sticky top-0 z-30">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-bold text-stone-900 tracking-tight">
                {updatedCategories.find((c) => c.id === activeCategory)?.name || '全部表情'}
              </h2>
              <span className="text-xs text-stone-400 font-mono">
                ({filteredMemes.length} 个展示中)
              </span>

              {/* Active tag pills */}
              {selectedTags.length > 0 && (
                <div className="flex items-center gap-1 ml-2">
                  <span className="text-stone-300">|</span>
                  <span className="text-[11px] text-stone-400">标签包含：</span>
                  {selectedTags.map((t) => (
                    <span
                      key={t}
                      className="text-[11px] bg-teal-50 text-teal-700 border border-teal-200 px-1.5 py-0.2 rounded font-medium"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Hint tip */}
            <div className="hidden md:flex items-center gap-1.5 text-[11px] text-stone-400">
              <span className="w-1.5 h-1.5 rounded-full bg-teal-500/70" />
              <span>悬停卡片即刻一键复制 · 双击或单选查看大图</span>
            </div>
          </div>

          {/* Real Masonry Waterfall Flow */}
          <div className="flex-1 pb-24">
            <WaterfallGrid
              memes={filteredMemes}
              columnCount={columnCount}
              onCopyMeme={handleCopyMeme}
              copiedId={copiedId}
              onToggleFavorite={handleToggleFavorite}
              onSelectMeme={(m) => setInspectingMemeId(m.id)}
              onPreviewMeme={(m) => setPreviewingMeme(m)}
              isBatchMode={isBatchMode}
              selectedIds={selectedIds}
              onToggleSelectMeme={handleToggleSelectMeme}
              onTagClick={handleToggleTag}
              onResetFilters={handleResetFilters}
            />
          </div>
        </main>
      </div>

      {/* Floating Batch Action Dock */}
      {isBatchMode && (
        <BatchActionBar
          selectedCount={selectedIds.length}
          categories={realCategories}
          onBatchFavorite={handleBatchFavorite}
          onBatchDelete={handleBatchDelete}
          onBatchMoveCategory={handleBatchMoveCategory}
          onBatchAddTag={handleBatchAddTag}
          onSelectAll={handleSelectAll}
          onClearSelection={() => {
            setIsBatchMode(false);
            setSelectedIds([]);
          }}
        />
      )}

      {/* Fullscreen image lightbox */}
      {previewingMeme && (
        <ImageLightbox
          meme={previewingMeme}
          isCopied={copiedId === previewingMeme.id}
          onClose={() => setPreviewingMeme(null)}
          onCopy={handleCopyMeme}
        />
      )}

      {/* Meme Detail Modal */}
      {inspectingMeme && (
        <MemeDetailModal
          key={inspectingMeme.id}
          meme={inspectingMeme}
          categories={realCategories}
          allTags={uniqueTagsList}
          tagFrequency={tagFrequency}
          tagCooccurrence={tagCooccurrence}
          onClose={() => setInspectingMemeId(null)}
          onUpdateMeme={(edit) => handleUpdateMeme(inspectingMeme.id, edit)}
          onDeleteMeme={handleDeleteMeme}
          onCopyMeme={handleCopyMeme}
          isCopied={copiedId === inspectingMeme.id}
        />
      )}

      {/* Import & Meme Generator Modal */}
      {isImportOpen && (
        <ImportModal
          categories={realCategories}
          allTags={uniqueTagsList}
          onClose={() => setIsImportOpen(false)}
          onAddMeme={handleAddMeme}
          onAddMemes={handleAddMemes}
          droppedFiles={droppedFiles}
          onDroppedFilesConsumed={() => setDroppedFiles([])}
        />
      )}

      {isSettingsOpen && <SettingsModal onClose={() => setIsSettingsOpen(false)} />}

      {/* Keyboard Shortcuts Help Modal */}
      {isShortcutsOpen && (
        <ShortcutsModal onClose={() => setIsShortcutsOpen(false)} />
      )}
    </div>
  );
}
