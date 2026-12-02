import React from 'react';

export function GeometricBackground() {
  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
      {/* Subtle Crimson Radial Depth */}
      <div className="absolute top-[-12%] left-[-12%] w-[55vw] h-[55vw] bg-rose-500/15 rounded-full blur-[120px] pointer-events-none" />
      <div className="absolute bottom-[-15%] right-[-10%] w-[55vw] h-[55vw] bg-black/25 rounded-full blur-[130px] pointer-events-none" />

      {/* Subtle Architectural Hexagon Line Grid */}
      <svg
        className="absolute inset-0 w-full h-full opacity-[0.045] mix-blend-overlay"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            id="geo-pattern"
            width="64"
            height="64"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(30)"
          >
            <path
              d="M32 0 L64 16 L64 48 L32 64 L0 48 L0 16 Z"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1"
            />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#geo-pattern)" />
      </svg>
    </div>
  );
}
