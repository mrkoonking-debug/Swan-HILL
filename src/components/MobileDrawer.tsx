import React, { useState } from 'react';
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
  RotateCw,
  Store,
  Globe,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { auth } from '../lib/firebase';
import { clearAppCacheAndReload } from '../utils/cacheUtils';
import type { ActiveTab } from './Sidebar';

interface MobileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  onOpenNewBooking: () => void;
  userEmail: string | null;
}

export const MobileDrawer: React.FC<MobileDrawerProps> = ({
  isOpen,
  onClose,
  activeTab,
  setActiveTab,
  onOpenNewBooking,
  userEmail,
}) => {
  const [isClearing, setIsClearing] = useState(false);

  const handleClearCacheAndReload = async () => {
    setIsClearing(true);
    await clearAppCacheAndReload();
  };
  const coreMenuItems = [
    { id: 'dashboard', label: 'ผังบ้านพัก', subtitle: 'ตรวจสอบสถานะห้องพักและเช็คอิน', icon: Home },
    { id: 'timeline', label: 'ปฏิทินห้องพัก', subtitle: 'ตารางปฏิทินรายเดือน 30-31 วัน', icon: CalendarDays },
    { id: 'bookings', label: 'รายการจอง', subtitle: 'ค้นหาและจัดการข้อมูลลูกค้า', icon: ListOrdered },
    { id: 'finance', label: 'สรุปยอดเงิน', subtitle: 'รายงานรายรับและการเงิน', icon: DollarSign },
  ];

  const systemMenuItems = [
    { id: 'logs', label: 'ประวัติการทำงาน', subtitle: 'ตรวจสอบว่าใครทำอะไร เมื่อไหร่', icon: History },
    { id: 'settings', label: 'ตั้งค่าระบบรีสอร์ท', subtitle: 'ปรับราคา ข้อมูล และเมนูอาหาร', icon: Settings },
  ];

  return (
    <aside
      className={`fixed top-0 bottom-0 left-0 w-[280px] bg-[#fbfbfd] text-[#1d1d1f] flex flex-col z-30 transition-all duration-220 ease-out will-change-transform lg:hidden ${
        isOpen
          ? 'translate-x-0 shadow-[8px_0_32px_rgba(0,0,0,0.08)] border-r border-black/[0.06] opacity-100 visible'
          : '-translate-x-full pointer-events-none shadow-none border-none opacity-0 invisible'
      }`}
      style={{ fontFamily: "'Prompt', sans-serif" }}
      aria-hidden={!isOpen}
    >
      {/* Top Header */}
      <div className="px-5 h-16 border-b border-black/[0.06] flex items-center">
        <button
          type="button"
          onClick={() => {
            setActiveTab('dashboard');
            onClose();
          }}
          className="cursor-pointer transition-opacity hover:opacity-80"
        >
          <img
            src="/swan-hill-dark.png"
            alt="Swan HILL"
            className="h-7 w-auto object-contain"
          />
        </button>
      </div>

      {/* Quick Action Capsules */}
      <div className="p-3.5 border-b border-black/[0.06] space-y-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenNewBooking();
          }}
          className="w-full h-10 px-4 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-[#fbfbfd] font-medium text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>บันทึกการจองใหม่</span>
        </button>

        <Link
          to="/pos"
          onClick={onClose}
          className="w-full h-9 px-4 rounded-full bg-[#edf8f0] hover:bg-[#dff2e5] active:scale-[0.985] text-[#1d6f3a] border border-[#248a3d]/20 font-medium text-xs flex items-center justify-center gap-1.5 transition-all"
        >
          <Store className="w-3.5 h-3.5" />
          <span>มินิมาร์ท (POS)</span>
        </Link>

        <Link
          to="/"
          onClick={onClose}
          className="w-full h-9 px-4 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] active:scale-[0.985] text-[#1d1d1f] font-medium text-xs flex items-center justify-center gap-1.5 transition-all"
        >
          <Globe className="w-3.5 h-3.5 text-[#6e6e73]" />
          <span>ดูหน้าเว็บลูกค้า</span>
        </Link>
      </div>

      {/* Main Navigation Menu */}
      <div className="flex-1 overflow-y-auto no-scrollbar p-3 space-y-4">
        {/* Category 1 */}
        <div className="space-y-1">
          <span className="text-[11px] font-medium text-[#86868b] px-3 block mb-1">
            ระบบจัดการรีสอร์ท
          </span>
          {coreMenuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id as ActiveTab);
                  onClose();
                }}
                className={`w-full flex items-center gap-3 p-2 rounded-full transition-all text-left cursor-pointer ${
                  isActive
                    ? 'bg-[#1d1d1f] text-[#fbfbfd] shadow-xs'
                    : 'text-[#6e6e73] hover:bg-[#f2f2f7] hover:text-[#1d1d1f]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                    isActive ? 'bg-white/15 text-[#fbfbfd]' : 'bg-[#f2f2f7] text-[#86868b]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 pr-2">
                  <span className="text-[13px] font-medium block leading-tight">{item.label}</span>
                  <span
                    className={`text-[10px] truncate block ${
                      isActive ? 'text-white/70' : 'text-[#86868b]'
                    }`}
                  >
                    {item.subtitle}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Category 2 */}
        <div className="space-y-1 pt-2 border-t border-black/[0.06]">
          <span className="text-[11px] font-medium text-[#86868b] px-3 block mb-1">
            ประวัติ & ตั้งค่าระบบ
          </span>
          {systemMenuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id as ActiveTab);
                  onClose();
                }}
                className={`w-full flex items-center gap-3 p-2 rounded-full transition-all text-left cursor-pointer ${
                  isActive
                    ? 'bg-[#1d1d1f] text-[#fbfbfd] shadow-xs'
                    : 'text-[#6e6e73] hover:bg-[#f2f2f7] hover:text-[#1d1d1f]'
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                    isActive ? 'bg-white/15 text-[#fbfbfd]' : 'bg-[#f2f2f7] text-[#86868b]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 pr-2">
                  <span className="text-[13px] font-medium block leading-tight">{item.label}</span>
                  <span
                    className={`text-[10px] truncate block ${
                      isActive ? 'text-white/70' : 'text-[#86868b]'
                    }`}
                  >
                    {item.subtitle}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Footer: User & Sign Out */}
      <div className="p-3.5 bg-[#f5f5f7]/60 border-t border-black/[0.06] shrink-0 space-y-2.5">
        <div className="flex items-center gap-2 px-2 text-[#6e6e73] text-xs font-normal truncate">
          <User className="w-3.5 h-3.5 text-[#86868b] shrink-0" />
          <span className="truncate">{userEmail || 'ผู้ดูแลระบบ Swan HILL'}</span>
        </div>

        <button
          type="button"
          onClick={handleClearCacheAndReload}
          disabled={isClearing}
          className="w-full h-9 flex items-center justify-center gap-1.5 px-3 text-xs font-medium text-[#1d1d1f] bg-[#f2f2f7] hover:bg-black/[0.08] rounded-full transition-colors cursor-pointer disabled:opacity-50"
          title="ล้างแคชและโหลดข้อมูลใหม่ (รีแคช)"
        >
          <RotateCw className={`w-3.5 h-3.5 ${isClearing ? 'animate-spin' : ''}`} />
          <span>{isClearing ? 'กำลังรีแคช...' : 'รีแคช / โหลดข้อมูลใหม่'}</span>
        </button>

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
