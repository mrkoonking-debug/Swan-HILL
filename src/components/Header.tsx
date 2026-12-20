import React, { useState, useEffect } from 'react';
import { Search, Calendar, LogOut, RotateCw, RefreshCw, Menu, X, Sparkles, ClipboardCheck } from 'lucide-react';
import { auth } from '../lib/firebase';
import type { ActiveTab } from './Sidebar';

interface HeaderProps {
  activeTab: ActiveTab;
  availableRoomsCount: number;
  searchTerm: string;
  setSearchTerm: (term: string) => void;
  onLogoClick?: () => void;
  onOpenMobileDrawer?: () => void;
  onCloseMobileDrawer?: () => void;
  isMobileDrawerOpen?: boolean;
  onOpenInstallPWA?: () => void;
  isPWAInstalled?: boolean;
  onOpenQuickChecker?: () => void;
  onOpenAIAssistant?: () => void;
  onOpenChecklistModal?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  availableRoomsCount,
  searchTerm,
  setSearchTerm,
  onLogoClick,
  onOpenMobileDrawer,
  onCloseMobileDrawer,
  isMobileDrawerOpen = false,
  onOpenInstallPWA: _onOpenInstallPWA,
  isPWAInstalled: _isPWAInstalled = false,
  onOpenQuickChecker,
  onOpenAIAssistant,
  onOpenChecklistModal,
}) => {
  const [currentDateTime, setCurrentDateTime] = useState('');
  const [isClearing, setIsClearing] = useState(false);
  const [prevSearchTerm, setPrevSearchTerm] = useState(searchTerm);
  const [localSearchTerm, setLocalSearchTerm] = useState(searchTerm);

  const handleSimpleReload = () => {
    window.location.reload();
  };

  if (searchTerm !== prevSearchTerm) {
    setPrevSearchTerm(searchTerm);
    setLocalSearchTerm(searchTerm);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      if (localSearchTerm !== searchTerm) {
        setSearchTerm(localSearchTerm);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [localSearchTerm, searchTerm, setSearchTerm]);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const dayNames = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
      const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
      const dayName = dayNames[now.getDay()];
      const day = now.getDate();
      const month = thaiMonths[now.getMonth()];
      const yearBE = now.getFullYear() + 543;
      setCurrentDateTime(`${dayName} ${day} ${month} ${yearBE}`);
    };
    updateTime();
  }, []);

  const handleClearCacheAndReload = async () => {
    setIsClearing(true);
    try {
      if ('caches' in window) {
        const cacheNames = await caches.keys();
        await Promise.all(cacheNames.map(name => caches.delete(name)));
      }
      const savedSession = sessionStorage.getItem('swanhill_staff_session');
      sessionStorage.clear();
      if (savedSession) {
        sessionStorage.setItem('swanhill_staff_session', savedSession);
      }
    } catch (e) {
      console.error('Error clearing cache:', e);
    }

    const url = new URL(window.location.href);
    url.searchParams.set('reload', Date.now().toString());
    window.location.href = url.toString();
  };

  const titles: Record<ActiveTab, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'ผังบ้านพักและสถานะห้อง',
      subtitle: 'ตรวจสอบห้องว่าง เช็คอิน และเช็คเอาท์',
    },
    timeline: {
      title: 'ปฏิทินตรวจเช็คห้องว่าง',
      subtitle: 'ดูสถานะบ้านพักรายวัน',
    },
    bookings: {
      title: 'รายการจองห้องพักทั้งหมด',
      subtitle: 'ค้นหาชื่อลูกค้า เบอร์โทร หรือเลขห้อง',
    },
    finance: {
      title: 'สรุปยอดเงินและรายรับ',
      subtitle: 'รายงานยอดเงิน รายวัน / รายเดือน / รายปี',
    },
    logs: {
      title: 'ประวัติการทำงานและบันทึกกิจกรรม',
      subtitle: 'ตรวจสอบ Audit Log ใครเป็นคนแก้ไข เวลาใด',
    },
    settings: {
      title: 'ตั้งค่าระบบรีสอร์ท',
      subtitle: 'ปรับแต่งข้อมูลรีสอร์ท ราคาห้องพัก และเมนูอาหาร',
    },
  };

  return (
    <header className="bg-[#fbfbfd]/85 backdrop-blur-xl border-b border-black/[0.06] sticky top-0 z-30">
      {/* Mobile Top App Bar */}
      <div className="md:hidden px-3.5 py-2.5 bg-[#fbfbfd] text-[#1d1d1f] border-b border-black/[0.05] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {onOpenMobileDrawer && (
            <button
              type="button"
              onClick={isMobileDrawerOpen ? onCloseMobileDrawer : onOpenMobileDrawer}
              className={`relative z-50 w-9 h-9 rounded-full flex items-center justify-center transition-all shrink-0 active:scale-95 cursor-pointer ${
                isMobileDrawerOpen
                  ? 'bg-[#fdeff0] text-[#b4232c]'
                  : 'bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f]'
              }`}
              title={isMobileDrawerOpen ? 'ปิดเมนูนำทาง' : 'เปิดเมนูนำทาง'}
              aria-label={isMobileDrawerOpen ? 'ปิดเมนูนำทาง' : 'เปิดเมนูนำทาง'}
            >
              {isMobileDrawerOpen ? (
                <X className="w-4 h-4" />
              ) : (
                <Menu className="w-4 h-4" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onLogoClick}
            className="cursor-pointer shrink-0 active:scale-[0.98]"
            title="Swan HILL"
          >
            <img
              src="/swan-hill-dark.png"
              alt="Swan HILL"
              className="h-6 w-auto object-contain"
            />
          </button>
        </div>

        {/* Right Action Capsules (Mobile) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenAIAssistant && (
            <button
              type="button"
              onClick={onOpenAIAssistant}
              className="h-8 px-2.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] active:scale-95 text-[#1d1d1f] text-xs font-medium flex items-center gap-1 transition-all cursor-pointer"
              title="ผู้ช่วยแชท AI ลงข้อมูลอัตโนมัติ"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#6e6e73]" />
              <span>AI</span>
            </button>
          )}

          {onOpenQuickChecker && (
            <button
              type="button"
              onClick={onOpenQuickChecker}
              className="h-8 px-3 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-95 text-[#fbfbfd] text-[11px] font-medium flex items-center gap-1 transition-all cursor-pointer"
              title="เช็คห้องว่างด่วนตามช่วงวัน"
            >
              <Search className="w-3 h-3" />
              <span>เช็คห้องว่าง</span>
            </button>
          )}

          {onOpenChecklistModal && (
            <button
              type="button"
              onClick={onOpenChecklistModal}
              className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#6e6e73] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
              title="เช็คลิสต์ตรวจห้องพัก & ของใช้แม่บ้าน"
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleSimpleReload}
            className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] active:scale-95 text-[#6e6e73] flex items-center justify-center transition-all cursor-pointer"
            title="รีเฟรชหน้าเว็บ"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClearCacheAndReload}
            disabled={isClearing}
            className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] active:scale-95 text-[#6e6e73] flex items-center justify-center transition-all cursor-pointer"
            title="ล้างแคชและโหลดข้อมูลใหม่"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isClearing ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={async () => {
              localStorage.removeItem('swanhill_staff_session');
              sessionStorage.removeItem('swanhill_staff_session');
              try { await auth.signOut(); } catch {}
              window.location.href = '/login';
            }}
            className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-[#fdeff0] text-[#6e6e73] hover:text-[#b4232c] flex items-center justify-center active:scale-95 transition-all cursor-pointer"
            title="ออกจากระบบ"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Main Header Row (Desktop / Tablet) */}
      <div className="px-4 md:px-6 py-2.5 md:py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
        {/* Title */}
        <div>
          <h2 className="text-base md:text-lg font-semibold text-[#1d1d1f] tracking-tight">
            {titles[activeTab].title}
          </h2>
          <p className="text-xs text-[#86868b] hidden md:block mt-0.5 font-normal">
            {titles[activeTab].subtitle}
          </p>
        </div>

        {/* Capsule Controls */}
        <div className="flex items-center gap-2 w-full md:w-auto flex-wrap">
          {/* Search Bar */}
          <div className="relative flex-1 md:w-52">
            <Search className="w-3.5 h-3.5 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาชื่อลูกค้า, เบอร์โทร..."
              value={localSearchTerm}
              onChange={(e) => setLocalSearchTerm(e.target.value)}
              className="w-full h-9 pl-9 pr-3.5 text-xs bg-[#f2f2f7] focus:bg-[#fbfbfd] border border-transparent focus:border-black/15 focus:ring-4 focus:ring-black/[0.04] rounded-full outline-none font-normal text-[#1d1d1f] placeholder-[#86868b] transition-all"
            />
          </div>

          {onOpenAIAssistant && (
            <button
              type="button"
              onClick={onOpenAIAssistant}
              className="hidden md:inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-medium bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-[0.98] text-[#1d1d1f] transition-all cursor-pointer"
              title="ผู้ช่วยแชท AI สำหรับลงข้อมูลการจองอัตโนมัติ"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#6e6e73]" />
              <span>AI</span>
            </button>
          )}

          {onOpenQuickChecker && (
            <button
              type="button"
              onClick={onOpenQuickChecker}
              className="hidden md:inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-medium bg-[#1d1d1f] hover:bg-black active:scale-[0.98] text-[#fbfbfd] shadow-xs transition-all cursor-pointer"
              title="เช็คห้องว่างด่วนตามช่วงวัน พร้อมคัดลอกส่งตอบลูกค้าใน LINE"
            >
              <Search className="w-3.5 h-3.5" />
              <span>เช็คห้องว่างด่วน</span>
            </button>
          )}

          {onOpenChecklistModal && (
            <button
              type="button"
              onClick={onOpenChecklistModal}
              className="hidden lg:inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-medium bg-[#f2f2f7] hover:bg-black/[0.07] text-[#1d1d1f] active:scale-[0.98] transition-all cursor-pointer"
              title="เช็คลิสต์ตรวจห้องพัก & ของใช้แม่บ้าน Swan HILL"
            >
              <ClipboardCheck className="w-3.5 h-3.5 text-[#6e6e73]" />
              <span>เช็คลิสต์แม่บ้าน</span>
            </button>
          )}

          <span className="hidden sm:inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-xs font-medium bg-[#edf8f0] text-[#1d6f3a] border border-[#248a3d]/20">
            <span className="w-2 h-2 rounded-full bg-[#248a3d]"></span>
            ห้องว่าง {availableRoomsCount} หลัง
          </span>

          <button
            type="button"
            onClick={handleSimpleReload}
            className="hidden md:inline-flex w-9 h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-95 text-[#6e6e73] items-center justify-center transition-all cursor-pointer"
            title="รีเฟรชหน้าเว็บ"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleClearCacheAndReload}
            disabled={isClearing}
            className="hidden md:inline-flex w-9 h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-95 text-[#6e6e73] items-center justify-center transition-all cursor-pointer"
            title="ล้างแคชและโหลดข้อมูลล่าสุด (Deep Reload)"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isClearing ? 'animate-spin' : ''}`} />
          </button>

          <div className="hidden lg:flex items-center gap-1.5 text-xs font-medium text-[#1d1d1f] bg-[#f2f2f7] px-3.5 h-9 rounded-full shrink-0">
            <Calendar className="w-3.5 h-3.5 text-[#6e6e73]" />
            <span>{currentDateTime}</span>
          </div>
        </div>
      </div>
    </header>
  );
};
