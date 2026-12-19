import React from 'react';
import { imageUrl } from '../lib/storage';

interface MemeArtProps {
  type: string;
  className?: string;
  caption?: string;
  aspectRatio?: number;
  bgTone?: string;
  isAnimated?: boolean;
  imageFile?: string;
  thumbnail?: boolean;
}

export const MemeArt: React.FC<MemeArtProps> = ({
  type,
  className = '',
  caption,
  aspectRatio = 1,
  bgTone = 'teal',
  isAnimated = false,
  imageFile,
  thumbnail = false,
}) => {
  const isRealImage = !!imageFile;
  // Background gradient classes based on modern warm/teal palette
  const getBgStyle = () => {
    switch (bgTone) {
      case 'teal':
        return 'bg-gradient-to-br from-teal-50 to-emerald-100/70 border-teal-200/50';
      case 'mint':
        return 'bg-gradient-to-br from-emerald-50 to-teal-100/60 border-emerald-200/50';
      case 'warm-amber':
        return 'bg-gradient-to-br from-amber-50 to-orange-100/60 border-amber-200/60';
      case 'peach':
        return 'bg-gradient-to-br from-rose-50 to-amber-50 border-rose-200/60';
      case 'warm-cream':
      default:
        return 'bg-gradient-to-br from-[#FAF7F2] to-[#F3EDE2] border-[#E8DFD3]';
    }
  };

  // Render distinctive character art
  const renderGraphic = () => {
    switch (type) {
      case 'cat_crying':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* White die-cut outline filter */}
            <circle cx="100" cy="100" r="70" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="4" />
            {/* Cat Ears */}
            <polygon points="50,60 30,15 80,45" fill="#F1F5F9" stroke="#0F766E" strokeWidth="3.5" strokeLinejoin="round" />
            <polygon points="55,55 40,28 75,46" fill="#FDA4AF" />
            <polygon points="150,60 170,15 120,45" fill="#F1F5F9" stroke="#0F766E" strokeWidth="3.5" strokeLinejoin="round" />
            <polygon points="145,55 160,28 125,46" fill="#FDA4AF" />
            {/* Cat Head */}
            <ellipse cx="100" cy="105" rx="60" ry="52" fill="#FFFFFF" stroke="#0F766E" strokeWidth="4" />
            {/* Crying Tears Stream */}
            <path
              d="M70,110 C60,130 55,160 62,175 C68,185 82,185 80,170 C78,150 78,125 76,110 Z"
              fill="#38BDF8"
              opacity="0.85"
              className={isAnimated ? 'animate-pulse' : ''}
            />
            <path
              d="M130,110 C140,130 145,160 138,175 C132,185 118,185 120,170 C122,150 122,125 124,110 Z"
              fill="#38BDF8"
              opacity="0.85"
              className={isAnimated ? 'animate-pulse' : ''}
            />
            {/* Eyes - Dramatic Big anime teary eyes */}
            <ellipse cx="75" cy="98" rx="14" ry="16" fill="#0F766E" />
            <circle cx="70" cy="92" r="5" fill="#FFFFFF" />
            <circle cx="80" cy="105" r="3" fill="#FFFFFF" />
            <ellipse cx="125" cy="98" rx="14" ry="16" fill="#0F766E" />
            <circle cx="120" cy="92" r="5" fill="#FFFFFF" />
            <circle cx="130" cy="105" r="3" fill="#FFFFFF" />
            {/* Sad downturned mouth */}
            <path d="M92,124 Q100,116 108,124" fill="none" stroke="#0F766E" strokeWidth="3.5" strokeLinecap="round" />
            {/* Little Tissue in Paw */}
            <ellipse cx="140" cy="140" rx="14" ry="12" fill="#FFFFFF" stroke="#0F766E" strokeWidth="3" />
            <path d="M140,140 L160,130 L165,155 Z" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="2" />
            {/* Cheek blush */}
            <ellipse cx="58" cy="112" rx="8" ry="4" fill="#F43F5E" opacity="0.4" />
            <ellipse cx="142" cy="112" rx="8" ry="4" fill="#F43F5E" opacity="0.4" />
          </svg>
        );

      case 'capybara_bath':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Wooden Onsen Tub */}
            <ellipse cx="100" cy="165" rx="75" ry="22" fill="#B45309" stroke="#78350F" strokeWidth="4" />
            <rect x="25" y="125" width="150" height="40" fill="#D97706" rx="6" stroke="#78350F" strokeWidth="3" />
            {/* Water */}
            <ellipse cx="100" cy="125" rx="72" ry="15" fill="#0D9488" opacity="0.8" />
            {/* Steam bubbles */}
            <path d="M60,95 Q65,85 60,75" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
            <path d="M140,90 Q145,80 140,70" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" opacity="0.7" />
            {/* Capybara Head */}
            <rect x="65" y="60" width="70" height="68" rx="28" fill="#A16207" stroke="#451A03" strokeWidth="4" />
            {/* Snout */}
            <ellipse cx="100" cy="100" rx="26" ry="18" fill="#78350F" />
            <circle cx="92" cy="98" r="3" fill="#1C1917" />
            <circle cx="108" cy="98" r="3" fill="#1C1917" />
            <line x1="100" y1="104" x2="100" y2="114" stroke="#451A03" strokeWidth="3" strokeLinecap="round" />
            {/* Peaceful Closed Slit Eyes */}
            <path d="M72,78 Q80,75 88,78" fill="none" stroke="#1C1917" strokeWidth="3.5" strokeLinecap="round" />
            <path d="M112,78 Q120,75 128,78" fill="none" stroke="#1C1917" strokeWidth="3.5" strokeLinecap="round" />
            {/* Small Ears */}
            <ellipse cx="62" cy="62" rx="7" ry="6" fill="#78350F" stroke="#451A03" strokeWidth="3" />
            <ellipse cx="138" cy="62" rx="7" ry="6" fill="#78350F" stroke="#451A03" strokeWidth="3" />
            {/* Yuzu / Orange on top */}
            <circle cx="100" cy="45" r="14" fill="#F59E0B" stroke="#B45309" strokeWidth="3" />
            <path d="M100,31 L103,26" stroke="#15803D" strokeWidth="3" strokeLinecap="round" />
            <ellipse cx="105" cy="27" rx="4" ry="2" fill="#22C55E" />
          </svg>
        );

      case 'shiba_shock':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Shiba ears */}
            <polygon points="50,65 30,15 80,45" fill="#EA580C" stroke="#7C2D12" strokeWidth="4" strokeLinejoin="round" />
            <polygon points="150,65 170,15 120,45" fill="#EA580C" stroke="#7C2D12" strokeWidth="4" strokeLinejoin="round" />
            {/* Head */}
            <circle cx="100" cy="105" r="62" fill="#F97316" stroke="#7C2D12" strokeWidth="4" />
            {/* White face mask */}
            <path d="M60,110 Q100,85 140,110 Q145,155 100,165 Q55,155 60,110 Z" fill="#FFFBEB" />
            {/* Eyebrows dots */}
            <circle cx="75" cy="80" r="6" fill="#FFFBEB" />
            <circle cx="125" cy="80" r="6" fill="#FFFBEB" />
            {/* Shocked Wide Eyes with tiny pupils */}
            <circle cx="78" cy="102" r="14" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="3" />
            <circle cx="78" cy="102" r="4" fill="#1C1917" />
            <circle cx="122" cy="102" r="14" fill="#FFFFFF" stroke="#7C2D12" strokeWidth="3" />
            <circle cx="122" cy="102" r="4" fill="#1C1917" />
            {/* Nose & Open O mouth */}
            <ellipse cx="100" cy="116" rx="8" ry="6" fill="#1C1917" />
            <ellipse cx="100" cy="136" rx="12" ry="16" fill="#7C2D12" stroke="#431407" strokeWidth="3" />
            <ellipse cx="100" cy="144" rx="8" ry="6" fill="#FB7185" />
            {/* Paws on Cheeks (Munch Scream style) */}
            <ellipse cx="48" cy="120" rx="16" ry="14" fill="#FFFBEB" stroke="#7C2D12" strokeWidth="3" transform="rotate(-20 48 120)" />
            <ellipse cx="152" cy="120" rx="16" ry="14" fill="#FFFBEB" stroke="#7C2D12" strokeWidth="3" transform="rotate(20 152 120)" />
          </svg>
        );

      case 'sloth_coffee':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Sloth Face */}
            <ellipse cx="100" cy="90" rx="60" ry="52" fill="#D6D3D1" stroke="#44403C" strokeWidth="4" />
            {/* Eye mask patches */}
            <path d="M52,70 Q70,80 75,105 Q60,110 50,95 Z" fill="#78716C" />
            <path d="M148,70 Q130,80 125,105 Q140,110 150,95 Z" fill="#78716C" />
            {/* Droopy tired eyes with dark circles */}
            <path d="M60,92 Q68,90 76,95" stroke="#1C1917" strokeWidth="3" fill="none" />
            <circle cx="68" cy="94" r="2.5" fill="#1C1917" />
            <path d="M140,92 Q132,90 124,95" stroke="#1C1917" strokeWidth="3" fill="none" />
            <circle cx="132" cy="94" r="2.5" fill="#1C1917" />
            {/* Snout */}
            <ellipse cx="100" cy="108" rx="14" ry="10" fill="#A8A29E" />
            <ellipse cx="100" cy="105" rx="7" ry="5" fill="#1C1917" />
            <path d="M96,114 Q100,118 104,114" stroke="#1C1917" strokeWidth="2.5" fill="none" />
            {/* Giant Coffee Mug in front */}
            <rect x="70" y="130" width="60" height="50" rx="8" fill="#0D9488" stroke="#115E59" strokeWidth="3.5" />
            {/* Mug Handle */}
            <path d="M130,140 C145,140 145,165 130,165" fill="none" stroke="#115E59" strokeWidth="4" />
            {/* Steaming vapor */}
            <path d="M85,122 Q88,112 85,104" fill="none" stroke="#0D9488" strokeWidth="2" strokeDasharray="3 2" />
            <path d="M100,120 Q103,110 100,102" fill="none" stroke="#0D9488" strokeWidth="2" strokeDasharray="3 2" />
            <path d="M115,122 Q118,112 115,104" fill="none" stroke="#0D9488" strokeWidth="2" strokeDasharray="3 2" />
            <text x="100" y="160" textAnchor="middle" fill="#CCFBF1" fontSize="11" fontWeight="bold">COFFEE</text>
          </svg>
        );

      case 'panda_bamboo':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Panda Ears */}
            <circle cx="50" cy="55" r="22" fill="#1C1917" />
            <circle cx="150" cy="55" r="22" fill="#1C1917" />
            {/* Face */}
            <circle cx="100" cy="100" r="62" fill="#FFFFFF" stroke="#1C1917" strokeWidth="4" />
            {/* Eye Patches */}
            <ellipse cx="72" cy="94" rx="18" ry="14" fill="#1C1917" transform="rotate(-15 72 94)" />
            <circle cx="75" cy="92" r="5" fill="#FFFFFF" />
            <ellipse cx="128" cy="94" rx="18" ry="14" fill="#1C1917" transform="rotate(15 128 94)" />
            <circle cx="125" cy="92" r="5" fill="#FFFFFF" />
            {/* Nose & Grin */}
            <polygon points="95,110 105,110 100,117" fill="#1C1917" />
            <path d="M92,122 Q100,132 108,122" fill="none" stroke="#1C1917" strokeWidth="3" strokeLinecap="round" />
            {/* Bamboo held with leaf */}
            <line x1="45" y1="165" x2="115" y2="125" stroke="#15803D" strokeWidth="8" strokeLinecap="round" />
            <path d="M110,122 Q125,115 130,128" fill="#22C55E" />
            <path d="M85,138 Q95,148 105,142" fill="#22C55E" />
            {/* Cheerful blush */}
            <ellipse cx="62" cy="115" rx="8" ry="4" fill="#FB7185" opacity="0.6" />
            <ellipse cx="138" cy="115" rx="8" ry="4" fill="#FB7185" opacity="0.6" />
          </svg>
        );

      case 'duck_thumbsup':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Duck Head & Body */}
            <circle cx="95" cy="90" r="50" fill="#FEF08A" stroke="#CA8A04" strokeWidth="4" />
            {/* Beak */}
            <ellipse cx="60" cy="98" rx="22" ry="13" fill="#F97316" stroke="#C2410C" strokeWidth="3" />
            {/* Smiling Eye */}
            <path d="M95,80 Q105,70 115,80" fill="none" stroke="#1C1917" strokeWidth="4" strokeLinecap="round" />
            {/* Sunglasses or cool look */}
            <ellipse cx="120" cy="95" rx="8" ry="4" fill="#F43F5E" opacity="0.4" />
            {/* Big Thumbs Up Hand/Wing */}
            <g transform="translate(130, 95)">
              <rect x="0" y="15" width="22" height="30" rx="8" fill="#FEF08A" stroke="#CA8A04" strokeWidth="3" />
              <rect x="5" y="0" width="14" height="24" rx="7" fill="#FEF08A" stroke="#CA8A04" strokeWidth="3" />
              {/* Sparkle */}
              <path d="M28,8 L36,8 M32,4 L32,12" stroke="#0D9488" strokeWidth="3" strokeLinecap="round" />
            </g>
          </svg>
        );

      case 'tea_pepe':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Frog Head */}
            <path d="M40,110 C35,60 165,60 160,110 C155,145 45,145 40,110 Z" fill="#65A30D" stroke="#365314" strokeWidth="4" />
            {/* Big round frog eyes */}
            <circle cx="70" cy="65" r="24" fill="#65A30D" stroke="#365314" strokeWidth="4" />
            <circle cx="70" cy="65" r="14" fill="#FFFFFF" />
            <circle cx="70" cy="65" r="6" fill="#1C1917" />
            <circle cx="130" cy="65" r="24" fill="#65A30D" stroke="#365314" strokeWidth="4" />
            <circle cx="130" cy="65" r="14" fill="#FFFFFF" />
            <circle cx="130" cy="65" r="6" fill="#1C1917" />
            {/* Smug / Peaceful Tea sipping mouth */}
            <path d="M60,115 Q100,128 140,115" stroke="#365314" strokeWidth="4" fill="none" strokeLinecap="round" />
            {/* Delicate Ceramic Teacup */}
            <rect x="85" y="130" width="36" height="30" rx="6" fill="#FFFFFF" stroke="#0D9488" strokeWidth="3" />
            <path d="M121,136 C130,136 130,148 121,148" fill="none" stroke="#0D9488" strokeWidth="3" />
            {/* Tea bag string */}
            <path d="M100,132 L95,145" stroke="#CA8A04" strokeWidth="2" />
            <rect x="91" y="145" width="8" height="8" rx="2" fill="#EAB308" />
          </svg>
        );

      case 'keyboard_warrior':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Fire background / Typing frenzy */}
            <circle cx="100" cy="85" r="50" fill="#FEF08A" stroke="#EAB308" strokeWidth="3" />
            {/* Angry determined brows */}
            <path d="M70,72 L88,80" stroke="#78350F" strokeWidth="4" strokeLinecap="round" />
            <path d="M130,72 L112,80" stroke="#78350F" strokeWidth="4" strokeLinecap="round" />
            <circle cx="78" cy="88" r="5" fill="#1C1917" />
            <circle cx="122" cy="88" r="5" fill="#1C1917" />
            <path d="M92,108 Q100,102 108,108" stroke="#78350F" strokeWidth="3" fill="none" />
            {/* Mechanical Keyboard with speed lines */}
            <rect x="40" y="135" width="120" height="36" rx="6" fill="#334155" stroke="#0F172A" strokeWidth="3" />
            {/* Keys with RGB teal/warm glow */}
            <rect x="48" y="141" width="14" height="10" rx="2" fill="#0D9488" />
            <rect x="66" y="141" width="14" height="10" rx="2" fill="#F97316" />
            <rect x="84" y="141" width="14" height="10" rx="2" fill="#0D9488" />
            <rect x="102" y="141" width="14" height="10" rx="2" fill="#38BDF8" />
            <rect x="120" y="141" width="14" height="10" rx="2" fill="#0D9488" />
            <rect x="138" y="141" width="14" height="10" rx="2" fill="#F43F5E" />
            {/* Flying hands speed lines */}
            <path d="M30,125 L50,135 M170,125 L150,135" stroke="#0D9488" strokeWidth="3" strokeLinecap="round" />
          </svg>
        );

      case 'hamster_confused':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Hamster Ears */}
            <circle cx="55" cy="55" r="18" fill="#FDBA74" stroke="#C2410C" strokeWidth="3" />
            <circle cx="55" cy="55" r="10" fill="#FDA4AF" />
            <circle cx="145" cy="55" r="18" fill="#FDBA74" stroke="#C2410C" strokeWidth="3" />
            <circle cx="145" cy="55" r="10" fill="#FDA4AF" />
            {/* Chubby Head */}
            <ellipse cx="100" cy="105" rx="60" ry="52" fill="#FED7AA" stroke="#C2410C" strokeWidth="3.5" />
            {/* White belly/chest */}
            <ellipse cx="100" cy="125" rx="35" ry="25" fill="#FFFBEB" />
            {/* Question mark floating */}
            <text x="145" y="45" fill="#0D9488" fontSize="32" fontWeight="bold">?</text>
            {/* Staring bead eyes */}
            <circle cx="75" cy="98" r="7" fill="#1C1917" />
            <circle cx="73" cy="96" r="2.5" fill="#FFFFFF" />
            <circle cx="125" cy="98" r="7" fill="#1C1917" />
            <circle cx="123" cy="96" r="2.5" fill="#FFFFFF" />
            {/* Tiny Pink Nose & Whiskers */}
            <polygon points="97,108 103,108 100,112" fill="#FB7185" />
            <line x1="55" y1="110" x2="40" y2="108" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
            <line x1="55" y1="115" x2="40" y2="118" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
            <line x1="145" y1="110" x2="160" y2="108" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
            <line x1="145" y1="115" x2="160" y2="118" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />
          </svg>
        );

      case 'heart_cat':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Big floating heart behind */}
            <path
              d="M100,60 C80,20 20,40 20,85 C20,130 90,170 100,180 C110,170 180,130 180,85 C180,40 120,20 100,60 Z"
              fill="#F43F5E"
              opacity="0.2"
            />
            {/* White Kitten Head */}
            <circle cx="100" cy="100" r="50" fill="#FFFFFF" stroke="#0F766E" strokeWidth="3.5" />
            {/* Kitten Ears */}
            <polygon points="65,65 50,30 85,55" fill="#FFFFFF" stroke="#0F766E" strokeWidth="3.5" strokeLinejoin="round" />
            <polygon points="135,65 150,30 115,55" fill="#FFFFFF" stroke="#0F766E" strokeWidth="3.5" strokeLinejoin="round" />
            {/* Heart Eyes */}
            <path
              d="M80,95 C75,85 65,85 65,95 C65,105 80,115 80,115 C80,115 95,105 95,95 C95,85 85,85 80,95 Z"
              fill="#F43F5E"
            />
            <path
              d="M120,95 C115,85 105,85 105,95 C105,105 120,115 120,115 C120,115 135,105 135,95 C135,85 125,85 120,95 Z"
              fill="#F43F5E"
            />
            {/* Happy mouth */}
            <path d="M94,118 Q100,124 106,118" stroke="#0F766E" strokeWidth="3" fill="none" strokeLinecap="round" />
            {/* Paw making finger heart */}
            <ellipse cx="100" cy="145" rx="14" ry="12" fill="#FFFFFF" stroke="#0F766E" strokeWidth="3" />
            <path d="M100,135 C97,130 92,130 92,135 C92,140 100,145 100,145 C100,145 108,140 108,135 C108,130 103,130 100,135 Z" fill="#F43F5E" />
          </svg>
        );

      case 'seal_nodding':
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            {/* Round Chubby Seal */}
            <ellipse cx="100" cy="110" rx="65" ry="55" fill="#E2E8F0" stroke="#334155" strokeWidth="4" />
            {/* Round Eyes looking polite */}
            <circle cx="78" cy="98" r="6" fill="#0F172A" />
            <circle cx="76" cy="96" r="2" fill="#FFFFFF" />
            <circle cx="122" cy="98" r="6" fill="#0F172A" />
            <circle cx="120" cy="96" r="2" fill="#FFFFFF" />
            {/* Seal Whiskers Dots */}
            <circle cx="92" cy="115" r="2" fill="#64748B" />
            <circle cx="88" cy="118" r="2" fill="#64748B" />
            <circle cx="108" cy="115" r="2" fill="#64748B" />
            <circle cx="112" cy="118" r="2" fill="#64748B" />
            <path d="M96,112 Q100,116 104,112" stroke="#0F172A" strokeWidth="3" fill="none" />
            {/* Flippers clapping */}
            <ellipse cx="85" cy="140" rx="12" ry="8" fill="#CBD5E1" stroke="#334155" strokeWidth="2.5" />
            <ellipse cx="115" cy="140" rx="12" ry="8" fill="#CBD5E1" stroke="#334155" strokeWidth="2.5" />
            {/* Checkmark or OK badge */}
            <circle cx="150" cy="65" r="16" fill="#10B981" />
            <path d="M143,65 L148,70 L158,58" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        );

      default:
        return (
          <svg viewBox="0 0 200 200" className="w-full h-full max-h-[160px] drop-shadow-md select-none">
            <circle cx="100" cy="100" r="60" fill="#CCFBF1" stroke="#0D9488" strokeWidth="4" />
            <ellipse cx="78" cy="92" rx="6" ry="9" fill="#0F766E" />
            <ellipse cx="122" cy="92" rx="6" ry="9" fill="#0F766E" />
            <path d="M78,125 Q100,145 122,125" fill="none" stroke="#0F766E" strokeWidth="4" strokeLinecap="round" />
          </svg>
        );
    }
  };

  return (
    <div
      className={`meme-art relative w-full flex flex-col items-center justify-center p-3 rounded-xl border transition-all duration-200 overflow-hidden ${
        isRealImage ? 'bg-white border-stone-200' : getBgStyle()
      } ${className}`}
      style={{
        aspectRatio: `${aspectRatio}`,
        minHeight: `${Math.round(150 * aspectRatio)}px`,
      }}
    >
      {/* Background ambient pattern */}
      {!isRealImage && (
        <div className="absolute inset-0 opacity-15 pointer-events-none bg-[radial-gradient(#0D9488_1px,transparent_1px)] [background-size:16px_16px]" />
      )}

      {/* Main Artwork: real imported image or generated SVG character */}
      <div className="relative z-10 w-full flex-1 flex items-center justify-center min-h-0">
        {isRealImage ? (
          <img
            src={imageUrl(imageFile!) + (thumbnail ? '?thumbnail' : '')}
            alt={caption || type}
            draggable={false}
            loading="lazy"
            decoding="async"
            className="max-w-full max-h-full w-auto h-auto object-contain rounded-md select-none"
          />
        ) : (
          renderGraphic()
        )}
      </div>

      {/* Caption punchline if present */}
      {caption && (
        <div className="relative z-10 mt-1.5 px-2 py-0.5 max-w-full text-center">
          <span className="text-[13px] font-bold tracking-tight text-stone-900 bg-white/90 backdrop-blur-xs px-2.5 py-0.5 rounded-md border border-stone-200/80 shadow-2xs whitespace-nowrap overflow-hidden text-ellipsis block">
            {caption}
          </span>
        </div>
      )}
    </div>
  );
};
