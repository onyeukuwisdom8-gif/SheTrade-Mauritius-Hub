interface Props {
  className?: string;
  height?: number;
  /** 'full' = icon + SheTrade wordmark + PREMIUM HUB; 'icon' = emblem only */
  variant?: 'full' | 'icon';
}

export default function SheTradeLogoSVG({ className = '', height = 56, variant = 'full' }: Props) {
  if (variant === 'icon') {
    // Emblem only — the circular woman+barchart mark
    return (
      <svg
        viewBox="0 0 120 120"
        height={height}
        width={height}
        className={className}
        aria-label="SheTrade Premium Hub"
      >
        <defs>
          <radialGradient id="emblemGlow" cx="50%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#F0C040" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#8B5E1A" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="goldBar" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F5C842" />
            <stop offset="50%" stopColor="#D4870A" />
            <stop offset="100%" stopColor="#A85D00" />
          </linearGradient>
          <linearGradient id="goldArc" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F5D060" />
            <stop offset="100%" stopColor="#A86010" />
          </linearGradient>
        </defs>

        {/* Outer glow */}
        <ellipse cx="60" cy="58" rx="52" ry="50" fill="url(#emblemGlow)" />

        {/* Arc wings */}
        <path d="M 18 72 Q 10 40 40 20" stroke="url(#goldArc)" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M 102 72 Q 110 40 80 20" stroke="url(#goldArc)" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M 58 95 Q 20 90 18 72" stroke="url(#goldArc)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        <path d="M 62 95 Q 100 90 102 72" stroke="url(#goldArc)" strokeWidth="2.5" fill="none" strokeLinecap="round" />

        {/* Flowing hair strands sweeping right */}
        <path d="M 44 28 Q 55 22 68 26 Q 82 30 90 50 Q 95 62 88 78" stroke="url(#goldArc)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        <path d="M 46 32 Q 58 26 72 32 Q 86 40 90 58 Q 93 70 86 84" stroke="url(#goldArc)" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M 48 38 Q 62 32 76 40 Q 88 50 88 68" stroke="url(#goldArc)" strokeWidth="1.4" fill="none" strokeLinecap="round" />

        {/* Woman silhouette — head circle */}
        <circle cx="52" cy="40" r="14" fill="none" stroke="url(#goldArc)" strokeWidth="2.2" />

        {/* Face profile suggestion */}
        <path d="M 58 34 Q 62 38 60 44 Q 58 48 56 50" stroke="url(#goldArc)" strokeWidth="1.8" fill="none" strokeLinecap="round" />

        {/* Shoulder/body line */}
        <path d="M 38 54 Q 44 60 52 62 Q 58 64 62 70" stroke="url(#goldArc)" strokeWidth="2" fill="none" strokeLinecap="round" />

        {/* Rising bar chart — behind head */}
        <rect x="62" y="52" width="7" height="22" rx="1.5" fill="url(#goldBar)" opacity="0.9" />
        <rect x="72" y="42" width="7" height="32" rx="1.5" fill="url(#goldBar)" opacity="0.9" />
        <rect x="82" y="34" width="7" height="40" rx="1.5" fill="url(#goldBar)" />

        {/* 4-point star */}
        <g transform="translate(90,28)">
          <path d="M0,-7 L1.5,-1.5 L7,0 L1.5,1.5 L0,7 L-1.5,1.5 L-7,0 L-1.5,-1.5 Z" fill="#F5D060" />
          <circle cx="0" cy="0" r="1.5" fill="#fff" opacity="0.8" />
        </g>
      </svg>
    );
  }

  // Full variant — emblem + wordmark
  return (
    <svg
      viewBox="0 0 340 130"
      height={height}
      width={(340 / 130) * height}
      className={className}
      aria-label="SheTrade Premium Hub"
    >
      <defs>
        <radialGradient id="fEmblemGlow" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#F0C040" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#8B5E1A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="fGoldBar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5C842" />
          <stop offset="50%" stopColor="#D4870A" />
          <stop offset="100%" stopColor="#A85D00" />
        </linearGradient>
        <linearGradient id="fGoldArc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F5D060" />
          <stop offset="100%" stopColor="#A86010" />
        </linearGradient>
        <linearGradient id="fTextGold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F5D878" />
          <stop offset="40%" stopColor="#E8A020" />
          <stop offset="100%" stopColor="#A85C00" />
        </linearGradient>
      </defs>

      {/* ── Emblem (scaled copy of icon variant, centered at ~60,60) ── */}
      <g transform="translate(0,0) scale(1)">
        <ellipse cx="60" cy="58" rx="52" ry="50" fill="url(#fEmblemGlow)" />

        {/* Arc wings */}
        <path d="M 18 72 Q 10 40 40 20" stroke="url(#fGoldArc)" strokeWidth="2.8" fill="none" strokeLinecap="round" />
        <path d="M 102 72 Q 110 40 80 20" stroke="url(#fGoldArc)" strokeWidth="2.8" fill="none" strokeLinecap="round" />
        <path d="M 58 95 Q 20 90 18 72" stroke="url(#fGoldArc)" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <path d="M 62 95 Q 100 90 102 72" stroke="url(#fGoldArc)" strokeWidth="2.2" fill="none" strokeLinecap="round" />

        {/* Hair strands */}
        <path d="M 44 28 Q 55 22 68 26 Q 82 30 90 50 Q 95 62 88 78" stroke="url(#fGoldArc)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
        <path d="M 46 32 Q 58 26 72 32 Q 86 40 90 58 Q 93 70 86 84" stroke="url(#fGoldArc)" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M 48 38 Q 62 32 76 40 Q 88 50 88 68" stroke="url(#fGoldArc)" strokeWidth="1.4" fill="none" strokeLinecap="round" />

        {/* Head */}
        <circle cx="52" cy="40" r="14" fill="none" stroke="url(#fGoldArc)" strokeWidth="2.2" />
        <path d="M 58 34 Q 62 38 60 44 Q 58 48 56 50" stroke="url(#fGoldArc)" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M 38 54 Q 44 60 52 62 Q 58 64 62 70" stroke="url(#fGoldArc)" strokeWidth="2" fill="none" strokeLinecap="round" />

        {/* Bars */}
        <rect x="62" y="52" width="7" height="22" rx="1.5" fill="url(#fGoldBar)" opacity="0.9" />
        <rect x="72" y="42" width="7" height="32" rx="1.5" fill="url(#fGoldBar)" opacity="0.9" />
        <rect x="82" y="34" width="7" height="40" rx="1.5" fill="url(#fGoldBar)" />

        {/* Star */}
        <g transform="translate(90,28)">
          <path d="M0,-7 L1.5,-1.5 L7,0 L1.5,1.5 L0,7 L-1.5,1.5 L-7,0 L-1.5,-1.5 Z" fill="#F5D060" />
          <circle cx="0" cy="0" r="1.5" fill="#fff" opacity="0.8" />
        </g>
      </g>

      {/* ── Wordmark ── */}
      {/* "SheTrade" — large serif-style */}
      <text
        x="120"
        y="72"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="48"
        fontWeight="700"
        fill="url(#fTextGold)"
        letterSpacing="-0.5"
      >
        SheTrade
      </text>

      {/* "— PREMIUM HUB —" */}
      <line x1="122" y1="88" x2="140" y2="88" stroke="#D4870A" strokeWidth="1.5" strokeLinecap="round" />
      <text
        x="144"
        y="92"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontSize="13"
        fontWeight="400"
        fill="#D4870A"
        letterSpacing="3"
      >
        PREMIUM HUB
      </text>
      <line x1="278" y1="88" x2="296" y2="88" stroke="#D4870A" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
