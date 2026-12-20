import React from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Calendar,
  Check,
  Copy,
  Search,
} from 'lucide-react';
import type { Room, Booking, RoomStatus } from '../../types/pms';
import { formatThaiDate, THAI_MONTHS_FULL } from '../../utils/dateUtils';

const THAI_DAYS = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];

const formatThaiFullDate = (dateStr: string) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const dayName = THAI_DAYS[d.getDay()];
  const day = d.getDate();
  const month = THAI_MONTHS_FULL[d.getMonth()];
  const yearBE = d.getFullYear() + 543;
  return `${dayName}ที่ ${day} ${month} ${yearBE}`;
};

export interface DashboardDateHeaderProps {
  selectedDate: string;
  isViewingToday: boolean;
  onShiftDate: (days: number) => void;
  onResetToToday: () => void;
  onSelectDate: (date: string) => void;
  rooms: Room[];
  getRoomStatusOnDate: (room: Room) => { status: RoomStatus; booking?: Booking };
  onOpenNewBookingForRoom?: (roomId: string) => void;
  onOpenNewBooking: () => void;
  copiedLineAllSuccess: boolean;
  onCopyAvailableRoomsOnDate: () => void;
  onOpenQuickChecker?: () => void;
}

export const DashboardDateHeader: React.FC<DashboardDateHeaderProps> = ({
  selectedDate,
  isViewingToday,
  onShiftDate,
  onResetToToday,
  onSelectDate,
  rooms,
  getRoomStatusOnDate,
  onOpenNewBookingForRoom,
  onOpenNewBooking,
  copiedLineAllSuccess,
  onCopyAvailableRoomsOnDate,
  onOpenQuickChecker,
}) => {
  const availableRoomsList = rooms.filter(r => getRoomStatusOnDate(r).status === 'available');

  return (
    <div className="space-y-3">
      {/* DATE SELECTOR & STATUS BAR */}
      <div className="bg-[#fbfbfd] rounded-[24px] border border-black/[0.06] p-2.5 sm:p-3 shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        {/* Capsule Date Shift Strip (fixed widths to prevent layout shift) */}
        <div className="inline-flex items-center gap-0.5 p-1 rounded-full bg-[#f2f2f7] shrink-0">
          <button
            type="button"
            onClick={() => onShiftDate(-1)}
            className="flex items-center justify-center gap-1 h-8 w-[86px] text-[#1d1d1f] hover:bg-[#fbfbfd]/80 active:scale-95 text-xs font-medium rounded-full transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title="ย้อนดูวันก่อนหน้า"
          >
            <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
            <span>{isViewingToday ? 'เมื่อวาน' : 'วันก่อน'}</span>
          </button>

          <button
            type="button"
            onClick={onResetToToday}
            className={`flex items-center justify-center gap-1.5 h-8 w-[78px] text-xs font-medium rounded-full transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
              isViewingToday
                ? 'bg-[#1d1d1f] text-[#fbfbfd] shadow-xs'
                : 'text-[#1d1d1f] hover:bg-[#fbfbfd]/80'
            }`}
            title="กลับมาดูสถานะวันปัจจุบัน"
          >
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>วันนี้</span>
          </button>

          <button
            type="button"
            onClick={() => onShiftDate(1)}
            className="flex items-center justify-center gap-1 h-8 w-[86px] text-[#1d1d1f] hover:bg-[#fbfbfd]/80 active:scale-95 text-xs font-medium rounded-full transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title="ดูสถานะวันถัดไป"
          >
            <span>{isViewingToday ? 'พรุ่งนี้' : 'ถัดไป'}</span>
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>

        {/* Date Display Capsule with Native Picker (fixed desktop width + tabular-nums) */}
        <div className="relative flex items-center justify-between gap-2 px-4 py-2 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] transition-colors cursor-pointer sm:w-[330px] tabular-nums">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="w-4 h-4 text-[#6e6e73] shrink-0" />
            <span className="text-xs sm:text-[13px] font-medium text-[#1d1d1f] whitespace-nowrap tabular-nums">
              {formatThaiFullDate(selectedDate)}
            </span>
          </div>
          <span
            className={`text-[11px] font-medium w-[76px] text-center py-0.5 rounded-full shrink-0 whitespace-nowrap ${
              isViewingToday
                ? 'text-[#1d6f3a] bg-[#edf8f0]'
                : 'text-[#9a5b00] bg-[#fff6e5]'
            }`}
          >
            {isViewingToday ? 'วันปัจจุบัน' : 'ดูล่วงหน้า'}
          </span>

          <ChevronRight className="w-3.5 h-3.5 text-[#86868b] rotate-90 shrink-0 sm:hidden" />

          <input
            type="date"
            value={selectedDate}
            onChange={(e) => e.target.value && onSelectDate(e.target.value)}
            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
            title="แตะเพื่อเลือกวันที่ต้องการดูสถานะผังบ้าน"
          />
        </div>
      </div>

      {/* Quick Room Availability Glance Bar */}
      <div className="p-3 sm:px-4 bg-[#fbfbfd] rounded-[24px] border border-black/[0.06] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2 h-2 rounded-full bg-[#248a3d]" />
            <span className="text-xs font-medium text-[#1d1d1f]">
              บ้านที่ว่าง {isViewingToday ? 'วันนี้' : formatThaiDate(selectedDate)}:
            </span>
          </div>

          {availableRoomsList.length > 0 ? (
            <div className="flex items-center gap-1.5 flex-wrap">
              {availableRoomsList.map(r => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    if (onOpenNewBookingForRoom) onOpenNewBookingForRoom(r.id);
                    else onOpenNewBooking();
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#edf8f0] hover:bg-[#1d1d1f] hover:text-[#fbfbfd] active:scale-95 text-[#1d6f3a] border border-[#248a3d]/20 text-xs font-medium transition-all cursor-pointer group"
                  title={`กดจองบ้าน ${r.roomNumber}`}
                >
                  <span>บ้าน {r.roomNumber}</span>
                  <span className="text-[11px] opacity-75 font-normal">
                    (฿{r.pricePerNight.toLocaleString()})
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <span className="text-xs text-[#b4232c] font-medium">
              เต็มทุกหลังแล้วในวันที่เลือก
            </span>
          )}
        </div>

        {/* Quick Check Date Range & Line Copy Buttons */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {availableRoomsList.length > 0 && (
            <button
              type="button"
              onClick={onCopyAvailableRoomsOnDate}
              className="h-9 px-3.5 bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-95 text-[#1d1d1f] font-medium text-xs rounded-full flex items-center gap-1.5 cursor-pointer transition-all"
              title="คัดลอกข้อความสรุปบ้านที่ว่างประจำวันนี้ ส่งตอบลูกค้าใน LINE"
            >
              {copiedLineAllSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#1d6f3a]" />
                  <span className="text-[#1d6f3a]">คัดลอกแล้ว</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#6e6e73]" />
                  <span>คัดลอกตอบ LINE</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onOpenQuickChecker}
            className="h-9 px-4 bg-[#1d1d1f] hover:bg-black active:scale-95 text-[#fbfbfd] font-medium text-xs rounded-full shadow-xs flex items-center gap-1.5 cursor-pointer transition-all"
            title="เปิดระบบเช็คห้องว่างด่วนตามช่วงวัน"
          >
            <Search className="w-3.5 h-3.5" />
            <span>เช็คห้องว่างตามช่วงวัน</span>
          </button>
        </div>
      </div>
    </div>
  );
};
