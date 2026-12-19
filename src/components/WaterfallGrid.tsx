import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Star,
  Maximize2,
  Tag,
  CheckSquare,
  Square,
  Flame,
  Loader2,
} from 'lucide-react';
import { MemeItem } from '../types/meme';
import { MemeArt } from './MemeArt';

const PAGE_SIZE = 20;

function getScrollParent(el: HTMLElement): HTMLElement | null {
  let node: HTMLElement | null = el.parentElement;
  while (node) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(node).overflowY)) return node;
    node = node.parentElement;
  }
  return null;
}

interface WaterfallGridProps {
  memes: MemeItem[];
  columnCount: number;
  onCopyMeme: (meme: MemeItem, sourceEl?: HTMLElement | null) => void;
  copiedId: string | null;
  onToggleFavorite: (id: string, e: React.MouseEvent) => void;
  onSelectMeme: (meme: MemeItem) => void;
  onPreviewMeme: (meme: MemeItem) => void;
  isBatchMode: boolean;
  selectedIds: string[];
  onToggleSelectMeme: (id: string) => void;
  onTagClick: (tag: string) => void;
  onResetFilters: () => void;
}

export const WaterfallGrid: React.FC<WaterfallGridProps> = (props) => {
  const { memes, onResetFilters } = props;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Reset to first page only when the filtered result set actually changes
  const listSignature = `${memes.length}:${memes[0]?.id ?? ''}:${memes[memes.length - 1]?.id ?? ''}`;
  const signatureRef = useRef(listSignature);
  useLayoutEffect(() => {
    if (signatureRef.current !== listSignature) {
      signatureRef.current = listSignature;
      setVisibleCount(PAGE_SIZE);
      const root = sentinelRef.current && getScrollParent(sentinelRef.current);
      if (root) root.scrollTop = 0;
    }
  }, [listSignature]);

  const hasMore = visibleCount < memes.length;
  const pageCount = Math.ceil(Math.min(visibleCount, memes.length) / PAGE_SIZE);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const root = getScrollParent(sentinel);
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((count) => Math.min(count + PAGE_SIZE, memes.length));
        }
      },
      { root, rootMargin: '800px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, memes.length, visibleCount]);

  if (memes.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-12 text-center select-none">
        <div className="w-16 h-16 rounded-2xl bg-teal-50 border border-teal-200/80 flex items-center justify-center text-teal-600 mb-4 shadow-xs">
          <Tag className="w-8 h-8" />
        </div>
        <h3 className="text-base font-semibold text-stone-800 mb-1">
          没有找到匹配的表情
        </h3>
        <p className="text-xs text-stone-500 max-w-sm mb-4">
          尝试清空当前搜索关键词、调整分类或重置标签筛选条件
        </p>
        <button
          onClick={onResetFilters}
          className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-2xs transition-all"
        >
          重置全部筛选条件
        </button>
      </div>
    );
  }

  return (
    <>
      {Array.from({ length: pageCount }, (_, page) => (
        <WaterfallPage
          key={page}
          {...props}
          memes={memes.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)}
        />
      ))}
      <div ref={sentinelRef} className="py-6 flex flex-col items-center gap-2 text-xs text-stone-400">
        {hasMore ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-teal-500" />
            <span>
              已加载 {visibleCount} / {memes.length} 张，滚动自动加载更多…
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((count) => Math.min(count + PAGE_SIZE, memes.length))}
              className="mt-1 px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100"
            >
              加载下一批（{Math.min(PAGE_SIZE, memes.length - visibleCount)} 张）
            </button>
          </>
        ) : (
          memes.length > PAGE_SIZE && <span>已全部加载（共 {memes.length} 张）</span>
        )}
      </div>
    </>
  );
};

const WaterfallPage: React.FC<WaterfallGridProps> = ({
  memes,
  columnCount,
  onCopyMeme,
  copiedId,
  onToggleFavorite,
  onSelectMeme,
  onPreviewMeme,
  isBatchMode,
  selectedIds,
  onToggleSelectMeme,
  onTagClick,
}) => {
  // Preserve scroll geometry while releasing offscreen images and card elements.
  const pageRef = useRef<HTMLDivElement>(null);
  const [spacerHeight, setSpacerHeight] = useState<number | null>(null);

  useEffect(() => {
    const page = pageRef.current;
    if (!page) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSpacerHeight(null);
        } else if (entry.boundingClientRect.height > 0) {
          setSpacerHeight(entry.boundingClientRect.height);
        }
      },
      { root: getScrollParent(page), rootMargin: '400px 0px' },
    );
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  if (spacerHeight !== null) {
    return <div ref={pageRef} style={{ height: spacerHeight }} />;
  }

  return (
    <div ref={pageRef} className={`px-4 pt-4 masonry-col-${columnCount} space-y-4`}>
      {memes.map((meme) => {
        const isCopied = copiedId === meme.id;
        const isSelected = selectedIds.includes(meme.id);

        return (
          <div
            key={meme.id}
            onClick={() => {
              if (isBatchMode) {
                onToggleSelectMeme(meme.id);
              } else {
                onSelectMeme(meme);
              }
            }}
            className={`meme-copy-scope group break-inside-avoid relative bg-white rounded-xl border transition-all duration-200 overflow-hidden cursor-pointer shadow-2xs hover:shadow-md ${
              isSelected
                ? 'border-teal-500 ring-2 ring-teal-500/30'
                : 'border-stone-200/90 hover:border-teal-300'
            }`}
          >
            {/* Top Quick Actions Bar (Visible on Hover / In Batch Mode) */}
            <div className="absolute top-2.5 left-2.5 right-2.5 z-20 flex items-center justify-between pointer-events-none">
              {/* Batch Select Checkbox */}
              {isBatchMode ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSelectMeme(meme.id);
                  }}
                  className="pointer-events-auto p-1 rounded-md bg-white/90 backdrop-blur-xs border border-stone-200 shadow-2xs hover:bg-white text-teal-600 transition-colors"
                >
                  {isSelected ? (
                    <CheckSquare className="w-4 h-4 fill-teal-600 text-white" />
                  ) : (
                    <Square className="w-4 h-4 text-stone-400" />
                  )}
                </button>
              ) : (
                /* GIF or Type indicator */
                <span className="text-[10px] font-mono uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-stone-900/60 backdrop-blur-xs text-white">
                  {meme.type}
                </span>
              )}

              {/* Favorite & Zoom Buttons */}
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-auto">
                <button
                  type="button"
                  onClick={(e) => onToggleFavorite(meme.id, e)}
                  className={`p-1.5 rounded-lg backdrop-blur-xs transition-colors border shadow-2xs ${
                    meme.isFavorite
                      ? 'bg-amber-50/90 border-amber-300 text-amber-500'
                      : 'bg-white/90 border-stone-200/80 text-stone-500 hover:text-amber-500 hover:bg-white'
                  }`}
                  title={meme.isFavorite ? '取消收藏' : '加入收藏'}
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      meme.isFavorite ? 'fill-amber-400 text-amber-500' : ''
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreviewMeme(meme);
                  }}
                  className="p-1.5 rounded-lg bg-white/90 backdrop-blur-xs border border-stone-200/80 text-stone-600 hover:text-stone-900 hover:bg-white transition-colors shadow-2xs"
                  title="全屏预览"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Visual Artwork Box with Dynamic Waterfall Height */}
            <div className="relative overflow-hidden p-2">
              <MemeArt
                type={meme.svgType || 'default'}
                caption={meme.caption}
                aspectRatio={meme.aspectRatio}
                bgTone={meme.bgTone}
                isAnimated={meme.type === 'gif'}
                imageFile={meme.imageFile}
                thumbnail={meme.width > 384 && (meme.type === 'jpg' || meme.type === 'png')}
              />

              {/* Hover Overlay "Fast Copy" Button */}
              {!isBatchMode && (
                <div className="absolute inset-x-4 bottom-4 z-20 flex justify-center opacity-0 group-hover:opacity-100 transition-all duration-150 transform translate-y-1 group-hover:translate-y-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCopyMeme(meme, e.currentTarget);
                    }}
                    className={`w-full py-2 px-3 text-xs font-semibold rounded-lg shadow-sm flex items-center justify-center gap-1.5 transition-all ${
                      isCopied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-teal-600 hover:bg-teal-700 text-white active:scale-[0.98]'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="w-4 h-4 text-white" />
                        <span>已复制图片！直接 Ctrl+V</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>一键快捷复制</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Bottom Metadata Area */}
            <div className="p-3 pt-1 border-t border-stone-100 bg-stone-50/40">
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <h4 className="text-xs font-semibold text-stone-800 truncate" title={meme.title}>
                  {meme.title}
                </h4>
                {/* Usage Count */}
                <div className="flex items-center gap-0.5 text-[10px] text-stone-400 tabular-nums font-mono shrink-0">
                  <Flame className="w-3 h-3 text-amber-500/80" />
                  <span>{meme.usageCount}</span>
                </div>
              </div>

              {/* Interactive Tags (Clickable to Filter) */}
              <div className="flex flex-wrap gap-1 items-center">
                {meme.tags.slice(0, 3).map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTagClick(tag);
                    }}
                    className="text-[10px] px-1.5 py-0.5 bg-stone-100/90 hover:bg-teal-50 hover:text-teal-700 text-stone-600 rounded transition-colors"
                  >
                    #{tag}
                  </button>
                ))}
                {meme.tags.length > 3 && (
                  <span className="text-[10px] text-stone-400">
                    +{meme.tags.length - 3}
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
