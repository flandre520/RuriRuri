import React, { useMemo, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Star,
  Download,
  Trash2,
  Tag,
  Folder,
  Calendar,
  Flame,
  FileText,
  Plus,
  Share2,
} from 'lucide-react';
import { MemeItem, CategoryItem } from '../types/meme';
import { MemeArt } from './MemeArt';

interface MemeDetailModalProps {
  meme: MemeItem;
  categories: CategoryItem[];
  allTags: string[];
  tagFrequency: Map<string, number>;
  tagCooccurrence: Map<string, Map<string, number>>;
  onClose: () => void;
  onUpdateMeme: (updated: MemeItem) => void;
  onDeleteMeme: (id: string) => void;
  onCopyMeme: (meme: MemeItem, sourceEl?: HTMLElement | null) => void;
  isCopied: boolean;
}

export const MemeDetailModal: React.FC<MemeDetailModalProps> = ({
  meme,
  categories,
  allTags,
  tagFrequency,
  tagCooccurrence,
  onClose,
  onUpdateMeme,
  onDeleteMeme,
  onCopyMeme,
  isCopied,
}) => {
  const [title, setTitle] = useState(meme.title);
  const [category, setCategory] = useState(meme.category);
  const [tags, setTags] = useState<string[]>(meme.tags);
  const [newTagInput, setNewTagInput] = useState('');
  const [caption, setCaption] = useState(meme.caption || '');
  const [bgMode, setBgMode] = useState<'transparent' | 'warm' | 'teal'>('warm');
  const [markdownCopied, setMarkdownCopied] = useState(false);

  // Similarity-based tag recommendations:
  // co-occurrence with the meme's current tags + title substring hit,
  // with overall popularity as a gentle tiebreaker / cold-start fallback.
  const suggestedTags = useMemo(() => {
    return allTags
      .filter((t) => !tags.includes(t))
      .map((t) => {
        let score = 0;
        tags.forEach((s) => {
          score += tagCooccurrence.get(s)?.get(t) ?? 0;
        });
        if (title.trim() && title.includes(t)) score += 50;
        score += Math.log1p(tagFrequency.get(t) ?? 0);
        return { tag: t, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.tag);
  }, [allTags, tags, title, tagCooccurrence, tagFrequency]);

  const handleAddTag = (tagToAdd: string) => {
    const clean = tagToAdd.trim().replace(/^#/, '');
    if (clean && !tags.includes(clean)) {
      const nextTags = [...tags, clean];
      setTags(nextTags);
      onUpdateMeme({ ...meme, tags: nextTags });
      setNewTagInput('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const nextTags = tags.filter((t) => t !== tagToRemove);
    setTags(nextTags);
    onUpdateMeme({ ...meme, tags: nextTags });
  };

  const handleTitleBlur = () => {
    if (title.trim() && title !== meme.title) {
      onUpdateMeme({ ...meme, title: title.trim() });
    }
  };

  const handleCaptionBlur = () => {
    if (caption !== meme.caption) {
      onUpdateMeme({ ...meme, caption: caption.trim() });
    }
  };

  const handleCategoryChange = (newCat: string) => {
    setCategory(newCat);
    onUpdateMeme({ ...meme, category: newCat });
  };

  const handleCopyMarkdown = () => {
    const md = `![${meme.title}](meme://${meme.id})`;
    navigator.clipboard.writeText(md);
    setMarkdownCopied(true);
    setTimeout(() => setMarkdownCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs select-none">
      <div
        className="relative w-full max-w-3xl bg-white rounded-2xl border border-stone-200 shadow-2xl overflow-hidden flex flex-col md:flex-row max-h-[90vh] animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-20 p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-100 rounded-full transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Left Side: Large Preview Area */}
        <div className="meme-copy-scope w-full md:w-1/2 p-6 flex flex-col items-center justify-between border-b md:border-b-0 md:border-r border-stone-100 bg-[#FAF8F5]/60">
          {/* Background Mode Switcher */}
          <div className="w-full flex items-center justify-between mb-3 text-xs text-stone-500">
            <span className="font-medium">预览画布</span>
            <div className="flex items-center gap-1 bg-stone-200/60 p-0.5 rounded-md">
              <button
                onClick={() => setBgMode('warm')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  bgMode === 'warm' ? 'bg-white text-stone-800 shadow-2xs' : 'text-stone-600'
                }`}
              >
                暖色
              </button>
              <button
                onClick={() => setBgMode('teal')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  bgMode === 'teal' ? 'bg-white text-stone-800 shadow-2xs' : 'text-stone-600'
                }`}
              >
                青绿
              </button>
              <button
                onClick={() => setBgMode('transparent')}
                className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  bgMode === 'transparent' ? 'bg-white text-stone-800 shadow-2xs' : 'text-stone-600'
                }`}
              >
                棋盘格
              </button>
            </div>
          </div>

          {/* Interactive Artwork Display */}
          <div
            className={`w-full flex-1 min-h-[260px] flex items-center justify-center p-4 rounded-xl border border-stone-200/80 transition-colors ${
              bgMode === 'transparent'
                ? 'bg-[linear-gradient(45deg,#eee_25%,transparent_25%),linear-gradient(-45deg,#eee_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#eee_75%),linear-gradient(-45deg,transparent_75%,#eee_75%)] bg-[size:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0]'
                : bgMode === 'teal'
                ? 'bg-gradient-to-br from-teal-50 to-emerald-100/50'
                : 'bg-gradient-to-br from-[#FAF7F2] to-[#F2ECE1]'
            }`}
          >
            <div className="w-full max-w-[280px]">
              <MemeArt
                type={meme.svgType || 'default'}
                caption={caption || meme.caption}
                aspectRatio={meme.aspectRatio}
                bgTone={meme.bgTone}
                isAnimated={meme.type === 'gif'}
                imageFile={meme.imageFile}
              />
            </div>
          </div>

          {/* Primary Quick Copy Bar */}
          <div className="w-full mt-4 flex gap-2">
            <button
              onClick={(e) => onCopyMeme(meme, e.currentTarget)}
              className={`flex-1 py-2 px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 shadow-2xs transition-all ${
                isCopied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-teal-600 hover:bg-teal-700 text-white active:scale-[0.98]'
              }`}
            >
              {isCopied ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>已复制到剪贴板！</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>复制表情图片 (Ctrl+C)</span>
                </>
              )}
            </button>
            <button
              onClick={handleCopyMarkdown}
              className="p-2 text-stone-600 hover:text-stone-900 bg-white border border-stone-200 rounded-lg hover:bg-stone-50 transition-colors"
              title="复制 Markdown 引用代码"
            >
              {markdownCopied ? <Check className="w-4 h-4 text-emerald-600" /> : <Share2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Right Side: Metadata, Categorization & Tag Editor */}
        <div className="w-full md:w-1/2 p-6 flex flex-col justify-between overflow-y-auto space-y-4">
          <div className="space-y-4">
            {/* Title & Caption */}
            <div>
              <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                表情名称
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={handleTitleBlur}
                className="w-full px-2.5 py-1.5 text-sm font-semibold text-stone-800 bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                底部金句 / 梗词
              </label>
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                onBlur={handleCaptionBlur}
                placeholder="添加配文 (如：心平气和)..."
                className="w-full px-2.5 py-1.5 text-xs text-stone-700 bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500"
              />
            </div>

            {/* Category Selector */}
            <div>
              <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider block mb-1">
                所属分类
              </label>
              <select
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-stone-50 border border-stone-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-500 cursor-pointer"
              >
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Interactive Tag Management */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider">
                  关联标签 ({tags.length})
                </label>
              </div>

              {/* Tag Badges list */}
              <div className="flex flex-wrap gap-1.5 mb-2">
                {tags.map((tag) => (
                  <span
                    key={tag}
                    className="inline-flex items-center gap-1 px-2 py-0.5 bg-teal-50 text-teal-800 border border-teal-200/80 rounded-md text-xs font-medium"
                  >
                    <span>#{tag}</span>
                    <button
                      onClick={() => handleRemoveTag(tag)}
                      className="p-0.5 text-teal-600 hover:text-teal-900 rounded-full"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              {/* Add Tag Input */}
              <div className="flex gap-1.5 mb-2">
                <input
                  type="text"
                  value={newTagInput}
                  onChange={(e) => setNewTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTag(newTagInput);
                    }
                  }}
                  placeholder="输入新标签后回车..."
                  className="flex-1 px-2.5 py-1 text-xs bg-stone-50 border border-stone-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-500 text-stone-700"
                />
                <button
                  type="button"
                  onClick={() => handleAddTag(newTagInput)}
                  className="px-2.5 py-1 bg-stone-100 hover:bg-teal-50 text-stone-700 hover:text-teal-700 text-xs font-medium rounded-md border border-stone-200"
                >
                  添加
                </button>
              </div>

              {/* Tag suggestions */}
              {suggestedTags.length > 0 && (
                <div className="flex items-center gap-1 flex-wrap text-[11px] text-stone-400">
                  <span>推荐标签：</span>
                  {suggestedTags.map((t) => (
                    <button
                      key={t}
                      onClick={() => handleAddTag(t)}
                      className="px-1.5 py-0.5 bg-stone-100 hover:bg-stone-200 text-stone-600 rounded transition-colors"
                    >
                      +{t}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Technical Specifications Sheet */}
            <div className="pt-2 border-t border-stone-100">
              <div className="text-[11px] font-semibold text-stone-500 uppercase tracking-wider mb-2">
                文件信息
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs text-stone-600 bg-stone-50/70 p-2.5 rounded-lg border border-stone-100">
                <div>
                  <span className="text-stone-400">格式：</span>
                  <span className="font-mono font-medium ml-1 uppercase">{meme.type}</span>
                </div>
                <div>
                  <span className="text-stone-400">尺寸：</span>
                  <span className="font-mono font-medium ml-1">
                    {meme.width} × {meme.height}
                  </span>
                </div>
                <div>
                  <span className="text-stone-400">体积：</span>
                  <span className="font-mono font-medium ml-1">{meme.fileSize}</span>
                </div>
                <div>
                  <span className="text-stone-400">使用频次：</span>
                  <span className="font-mono font-medium ml-1 text-teal-700">
                    {meme.usageCount} 次
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Danger / Action Bar */}
          <div className="pt-3 border-t border-stone-100 flex items-center justify-between">
            <button
              onClick={() => {
                if (confirm(`确定要从表情库中删除 "${meme.title}" 吗？`)) {
                  onDeleteMeme(meme.id);
                  onClose();
                }
              }}
              className="flex items-center gap-1.5 text-xs text-rose-500 hover:text-rose-700 hover:bg-rose-50 px-2 py-1.5 rounded transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>删除表情</span>
            </button>
            <button
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-100 rounded-lg transition-colors"
            >
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
