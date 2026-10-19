import React from 'react';
import { X, Command, Sparkles, HelpCircle } from 'lucide-react';

interface ShortcutsModalProps {
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ onClose }) => {
  const shortcuts = [
    { key: '⌘ K / Ctrl+K', desc: '全局快速搜索，输入 # 即时补全标签' },
    { key: '鼠标悬停 + 点击', desc: '一键将表情图片复制到剪贴板，支持直接在微信/飞书/Slack粘贴' },
    { key: '点击表情卡片', desc: '呼出全尺寸画布预览、编辑标签与金句' },
    { key: '单击标签 #tag', desc: '即时根据标签进行多重组合筛选过滤' },
    { key: '批量管理模式', desc: '多选表情后一键批量加标签、改分类或清理' },
    { key: 'Esc', desc: '关闭当前浮层或退出批量模式' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-xs select-none">
      <div
        className="relative w-full max-w-md bg-white rounded-2xl border border-stone-200 shadow-2xl p-6 animate-in fade-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 text-stone-400 hover:text-stone-700 rounded-full hover:bg-stone-100 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2.5 mb-4">
          <div className="w-8 h-8 rounded-lg bg-teal-100/80 text-teal-700 flex items-center justify-center">
            <Command className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-stone-900">桌面快捷键与使用技巧</h3>
            <p className="text-[11px] text-stone-500">RuriRuri 高效桌面工作流指南</p>
          </div>
        </div>

        <div className="space-y-2.5 my-4">
          {shortcuts.map((item, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between p-2.5 rounded-lg bg-stone-50/80 border border-stone-100 text-xs"
            >
              <span className="text-stone-600 font-medium">{item.desc}</span>
              <kbd className="px-2 py-0.5 bg-white border border-stone-200 rounded text-[11px] font-mono text-teal-800 shadow-2xs shrink-0 ml-2">
                {item.key}
              </kbd>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-stone-100 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold rounded-lg shadow-2xs transition-all"
          >
            我知道了
          </button>
        </div>
      </div>
    </div>
  );
};
