import {
  Home,
  CalendarDays,
  ListOrdered,
  DollarSign,
  LogOut,
  Plus,
  User,
  History,
  Settings,
  Download,
  Sparkles,
  Store,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { auth } from '../lib/firebase';

export type ActiveTab = 'dashboard' | 'timeline' | 'bookings' | 'finance' | 'logs' | 'settings';

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  onOpenNewBooking: () => void;
  userEmail: string | null;
  onOpenInstallPWA?: () => void;
  isPWAInstalled?: boolean;
  onOpenAIAssistant?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  onOpenNewBooking,
  userEmail,
  onOpenInstallPWA,
  isPWAInstalled = false,
  onOpenAIAssistant,
}) => {
  const coreMenuItems = [
    { id: 'dashboard', label: 'ผังบ้านพัก', icon: Home },
    { id: 'timeline', label: 'ปฏิทินห้องพัก', icon: CalendarDays },
    { id: 'bookings', label: 'รายการจอง', icon: ListOrdered },
    { id: 'finance', label: 'สรุปยอดเงิน', icon: DollarSign },
  ];

  const systemMenuItems = [
    { id: 'logs', label: 'ประวัติการทำงาน', icon: History },
    { id: 'settings', label: 'ตั้งค่าระบบ', icon: Settings },
  ];

  return (
    <aside className="hidden md:flex w-60 bg-[#fbfbfd] text-[#1d1d1f] flex-col h-screen sticky top-0 border-r border-black/[0.06] select-none shrink-0">
      {/* Clean Minimal Brand Header */}
      <div className="px-5 h-16 border-b border-black/[0.06] flex items-center">
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className="cursor-pointer transition-opacity hover:opacity-80 active:scale-[0.98]"
          title="Swan HILL - กลับหน้าผังบ้านพัก"
        >
          <img
            src="/swan-hill-dark.png"
            alt="Swan HILL"
            className="h-7 w-auto object-contain"
          />
        </button>
      </div>

      {/* Action Capsules */}
      <div className="p-3.5 space-y-2">
        <button
          type="button"
          onClick={onOpenNewBooking}
          className="w-full h-10 flex items-center justify-center gap-1.5 bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-[#fbfbfd] font-medium text-xs px-4 rounded-full shadow-xs transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>บันทึกการจอง</span>
        </button>

        <Link
          to="/pos"
          className="w-full h-9 flex items-center justify-center gap-1.5 bg-[#edf8f0] hover:bg-[#dff2e5] active:scale-[0.985] text-[#1d6f3a] border border-[#248a3d]/20 font-medium text-xs px-4 rounded-full transition-all"
        >
          <Store className="w-3.5 h-3.5" />
          <span>มินิมาร์ท (POS)</span>
        </Link>

        {onOpenAIAssistant && (
          <button
            type="button"
            onClick={onOpenAIAssistant}
            className="w-full h-9 flex items-center justify-center gap-1.5 bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-[0.985] text-[#1d1d1f] font-medium text-xs px-4 rounded-full transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#6e6e73]" />
            <span>ผู้ช่วย AI</span>
          </button>
        )}
      </div>

      {/* Navigation Menu */}
      <nav className="flex-1 px-3 space-y-5 overflow-y-auto pt-1">
        {/* Category 1 */}
        <div className="space-y-1">
          <span className="text-[11px] font-medium text-[#86868b] px-3.5 block mb-1.5">
            ระบบจัดการรีสอร์ท
          </span>
          {coreMenuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id as ActiveTab)}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-full font-medium text-[13px] transition-all text-left whitespace-nowrap truncate cursor-pointer ${
                  isActive
                    ? 'bg-[#1d1d1f] text-[#fbfbfd] shadow-xs'
                    : 'text-[#6e6e73] hover:bg-[#f2f2f7] hover:text-[#1d1d1f]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#fbfbfd]' : 'text-[#86868b]'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Category 2 */}
        <div className="space-y-1 pt-3 border-t border-black/[0.06]">
          <span className="text-[11px] font-medium text-[#86868b] px-3.5 block mb-1.5">
            ประวัติ & ตั้งค่าระบบ
          </span>
          {systemMenuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id as ActiveTab)}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-full font-medium text-[13px] transition-all text-left whitespace-nowrap truncate cursor-pointer ${
                  isActive
                    ? 'bg-[#1d1d1f] text-[#fbfbfd] shadow-xs'
                    : 'text-[#6e6e73] hover:bg-[#f2f2f7] hover:text-[#1d1d1f]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#fbfbfd]' : 'text-[#86868b]'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* User Info, PWA Install & Sign Out */}
      <div className="p-3.5 border-t border-black/[0.06] bg-[#f5f5f7]/60 space-y-2.5">
        {onOpenInstallPWA && !isPWAInstalled && (
          <button
            type="button"
            onClick={onOpenInstallPWA}
            className="w-full h-9 flex items-center justify-center gap-2 px-3 text-xs font-medium text-[#1d1d1f] bg-[#fbfbfd] hover:bg-[#f2f2f7] rounded-full transition-all border border-black/[0.08] cursor-pointer active:scale-[0.985]"
            title="ติดตั้งเป็นแอพลงเครื่อง (PWA)"
          >
            <Download className="w-3.5 h-3.5 text-[#6e6e73]" />
            <span>ติดตั้งแอพ</span>
          </button>
        )}

        <div className="flex items-center gap-2 px-2 text-[#6e6e73] text-xs font-normal truncate">
          <User className="w-3.5 h-3.5 text-[#86868b] shrink-0" />
          <span className="truncate">{userEmail || 'ผู้ดูแลระบบ'}</span>
        </div>

        <button
          type="button"
          onClick={async () => {
            localStorage.removeItem('swanhill_staff_session');
            sessionStorage.removeItem('swanhill_staff_session');
            try { await auth.signOut(); } catch {}
            window.location.href = '/login';
          }}
          className="w-full h-9 flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[#b4232c] bg-[#fdeff0]/80 hover:bg-[#fdeff0] rounded-full transition-colors border border-[#d70015]/15 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>ออกจากระบบ</span>
        </button>
      </div>
    </aside>
  );
};
