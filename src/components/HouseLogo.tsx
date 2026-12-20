import React from 'react';

interface HouseLogoProps {
  roomNumber: string;
  size?: 'sm' | 'md' | 'lg';
}

// Apple-minimal monochrome line icons matching the real Swan HILL flat-roof modern cabins
export const HouseLogo: React.FC<HouseLogoProps> = ({ roomNumber, size = 'md' }) => {
  const isLarge = roomNumber === 'S3' || roomNumber === 'S4';
  const isMedium = roomNumber === 'S1' || roomNumber === 'S2';
  const isTwinS5 = roomNumber === 'S5';
  const isTwinS6 = roomNumber === 'S6';

  const dimensionClasses = {
    sm: 'w-10 h-10 rounded-[12px]',
    md: 'w-12 h-12 rounded-[16px]',
    lg: 'w-14 h-14 rounded-[18px]',
  }[size];

  const svgWidth = size === 'sm' ? 24 : size === 'md' ? 30 : 36;
  const svgHeight = size === 'sm' ? 18 : size === 'md' ? 22 : 26;

  return (
    <div
      className={`${dimensionClasses} bg-[#f2f2f7] border border-black/[0.06] flex items-center justify-center select-none shrink-0 transition-colors`}
      title={`บ้านพัก ${roomNumber}`}
    >
      {isLarge ? (
        // S3, S4 — Compact wider flat-roof modern box cabin
        <svg
          width={svgWidth}
          height={svgHeight}
          viewBox="0 0 32 22"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Slim flat roof overhang */}
          <line x1="2" y1="6.5" x2="30" y2="6.5" stroke="#1d1d1f" strokeWidth="1.6" strokeLinecap="round" />
          {/* Cabin body */}
          <rect x="4" y="6.5" width="24" height="11.5" rx="1" fill="#ffffff" stroke="#1d1d1f" strokeWidth="1.4" />
          {/* Sliding glass door */}
          <rect x="13" y="10" width="11" height="8" fill="#f2f2f7" stroke="#1d1d1f" strokeWidth="1.2" />
          <line x1="18.5" y1="10" x2="18.5" y2="18" stroke="#1d1d1f" strokeWidth="1.1" />
          {/* Small side window */}
          <rect x="7" y="10" width="3.5" height="4" rx="0.5" stroke="#1d1d1f" strokeWidth="1.1" />
          {/* Clean base deck line */}
          <line x1="2.5" y1="18" x2="29.5" y2="18" stroke="#1d1d1f" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      ) : isMedium ? (
        // S1, S2 — Compact single flat-roof modern cabin
        <svg
          width={svgWidth}
          height={svgHeight}
          viewBox="0 0 32 22"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Slim flat roof overhang */}
          <line x1="5" y1="6.5" x2="27" y2="6.5" stroke="#1d1d1f" strokeWidth="1.6" strokeLinecap="round" />
          {/* Cabin body */}
          <rect x="7" y="6.5" width="18" height="11.5" rx="1" fill="#ffffff" stroke="#1d1d1f" strokeWidth="1.4" />
          {/* Glass door */}
          <rect x="10.5" y="10" width="6.5" height="8" fill="#f2f2f7" stroke="#1d1d1f" strokeWidth="1.2" />
          {/* Small side window */}
          <rect x="19.2" y="10" width="3.3" height="3.8" rx="0.5" stroke="#1d1d1f" strokeWidth="1.1" />
          {/* Clean base deck line */}
          <line x1="5.5" y1="18" x2="26.5" y2="18" stroke="#1d1d1f" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      ) : (
        // S5, S6 — Compact flat-roof twin duplex cabin (active side highlighted)
        <svg
          width={svgWidth}
          height={svgHeight}
          viewBox="0 0 32 22"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          {/* Left unit (S5) */}
          <rect
            x="3"
            y="7.5"
            width="13"
            height="10.5"
            fill={isTwinS5 ? '#ffffff' : 'transparent'}
            stroke={isTwinS5 ? '#1d1d1f' : '#aeaeb2'}
            strokeWidth={isTwinS5 ? '1.4' : '1.1'}
          />
          <rect
            x="6"
            y="11"
            width="7"
            height="7"
            fill={isTwinS5 ? '#f2f2f7' : 'transparent'}
            stroke={isTwinS5 ? '#1d1d1f' : '#aeaeb2'}
            strokeWidth={isTwinS5 ? '1.1' : '0.9'}
          />
          {/* Right unit (S6) */}
          <rect
            x="16"
            y="7.5"
            width="13"
            height="10.5"
            fill={isTwinS6 ? '#ffffff' : 'transparent'}
            stroke={isTwinS6 ? '#1d1d1f' : '#aeaeb2'}
            strokeWidth={isTwinS6 ? '1.4' : '1.1'}
          />
          <rect
            x="19"
            y="11"
            width="7"
            height="7"
            fill={isTwinS6 ? '#f2f2f7' : 'transparent'}
            stroke={isTwinS6 ? '#1d1d1f' : '#aeaeb2'}
            strokeWidth={isTwinS6 ? '1.1' : '0.9'}
          />
          {/* Continuous slim flat roof overhang */}
          <line x1="1.5" y1="7.5" x2="30.5" y2="7.5" stroke="#1d1d1f" strokeWidth="1.5" strokeLinecap="round" />
          {/* Shared wall divider */}
          <line x1="16" y1="7.5" x2="16" y2="18" stroke="#1d1d1f" strokeWidth="1.2" />
          {/* Clean base deck line */}
          <line x1="2" y1="18" x2="30" y2="18" stroke="#1d1d1f" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      )}
    </div>
  );
};
