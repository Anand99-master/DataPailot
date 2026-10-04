import React from 'react';

export const AnimatedDataIllustration: React.FC<{ className?: string }> = ({
  className = 'w-full max-w-[420px] h-[260px]'
}) => {
  return (
    <div className={`relative flex items-center justify-center select-none overflow-visible ${className}`}>
      <style>{`
        @keyframes flowAlongLine {
          0% { stroke-dashoffset: 60; opacity: 0.2; }
          40% { opacity: 1; }
          80% { opacity: 0.9; }
          100% { stroke-dashoffset: 0; opacity: 0.2; }
        }
        @keyframes pulseNode {
          0%, 100% { transform: scale(1); opacity: 0.7; }
          50% { transform: scale(1.25); opacity: 1; }
        }
        @keyframes barGrow1 {
          0%, 15% { transform: scaleY(0.25); }
          50%, 80% { transform: scaleY(1); }
          100% { transform: scaleY(0.25); }
        }
        @keyframes barGrow2 {
          0%, 20% { transform: scaleY(0.3); }
          55%, 85% { transform: scaleY(1); }
          100% { transform: scaleY(0.3); }
        }
        @keyframes barGrow3 {
          0%, 25% { transform: scaleY(0.2); }
          60%, 90% { transform: scaleY(1); }
          100% { transform: scaleY(0.2); }
        }
        @keyframes lineChartDraw {
          0%, 15% { stroke-dashoffset: 180; opacity: 0.4; }
          50%, 85% { stroke-dashoffset: 0; opacity: 1; }
          100% { stroke-dashoffset: 180; opacity: 0.4; }
        }
        @keyframes radarSweep {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes floatFragment {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-4px); }
        }
        @keyframes floatFragmentAlt {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(4px); }
        }
        @keyframes sparkGlow {
          0%, 100% { opacity: 0.4; filter: drop-shadow(0 0 2px rgba(99,102,241,0.4)); }
          50% { opacity: 1; filter: drop-shadow(0 0 8px rgba(34,211,238,0.8)); }
        }

        .anim-flow {
          stroke-dasharray: 8, 8;
          animation: flowAlongLine 6s linear infinite;
        }
        .anim-node {
          animation: pulseNode 3s ease-in-out infinite;
          transform-box: fill-box;
          transform-origin: center;
        }
        .anim-node-delayed {
          animation: pulseNode 3s ease-in-out infinite 1.5s;
          transform-box: fill-box;
          transform-origin: center;
        }
        .anim-bar-1 {
          animation: barGrow1 6s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          transform-box: fill-box;
          transform-origin: bottom;
        }
        .anim-bar-2 {
          animation: barGrow2 6s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          transform-box: fill-box;
          transform-origin: bottom;
        }
        .anim-bar-3 {
          animation: barGrow3 6s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          transform-box: fill-box;
          transform-origin: bottom;
        }
        .anim-line-chart {
          stroke-dasharray: 180;
          animation: lineChartDraw 6s ease-in-out infinite;
        }
        .anim-donut-ring {
          animation: pulseNode 4s ease-in-out infinite;
          transform-box: fill-box;
          transform-origin: center;
        }
        .anim-float-left {
          animation: floatFragment 5s ease-in-out infinite;
        }
        .anim-float-right {
          animation: floatFragmentAlt 5.5s ease-in-out infinite;
        }
        .anim-spark {
          animation: sparkGlow 3.5s ease-in-out infinite;
        }

        @media (prefers-reduced-motion: reduce) {
          .anim-flow,
          .anim-node,
          .anim-node-delayed,
          .anim-bar-1,
          .anim-bar-2,
          .anim-bar-3,
          .anim-line-chart,
          .anim-donut-ring,
          .anim-float-left,
          .anim-float-right,
          .anim-spark {
            animation: none !important;
          }
        }
      `}</style>

      <svg
        viewBox="0 0 520 340"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full drop-shadow-2xl overflow-visible"
      >
        <defs>
          {/* Gradients */}
          <linearGradient id="monitorBodyGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>

          <linearGradient id="screenGlassGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#090d16" />
            <stop offset="100%" stopColor="#030712" />
          </linearGradient>

          <linearGradient id="lineChartFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.0" />
          </linearGradient>

          <linearGradient id="cyanLineGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="50%" stopColor="#06b6d4" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>

          <linearGradient id="cardGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#1e293b" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0.85" />
          </linearGradient>

          <linearGradient id="barGrad1" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#818cf8" />
            <stop offset="100%" stopColor="#4f46e5" />
          </linearGradient>

          <linearGradient id="barGrad2" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#22d3ee" />
            <stop offset="100%" stopColor="#0891b2" />
          </linearGradient>

          <linearGradient id="barGrad3" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>

          <linearGradient id="barGrad4" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#c084fc" />
            <stop offset="100%" stopColor="#9333ea" />
          </linearGradient>

          {/* Ambient Glow Filter */}
          <filter id="ambientGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="16" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>

          <filter id="nodeGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* ========================================================================= */}
        {/* 1. BACKGROUND GLOW & CONSTELLATION MESH */}
        {/* ========================================================================= */}
        <circle cx="260" cy="150" r="140" fill="#6366f1" opacity="0.07" filter="url(#ambientGlow)" />
        <circle cx="100" cy="90" r="60" fill="#06b6d4" opacity="0.06" filter="url(#ambientGlow)" />
        <circle cx="420" cy="110" r="70" fill="#10b981" opacity="0.05" filter="url(#ambientGlow)" />

        {/* Data Bus Connection Lines (Flowing into central monitor) */}
        <g stroke="#334155" strokeWidth="1.2" opacity="0.7">
          {/* Left Circuit to Monitor */}
          <path d="M 50 100 L 100 100 L 130 140 L 170 140" />
          <path d="M 65 170 L 110 170 L 140 180 L 170 180" />
          {/* Right Circuit to Monitor */}
          <path d="M 470 110 L 420 110 L 390 140 L 350 140" />
          <path d="M 455 190 L 410 190 L 380 175 L 350 175" />
          {/* Bottom Feeders */}
          <path d="M 120 280 L 170 280 L 210 240 L 230 240" />
          <path d="M 400 280 L 350 280 L 310 240 L 290 240" />
        </g>

        {/* Animated Particles flowing along paths */}
        <path d="M 50 100 L 100 100 L 130 140 L 170 140" stroke="#06b6d4" strokeWidth="1.5" fill="none" className="anim-flow" />
        <path d="M 470 110 L 420 110 L 390 140 L 350 140" stroke="#a855f7" strokeWidth="1.5" fill="none" className="anim-flow" />
        <path d="M 120 280 L 170 280 L 210 240 L 230 240" stroke="#10b981" strokeWidth="1.5" fill="none" className="anim-flow" />
        <path d="M 400 280 L 350 280 L 310 240 L 290 240" stroke="#6366f1" strokeWidth="1.5" fill="none" className="anim-flow" />

        {/* Data Nodes on Circuits */}
        <circle cx="50" cy="100" r="3.5" fill="#06b6d4" className="anim-node" filter="url(#nodeGlow)" />
        <circle cx="100" cy="100" r="2.5" fill="#38bdf8" />
        <circle cx="65" cy="170" r="3" fill="#818cf8" className="anim-node-delayed" />
        <circle cx="470" cy="110" r="3.5" fill="#c084fc" className="anim-node" filter="url(#nodeGlow)" />
        <circle cx="420" cy="110" r="2.5" fill="#e879f9" />
        <circle cx="455" cy="190" r="3" fill="#34d399" className="anim-node-delayed" />

        {/* ========================================================================= */}
        {/* 2. FLOATING ANCILLARY ARTIFACTS / FRAGMENTS */}
        {/* ========================================================================= */}

        {/* Top-Left: Floating Database Source Node & Query Chip */}
        <g className="anim-float-left">
          <g transform="translate(35, 45)">
            {/* Database Cylinder Icon */}
            <rect width="68" height="54" rx="8" fill="url(#cardGrad)" stroke="#334155" strokeWidth="1" />
            <path d="M 12 16 C 12 13 22 11 34 11 C 46 11 56 13 56 16 C 56 19 46 21 34 21 C 22 21 12 19 12 16 Z" fill="#475569" stroke="#64748b" strokeWidth="0.8" />
            <path d="M 12 16 L 12 25 C 12 28 22 30 34 30 C 46 30 56 28 56 25 L 56 16" fill="none" stroke="#64748b" strokeWidth="0.8" />
            <path d="M 12 25 L 12 34 C 12 37 22 39 34 39 C 46 39 56 37 56 34 L 56 25" fill="none" stroke="#64748b" strokeWidth="0.8" />
            <circle cx="20" cy="46" r="2" fill="#10b981" />
            <text x="26" y="48" fill="#94a3b8" fontSize="6.5" fontFamily="monospace" fontWeight="600">SQL SOURCE</text>
          </g>
        </g>

        {/* Top-Right: Floating Circular Metric / Radar Fragment */}
        <g className="anim-float-right">
          <g transform="translate(415, 45)">
            <rect width="70" height="54" rx="8" fill="url(#cardGrad)" stroke="#334155" strokeWidth="1" />
            {/* Donut Progress Ring */}
            <circle cx="35" cy="24" r="14" stroke="#1e293b" strokeWidth="4" fill="none" />
            <circle
              cx="35"
              cy="24"
              r="14"
              stroke="#06b6d4"
              strokeWidth="4"
              strokeDasharray="88"
              strokeDashoffset="26"
              strokeLinecap="round"
              fill="none"
              className="anim-donut-ring"
            />
            <text x="35" y="27" textAnchor="middle" fill="#e2e8f0" fontSize="8" fontFamily="monospace" fontWeight="bold">82%</text>
            <text x="35" y="47" textAnchor="middle" fill="#94a3b8" fontSize="6.5" fontFamily="monospace" fontWeight="500">ACCURACY</text>
          </g>
        </g>

        {/* ========================================================================= */}
        {/* 3. CENTRAL MAIN ANALYTICS MONITOR (WORKSTATION) */}
        {/* ========================================================================= */}
        <g id="central-workstation" transform="translate(140, 50)">
          {/* Monitor Stand Base & Arm */}
          <path d="M 100 178 L 140 178 L 132 152 L 108 152 Z" fill="#1e293b" stroke="#334155" strokeWidth="1" />
          <ellipse cx="120" cy="178" rx="36" ry="6" fill="#0f172a" stroke="#334155" strokeWidth="1.2" />
          <line x1="95" y1="178" x2="145" y2="178" stroke="#475569" strokeWidth="1.5" strokeLinecap="round" />

          {/* Monitor Outer Chassis */}
          <rect
            x="0"
            y="0"
            width="240"
            height="154"
            rx="10"
            fill="url(#monitorBodyGrad)"
            stroke="#475569"
            strokeWidth="1.5"
            filter="drop-shadow(0 12px 24px rgba(0,0,0,0.6))"
          />

          {/* Top Bezel Status Indicator Dot & Brand Header */}
          <circle cx="120" cy="5" r="1.5" fill="#64748b" />
          <circle cx="10" cy="5.5" r="1.5" fill="#ef4444" opacity="0.6" />
          <circle cx="15" cy="5.5" r="1.5" fill="#f59e0b" opacity="0.6" />
          <circle cx="20" cy="5.5" r="1.5" fill="#10b981" opacity="0.6" />

          {/* Monitor Display Screen (Inner) */}
          <rect
            x="6"
            y="11"
            width="228"
            height="136"
            rx="6"
            fill="url(#screenGlassGrad)"
            stroke="#1e293b"
            strokeWidth="1"
          />

          {/* Screen Header Bar */}
          <rect x="6" y="11" width="228" height="15" fill="#0f172a" opacity="0.9" />
          <line x1="6" y1="26" x2="234" y2="26" stroke="#1e293b" strokeWidth="0.8" />
          <text x="14" y="21.5" fill="#818cf8" fontSize="6.5" fontFamily="monospace" fontWeight="bold" letterSpacing="0.5">DATAPILOT ANALYTICS</text>
          <rect x="180" y="15" width="46" height="7" rx="3.5" fill="#1e293b" />
          <text x="203" y="20.5" textAnchor="middle" fill="#64748b" fontSize="5" fontFamily="monospace">LIVE PIPELINE</text>
          <circle cx="186" cy="18.5" r="1.5" fill="#10b981" className="anim-spark" />

          {/* --- DASHBOARD TILES INSIDE SCREEN --- */}

          {/* Tile 1: Top KPI Summary Card */}
          <rect x="12" y="31" width="66" height="26" rx="4" fill="#0f172a" stroke="#1e293b" strokeWidth="0.8" />
          <text x="16" y="39" fill="#94a3b8" fontSize="5" fontFamily="monospace">TOTAL ROWS</text>
          <text x="16" y="50" fill="#f8fafc" fontSize="9" fontFamily="monospace" fontWeight="bold">1,248,500</text>
          <rect x="54" y="34" width="20" height="7" rx="2" fill="#065f46" opacity="0.8" />
          <text x="64" y="39" textAnchor="middle" fill="#34d399" fontSize="4.5" fontFamily="monospace" fontWeight="bold">+18.4%</text>

          {/* Tile 2: Secondary Metric Tile */}
          <rect x="82" y="31" width="66" height="26" rx="4" fill="#0f172a" stroke="#1e293b" strokeWidth="0.8" />
          <text x="86" y="39" fill="#94a3b8" fontSize="5" fontFamily="monospace">AVG VELOCITY</text>
          <text x="86" y="50" fill="#38bdf8" fontSize="9" fontFamily="monospace" fontWeight="bold">42.8 ms</text>
          <circle cx="138" cy="44" r="5" stroke="#0284c7" strokeWidth="1.5" fill="none" />
          <path d="M 138 41 L 138 44 L 140 45" stroke="#38bdf8" strokeWidth="1" strokeLinecap="round" />

          {/* Tile 3: Donut Mini Chart inside screen */}
          <rect x="152" y="31" width="76" height="26" rx="4" fill="#0f172a" stroke="#1e293b" strokeWidth="0.8" />
          <circle cx="168" cy="44" r="8" stroke="#1e293b" strokeWidth="2.5" fill="none" />
          <circle cx="168" cy="44" r="8" stroke="#a855f7" strokeWidth="2.5" strokeDasharray="50" strokeDashoffset="18" fill="none" />
          <circle cx="168" cy="44" r="8" stroke="#10b981" strokeWidth="2.5" strokeDasharray="50" strokeDashoffset="38" fill="none" />
          <text x="182" y="41" fill="#94a3b8" fontSize="5" fontFamily="monospace">HEALTH</text>
          <text x="182" y="50" fill="#34d399" fontSize="7.5" fontFamily="monospace" fontWeight="bold">99.4%</text>

          {/* Tile 4: Multi-Series Line Chart Area */}
          <g transform="translate(12, 62)">
            <rect width="136" height="52" rx="4" fill="#0f172a" stroke="#1e293b" strokeWidth="0.8" />
            {/* Grid Lines */}
            <line x1="6" y1="14" x2="130" y2="14" stroke="#1e293b" strokeWidth="0.6" strokeDasharray="2,2" />
            <line x1="6" y1="26" x2="130" y2="26" stroke="#1e293b" strokeWidth="0.6" strokeDasharray="2,2" />
            <line x1="6" y1="38" x2="130" y2="38" stroke="#1e293b" strokeWidth="0.6" strokeDasharray="2,2" />

            {/* Area Fill */}
            <path
              d="M 10 42 Q 35 15, 60 28 T 105 16 T 128 10 L 128 46 L 10 46 Z"
              fill="url(#lineChartFill)"
            />

            {/* Glowing Trend Line */}
            <path
              d="M 10 42 Q 35 15, 60 28 T 105 16 T 128 10"
              fill="none"
              stroke="url(#cyanLineGrad)"
              strokeWidth="2"
              strokeLinecap="round"
              className="anim-line-chart"
            />

            {/* Key Data Nodes on Line */}
            <circle cx="60" cy="28" r="2.5" fill="#06b6d4" className="anim-node" />
            <circle cx="105" cy="16" r="3" fill="#10b981" className="anim-node-delayed" filter="url(#nodeGlow)" />
            <circle cx="128" cy="10" r="2" fill="#818cf8" />
          </g>

          {/* Tile 5: Multi-Color Bar Chart */}
          <g transform="translate(152, 62)">
            <rect width="76" height="52" rx="4" fill="#0f172a" stroke="#1e293b" strokeWidth="0.8" />
            {/* Base line */}
            <line x1="6" y1="44" x2="70" y2="44" stroke="#334155" strokeWidth="0.8" />
            {/* Bars */}
            <rect x="10" y="16" width="9" height="28" rx="1.5" fill="url(#barGrad1)" className="anim-bar-1" />
            <rect x="24" y="10" width="9" height="34" rx="1.5" fill="url(#barGrad2)" className="anim-bar-2" />
            <rect x="38" y="20" width="9" height="24" rx="1.5" fill="url(#barGrad3)" className="anim-bar-3" />
            <rect x="52" y="13" width="9" height="31" rx="1.5" fill="url(#barGrad4)" className="anim-bar-1" />
          </g>

          {/* Tile 6: Bottom Mini Structured Data Table */}
          <g transform="translate(12, 118)">
            <rect width="216" height="22" rx="3" fill="#0b1120" stroke="#1e293b" strokeWidth="0.8" />
            {/* Row 1 */}
            <line x1="0" y1="11" x2="216" y2="11" stroke="#1e293b" strokeWidth="0.6" />
            <text x="8" y="8" fill="#64748b" fontSize="4.5" fontFamily="monospace">ID</text>
            <text x="35" y="8" fill="#64748b" fontSize="4.5" fontFamily="monospace">DIMENSION</text>
            <text x="105" y="8" fill="#64748b" fontSize="4.5" fontFamily="monospace">REVENUE</text>
            <text x="165" y="8" fill="#64748b" fontSize="4.5" fontFamily="monospace">STATUS</text>

            {/* Row 2 Data */}
            <text x="8" y="18" fill="#94a3b8" fontSize="4.5" fontFamily="monospace">#01</text>
            <text x="35" y="18" fill="#cbd5e1" fontSize="4.5" fontFamily="monospace">Enterprise EMEA</text>
            <text x="105" y="18" fill="#34d399" fontSize="4.5" fontFamily="monospace" fontWeight="bold">$128,450.00</text>
            <rect x="165" y="13.5" width="28" height="5.5" rx="1.5" fill="#065f46" opacity="0.9" />
            <text x="179" y="17.5" textAnchor="middle" fill="#a7f3d0" fontSize="3.8" fontFamily="monospace" fontWeight="bold">SYNCHRONIZED</text>
          </g>
        </g>

        {/* ========================================================================= */}
        {/* 4. PROFESSIONAL ANALYST SILHOUETTE FIGURES (Secondary Focus) */}
        {/* ========================================================================= */}
        
        {/* Left Analyst Figure (Sitting at station / reviewing data pad) */}
        <g id="analyst-left" transform="translate(70, 200)" opacity="0.85">
          {/* Chair / Backrest */}
          <path d="M 8 70 L 16 35 L 26 35 L 24 70 Z" fill="#1e293b" opacity="0.6" />
          {/* Analyst Torso & Arm */}
          <ellipse cx="36" cy="18" rx="8" ry="9" fill="#334155" /> {/* Head */}
          <path d="M 24 45 L 30 28 C 32 25 42 25 45 28 L 54 45 C 50 50 30 50 24 45 Z" fill="#475569" /> {/* Suit/Torso */}
          <path d="M 44 33 L 62 48 L 56 52 L 40 38 Z" fill="#334155" /> {/* Arm reaching to tablet */}
          {/* Analyst Tablet */}
          <rect x="58" y="40" width="22" height="15" rx="2" transform="rotate(-15 58 40)" fill="#0f172a" stroke="#6366f1" strokeWidth="1" />
          <line x1="62" y1="46" x2="72" y2="43" stroke="#38bdf8" strokeWidth="1" strokeLinecap="round" />
          <line x1="63" y1="50" x2="70" y2="48" stroke="#34d399" strokeWidth="1" strokeLinecap="round" />
        </g>

        {/* Right Analyst Figure (Collaborating / pointing to visual insights) */}
        <g id="analyst-right" transform="translate(390, 195)" opacity="0.85">
          {/* Torso & Head */}
          <ellipse cx="32" cy="16" rx="8" ry="9" fill="#334155" /> {/* Head */}
          <path d="M 18 44 L 26 27 C 28 24 38 24 41 27 L 48 44 C 44 50 22 50 18 44 Z" fill="#475569" /> {/* Torso */}
          {/* Gesturing Arm toward Main Screen */}
          <path d="M 24 32 L 6 22 L 4 26 L 20 36 Z" fill="#334155" />
          {/* Pointing Spark Indicator */}
          <circle cx="2" cy="23" r="2.5" fill="#22d3ee" className="anim-spark" filter="url(#nodeGlow)" />
        </g>

        {/* Desk / Console Surface Underneath */}
        <path d="M 80 295 L 440 295 L 470 315 L 50 315 Z" fill="#0f172a" opacity="0.7" stroke="#1e293b" strokeWidth="1" />
        <line x1="90" y1="295" x2="430" y2="295" stroke="#334155" strokeWidth="1" />
      </svg>
    </div>
  );
};
