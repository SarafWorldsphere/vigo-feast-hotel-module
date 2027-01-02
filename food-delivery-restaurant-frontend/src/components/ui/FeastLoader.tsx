'use client';

interface FeastLoaderProps {
  message?: string;
  submessage?: string;
  fullScreen?: boolean;
  transparent?: boolean;
}

export function FeastLoader({
  message = 'Checking partner session...',
  submessage = 'Warming up your VIGO Feast kitchen',
  fullScreen = true,
  transparent = false,
}: FeastLoaderProps) {
  return (
    <div
      className={`${
        fullScreen ? 'min-h-screen' : 'min-h-[60vh]'
      } w-full ${
        transparent ? 'bg-transparent' : 'bg-white dark:bg-gray-950'
      } flex flex-col items-center justify-center px-4 py-8 select-none animate-fade-in`}
      role="status"
      aria-live="polite"
      aria-label={message}
    >
      <div className="relative w-52 h-52 sm:w-60 sm:h-60 flex items-center justify-center">
        <svg
          viewBox="0 0 260 250"
          className="w-full h-full overflow-visible"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient id="bananaLeafBody" x1="15%" y1="10%" x2="85%" y2="95%">
              <stop offset="0%" stopColor="#4ade80" />
              <stop offset="50%" stopColor="#22c55e" />
              <stop offset="100%" stopColor="#15803d" />
            </linearGradient>
            <linearGradient id="bananaLeafHighlight" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#bbf7d0" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#22c55e" stopOpacity="0" />
            </linearGradient>
          </defs>

          {/* Soft green/orange shadow under feet synced with jump */}
          <ellipse cx="132" cy="222" rx="44" ry="8" fill="#16a34a" className="vigo-shadow-pulse" />

          {/* Dancing Banana Leaf Character */}
          <g className="vigo-leaf-dance">
            {/* Left Sneaker & Striped Sock */}
            <g className="vigo-leg-left">
              <path d="M114 176 L109 201" stroke="#166534" strokeWidth="7" strokeLinecap="round" />
              <rect x="103" y="195" width="12" height="14" rx="4" fill="#ffffff" stroke="#e5e7eb" strokeWidth="1" />
              <line x1="104" y1="199" x2="114" y2="199" stroke="#f97316" strokeWidth="2.2" />
              <line x1="104" y1="203" x2="114" y2="203" stroke="#f97316" strokeWidth="2.2" />
              <ellipse cx="103" cy="212" rx="13" ry="6.5" fill="#ffffff" stroke="#d1d5db" strokeWidth="1.5" />
              <path d="M92 214 Q103 217 115 214" stroke="#f97316" strokeWidth="2.2" fill="none" />
            </g>

            {/* Right Sneaker & Striped Sock */}
            <g className="vigo-leg-right">
              <path d="M150 176 L155 201" stroke="#166534" strokeWidth="7" strokeLinecap="round" />
              <rect x="149" y="195" width="12" height="14" rx="4" fill="#ffffff" stroke="#e5e7eb" strokeWidth="1" />
              <line x1="150" y1="199" x2="160" y2="199" stroke="#f97316" strokeWidth="2.2" />
              <line x1="150" y1="203" x2="160" y2="203" stroke="#f97316" strokeWidth="2.2" />
              <ellipse cx="161" cy="212" rx="13" ry="6.5" fill="#ffffff" stroke="#d1d5db" strokeWidth="1.5" />
              <path d="M149 214 Q161 217 172 214" stroke="#f97316" strokeWidth="2.2" fill="none" />
            </g>

            {/* Left Grooving Arm */}
            <g className="vigo-arm-left">
              <path
                d="M90 132 Q70 144 63 160"
                stroke="#166534"
                strokeWidth="7"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="62" cy="162" r="6" fill="#166534" />
            </g>

            {/* Right Celebratory Arm holding a tiny golden dosa plate */}
            <g className="vigo-arm-right">
              <path
                d="M174 128 Q196 112 200 90"
                stroke="#166534"
                strokeWidth="7"
                strokeLinecap="round"
                fill="none"
              />
              <circle cx="200" cy="89" r="6" fill="#166534" />
              {/* Mini hot dosa & chutney tray */}
              <ellipse cx="206" cy="79" rx="20" ry="6" fill="#f97316" stroke="#fed7aa" strokeWidth="1.5" />
              <path d="M192 78 Q206 67 220 78 Z" fill="#facc15" stroke="#eab308" strokeWidth="1" />
              <circle cx="195" cy="78" r="2.5" fill="#ffffff" />
              <circle cx="215" cy="78" r="2.5" fill="#ef4444" />
              {/* Aroma wisps */}
              <path
                d="M201 64 Q199 58 202 53 M210 64 Q208 58 211 53"
                stroke="#fb923c"
                strokeWidth="1.8"
                strokeLinecap="round"
                fill="none"
                className="vigo-steam-float"
              />
            </g>

            {/* Lush Vibrant Banana Leaf Body with organic leaf notches */}
            <path
              d="M132 52
                 C156 56 173 72 179 92
                 L170 96
                 L181 103
                 C184 124 180 144 170 160
                 L162 158
                 L167 166
                 C157 177 145 184 132 185
                 C118 184 106 177 96 166
                 L102 158
                 L93 160
                 C83 144 80 124 83 103
                 L94 96
                 L85 92
                 C91 72 108 56 132 52 Z"
              fill="url(#bananaLeafBody)"
              stroke="#15803d"
              strokeWidth="2"
              strokeLinejoin="round"
            />

            {/* Soft leaf sheen & natural midrib vein */}
            <path
              d="M132 55 C112 60 97 75 91 91 L98 96 C88 112 87 134 95 154 C107 110 119 82 132 55 Z"
              fill="url(#bananaLeafHighlight)"
            />
            <path d="M132 53 L132 188" stroke="#bbf7d0" strokeWidth="3" strokeLinecap="round" opacity="0.65" />
            <path
              d="M132 76 L104 68 M132 76 L160 68 M132 158 L103 148 M132 158 L161 148"
              stroke="#86efac"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.55"
            />

            {/* Tilted Festive Party Hat on top */}
            <g transform="translate(148, 36) rotate(16)">
              <polygon points="-13,26 4,-5 21,26" fill="#f97316" stroke="#ffffff" strokeWidth="1.5" />
              <line x1="-7" y1="16" x2="15" y2="16" stroke="#fde047" strokeWidth="3" />
              <line x1="-2" y1="7" x2="10" y2="7" stroke="#ffffff" strokeWidth="2.2" />
              <circle cx="4" cy="-7" r="5" fill="#facc15" stroke="#ffffff" strokeWidth="1" />
            </g>

            {/* Cool Dark Sunglasses */}
            <g>
              <path
                d="M104 106 H128 V115 C128 121 122 125 116 125 C109 125 104 121 104 115 Z"
                fill="#111827"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <path
                d="M136 106 H160 V115 C160 121 154 125 148 125 C141 125 136 121 136 115 Z"
                fill="#111827"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <line x1="128" y1="109" x2="136" y2="109" stroke="#ffffff" strokeWidth="2.5" />
              <line x1="109" y1="109" x2="114" y2="120" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
              <line x1="141" y1="109" x2="146" y2="120" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.55" />
            </g>

            {/* Happy Rosy Cheeks & Smile */}
            <ellipse cx="102" cy="126" rx="5" ry="2.8" fill="#fb7185" opacity="0.6" />
            <ellipse cx="162" cy="126" rx="5" ry="2.8" fill="#fb7185" opacity="0.6" />
            <path d="M122 130 Q132 140 142 130 Z" fill="#14532d" />
            <path d="M126 134 Q132 137 138 134" stroke="#fb7185" strokeWidth="2" strokeLinecap="round" fill="none" />
          </g>

          {/* Twinkling sparkles */}
          <path
            d="M46 92 L49 84 L52 92 L60 95 L52 98 L49 106 L46 98 L38 95 Z"
            fill="#f97316"
            className="vigo-twinkle-1"
          />
          <path
            d="M214 142 L216.5 135 L219 142 L226 144.5 L219 147 L216.5 154 L214 147 L207 144.5 Z"
            fill="#eab308"
            className="vigo-twinkle-2"
          />
          <path
            d="M58 192 L60 187 L62 192 L67 194 L62 196 L60 201 L58 196 L53 194 Z"
            fill="#22c55e"
            className="vigo-twinkle-3"
          />
        </svg>
      </div>

      <div className="text-center space-y-1.5 -mt-1">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100 tracking-tight">
          {message}
        </p>
        <div className="flex items-center justify-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
          <span>{submessage}</span>
          <span className="inline-flex gap-0.5 pt-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-bounce" style={{ animationDelay: '0ms' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-bounce" style={{ animationDelay: '150ms' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-bounce" style={{ animationDelay: '300ms' }} />
          </span>
        </div>
      </div>
    </div>
  );
}
