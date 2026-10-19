import React from 'react';
import {
  Search,
  Plus,
  SlidersHorizontal,
  X,
  CheckSquare,
  Square,
  Sparkles,
  Command,
  HelpCircle,
} from 'lucide-react';

interface DesktopHeaderProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  columnCount: number;
  onColumnCountChange: (cols: number) => void;
  isBatchMode: boolean;
  onToggleBatchMode: () => void;
  onOpenImport: () => void;
  onOpenShortcuts: () => void;
  onOpenSettings: () => void;
  selectedCount: number;
  totalFilteredCount: number;
  allTags: string[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  imageTypeFilter: 'all' | 'jpg' | 'png' | 'gif';
  onImageTypeFilterChange: (type: 'all' | 'jpg' | 'png' | 'gif') => void;
}

export const DesktopHeader: React.FC<DesktopHeaderProps> = ({
  searchQuery,
  onSearchChange,
  columnCount,
  onColumnCountChange,
  isBatchMode,
  onToggleBatchMode,
  onOpenImport,
  onOpenShortcuts,
  onOpenSettings,
  selectedCount,
  totalFilteredCount,
  allTags,
  selectedTags,
  onToggleTag,
  imageTypeFilter,
  onImageTypeFilterChange,
}) => {
  const [showTagDropdown, setShowTagDropdown] = React.useState(false);

  const imageTypeOptions: Array<{ value: 'all' | 'jpg' | 'png' | 'gif'; label: string }> = [
    { value: 'all', label: '全部' },
    { value: 'gif', label: 'GIF' },
    { value: 'jpg', label: 'JPG' },
    { value: 'png', label: 'PNG' },
  ];

  // Filter tags matching current search input if search begins with #
  const matchingTags = searchQuery.startsWith('#')
    ? allTags.filter((t) => t.toLowerCase().includes(searchQuery.slice(1).toLowerCase()))
    : [];

  return (
    <header className="app-drag-region sticky top-0 z-30 bg-[#FAF8F5]/90 backdrop-blur-md border-b border-stone-200/80 px-4 py-2.5 flex items-center justify-between gap-4 select-none">
      {/* Left Zone: Window Title / macOS Window Dots */}
      <div className="flex items-center gap-3 shrink-0">
        <div className="flex items-center gap-1.5 mr-2 app-no-drag">
          <button
            type="button"
            onClick={() => window.memeAPI?.closeWindow()}
            title="关闭"
            className="w-3 h-3 rounded-full bg-rose-400/80 border border-rose-500/30 hover:bg-rose-500 transition-colors"
          />
          <button
            type="button"
            onClick={() => window.memeAPI?.toggleMaximizeWindow()}
            title="最大化 / 还原"
            className="w-3 h-3 rounded-full bg-amber-400/80 border border-amber-500/30 hover:bg-amber-500 transition-colors"
          />
          <button
            type="button"
            onClick={() => window.memeAPI?.minimizeWindow()}
            title="最小化"
            className="w-3 h-3 rounded-full bg-emerald-400/80 border border-emerald-500/30 hover:bg-emerald-500 transition-colors"
          />
        </div>
        <div className="hidden sm:flex items-center gap-2">
          <span className="font-semibold text-stone-800 tracking-tight text-sm">
            RuriRuri
          </span>
          <span className="text-xs text-stone-400">·</span>
          <span className="text-xs text-teal-800 bg-teal-50 border border-teal-200/60 px-2 py-0.5 rounded font-medium">
            桌面表情台
          </span>
        </div>
      </div>

      {/* Center Zone: Universal Search Bar & Tag Matcher */}
      <div className="flex-1 max-w-2xl flex items-center gap-2">
       <div className="relative flex-1">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-stone-400 absolute left-3.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="搜索表情名称、输入 #搜索标签 (如 #摸鱼、#猫猫)..."
            className="w-full pl-9 pr-16 py-1.5 bg-white border border-stone-200 rounded-lg text-sm text-stone-800 placeholder-stone-400 focus:outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 transition-all shadow-2xs"
          />
          {searchQuery && (
            <button
              onClick={() => onSearchChange('')}
              className="absolute right-10 p-1 text-stone-400 hover:text-stone-600 rounded"
              title="清除搜索"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="absolute right-3 hidden sm:flex items-center gap-1 pointer-events-none text-[11px] text-stone-400 bg-stone-100 px-1.5 py-0.5 rounded border border-stone-200">
            <Command className="w-3 h-3" />
            <span>K</span>
          </div>
        </div>

        {/* Tag Autocomplete Popup if typing tag */}
        {matchingTags.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-stone-200 rounded-lg shadow-lg p-2 z-50 flex flex-wrap gap-1.5">
            <div className="w-full text-[11px] text-stone-400 px-1 pb-1">点击快速过滤标签：</div>
            {matchingTags.slice(0, 8).map((tag) => (
              <button
                key={tag}
                onClick={() => {
                  onToggleTag(tag);
                  onSearchChange('');
                }}
                className="text-xs px-2 py-1 bg-teal-50 hover:bg-teal-100 text-teal-700 rounded border border-teal-200/60 font-medium transition-colors"
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
       </div>

        {/* Image type filter */}
        <div className="hidden md:flex items-center bg-stone-100/80 p-0.5 rounded-lg border border-stone-200 text-xs shrink-0">
          {imageTypeOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => onImageTypeFilterChange(option.value)}
              title={option.value === 'all' ? '显示全部图片类型' : `只看 ${option.label}`}
              className={`px-2 py-1 rounded-md font-medium transition-all ${
                imageTypeFilter === option.value
                  ? 'bg-white text-teal-700 shadow-2xs'
                  : 'text-stone-500 hover:text-stone-700'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {/* Right Zone: Controls & Primary Actions */}
      <div className="flex items-center gap-2 shrink-0">
        {/* Column layout density toggle */}
        <div className="hidden lg:flex items-center bg-stone-100/80 p-0.5 rounded-lg border border-stone-200 text-xs">
          <button
            onClick={() => onColumnCountChange(3)}
            className={`px-2 py-1 rounded-md font-medium transition-all ${
              columnCount === 3
                ? 'bg-white text-stone-800 shadow-2xs'
                : 'text-stone-500 hover:text-stone-700'
            }`}
            title="3 列视图"
          >
            3列
          </button>
          <button
            onClick={() => onColumnCountChange(4)}
            className={`px-2 py-1 rounded-md font-medium transition-all ${
              columnCount === 4
                ? 'bg-white text-stone-800 shadow-2xs'
                : 'text-stone-500 hover:text-stone-700'
            }`}
            title="4 列视图"
          >
            4列
          </button>
          <button
            onClick={() => onColumnCountChange(5)}
            className={`px-2 py-1 rounded-md font-medium transition-all ${
              columnCount === 5
                ? 'bg-white text-stone-800 shadow-2xs'
                : 'text-stone-500 hover:text-stone-700'
            }`}
            title="5 列视图"
          >
            5列
          </button>
        </div>

        {/* Batch Select Mode Toggle */}
        <button
          onClick={onToggleBatchMode}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-all ${
            isBatchMode
              ? 'bg-teal-50 border-teal-300 text-teal-800 shadow-2xs'
              : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-50 hover:text-stone-800'
          }`}
          title="批量管理表情"
        >
          {isBatchMode ? (
            <>
              <CheckSquare className="w-3.5 h-3.5 text-teal-600" />
              <span>批量管理 ({selectedCount})</span>
            </>
          ) : (
            <>
              <Square className="w-3.5 h-3.5 text-stone-400" />
              <span className="hidden sm:inline">批量管理</span>
            </>
          )}
        </button>

        <button
          onClick={onOpenSettings}
          className="p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg transition-colors"
          title="智能标签设置"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>

        {/* Shortcut Info Button */}
        <button
          onClick={onOpenShortcuts}
          className="p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-lg transition-colors"
          title="查看快捷键与帮助"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {/* Primary Action Button: Import/Create Meme */}
        <button
          onClick={onOpenImport}
          className="flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-white text-xs font-semibold rounded-lg shadow-2xs hover:shadow transition-all whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>导入表情</span>
        </button>
      </div>
    </header>
  );
};
