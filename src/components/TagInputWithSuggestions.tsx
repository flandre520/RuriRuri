import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';

interface TagInputWithSuggestionsProps {
  value: string;
  onValueChange: (v: string) => void;
  onAdd: (tag: string) => void;
  selectedTags: string[];
  candidates: string[];
  placeholder: string;
  plusButton?: boolean;
}

export const TagInputWithSuggestions: React.FC<TagInputWithSuggestionsProps> = ({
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
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onAdd(value);
          }
        }}
        aria-label="搜索或添加标签"
        placeholder={placeholder}
        className="min-w-0 flex-1 px-2.5 py-1 text-xs bg-stone-50 border border-stone-200 rounded-md focus:outline-none focus:bg-white focus:border-teal-500"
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
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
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
        aria-label="添加标签"
        className="px-2 py-1 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-md"
      >
        {plusButton ? <Plus className="w-3.5 h-3.5" /> : '添加'}
      </button>
    </div>
  );
};
