import React, { useState } from 'react';
import {
  Smile,
  Star,
  Film,
  Briefcase,
  Cat,
  Laugh,
  MessageCircleHeart,
  Sparkles,
  Plus,
  Tag,
  Hash,
  X,
  History,
  Pencil,
  Trash2,
  Check,
} from 'lucide-react';
import { CategoryItem, isSystemCategory } from '../types/meme';

interface SidebarProps {
  categories: CategoryItem[];
  activeCategory: string;
  onSelectCategory: (id: string) => void;
  onAddCategory: (name: string, icon: string) => void;
  onRenameCategory: (id: string, name: string) => void;
  onDeleteCategory: (id: string) => void;
  allTags: { tag: string; count: number }[];
  selectedTags: string[];
  onToggleTag: (tag: string) => void;
  onClearTags: () => void;
  totalMemesCount: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  categories,
  activeCategory,
  onSelectCategory,
  onAddCategory,
  onRenameCategory,
  onDeleteCategory,
  allTags,
  selectedTags,
  onToggleTag,
  onClearTags,
  totalMemesCount,
}) => {
  const [tagSearch, setTagSearch] = useState('');
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  // Icon mapping
  const getIcon = (iconName: string) => {
    switch (iconName) {
      case 'Star':
        return <Star className="w-4 h-4 text-amber-500 fill-amber-500" />;
      case 'Briefcase':
        return <Briefcase className="w-4 h-4 text-teal-700" />;
      case 'Cat':
        return <Cat className="w-4 h-4 text-teal-600" />;
      case 'Laugh':
        return <Laugh className="w-4 h-4 text-amber-600" />;
      case 'MessageCircleHeart':
        return <MessageCircleHeart className="w-4 h-4 text-rose-500" />;
      case 'Film':
        return <Film className="w-4 h-4 text-emerald-600" />;
      case 'History':
        return <History className="w-4 h-4 text-violet-600" />;
      case 'Sparkles':
        return <Sparkles className="w-4 h-4 text-sky-500" />;
      case 'Smile':
      default:
        return <Smile className="w-4 h-4 text-teal-600" />;
    }
  };

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    onAddCategory(newCatName.trim(), 'Smile');
    setNewCatName('');
    setIsAddingCategory(false);
  };

  const startEditing = (cat: CategoryItem) => {
    setEditingId(cat.id);
    setEditName(cat.name);
  };

  const commitEditing = () => {
    if (editingId && editName.trim()) {
      onRenameCategory(editingId, editName);
    }
    setEditingId(null);
    setEditName('');
  };

  // Filter tags by inner search input
  const filteredTags = allTags.filter((t) =>
    t.tag.toLowerCase().includes(tagSearch.trim().toLowerCase())
  );

  return (
    <aside className="w-64 shrink-0 h-[calc(100vh-49px)] bg-[#FAF7F2] border-r border-stone-200/80 flex flex-col overflow-hidden select-none p-3.5">
      <div className="flex-1 min-h-0 flex flex-col gap-5 overflow-y-auto">
        {/* Main Category Navigation */}
        <div className="shrink-0">
          <div className="flex items-center justify-between px-2 mb-1.5">
            <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
              表情库与分类
            </span>
            <button
              onClick={() => setIsAddingCategory(true)}
              className="p-1 text-stone-400 hover:text-teal-700 hover:bg-stone-200/50 rounded transition-colors"
              title="新建分类"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <nav className="space-y-0.5">
            {categories.map((cat) => {
              const isActive = activeCategory === cat.id;
              const isEditing = editingId === cat.id;
              const isProtected = isSystemCategory(cat.id);
              return (
                <div
                  key={cat.id}
                  onClick={() => {
                    if (!isEditing) onSelectCategory(cat.id);
                  }}
                  className={`group w-full flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    isActive
                      ? 'bg-teal-700 text-white shadow-2xs'
                      : 'text-stone-700 hover:bg-stone-200/60'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate min-w-0">
                    <span className={isActive ? 'text-white shrink-0' : 'shrink-0'}>
                      {getIcon(cat.icon)}
                    </span>
                    {isEditing ? (
                      <input
                        type="text"
                        value={editName}
                        autoFocus
                        onChange={(e) => setEditName(e.target.value)}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => {
                          e.stopPropagation();
                          if (e.key === 'Enter') commitEditing();
                          if (e.key === 'Escape') {
                            setEditingId(null);
                            setEditName('');
                          }
                        }}
                        onBlur={commitEditing}
                        className="w-full min-w-0 px-1 py-0 text-xs text-stone-900 border border-teal-400 rounded focus:outline-none"
                      />
                    ) : (
                      <span className="truncate">{cat.name}</span>
                    )}
                  </div>

                  {isEditing ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        commitEditing();
                      }}
                      className="p-0.5 text-teal-700 hover:bg-teal-100 rounded shrink-0"
                      title="确认重命名"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-0.5 shrink-0">
                      {!isProtected && (
                        <div
                          className={`hidden group-hover:flex items-center gap-0.5 ${
                            isActive ? 'text-teal-100' : 'text-stone-400'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startEditing(cat);
                            }}
                            className={`p-0.5 rounded hover:bg-stone-300/50 ${
                              isActive ? 'hover:bg-teal-800' : 'hover:text-teal-700'
                            }`}
                            title="重命名分类"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteCategory(cat.id);
                            }}
                            className={`p-0.5 rounded hover:bg-stone-300/50 ${
                              isActive ? 'hover:bg-teal-800' : 'hover:text-rose-600'
                            }`}
                            title={cat.count > 0 ? '分类非空，无法删除' : '删除空分类'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      <span
                        className={`text-[11px] px-1.5 py-0.2 rounded-full tabular-nums font-mono group-hover:hidden ${
                          isActive
                            ? 'bg-teal-800 text-teal-100'
                            : 'bg-stone-200/70 text-stone-500'
                        }`}
                      >
                        {cat.count}
                      </span>
                      <span
                        className={`hidden group-hover:inline text-[11px] px-1.5 py-0.2 rounded-full tabular-nums font-mono ${
                          isActive
                            ? 'bg-teal-800 text-teal-100'
                            : 'bg-stone-200/70 text-stone-500'
                        } ${!isProtected ? 'w-[46px]' : ''} text-center`}
                      >
                        {cat.count}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Quick inline new category modal / form */}
          {isAddingCategory && (
            <form
              onSubmit={handleCreateCategory}
              className="mt-2 p-2 bg-white rounded-lg border border-teal-200/80 shadow-xs space-y-2 animate-in fade-in duration-150"
            >
              <div className="text-[11px] font-semibold text-stone-700">添加自定义分类</div>
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="分类名称 (如：节日祝福)"
                autoFocus
                className="w-full px-2 py-1 text-xs border border-stone-200 rounded focus:outline-none focus:border-teal-500"
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsAddingCategory(false)}
                  className="px-2 py-0.5 text-[11px] text-stone-500 hover:bg-stone-100 rounded"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-2.5 py-0.5 text-[11px] font-medium bg-teal-600 hover:bg-teal-700 text-white rounded shadow-2xs"
                >
                  确认添加
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Tag Navigator Section */}
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="flex items-center justify-between px-2 mb-2">
            <div className="flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-teal-600" />
              <span className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                标签导航
              </span>
            </div>
            {selectedTags.length > 0 && (
              <button
                onClick={onClearTags}
                className="text-[11px] text-rose-500 hover:text-rose-600 font-medium"
              >
                清空 ({selectedTags.length})
              </button>
            )}
          </div>

          {/* Tag search input inside sidebar */}
          <div className="px-1 mb-2">
            <input
              type="text"
              value={tagSearch}
              onChange={(e) => setTagSearch(e.target.value)}
              placeholder="搜索标签..."
              className="w-full px-2 py-1 text-xs bg-white border border-stone-200 rounded-md focus:outline-none focus:border-teal-500 text-stone-700 placeholder-stone-400"
            />
          </div>

          {/* Active selected tags */}
          {selectedTags.length > 0 && (
            <div className="p-2 mb-2 bg-teal-50/70 border border-teal-200/60 rounded-lg">
              <div className="text-[10px] text-teal-800 font-medium mb-1">当前筛选中：</div>
              <div className="flex flex-wrap gap-1">
                {selectedTags.map((tag) => (
                  <button
                    key={tag}
                    onClick={() => onToggleTag(tag)}
                    className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 bg-teal-600 text-white rounded-md font-medium hover:bg-teal-700 transition-colors"
                  >
                    <span>#{tag}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Popular / Filtered Tags List */}
          <div className="flex-1 min-h-0 overflow-y-auto space-y-0.5 px-1 pr-0.5">
            {filteredTags.length === 0 ? (
              <div className="text-[11px] text-stone-400 py-3 text-center">无匹配标签</div>
            ) : (
              filteredTags.map(({ tag, count }) => {
                const isSelected = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => onToggleTag(tag)}
                    className={`w-full flex items-center justify-between px-2 py-1 rounded text-xs transition-colors ${
                      isSelected
                        ? 'bg-teal-100/80 text-teal-800 font-semibold'
                        : 'text-stone-600 hover:bg-stone-200/50 hover:text-stone-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <Hash className={`w-3 h-3 ${isSelected ? 'text-teal-600' : 'text-stone-400'}`} />
                      <span className="truncate">{tag}</span>
                    </div>
                    <span className="text-[10px] text-stone-400 tabular-nums font-mono">
                      {count}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Sidebar Footer: App status & fast info */}
      <div className="pt-3 border-t border-stone-200/80 text-[11px] text-stone-400 flex items-center justify-between px-2">
        <div className="flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
          <span className="text-stone-600 font-medium">表情库已就绪</span>
        </div>
        <span className="font-mono tabular-nums">{totalMemesCount} 个表情</span>
      </div>
    </aside>
  );
};
