import React, { useState } from 'react';
import {
  CheckSquare,
  Star,
  Tag,
  Folder,
  Trash2,
  X,
  Download,
  Share2,
} from 'lucide-react';
import { CategoryItem } from '../types/meme';

interface BatchActionBarProps {
  selectedCount: number;
  categories: CategoryItem[];
  onBatchFavorite: () => void;
  onBatchDelete: () => void;
  onBatchMoveCategory: (category: string) => void;
  onBatchAddTag: (tag: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
}

export const BatchActionBar: React.FC<BatchActionBarProps> = ({
  selectedCount,
  categories,
  onBatchFavorite,
  onBatchDelete,
  onBatchMoveCategory,
  onBatchAddTag,
  onSelectAll,
  onClearSelection,
}) => {
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const [showTagPrompt, setShowTagPrompt] = useState(false);
  const [newTag, setNewTag] = useState('');

  if (selectedCount === 0) {
    return (
      <div className="fixed bottom-6 left-1/2 transform -translate-x-1/2 z-40 bg-white/95 backdrop-blur-md border border-stone-200/90 shadow-xl px-4 py-2.5 rounded-full flex items-center gap-3 text-xs text-stone-600 select-none">
        <span className="font-medium">已开启批量管理模式</span>
        <span className="text-stone-300">·</span>
        <span className="text-stone-400">点击表情卡片进行勾选</span>
        <button
          onClick={onSelectAll}
          className="text-teal-700 hover:text-teal-900 font-semibold"
        >
          全选当前列表
        </button>
        <button
          onClick={onClearSelection}
          className="p-1 text-stone-400 hover:text-stone-700 rounded-full"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-6 left-1/2 transform -translate-x-1/2 z-40 bg-stone-900/95 backdrop-blur-md text-white border border-stone-700 shadow-2xl px-5 py-2.5 rounded-2xl flex items-center gap-4 text-xs select-none animate-in fade-in slide-in-from-bottom-2 duration-150">
      {/* Selected count info */}
      <div className="flex items-center gap-2 pr-3 border-r border-stone-700">
        <span className="w-5 h-5 rounded-full bg-teal-500 text-stone-950 font-bold flex items-center justify-center text-[11px] tabular-nums">
          {selectedCount}
        </span>
        <span className="font-medium text-stone-200">项已选</span>
      </div>

      {/* Batch Operations */}
      <div className="flex items-center gap-1.5">
        {/* Batch Favorite */}
        <button
          onClick={onBatchFavorite}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-amber-300 transition-colors"
          title="加入常用收藏"
        >
          <Star className="w-3.5 h-3.5 fill-amber-300" />
          <span>设为收藏</span>
        </button>

        {/* Batch Add Tag */}
        <div className="relative">
          <button
            onClick={() => setShowTagPrompt(!showTagPrompt)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 transition-colors"
          >
            <Tag className="w-3.5 h-3.5 text-teal-400" />
            <span>批量打标签</span>
          </button>
          {showTagPrompt && (
            <div className="absolute bottom-full left-0 mb-2 p-2 bg-stone-800 border border-stone-700 rounded-xl shadow-xl w-48 space-y-1.5">
              <span className="text-[11px] text-stone-300 block">为选中的表情追加标签：</span>
              <input
                type="text"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="例如：群聊常备"
                autoFocus
                className="w-full px-2 py-1 text-xs bg-stone-900 border border-stone-700 rounded text-white focus:outline-none focus:border-teal-400"
              />
              <div className="flex justify-end gap-1">
                <button
                  onClick={() => setShowTagPrompt(false)}
                  className="px-2 py-0.5 text-[11px] text-stone-400 hover:text-white"
                >
                  取消
                </button>
                <button
                  onClick={() => {
                    if (newTag.trim()) {
                      onBatchAddTag(newTag.trim());
                      setNewTag('');
                      setShowTagPrompt(false);
                    }
                  }}
                  className="px-2.5 py-0.5 text-[11px] bg-teal-600 hover:bg-teal-500 text-white rounded font-medium"
                >
                  添加
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Batch Move Category */}
        <div className="relative">
          <button
            onClick={() => setShowCategoryMenu(!showCategoryMenu)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 transition-colors"
          >
            <Folder className="w-3.5 h-3.5 text-teal-400" />
            <span>移入分类</span>
          </button>
          {showCategoryMenu && (
            <div className="absolute bottom-full left-0 mb-2 p-1.5 bg-stone-800 border border-stone-700 rounded-xl shadow-xl w-40 space-y-0.5">
              <span className="text-[10px] text-stone-400 px-2 py-1 block">选择目标分类：</span>
              {categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    onBatchMoveCategory(c.id);
                    setShowCategoryMenu(false);
                  }}
                  className="w-full text-left px-2 py-1 rounded text-xs text-stone-200 hover:bg-stone-700 truncate"
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Batch Delete */}
        <button
          onClick={onBatchDelete}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-900/60 hover:bg-rose-900 text-rose-300 transition-colors"
          title="批量删除"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>删除</span>
        </button>
      </div>

      {/* Dismiss / Clear Selection */}
      <div className="pl-2 border-l border-stone-700">
        <button
          onClick={onClearSelection}
          className="p-1 text-stone-400 hover:text-white rounded-full hover:bg-stone-800"
          title="退出批量模式"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
