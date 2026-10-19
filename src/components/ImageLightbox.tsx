import React, { useEffect } from 'react';
import { X, Copy, Check } from 'lucide-react';
import { MemeItem } from '../types/meme';
import { MemeArt } from './MemeArt';
import { imageUrl } from '../lib/storage';

interface ImageLightboxProps {
  meme: MemeItem;
  isCopied: boolean;
  onClose: () => void;
  onCopy: (meme: MemeItem, sourceEl?: HTMLElement | null) => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  meme,
  isCopied,
  onClose,
  onCopy,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] bg-stone-950/85 backdrop-blur-sm flex items-center justify-center p-6 select-none"
      onClick={onClose}
    >
      {/* Top bar */}
      <div
        className="absolute top-0 inset-x-0 flex items-center justify-between px-5 py-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-sm font-semibold truncate">{meme.title}</span>
          <span className="text-[10px] font-mono uppercase font-bold px-1.5 py-0.5 rounded bg-white/15 shrink-0">
            {meme.type}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => onCopy(meme, e.currentTarget)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 hover:bg-teal-500 text-white transition-colors"
            title="复制图片"
          >
            {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {isCopied ? '已复制' : '复制'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
            title="关闭 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Maximized image */}
      <div
        className="max-w-full max-h-full flex items-center justify-center"
        onClick={(e) => e.stopPropagation()}
      >
        {meme.imageFile ? (
          <img
            src={imageUrl(meme.imageFile)}
            alt={meme.title}
            className="max-w-[92vw] max-h-[88vh] w-auto h-auto object-contain rounded-lg shadow-2xl"
            draggable={false}
          />
        ) : (
          <div className="w-[min(92vw,720px)] max-h-[88vh] rounded-lg overflow-hidden shadow-2xl bg-white">
            <MemeArt
              type={meme.svgType || 'default'}
              caption={meme.caption}
              aspectRatio={meme.aspectRatio}
              bgTone={meme.bgTone}
              isAnimated={meme.type === 'gif'}
            />
          </div>
        )}
      </div>
    </div>
  );
};
