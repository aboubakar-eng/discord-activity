interface LightningStrikeOverlayProps {
  direction: 'next' | 'prev';
}

export function LightningStrikeOverlay({ direction }: LightningStrikeOverlayProps) {
  const isNext = direction === 'next';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute -inset-2 z-20 overflow-hidden rounded-[22px]"
    >
      {/* Electric Pink & Violet Outer Frame Surge */}
      <div
        className="absolute inset-1.5 rounded-2xl border-2 border-[#EC4899]/80 animate-electric-border"
        style={{
          boxShadow:
            '0 0 28px rgba(236, 72, 153, 0.55), 0 0 46px rgba(168, 85, 247, 0.45), inset 0 0 26px rgba(236, 72, 153, 0.35)',
        }}
      />

      {/* Sweeping Plasma Reverse-Dissolve Seam */}
      <div
        className={`absolute inset-y-0 w-28 ${isNext ? 'animate-seam-next' : 'animate-seam-prev'}`}
        style={{
          background:
            'linear-gradient(90deg, transparent 0%, rgba(168, 85, 247, 0.35) 35%, rgba(236, 72, 153, 0.85) 50%, rgba(253, 242, 248, 0.95) 54%, rgba(88, 101, 242, 0.38) 70%, transparent 100%)',
          filter: 'blur(3px)',
        }}
      />

      {/* Jagged Multi-Branch Pink & Violet SVG Lightning Bolts */}
      <svg
        viewBox="0 0 460 520"
        preserveAspectRatio="none"
        className={`absolute inset-0 w-full h-full animate-bolt-flash ${
          isNext ? '' : '-scale-x-100'
        }`}
      >
        <defs>
          <linearGradient id="boltPinkViolet" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#EC4899" />
            <stop offset="50%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#5865F2" />
          </linearGradient>
          <filter id="boltGlow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="5.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Primary Diagonal Lightning Strike (Outer Neon Glow) */}
        <path
          d="M 18 52 L 96 112 L 74 148 L 192 224 L 164 264 L 298 338 L 274 378 L 436 472"
          fill="none"
          stroke="url(#boltPinkViolet)"
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#boltGlow)"
          className="animate-bolt-shoot"
        />
        {/* Primary Lightning White-Pink Core */}
        <path
          d="M 18 52 L 96 112 L 74 148 L 192 224 L 164 264 L 298 338 L 274 378 L 436 472"
          fill="none"
          stroke="#FFF1F8"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="animate-bolt-shoot"
        />

        {/* Upper Branch Fork (Hot Pink) */}
        <path
          d="M 192 224 L 266 172 L 252 142 L 352 88 L 424 44"
          fill="none"
          stroke="#EC4899"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#boltGlow)"
          className="animate-bolt-shoot"
        />
        <path
          d="M 192 224 L 266 172 L 252 142 L 352 88 L 424 44"
          fill="none"
          stroke="#FCE7F3"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="animate-bolt-shoot"
        />

        {/* Lower Branch Fork (Electric Violet) */}
        <path
          d="M 164 264 L 106 334 L 132 362 L 62 456"
          fill="none"
          stroke="#A855F7"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#boltGlow)"
          className="animate-bolt-shoot"
        />
        <path
          d="M 164 264 L 106 334 L 132 362 L 62 456"
          fill="none"
          stroke="#F3E8FF"
          strokeWidth="1"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="animate-bolt-shoot"
        />

        {/* Secondary Horizontal Crack Arc Across Card Top */}
        <path
          d="M 38 18 L 146 34 L 188 16 L 284 42 L 382 22"
          fill="none"
          stroke="#F472B6"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          filter="url(#boltGlow)"
          className="animate-bolt-shoot"
        />
      </svg>
    </div>
  );
}
