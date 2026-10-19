import React from 'react';
import { Check, Copy } from 'lucide-react';

interface ToastProps {
  message: string;
  isVisible: boolean;
}

export const Toast: React.FC<ToastProps> = ({ message, isVisible }) => {
  if (!isVisible) return null;

  return (
    <div className="fixed top-14 left-1/2 transform -translate-x-1/2 z-50 pointer-events-none select-none">
      <div className="bg-stone-900/95 backdrop-blur-md text-white px-4 py-2 rounded-xl border border-stone-700/80 shadow-2xl flex items-center gap-2.5 text-xs font-medium animate-in fade-in slide-in-from-top-2 duration-150">
        <div className="w-4 h-4 rounded-full bg-emerald-500 text-stone-950 flex items-center justify-center shrink-0">
          <Check className="w-2.5 h-2.5 stroke-[3]" />
        </div>
        <span>{message}</span>
      </div>
    </div>
  );
};
