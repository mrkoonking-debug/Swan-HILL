import React from 'react';
import { Home, CalendarDays, ClipboardCheck, CreditCard, Plus } from 'lucide-react';
import type { ActiveTab } from './Sidebar';

interface BottomNavProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  onOpenNewBooking: () => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  setActiveTab,
  onOpenNewBooking,
}) => {
  // 5-Column Navigation Index Mapping (matching spring slide physics)
  const getActiveColumnIndex = (tab: ActiveTab): number => {
    switch (tab) {
      case 'dashboard': return 0;
      case 'timeline': return 1;
      case 'bookings': return 3;
      case 'finance': return 4;
      default: return 0;
    }
  };

  const activeColIndex = getActiveColumnIndex(activeTab);

  return (
    <div className="md:hidden fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-0 z-40 px-3 pointer-events-none flex justify-center">
      {/* Dark Luxury Frosted Glass Floating Capsule */}
      <div className="pointer-events-auto w-full max-w-[365px] bg-[#0c0f17]/90 backdrop-blur-2xl border border-white/12 shadow-[0_16px_40px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.1)] rounded-full p-1.5 relative select-none">
        
        {/* --- Sliding Spring Active Capsule Indicator (Black Glass Pill) --- */}
        <div 
          className="absolute top-1.5 bottom-1.5 left-1.5 w-[calc((100%-12px)/5)] flex items-center justify-center pointer-events-none z-10 transition-transform duration-320 ease-[cubic-bezier(0.2,1.08,0.35,1)] will-change-transform"
          style={{ transform: `translateX(${activeColIndex * 100}%)` }}
        >
          {/* Black Glass Pill Capsule */}
          <div className="w-[92%] h-[90%] rounded-full bg-gradient-to-b from-[#22222a]/95 to-[#0e0e14]/98 border border-white/16 shadow-[0_4px_12px_-2px_rgba(0,0,0,0.7),inset_0_1px_1px_rgba(255,255,255,0.22),inset_0_-1px_0_rgba(0,0,0,0.5)]" />
        </div>

        {/* 5-Column Interactive Grid */}
        <div className="grid grid-cols-5 items-center relative z-20">
          
          {/* Col 0: หน้าหลัก (Dashboard) */}
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex flex-col items-center justify-center py-2 px-1 rounded-full transition-all duration-200 active:scale-90 cursor-pointer ${
              activeTab === 'dashboard' ? 'text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            <Home className={`w-4 h-4 transition-transform duration-300 ${activeTab === 'dashboard' ? 'stroke-[2.5] text-white scale-110' : 'stroke-2 text-white/50'}`} />
            <span className={`text-[10px] mt-0.5 tracking-tight transition-colors duration-300 ${activeTab === 'dashboard' ? 'font-black text-white' : 'font-semibold text-white/50'}`}>
              หน้าหลัก
            </span>
          </button>

          {/* Col 1: ปฏิทิน (Timeline) */}
          <button
            onClick={() => setActiveTab('timeline')}
            className={`flex flex-col items-center justify-center py-2 px-1 rounded-full transition-all duration-200 active:scale-90 cursor-pointer ${
              activeTab === 'timeline' ? 'text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            <CalendarDays className={`w-4 h-4 transition-transform duration-300 ${activeTab === 'timeline' ? 'stroke-[2.5] text-white scale-110' : 'stroke-2 text-white/50'}`} />
            <span className={`text-[10px] mt-0.5 tracking-tight transition-colors duration-300 ${activeTab === 'timeline' ? 'font-black text-white' : 'font-semibold text-white/50'}`}>
              ปฏิทิน
            </span>
          </button>

          {/* Col 2: Center Cyan Action Button (+) - FLUSH INSIDE PILL */}
          <div className="flex items-center justify-center">
            <button
              onClick={onOpenNewBooking}
              className="w-10 h-10 rounded-full bg-gradient-to-tr from-sky-500 to-cyan-400 text-white flex items-center justify-center shadow-[0_4px_14px_rgba(14,165,233,0.45)] border border-white/20 active:scale-90 hover:scale-105 transition-all duration-200 cursor-pointer"
              title="เพิ่มการจองใหม่"
              aria-label="สร้างการจองใหม่"
            >
              <Plus className="w-5 h-5 stroke-[2.8]" />
            </button>
          </div>

          {/* Col 3: รายการจอง (Bookings) */}
          <button
            onClick={() => setActiveTab('bookings')}
            className={`flex flex-col items-center justify-center py-2 px-1 rounded-full transition-all duration-200 active:scale-90 cursor-pointer ${
              activeTab === 'bookings' ? 'text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            <ClipboardCheck className={`w-4 h-4 transition-transform duration-300 ${activeTab === 'bookings' ? 'stroke-[2.5] text-white scale-110' : 'stroke-2 text-white/50'}`} />
            <span className={`text-[10px] mt-0.5 tracking-tight transition-colors duration-300 ${activeTab === 'bookings' ? 'font-black text-white' : 'font-semibold text-white/50'}`}>
              รายการจอง
            </span>
          </button>

          {/* Col 4: ยอดเงิน (Finance) */}
          <button
            onClick={() => setActiveTab('finance')}
            className={`flex flex-col items-center justify-center py-2 px-1 rounded-full transition-all duration-200 active:scale-90 cursor-pointer ${
              activeTab === 'finance' ? 'text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            <CreditCard className={`w-4 h-4 transition-transform duration-300 ${activeTab === 'finance' ? 'stroke-[2.5] text-white scale-110' : 'stroke-2 text-white/50'}`} />
            <span className={`text-[10px] mt-0.5 tracking-tight transition-colors duration-300 ${activeTab === 'finance' ? 'font-black text-white' : 'font-semibold text-white/50'}`}>
              ยอดเงิน
            </span>
          </button>

        </div>
      </div>
    </div>
  );
};
