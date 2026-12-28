import { StickerType, TextAnimation, TransitionType } from '../types/editor';

/**
 * Live animated visual thumbnail showing the user's RED FOX logo performing each of the 22 transitions
 */
export function TransitionPreviewThumb({
  type,
  active,
}: {
  type: TransitionType;
  active?: boolean;
}) {
  const animClass = `tr-prev-${type}`;

  return (
    <div
      className={`relative w-full h-12 rounded-lg overflow-hidden border ${
        active ? 'border-[#f24957] shadow-[0_0_12px_rgba(242,73,87,0.35)]' : 'border-white/10'
      } bg-[#09080c] select-none`}
      dir="ltr"
    >
      {/* Scene A (subtle dark backdrop with faint ghost logo) */}
      <div
        className="absolute inset-0 flex items-center justify-center"
        style={{
          background: 'radial-gradient(circle at 50% 50%, #1c1219 0%, #0b0a0f 100%)',
        }}
      >
        <img
          src="/foxcut-logo.png"
          alt=""
          draggable={false}
          className="w-8 h-8 object-contain scale-125 opacity-20 grayscale pointer-events-none"
        />
      </div>

      {/* Scene B (RED FOX Logo performing the exact transition animation) */}
      {type !== 'none' && type !== 'blinds' && (
        <div
          className={`absolute inset-0 flex items-center justify-center ${animClass}`}
          style={{
            background: 'radial-gradient(circle at 50% 50%, rgba(217,43,58,0.35) 0%, #130b10 72%, #09080c 100%)',
          }}
        >
          <img
            src="/foxcut-logo.png"
            alt="RED FOX"
            draggable={false}
            className="w-9 h-9 object-contain scale-125 drop-shadow-[0_2px_10px_rgba(242,73,87,0.65)] pointer-events-none"
          />
        </div>
      )}

      {/* Blinds transition revealing the RED FOX logo across animated strips */}
      {type === 'blinds' && (
        <div className="pointer-events-none absolute inset-0">
          <div
            className="absolute inset-0 flex items-center justify-center"
            style={{
              background: 'radial-gradient(circle at 50% 50%, rgba(217,43,58,0.35) 0%, #130b10 72%, #09080c 100%)',
            }}
          >
            <img
              src="/foxcut-logo.png"
              alt="RED FOX"
              draggable={false}
              className="w-9 h-9 object-contain scale-125 drop-shadow-[0_2px_10px_rgba(242,73,87,0.65)] pointer-events-none"
            />
          </div>
          <div className="absolute inset-0 grid grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="overflow-hidden h-full">
                <div className="h-full w-full bg-[#09080c] tr-prev-blinds-strip" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Special flash overlay for fade-black / fade-white / flash / flash-red */}
      {(type === 'fade-black' || type === 'fade-white' || type === 'flash' || type === 'flash-red') && (
        <div
          className={`pointer-events-none absolute inset-0 tr-flash-${type}`}
          style={{
            backgroundColor:
              type === 'fade-black'
                ? '#000000'
                : type === 'fade-white' || type === 'flash'
                ? '#ffffff'
                : '#e63946',
          }}
        />
      )}

      {/* None cut indicator with static RED FOX logo */}
      {type === 'none' && (
        <div className="absolute inset-0 flex items-center justify-center">
          <img
            src="/foxcut-logo.png"
            alt="RED FOX"
            draggable={false}
            className="w-8 h-8 object-contain scale-125 opacity-80 pointer-events-none"
          />
          <div className="absolute inset-y-0 left-1/2 w-[1.5px] bg-white/30" />
        </div>
      )}
    </div>
  );
}

/**
 * Crisp custom vector SVG icon for all 54 global montage stickers
 */
export function StickerIcon({
  type,
  color,
  className = 'w-5 h-5',
}: {
  type: StickerType;
  color: string;
  className?: string;
}) {
  switch (type) {
    case 'yt-subscribe':
      return (
        <svg viewBox="0 0 36 20" className="w-8 h-5">
          <rect x="1" y="2" width="34" height="16" rx="8" fill="#ef4444" stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
          <circle cx="9.5" cy="10" r="4.5" fill="#ffffff" />
          <path d="M8.4 7.8l3.5 2.2-3.5 2.2V7.8z" fill="#ef4444" />
          <text x="23" y="12.2" textAnchor="middle" fill="#ffffff" fontSize="5.4" fontWeight="900" fontFamily="sans-serif">SUB</text>
        </svg>
      );
    case 'tiktok-follow':
      return (
        <svg viewBox="0 0 36 20" className="w-8 h-5">
          <rect x="1.5" y="2" width="32" height="15" rx="7.5" fill="#22d3ee" />
          <rect x="3" y="3" width="32" height="15" rx="7.5" fill="#f43f5e" />
          <rect x="2.2" y="2.5" width="32" height="15" rx="7.5" fill="#0d0e12" />
          <text x="18.2" y="12.2" textAnchor="middle" fill="#ffffff" fontSize="5.4" fontWeight="900" fontFamily="sans-serif">FOLLOW+</text>
        </svg>
      );
    case 'badge-new':
      return (
        <svg viewBox="0 0 36 20" className="w-8 h-5">
          <g transform="rotate(-6 18 10)">
            <rect x="3" y="3" width="30" height="14" rx="4" fill="#f43f5e" stroke="#ffffff" strokeWidth="1.2" />
            <text x="18" y="12.4" textAnchor="middle" fill="#ffffff" fontSize="6.5" fontWeight="900" fontFamily="sans-serif">NEW</text>
          </g>
        </svg>
      );
    case 'badge-trending':
      return (
        <svg viewBox="0 0 36 20" className="w-8 h-5">
          <g transform="rotate(-5 18 10)">
            <rect x="3" y="3" width="30" height="14" rx="4" fill="#f97316" stroke="#ffffff" strokeWidth="1.2" />
            <text x="18" y="12.4" textAnchor="middle" fill="#ffffff" fontSize="6" fontWeight="900" fontFamily="sans-serif">HOT #1</text>
          </g>
        </svg>
      );
    case 'badge-wait':
      return (
        <svg viewBox="0 0 38 20" className="w-8 h-5">
          <rect x="2" y="3" width="34" height="14" rx="3.5" fill="#facc15" stroke="#09090b" strokeWidth="1.3" />
          <text x="19" y="12.2" textAnchor="middle" fill="#09090b" fontSize="5.2" fontWeight="900" fontFamily="sans-serif">WAIT...</text>
        </svg>
      );
    case 'glow-arrow':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className}>
          <path d="M3 17c3-7 8-10 17-7" stroke={color} strokeWidth="3.2" strokeLinecap="round" opacity="0.55" />
          <path d="M3 17c3-7 8-10 17-7M15 6l5 4-4.5 4.5" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'speech-bubble':
      return (
        <svg viewBox="0 0 24 24" className={className}>
          <path d="M4 5h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 3.5V17H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" fill="#ffffff" stroke="#18181b" strokeWidth="1.3" />
          <circle cx="8.5" cy="11" r="1.2" fill="#f24957" />
          <circle cx="12" cy="11" r="1.2" fill="#f24957" />
          <circle cx="15.5" cy="11" r="1.2" fill="#f24957" />
        </svg>
      );
    case 'neon-frame':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className}>
          <rect x="2.5" y="3.5" width="19" height="17" rx="3" stroke="#22d3ee" strokeWidth="2" />
          <rect x="4.5" y="5.5" width="15" height="13" rx="2" stroke="#f43f5e" strokeWidth="1.2" />
        </svg>
      );
    case 'cinema-frame':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className}>
          <path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" />
          <circle cx="7.5" cy="7.5" r="1.8" fill="#ef4444" />
        </svg>
      );
    case 'polaroid-frame':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={className}>
          <rect x="3" y="2.5" width="18" height="19" rx="1.5" fill="#f8fafc" />
          <rect x="5" y="4.5" width="14" height="12" rx="0.8" fill="#18181b" />
        </svg>
      );
    case 'emoji-fire':
      return <span className="text-xl leading-none select-none">🔥</span>;
    case 'emoji-love':
      return <span className="text-xl leading-none select-none">😍</span>;
    case 'emoji-laugh':
      return <span className="text-xl leading-none select-none">😂</span>;
    case 'emoji-100':
      return <span className="text-xl leading-none select-none">💯</span>;
    case 'emoji-clap':
      return <span className="text-xl leading-none select-none">👏</span>;
    case 'emoji-wow':
      return <span className="text-xl leading-none select-none">🤯</span>;
    case 'emoji-crown':
      return <span className="text-xl leading-none select-none">👑</span>;
    case 'emoji-sparkles':
      return <span className="text-xl leading-none select-none">✨</span>;
    case 'custom-png':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" className={className}>
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <circle cx="9" cy="10" r="1.8" fill={color} />
          <path d="M5 17l4.5-4.5 3.5 3.5 2.5-2.5L19 17" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'redfox':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M3 4l6 4.5h6L21 4l-1.5 9.5L12 21 4.5 13.5 3 4z" />
        </svg>
      );
    case 'live':
    case 'rec':
      return (
        <svg viewBox="0 0 24 24" className={className}>
          <circle cx="12" cy="12" r="9" fill="none" stroke={color} strokeWidth="2" opacity="0.45" />
          <circle cx="12" cy="12" r="5" fill={color} className="animate-pulse" />
        </svg>
      );
    case 'subscribe':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <rect x="2" y="5" width="20" height="14" rx="4" fillOpacity="0.22" stroke={color} strokeWidth="1.8" />
          <path d="M10 9l6 3-6 3V9z" />
        </svg>
      );
    case 'like':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M7 10v10H4a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3zm2 10V10l4-6.5A1.5 1.5 0 0 1 15.5 5v4h4.2a2 2 0 0 1 1.95 2.45l-1.35 6A2 2 0 0 1 18.35 19H9z" />
        </svg>
      );
    case 'dislike':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M17 14V4h3a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-3zm-2-10v10l-4 6.5A1.5 1.5 0 0 1 8.5 19v-4H4.3a2 2 0 0 1-1.95-2.45l1.35-6A2 2 0 0 1 5.65 5H15z" />
        </svg>
      );
    case 'bell':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 2a6 6 0 0 0-6 6v4.5L4 15v1h16v-1l-2-2.5V8a6 6 0 0 0-6-6zm0 20a2.5 2.5 0 0 0 2.45-2h-4.9A2.5 2.5 0 0 0 12 22z" />
        </svg>
      );
    case 'verified':
      return (
        <svg viewBox="0 0 24 24" className={className}>
          <circle cx="12" cy="12" r="9.5" fill={color} />
          <path d="M8 12.2l2.6 2.6 5.4-5.6" fill="none" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'comment':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M21 11.5a8.38 8.38 0 0 1-8.5 8.5 8.5 8.5 0 0 1-3.8-.9L3 21l1.9-5.7A8.38 8.38 0 0 1 4 11.5 8.5 8.5 0 0 1 12.5 3 8.5 8.5 0 0 1 21 11.5z" />
        </svg>
      );
    case 'share':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M14 5l7 7-7 7v-4.5C8 14.5 5 17 3 20c1-6 4.5-10 11-10.5V5z" fill={color} fillOpacity="0.22" />
        </svg>
      );
    case 'bookmark':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.5L5 21V4a1 1 0 0 1 1-1z" />
        </svg>
      );
    case 'eye-views':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" className={className}>
          <path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7-10-7-10-7z" />
          <circle cx="12" cy="12" r="3" fill={color} />
        </svg>
      );
    case 'play-btn':
      return (
        <svg viewBox="0 0 24 24" className={className}>
          <circle cx="12" cy="12" r="9.5" fill={color} />
          <path d="M10 8l6.5 4-6.5 4V8z" fill="#ffffff" />
        </svg>
      );
    case 'pause-btn':
      return (
        <svg viewBox="0 0 24 24" className={className}>
          <circle cx="12" cy="12" r="9.5" fill="none" stroke={color} strokeWidth="2" />
          <rect x="8.5" y="7.5" width="2.6" height="9" rx="1" fill={color} />
          <rect x="12.9" y="7.5" width="2.6" height="9" rx="1" fill={color} />
        </svg>
      );
    case 'clapper':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <rect x="3" y="10" width="18" height="10" rx="2" fill={color} fillOpacity="0.18" />
          <path d="M3 10l17-4-1-3-17 4 1 3z" fill={color} />
          <path d="M8 10l2 3M14 10l2 3" />
        </svg>
      );
    case 'camera':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M4 7h3l2-2h6l2 2h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" />
          <circle cx="12" cy="13.5" r="3.4" fill="#0d0e11" />
        </svg>
      );
    case 'mic':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" className={className}>
          <rect x="9" y="2.5" width="6" height="11" rx="3" fill={color} />
          <path d="M5 10.5a7 7 0 0 0 14 0M12 17.5v4M8.5 21.5h7" />
        </svg>
      );
    case 'headphones':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" className={className}>
          <path d="M3 14v-2a9 9 0 0 1 18 0v2" />
          <rect x="3" y="13" width="4" height="7" rx="2" fill={color} />
          <rect x="17" y="13" width="4" height="7" rx="2" fill={color} />
        </svg>
      );
    case 'volume-mute':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" className={className}>
          <path d="M4 9h4l5-4v14l-5-4H4V9z" fill={color} />
          <path d="M16 9l5 6M21 9l-5 6" />
        </svg>
      );
    case 'timer':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" className={className}>
          <circle cx="12" cy="13.5" r="7.5" />
          <path d="M12 13.5V9.5M9.5 3h5M12 3v3" />
        </svg>
      );
    case 'battery-low':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" className={className}>
          <rect x="2.5" y="7" width="17" height="10" rx="2" />
          <path d="M21.5 10v4" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="5" y="9.5" width="3.5" height="5" rx="0.6" fill={color} stroke="none" />
        </svg>
      );
    case 'wifi':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" className={className}>
          <path d="M2.5 8.5a14.5 14.5 0 0 1 19 0M6 12.5a9.5 9.5 0 0 1 12 0M9.5 16.5a4.5 4.5 0 0 1 5 0" />
          <circle cx="12" cy="19.5" r="1.4" fill={color} stroke="none" />
        </svg>
      );
    case 'check-green':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M4 12.5l5.5 5.5L20 6.5" />
        </svg>
      );
    case 'red-x':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" className={className}>
          <path d="M5 5l14 14M19 5L5 19" />
        </svg>
      );
    case 'warning':
      return (
        <svg viewBox="0 0 24 24" className={className}>
          <path d="M12 3L2 20h20L12 3z" fill={color} />
          <path d="M12 9v5" stroke="#0d0e11" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="17" r="1.3" fill="#0d0e11" />
        </svg>
      );
    case 'stop-sign':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" className={className}>
          <circle cx="12" cy="12" r="9" />
          <path d="M5.6 5.6l12.8 12.8" />
        </svg>
      );
    case 'location':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z" />
        </svg>
      );
    case 'hot':
    case 'fire':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12.5 2C12.5 2 18 6.8 18 12.6A6 6 0 0 1 6 12.6c0-2.6 1.5-5 3.1-6.5 0 2 1.2 3.1 2.2 3.1.8 0 1.2-.8 1.2-7.2z" />
        </svg>
      );
    case 'skull':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 3a8 8 0 0 0-8 8c0 3 1.6 5.5 4 6.8V20a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.2c2.4-1.3 4-3.8 4-6.8a8 8 0 0 0-8-8z" />
          <circle cx="9" cy="11.5" r="2" fill="#0d0e11" />
          <circle cx="15" cy="11.5" r="2" fill="#0d0e11" />
          <path d="M10.5 18v3M13.5 18v3" stroke="#0d0e11" strokeWidth="1.5" />
        </svg>
      );
    case 'cool-shades':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M2 9h20v2h-1.5v3a3 3 0 0 1-3 3h-2.5a3 3 0 0 1-3-3v-1.5h-1V14a3 3 0 0 1-3 3H5.5a3 3 0 0 1-3-3v-3H2V9z" />
        </svg>
      );
    case 'exclamation':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <rect x="10" y="3" width="4" height="12" rx="2" />
          <circle cx="12" cy="19.5" r="2.2" />
        </svg>
      );
    case 'question':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.8" strokeLinecap="round" className={className}>
          <path d="M8.5 8.5a3.5 3.5 0 1 1 5.2 3c-1.2.7-1.7 1.3-1.7 2.8" />
          <circle cx="12" cy="19" r="1.5" fill={color} stroke="none" />
        </svg>
      );
    case 'hundred':
      return (
        <svg viewBox="0 0 24 24" className={className}>
          <text x="12" y="15" textAnchor="middle" fill={color} fontSize="12" fontWeight="900" fontFamily="sans-serif">100</text>
          <path d="M4 18.5h16M5.5 21h13" stroke={color} strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'new-tag':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 2l2.4 3.2 3.9-.6.5 3.9 3.2 2.4-2 3.4 2 3.4-3.2 2.4-.5 3.9-3.9-.6L12 22l-2.4-3.2-3.9.6-.5-3.9L2 13.1l2-3.4-2-3.4 3.2-2.4.5-3.9 3.9.6L12 2z" fillOpacity="0.25" stroke={color} strokeWidth="1.6" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
    case 'crown':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M3 18h18v-2H3v2zm0-4l1.5-8 5 4.5L12 4l2.5 6.5 5-4.5L21 14H3z" />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M6 4h12l4 5-10 12L2 9l4-5z" />
        </svg>
      );
    case 'lightning':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      );
    case 'sparkle':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z" />
        </svg>
      );
    case 'trophy':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M6 4h12v4a6 6 0 0 1-5 5.9V17h3v2H8v-2h3v-3.1A6 6 0 0 1 6 8V4z" />
        </svg>
      );
    case 'music':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M9 17.5a2.5 2.5 0 1 1-2-2.45V6l12-2v9.5a2.5 2.5 0 1 1-2-2.45V6.7l-8 1.3v9.5z" />
        </svg>
      );
    case 'rocket':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M14 4c3 0 6 0 6 0s0 3 0 6c-1.5 3-5 6-8 7l-5-5c1-3 4-6.5 7-8zM7 15l-3 5 5-3" />
        </svg>
      );
    case 'boom':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 1.5l2.5 5.2 5.7-1.6-2 5.4 4.8 3.2-5.4 2.1.8 5.7-5-3-4.8 3.5.5-5.8-5.3-2 4.6-3.4-2.2-5.3 5.7 1.4L12 1.5z" />
        </svg>
      );
    case 'dollar':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" className={className}>
          <path d="M12 2v20M16.5 7a4 4 0 0 0-4-2.5c-2.5 0-4 1.3-4 3.2 0 4.5 8.5 2.8 8.5 7.5 0 2.1-1.7 3.8-4.5 3.8a4.5 4.5 0 0 1-4.5-2.8" />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 20.5s-7.5-4.8-9.2-9.2C1.6 8.2 3.8 5 7.2 5c2 0 3.7 1.1 4.8 2.7C13.1 6.1 14.8 5 16.8 5c3.4 0 5.6 3.2 4.4 6.3-1.7 4.4-9.2 9.2-9.2 9.2z" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9L12 2.5z" />
        </svg>
      );
    case 'arrow':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M4 12h16M13 5l7 7-7 7" />
        </svg>
      );
    case 'arrow-up':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M12 20V4M5 11l7-7 7 7" />
        </svg>
      );
    case 'arrow-down':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M12 4v16M5 13l7 7 7-7" />
        </svg>
      );
    case 'arrow-curved':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M5 18c1-8 6-11 14-11M14 3l5 4-5 4" />
        </svg>
      );
    case 'target':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.1" className={className}>
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
        </svg>
      );
    case 'circle-mark':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" className={className}>
          <ellipse cx="12" cy="12" rx="9" ry="7.5" transform="rotate(-8 12 12)" />
        </svg>
      );
    case 'pointer-hand':
      return (
        <svg viewBox="0 0 24 24" fill={color} className={className}>
          <path d="M5 3l14 8.5-6.2 1.8L10 20 5 3z" />
        </svg>
      );
    case 'frame':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" className={className}>
          <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
        </svg>
      );
  }
}

/**
 * Mini live animated badge showing "RED FOX" performing each TextAnimation before applying
 */
export function TextAnimPreviewBadge({ anim }: { anim: TextAnimation }) {
  return (
    <span
      className="inline-flex items-center justify-center px-2 h-6 rounded-md bg-white/[0.06] border border-white/[0.08] overflow-hidden shrink-0"
      dir="ltr"
    >
      <span className={`text-[9px] font-display font-extrabold tracking-wider text-[#f24957] whitespace-nowrap txt-anim-${anim}`}>
        RED FOX
      </span>
    </span>
  );
}
