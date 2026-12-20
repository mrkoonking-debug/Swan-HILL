import React from 'react';
import {
  Trees,
  Home,
  Calendar,
  Check,
  Copy,
  Search,
  Plus,
  Users,
  Phone,
  Clock,
  CheckCircle2,
  CreditCard,
  UtensilsCrossed,
  Receipt,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import type { Room, Booking, RoomStatus } from '../../types/pms';
import { formatThaiDate, shiftDateStr, THAI_MONTHS_FULL } from '../../utils/dateUtils';
import { LiquidSegmentedControl } from '../LiquidSegmentedControl';

// 3D Masterplan Coordinate Pin Locations (Strictly accurate to real Swan HILL architecture)
const PIN_COORDINATES: Record<string, { top: string; left: string }> = {
  S6: { top: '44%', left: '16%' },
  S5: { top: '40%', left: '29%' },
  S4: { top: '30%', left: '42%' },
  S3: { top: '33%', left: '54%' },
  S2: { top: '39%', left: '66%' },
  S1: { top: '47%', left: '83%' },
};

const WEEKDAYS_TH = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

export interface ResortMapSectionProps {
  rooms: Room[];
  bookings: Booking[];
  selectedDate: string;
  isViewingToday: boolean;
  selectedMapRoomNumber: string;
  onSelectMapRoomNumber: (roomNumber: string) => void;
  rightPanelTab: 'all' | 'single';
  onRightPanelTabChange: (tab: 'all' | 'single') => void;
  copiedLineAllSuccess: boolean;
  onCopyAvailableRoomsOnDate: () => void;
  getRoomStatusOnDate: (room: Room) => { status: RoomStatus; booking?: Booking };
  onOpenNewBookingForRoom?: (roomId: string) => void;
  onOpenNewBooking: () => void;
  onOpenNewBookingWithDates?: (roomId: string, checkIn: string, checkOut: string) => void;
  onSelectDate?: (date: string) => void;
  onShiftDate?: (days: number) => void;
  onOpenQuickChecker?: () => void;
  onOpenAddPayment?: (booking: Booking) => void;
  onOpenAddOrder?: (booking: Booking) => void;
  onOpenReceipt?: (booking: Booking) => void;
  onOpenCheckoutModal?: (booking: Booking) => void;
  onOpenCloneBooking?: (booking: Booking) => void;
  onCheckOutGuest: (bookingId: string) => void;
  onTriggerConfirmClean: (room: Room) => void;
  onTriggerConfirmMaintenance: (room: Room) => void;
  onOpenChecklistModal?: (room: Room) => void;
}

export const ResortMapSection: React.FC<ResortMapSectionProps> = ({
  rooms,
  bookings,
  selectedDate,
  isViewingToday,
  selectedMapRoomNumber,
  onSelectMapRoomNumber,
  rightPanelTab,
  onRightPanelTabChange,
  copiedLineAllSuccess,
  onCopyAvailableRoomsOnDate,
  getRoomStatusOnDate,
  onOpenNewBookingForRoom,
  onOpenNewBooking,
  onOpenNewBookingWithDates,
  onSelectDate,
  onShiftDate,
  onOpenQuickChecker,
  onOpenAddPayment,
  onOpenAddOrder,
  onOpenReceipt,
  onOpenCheckoutModal,
  onOpenCloneBooking,
  onCheckOutGuest,
  onTriggerConfirmClean,
  onTriggerConfirmMaintenance,
  onOpenChecklistModal,
}) => {
  const selectedMapRoom = rooms.find(r => r.roomNumber === selectedMapRoomNumber) || rooms[0];
  const selectedMapRoomState = selectedMapRoom
    ? getRoomStatusOnDate(selectedMapRoom)
    : { status: 'available' as RoomStatus, booking: undefined };
  const selectedMapBooking = selectedMapRoomState.booking;

  // Real dynamic month calendar derived from selectedDate
  const dateParts = selectedDate.split('-').map(Number);
  const calendarYear = dateParts[0] || new Date().getFullYear();
  const calendarMonth = (dateParts[1] || new Date().getMonth() + 1) - 1;
  const firstWeekday = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();

  const getRoomMonthAvailability = (roomId: string, roomNumber: string) => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const d = i + 1;
      const dateStr = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const hasBooking = bookings.find(b =>
        (b.roomId === roomId || b.roomNumber === roomNumber) &&
        b.checkInDate <= dateStr &&
        b.checkOutDate > dateStr &&
        b.status !== 'cancelled' &&
        !b.deletedAt
      );
      return {
        day: d,
        dateStr,
        isOccupied: !!hasBooking,
        booking: hasBooking,
      };
    });
  };

  const selectedRoomDays = selectedMapRoom
    ? getRoomMonthAvailability(selectedMapRoom.id, selectedMapRoom.roomNumber)
    : [];

  return (
    <div className="space-y-4 animate-view-transition">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: 3D Interactive Masterplan Map */}
        <div className="lg:col-span-7 bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] overflow-hidden shadow-[0_12px_40px_-16px_rgba(0,0,0,0.08)] flex flex-col">
          {/* Soft Light Map Header Bar */}
          <div className="px-4 py-3 border-b border-black/[0.06] flex items-center justify-between flex-wrap gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium text-[#1d1d1f]">
              <Trees className="w-4 h-4 text-[#1d6f3a]" />
              <span>แผนผัง 3D</span>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-full bg-[#f2f2f7]">
                {onShiftDate && (
                  <button
                    type="button"
                    onClick={() => onShiftDate(-1)}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[#1d1d1f] hover:bg-[#fbfbfd] transition-colors cursor-pointer"
                    title="ดูวันก่อนหน้า"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                <span className="text-[#1d1d1f] font-medium w-[112px] text-center tabular-nums text-[11px] sm:text-xs whitespace-nowrap">
                  {formatThaiDate(selectedDate)}
                </span>
                {onShiftDate && (
                  <button
                    type="button"
                    onClick={() => onShiftDate(1)}
                    className="w-6 h-6 rounded-full flex items-center justify-center text-[#1d1d1f] hover:bg-[#fbfbfd] transition-colors cursor-pointer"
                    title="ดูวันถัดไป"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-[#6e6e73]">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#248a3d]"></span> ว่าง
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#d70015]/85"></span> มีคนพัก
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#d97706]"></span> รอแม่บ้าน
              </span>
            </div>
          </div>

          {/* Masterplan Image with Clean Apple Capsule Pins */}
          <div className="relative w-full aspect-video bg-[#e5e5ea] select-none overflow-hidden">
            <img
              src="/swan-hill-masterplan.jpg"
              alt="Swan HILL 3D Masterplan"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/10 pointer-events-none" />

            {rooms.map((room) => {
              const coords = PIN_COORDINATES[room.roomNumber] || { top: '50%', left: '50%' };
              const isSelected = selectedMapRoomNumber === room.roomNumber;
              const roomState = getRoomStatusOnDate(room);
              const isAvailable = roomState.status === 'available';
              const isOccupied = roomState.status === 'occupied';
              const isCleaning = roomState.status === 'cleaning';

              const pinClasses = isAvailable
                ? 'bg-[#248a3d]/95 text-[#fbfbfd] border-[#fbfbfd]/90'
                : isOccupied
                ? 'bg-[#d70015]/90 text-[#fbfbfd] border-[#fbfbfd]/90'
                : isCleaning
                ? 'bg-[#d97706]/95 text-[#fbfbfd] border-[#fbfbfd]/90'
                : 'bg-neutral-500/95 text-[#fbfbfd] border-[#fbfbfd]/90';

              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    onSelectMapRoomNumber(room.roomNumber);
                    onRightPanelTabChange('single');
                  }}
                  style={{ top: coords.top, left: coords.left }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-all duration-200 z-20 ${
                    isSelected ? 'scale-115 z-30' : 'hover:scale-110'
                  }`}
                  title={`บ้าน ${room.roomNumber}`}
                >
                  <div
                    className={`h-8 min-w-8 sm:h-9 sm:min-w-9 px-2 rounded-full shadow-lg flex items-center justify-center border-2 transition-all ${pinClasses} ${
                      isSelected ? 'ring-4 ring-[#fbfbfd]/90 shadow-xl' : ''
                    }`}
                  >
                    <span className="font-semibold text-xs sm:text-[13px] tracking-tight">
                      {room.roomNumber}
                    </span>
                  </div>
                </button>
              );
            })}

            <div className="absolute bottom-3 left-3 bg-[#fbfbfd]/85 backdrop-blur-md px-3 py-1 rounded-full text-[11px] text-[#1d1d1f] font-normal shadow-xs border border-[#fbfbfd]/70 pointer-events-none">
              แตะที่ป้ายบ้านพักเพื่อดูสถานะวันที่ {formatThaiDate(selectedDate)}
            </div>
          </div>
        </div>

        {/* RIGHT: Inspector & Multi-Room Availability Panel */}
        <div className="lg:col-span-5 bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] shadow-[0_12px_40px_-16px_rgba(0,0,0,0.08)] p-4 md:p-5 flex flex-col justify-between min-h-[600px]">
          <LiquidSegmentedControl<'all' | 'single'>
            options={[
              {
                value: 'all',
                label: `สรุปทั้ง ${rooms.length} หลัง (ว่าง ${rooms.filter(r => getRoomStatusOnDate(r).status === 'available').length})`,
                icon: <Home className="w-3.5 h-3.5" />,
              },
              {
                value: 'single',
                label: `บ้าน ${selectedMapRoom?.roomNumber || 'S1'}`,
                icon: <Calendar className="w-3.5 h-3.5" />,
              },
            ]}
            value={rightPanelTab}
            onChange={(val) => onRightPanelTabChange(val)}
            variant="emerald"
            size="md"
            fullWidth
          />

          {/* TAB 1: ALL 6 HOUSES AVAILABILITY */}
          {rightPanelTab === 'all' && (
            <div className="flex-1 flex flex-col justify-between space-y-3 animate-in fade-in mt-3.5">
              <div className="flex items-center justify-between pb-3 border-b border-black/[0.06] text-xs">
                <div>
                  <span className="text-[11px] text-[#86868b] font-normal block">
                    {isViewingToday ? 'สถานะวันนี้' : 'สถานะประจำวันที่'}
                  </span>
                  <span className="font-semibold text-[#1d1d1f] text-sm">
                    {formatThaiDate(selectedDate)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onCopyAvailableRoomsOnDate}
                    className="h-8 flex items-center gap-1 px-3 bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-95 text-[#1d1d1f] font-medium text-xs rounded-full transition-all cursor-pointer"
                    title="คัดลอกข้อความสรุปบ้านที่ว่าง ส่งตอบลูกค้าใน LINE"
                  >
                    {copiedLineAllSuccess ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#1d6f3a]" />
                        <span className="text-[#1d6f3a]">คัดลอกแล้ว</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#6e6e73]" />
                        <span>คัดลอกส่ง LINE</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={onOpenQuickChecker}
                    className="w-8 h-8 flex items-center justify-center bg-[#f2f2f7] hover:bg-black/[0.07] text-[#6e6e73] rounded-full cursor-pointer transition-colors"
                    title="เปิดระบบเช็คห้องว่างช่วงวันอื่น"
                  >
                    <Search className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-[480px] overflow-y-auto pr-0.5 flex-1">
                {rooms.map((room) => {
                  const roomState = getRoomStatusOnDate(room);
                  const isAvail = roomState.status === 'available';
                  const isOcc = roomState.status === 'occupied';
                  const isClean = roomState.status === 'cleaning';

                  return (
                    <div
                      key={room.id}
                      className="p-3 rounded-[20px] bg-[#f5f5f7]/75 border border-black/[0.05] hover:border-black/15 transition-all flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-full flex items-center justify-center font-semibold text-xs shrink-0 ${
                            isAvail
                              ? 'bg-[#edf8f0] text-[#1d6f3a] border border-[#248a3d]/20'
                              : isOcc
                              ? 'bg-[#fdeff0] text-[#b4232c] border border-[#d70015]/15'
                              : 'bg-[#fff6e5] text-[#9a5b00] border border-[#d97706]/20'
                          }`}
                        >
                          {room.roomNumber}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-[#1d1d1f] text-xs">
                              บ้าน {room.roomNumber}
                            </span>
                            <span className="text-[11px] text-[#86868b] truncate">
                              ({room.type})
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] mt-0.5">
                            {isAvail ? (
                              <span className="text-[#1d6f3a] font-medium">
                                ฿{room.pricePerNight.toLocaleString()}/คืน • ว่างพร้อมจอง
                              </span>
                            ) : isClean ? (
                              <span className="text-[#9a5b00] font-medium truncate">
                                รอทำความสะอาด {roomState.booking ? `(${roomState.booking.guestName})` : ''}
                              </span>
                            ) : (
                              <span className="text-[#b4232c] font-medium truncate">
                                มีคนพัก: {roomState.booking?.guestName || 'ติดจอง'}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isAvail ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenNewBookingWithDates) {
                                const nextDay = shiftDateStr(selectedDate, 1);
                                onOpenNewBookingWithDates(room.id, selectedDate, nextDay);
                              } else if (onOpenNewBookingForRoom) {
                                onOpenNewBookingForRoom(room.id);
                              } else {
                                onOpenNewBooking();
                              }
                            }}
                            className="h-8 px-3 bg-[#1d1d1f] hover:bg-black active:scale-95 text-[#fbfbfd] font-medium text-xs rounded-full flex items-center gap-1 transition-all cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>จอง</span>
                          </button>
                        ) : isClean ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenChecklistModal) onOpenChecklistModal(room);
                              else onTriggerConfirmClean(room);
                            }}
                            className="h-8 px-2.5 bg-[#fff6e5] hover:bg-[#ffedd5] text-[#9a5b00] text-[11px] font-medium rounded-full border border-[#d97706]/20 transition-all cursor-pointer"
                            title="ตรวจของใช้ & เปิดห้องว่าง"
                          >
                            ตรวจเปิดห้อง
                          </button>
                        ) : (
                          <span className="px-2.5 py-1 rounded-full bg-[#fdeff0] text-[#b4232c] text-[11px] font-medium border border-[#d70015]/15">
                            มีคนพัก
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            onSelectMapRoomNumber(room.roomNumber);
                            onRightPanelTabChange('single');
                          }}
                          className="h-8 px-3 bg-[#fbfbfd] hover:bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium rounded-full border border-black/[0.08] transition-all cursor-pointer"
                          title={`ดูปฏิทินของบ้าน ${room.roomNumber}`}
                        >
                          ปฏิทิน
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: SINGLE ROOM DETAILS & REAL DYNAMIC MONTHLY CALENDAR */}
          {rightPanelTab === 'single' && selectedMapRoom && (
            <div className="flex-1 flex flex-col justify-between space-y-3 animate-in fade-in mt-3.5">
              <div className="space-y-3">
                {/* Header */}
                <div className="flex items-center justify-between pb-3 border-b border-black/[0.06] gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold text-sm shrink-0 ${
                        selectedMapRoomState.status === 'available'
                          ? 'bg-[#edf8f0] text-[#1d6f3a] border border-[#248a3d]/20'
                          : selectedMapRoomState.status === 'occupied'
                          ? 'bg-[#fdeff0] text-[#b4232c] border border-[#d70015]/15'
                          : selectedMapRoomState.status === 'cleaning'
                          ? 'bg-[#fff6e5] text-[#9a5b00] border border-[#d97706]/20'
                          : 'bg-[#f2f2f7] text-[#6e6e73]'
                      }`}
                    >
                      {selectedMapRoom.roomNumber}
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[#1d1d1f] truncate">
                        {selectedMapRoom.name}
                      </h2>
                      <p className="text-xs text-[#6e6e73] font-medium">
                        ฿{selectedMapRoom.pricePerNight.toLocaleString()} บาท / คืน
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-full text-xs font-medium border shrink-0 min-w-[96px] text-center ${
                      selectedMapRoomState.status === 'available'
                        ? 'bg-[#edf8f0] text-[#1d6f3a] border-[#248a3d]/20'
                        : selectedMapRoomState.status === 'occupied'
                        ? 'bg-[#fdeff0] text-[#b4232c] border-[#d70015]/15'
                        : selectedMapRoomState.status === 'cleaning'
                        ? 'bg-[#fff6e5] text-[#9a5b00] border-[#d97706]/20'
                        : 'bg-[#f2f2f7] text-[#6e6e73] border-black/[0.08]'
                    }`}
                  >
                    {selectedMapRoomState.status === 'available'
                      ? 'ว่างพร้อมขาย'
                      : selectedMapRoomState.status === 'occupied'
                      ? 'มีคนพัก'
                      : selectedMapRoomState.status === 'cleaning'
                      ? 'รอทำความสะอาด'
                      : 'ปิดปรับปรุง'}
                  </span>
                </div>

                {/* Dynamic Monthly Availability Calendar */}
                <div className="bg-[#f5f5f7]/80 p-3.5 rounded-[22px] border border-black/[0.05] space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-medium text-[#1d1d1f]">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#6e6e73]" />
                      {THAI_MONTHS_FULL[calendarMonth]} {calendarYear + 543}
                    </span>
                    <div className="flex items-center gap-2.5 text-[11px] text-[#6e6e73]">
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-[#248a3d]"></span> ว่าง
                      </span>
                      <span className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-[#d70015]/85"></span> เต็ม
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1 text-center min-h-[232px] content-start tabular-nums">
                    {WEEKDAYS_TH.map((d) => (
                      <span key={d} className="text-[10px] font-medium text-[#86868b] py-0.5">
                        {d}
                      </span>
                    ))}

                    {Array.from({ length: firstWeekday }).map((_, idx) => (
                      <div key={`empty-${idx}`} />
                    ))}

                    {selectedRoomDays.map((d) => {
                      const isThisSelectedDate = d.dateStr === selectedDate;
                      return (
                        <button
                          key={d.day}
                          type="button"
                          onClick={() => onSelectDate && onSelectDate(d.dateStr)}
                          title={`วันที่ ${d.day}: ${d.isOccupied ? `มีคนพัก (${d.booking?.guestName})` : 'ว่างพร้อมจอง'}`}
                          className={`aspect-square rounded-full text-[11px] font-medium transition-all flex items-center justify-center cursor-pointer active:scale-95 ${
                            isThisSelectedDate
                              ? 'ring-2 ring-[#1d1d1f] ring-offset-1 ring-offset-[#f5f5f7] font-semibold z-10'
                              : ''
                          } ${
                            d.isOccupied
                              ? 'bg-[#fdeff0] text-[#b4232c] hover:bg-[#f9dee0]'
                              : 'bg-[#edf8f0] text-[#1d6f3a] hover:bg-[#dff2e5]'
                          }`}
                        >
                          {d.day}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Lower Details & Actions */}
              <div className="space-y-2.5 pt-2.5 border-t border-black/[0.06] flex flex-col justify-between">
                {selectedMapRoomState.status === 'occupied' && selectedMapBooking ? (
                  <div className="p-3.5 bg-[#f5f5f7]/80 border border-black/[0.05] rounded-[20px] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1d1d1f] flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-[#1d4ed8]" />
                        {selectedMapBooking.guestName}
                      </span>
                      <a
                        href={`tel:${selectedMapBooking.guestPhone}`}
                        className="text-[11px] text-[#1d4ed8] font-medium flex items-center gap-1 hover:underline"
                      >
                        <Phone className="w-3 h-3" />
                        {selectedMapBooking.guestPhone}
                      </a>
                    </div>

                    {selectedMapBooking.groupId && (
                      <div className="flex items-center justify-between text-[11px] bg-[#fbfbfd] px-3 py-1.5 rounded-full border border-black/[0.06]">
                        <span className="font-medium text-[#1d1d1f] flex items-center gap-1">
                          <Users className="w-3 h-3 text-[#6e6e73]" />
                          กรุ๊ป: บ้าน {selectedMapBooking.groupRoomNumbers?.join(' + ') || 'หลายห้อง'}
                        </span>
                        {selectedMapBooking.groupBookingCode && (
                          <span className="text-[10px] font-mono text-[#6e6e73]">
                            #{selectedMapBooking.groupBookingCode}
                          </span>
                        )}
                      </div>
                    )}

                    <div className="text-[11px] text-[#6e6e73] flex justify-between">
                      <span>เข้าพัก: {formatThaiDate(selectedMapBooking.checkInDate)}</span>
                      <span>
                        ออก: {formatThaiDate(selectedMapBooking.checkOutDate)} ({selectedMapBooking.totalNights} คืน)
                      </span>
                    </div>

                    <div className="pt-2 border-t border-black/[0.06] grid grid-cols-3 gap-1.5 text-center">
                      <div className="p-2 bg-[#fbfbfd] rounded-2xl border border-black/[0.05]">
                        <span className="text-[10px] text-[#86868b] block">ยอดรวม</span>
                        <span className="text-xs font-semibold text-[#1d1d1f]">
                          ฿{selectedMapBooking.totalAmount.toLocaleString()}
                        </span>
                      </div>
                      <div className="p-2 bg-[#edf8f0] rounded-2xl border border-[#248a3d]/15">
                        <span className="text-[10px] text-[#1d6f3a] block">
                          {selectedMapBooking.paidAmount >= selectedMapBooking.totalAmount
                            ? 'ชำระครบ'
                            : `มัดจำ ${((selectedMapBooking.paidAmount / selectedMapBooking.totalAmount) * 100).toFixed(0)}%`}
                        </span>
                        <span className="text-xs font-semibold text-[#1d6f3a]">
                          ฿{selectedMapBooking.paidAmount.toLocaleString()}
                        </span>
                      </div>
                      <div
                        className={`p-2 rounded-2xl border ${
                          selectedMapBooking.totalAmount - selectedMapBooking.paidAmount > 0
                            ? 'bg-[#fff6e5] border-[#d97706]/20'
                            : 'bg-[#fbfbfd] border-black/[0.05]'
                        }`}
                      >
                        <span className="text-[10px] text-[#9a5b00] block">ค้างชำระ</span>
                        <span className="text-xs font-semibold text-[#1d1d1f]">
                          ฿{Math.max(0, selectedMapBooking.totalAmount - selectedMapBooking.paidAmount).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : selectedMapRoomState.status === 'cleaning' ? (
                  <div className="p-3.5 bg-[#fff6e5]/70 border border-[#d97706]/20 rounded-[20px] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#9a5b00] flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" />
                        <span>กำลังทำความสะอาด</span>
                      </span>
                      <span className="text-[10px] text-[#9a5b00] bg-[#fbfbfd] px-2.5 py-0.5 rounded-full font-medium">
                        รอส่งมอบห้อง
                      </span>
                    </div>
                    {selectedMapBooking && (
                      <p className="text-[11px] text-[#1d1d1f] bg-[#fbfbfd]/80 px-3 py-1.5 rounded-2xl">
                        เพิ่งเช็คเอาท์: <strong>คุณ {selectedMapBooking.guestName}</strong> ({formatThaiDate(selectedMapBooking.checkInDate)} - {formatThaiDate(selectedMapBooking.checkOutDate)})
                      </p>
                    )}
                    <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                      <div className="py-1.5 bg-[#fbfbfd] rounded-full font-medium text-[#1d1d1f]">ห้อง {selectedMapRoom.roomNumber}</div>
                      <div className="py-1.5 bg-[#fbfbfd] rounded-full font-medium text-[#6e6e73] truncate px-2">{selectedMapRoom.type}</div>
                      <div className="py-1.5 bg-[#fbfbfd] rounded-full font-medium text-[#1d6f3a]">฿{selectedMapRoom.pricePerNight.toLocaleString()}/คืน</div>
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 bg-[#edf8f0]/65 border border-[#248a3d]/15 rounded-[20px] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1d6f3a] flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>ว่างพร้อมรับจอง ({formatThaiDate(selectedDate)})</span>
                      </span>
                      <span className="text-[10px] text-[#1d6f3a] bg-[#fbfbfd] px-2.5 py-0.5 rounded-full font-medium">
                        พร้อมเข้าพัก
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6e6e73]">
                      ห้องสะอาดเรียบร้อย อุปกรณ์พร้อมใช้งาน สามารถบันทึกการจองได้ทันที
                    </p>
                    <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                      <div className="py-1.5 bg-[#fbfbfd] rounded-full font-medium text-[#1d1d1f]">สูงสุด {selectedMapRoom.capacity} ท่าน</div>
                      <div className="py-1.5 bg-[#fbfbfd] rounded-full font-medium text-[#6e6e73] truncate px-2">{selectedMapRoom.type}</div>
                      <div className="py-1.5 bg-[#fbfbfd] rounded-full font-medium text-[#1d6f3a]">฿{selectedMapRoom.pricePerNight.toLocaleString()}/คืน</div>
                    </div>
                  </div>
                )}

                {/* Capsule Action Buttons */}
                <div className="space-y-1.5">
                  {selectedMapRoomState.status === 'available' && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenNewBookingWithDates) {
                            const nextDay = shiftDateStr(selectedDate, 1);
                            onOpenNewBookingWithDates(selectedMapRoom.id, selectedDate, nextDay);
                          } else if (onOpenNewBookingForRoom) {
                            onOpenNewBookingForRoom(selectedMapRoom.id);
                          } else {
                            onOpenNewBooking();
                          }
                        }}
                        className="col-span-2 h-10 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-[#fbfbfd] font-medium text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>บันทึกการจองห้อง {selectedMapRoom.roomNumber} ({formatThaiDate(selectedDate)})</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenQuickChecker}
                        className="h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-[0.98] text-[#1d1d1f] font-medium text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5 text-[#6e6e73]" />
                        <span>เช็ควันอื่น</span>
                      </button>
                      <button
                        type="button"
                        onClick={onCopyAvailableRoomsOnDate}
                        className="h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] active:scale-[0.98] text-[#1d1d1f] font-medium text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#6e6e73]" />
                        <span>คัดลอกส่ง LINE</span>
                      </button>
                    </div>
                  )}

                  {selectedMapRoomState.status === 'occupied' && selectedMapBooking && (
                    <div className="grid grid-cols-2 gap-2">
                      {onOpenCloneBooking && (
                        <button
                          type="button"
                          onClick={() => onOpenCloneBooking(selectedMapBooking)}
                          className="col-span-2 h-10 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-[#fbfbfd] font-medium text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                        >
                          <Plus className="w-4 h-4" />
                          <span>จองเพิ่มอีกห้องให้คุณ {selectedMapBooking.guestName}</span>
                        </button>
                      )}

                      {onOpenAddPayment && (
                        <button
                          type="button"
                          onClick={() => onOpenAddPayment(selectedMapBooking)}
                          className="h-9 rounded-full bg-[#edf8f0] hover:bg-[#dff2e5] active:scale-[0.98] text-[#1d6f3a] font-medium text-xs flex items-center justify-center gap-1.5 border border-[#248a3d]/20 transition-all cursor-pointer"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>การชำระเงิน</span>
                        </button>
                      )}

                      {onOpenAddOrder && (
                        <button
                          type="button"
                          onClick={() => onOpenAddOrder(selectedMapBooking)}
                          className="h-9 rounded-full bg-[#fff6e5] hover:bg-[#ffedd5] active:scale-[0.98] text-[#9a5b00] font-medium text-xs flex items-center justify-center gap-1.5 border border-[#d97706]/20 transition-all cursor-pointer"
                        >
                          <UtensilsCrossed className="w-3.5 h-3.5" />
                          <span>สั่งหมูกระทะ</span>
                        </button>
                      )}

                      {onOpenReceipt && (
                        <button
                          type="button"
                          onClick={() => onOpenReceipt(selectedMapBooking)}
                          className="h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] text-[#1d1d1f] font-medium text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5 text-[#6e6e73]" />
                          <span>พิมพ์ใบเสร็จ</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenCheckoutModal) onOpenCheckoutModal(selectedMapBooking);
                          else onCheckOutGuest(selectedMapBooking.id);
                        }}
                        className="h-9 rounded-full bg-[#fdeff0] hover:bg-[#f9dee0] text-[#b4232c] font-medium text-xs flex items-center justify-center gap-1 border border-[#d70015]/15 transition-all cursor-pointer"
                      >
                        <span>เช็คเอาท์</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {selectedMapRoomState.status === 'cleaning' && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenChecklistModal) onOpenChecklistModal(selectedMapRoom);
                          else onTriggerConfirmClean(selectedMapRoom);
                        }}
                        className="col-span-2 h-10 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-[#fbfbfd] font-medium text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>ตรวจของใช้แม่บ้าน & เปิดห้องว่าง</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenQuickChecker}
                        className="col-span-2 h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.07] text-[#1d1d1f] font-medium text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Search className="w-3.5 h-3.5 text-[#6e6e73]" />
                        <span>ตรวจสอบคิวห้องว่างวันอื่น</span>
                      </button>
                    </div>
                  )}

                  {selectedMapRoomState.status === 'maintenance' && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onTriggerConfirmMaintenance(selectedMapRoom)}
                        className="col-span-2 h-10 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.985] text-[#fbfbfd] font-medium text-xs flex items-center justify-center gap-1.5 shadow-xs transition-all cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>เปิดใช้งานห้องพัก (เปิดว่าง)</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
