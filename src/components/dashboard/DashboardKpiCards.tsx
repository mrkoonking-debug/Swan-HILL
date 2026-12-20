import React from 'react';
import { Home, Users, DoorOpen, Coins } from 'lucide-react';
import { formatThaiDate } from '../../utils/dateUtils';

export interface DashboardKpiCardsProps {
  availableRooms: number;
  occupiedRooms: number;
  totalRooms: number;
  isViewingToday: boolean;
  selectedDate: string;
  arrivalsCount: number;
  departuresCount: number;
  totalMonthRevenue: number;
}

export const DashboardKpiCards: React.FC<DashboardKpiCardsProps> = ({
  availableRooms,
  occupiedRooms,
  totalRooms,
  isViewingToday,
  selectedDate,
  arrivalsCount,
  departuresCount,
  totalMonthRevenue,
}) => {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3.5">
      {/* 1. Available Rooms */}
      <div className="bg-[#fbfbfd] rounded-[24px] p-4 border border-black/[0.06] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#6e6e73] font-medium text-xs">บ้านพักว่างพร้อมขาย</span>
          <div className="w-8 h-8 rounded-full bg-[#edf8f0] text-[#1d6f3a] flex items-center justify-center shrink-0">
            <Home className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold text-[#1d1d1f] tracking-tight">{availableRooms}</span>
          <span className="text-xs text-[#86868b] font-normal">/ {totalRooms} หลัง</span>
        </div>
        <div className="mt-1 text-[11px] text-[#86868b] font-normal">
          {isViewingToday ? 'เปิดรับแขกได้ทันที' : `ว่างวันที่ ${formatThaiDate(selectedDate)}`}
        </div>
      </div>

      {/* 2. Occupied Rooms */}
      <div className="bg-[#fbfbfd] rounded-[24px] p-4 border border-black/[0.06] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#6e6e73] font-medium text-xs">มีคนพัก / จองแล้ว</span>
          <div className="w-8 h-8 rounded-full bg-[#eef5ff] text-[#1d4ed8] flex items-center justify-center shrink-0">
            <Users className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold text-[#1d1d1f] tracking-tight">{occupiedRooms}</span>
          <span className="text-xs text-[#86868b] font-normal">/ {totalRooms} หลัง</span>
        </div>
        <div className="mt-1 text-[11px] text-[#86868b] font-normal">
          อัตราเข้าพัก {totalRooms > 0 ? ((occupiedRooms / totalRooms) * 100).toFixed(0) : 0}%
        </div>
      </div>

      {/* 3. Check-in Today */}
      <div className="bg-[#fbfbfd] rounded-[24px] p-4 border border-black/[0.06] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#6e6e73] font-medium text-xs">เช็คอินเข้าพักวันนี้</span>
          <div className="w-8 h-8 rounded-full bg-[#fff6e5] text-[#9a5b00] flex items-center justify-center shrink-0">
            <DoorOpen className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-baseline gap-1.5">
          <span className="text-2xl font-semibold text-[#1d1d1f] tracking-tight">{arrivalsCount}</span>
          <span className="text-xs text-[#86868b] font-normal">ห้อง</span>
        </div>
        <div className="mt-1 text-[11px] text-[#86868b] font-normal">
          ออกวันนี้ {departuresCount} ห้อง
        </div>
      </div>

      {/* 4. Total Month Revenue */}
      <div className="bg-[#fbfbfd] rounded-[24px] p-4 border border-black/[0.06] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[#6e6e73] font-medium text-xs">รายได้รวมเดือนนี้</span>
          <div className="w-8 h-8 rounded-full bg-[#f2f2f7] text-[#1d1d1f] flex items-center justify-center shrink-0">
            <Coins className="w-4 h-4" />
          </div>
        </div>
        <div className="mt-2.5 flex items-baseline gap-1">
          <span className="text-xl md:text-2xl font-semibold text-[#1d1d1f] tracking-tight">
            ฿{totalMonthRevenue.toLocaleString()}
          </span>
        </div>
        <div className="mt-1 text-[11px] text-[#86868b] font-normal">
          รวมค่าห้องและหมูกระทะ
        </div>
      </div>
    </div>
  );
};
