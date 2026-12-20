import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Users,
  ArrowRight,
  LogIn,
} from 'lucide-react';
import type { PublicAvailabilitySlot, PublicRoomInfo } from './types/pms';
import { initialRooms } from './data/initialData';
import {
  subscribeToPublicAvailability,
  subscribeToPublicRooms,
} from './services/firebaseService';
import {
  formatLocalDate,
  formatThaiDate,
  shiftDateStr,
  THAI_MONTHS_FULL,
} from './utils/dateUtils';
import { HouseLogo } from './components/HouseLogo';

interface PublicHomePageProps {
  isAuthenticated: boolean;
}

// 3D Masterplan pin coordinates (matching Swan HILL real layout)
const PIN_COORDINATES: Record<string, { top: string; left: string }> = {
  S6: { top: '44%', left: '16%' },
  S5: { top: '40%', left: '29%' },
  S4: { top: '30%', left: '42%' },
  S3: { top: '33%', left: '54%' },
  S2: { top: '39%', left: '66%' },
  S1: { top: '47%', left: '83%' },
};

const WEEKDAYS_TH = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];

const DEFAULT_PUBLIC_ROOMS: PublicRoomInfo[] = initialRooms.map((r) => ({
  id: r.id,
  roomNumber: r.roomNumber,
  name: r.name,
  type: r.type,
  sizeCategory: r.sizeCategory,
  pricePerNight: r.pricePerNight,
  status: r.status === 'maintenance' ? 'maintenance' : 'available',
  capacity: r.capacity,
  amenities: r.amenities,
}));

export const PublicHomePage: React.FC<PublicHomePageProps> = ({ isAuthenticated }) => {
  const todayStr = formatLocalDate(new Date());
  const todayDate = new Date();

  const [rooms, setRooms] = useState<PublicRoomInfo[]>(DEFAULT_PUBLIC_ROOMS);
  const [availabilitySlots, setAvailabilitySlots] = useState<PublicAvailabilitySlot[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string>('S1');
  const [calendarYear, setCalendarYear] = useState<number>(todayDate.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState<number>(todayDate.getMonth());

  useEffect(() => {
    const unsubRooms = subscribeToPublicRooms((liveRooms) => {
      if (liveRooms.length > 0) {
        setRooms(liveRooms);
      }
    });
    const unsubAvail = subscribeToPublicAvailability((liveSlots) => {
      setAvailabilitySlots(liveSlots);
    });
    return () => {
      unsubRooms();
      unsubAvail();
    };
  }, []);

  const syncDateAndMonth = (nextDate: string) => {
    setSelectedDate(nextDate);
    const [y, m] = nextDate.split('-').map(Number);
    if (y && m) {
      setCalendarYear(y);
      setCalendarMonth(m - 1);
    }
  };

  const handleShiftDate = (days: number) => {
    syncDateAndMonth(shiftDateStr(selectedDate, days));
  };

  const handlePrevMonth = () => {
    if (calendarMonth === 0) {
      setCalendarYear((y) => y - 1);
      setCalendarMonth(11);
    } else {
      setCalendarMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (calendarMonth === 11) {
      setCalendarYear((y) => y + 1);
      setCalendarMonth(0);
    } else {
      setCalendarMonth((m) => m + 1);
    }
  };

  const getRoomStatusOnDate = useCallback(
    (room: PublicRoomInfo, dateStr: string): 'available' | 'occupied' | 'maintenance' => {
      if (room.status === 'maintenance') return 'maintenance';
      const isOccupied = availabilitySlots.some(
        (slot) =>
          (slot.roomId === room.id || slot.roomNumber === room.roomNumber) &&
          slot.checkInDate <= dateStr &&
          slot.checkOutDate > dateStr
      );
      return isOccupied ? 'occupied' : 'available';
    },
    [availabilitySlots]
  );

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.roomNumber === selectedRoomNumber) || rooms[0],
    [rooms, selectedRoomNumber]
  );

  const selectedRoomStatus = selectedRoom
    ? getRoomStatusOnDate(selectedRoom, selectedDate)
    : 'available';

  const availableCount = useMemo(
    () => rooms.filter((r) => getRoomStatusOnDate(r, selectedDate) === 'available').length,
    [rooms, getRoomStatusOnDate, selectedDate]
  );

  const firstWeekdayOfMonth = new Date(calendarYear, calendarMonth, 1).getDay();
  const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();

  const calendarDays = useMemo(() => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const dateStr = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const status = selectedRoom ? getRoomStatusOnDate(selectedRoom, dateStr) : 'available';
      return {
        day,
        dateStr,
        status,
        isPast: dateStr < todayStr,
        isToday: dateStr === todayStr,
        isSelected: dateStr === selectedDate,
      };
    });
  }, [calendarYear, calendarMonth, daysInMonth, selectedRoom, getRoomStatusOnDate, todayStr, selectedDate]);

  const isViewingToday = selectedDate === todayStr;

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] font-['Prompt'] flex flex-col">
      {/* Sticky Minimal Glass Header */}
      <header className="sticky top-0 z-40 bg-[#fbfbfd]/85 backdrop-blur-xl border-b border-black/[0.06]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center shrink-0">
            <img
              src="/swan-hill-dark.png"
              alt="Swan HILL"
              className="h-7 sm:h-8 w-auto object-contain"
            />
          </Link>

          <Link
            to={isAuthenticated ? '/dashboard' : '/login'}
            className="h-9 px-4 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.98] text-white text-xs sm:text-[13px] font-medium flex items-center gap-1.5 transition-all shadow-xs shrink-0"
          >
            {isAuthenticated ? (
              <>
                <span>ไปหน้าจัดการ</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                <LogIn className="w-3.5 h-3.5" />
                <span>เข้าสู่ระบบ</span>
              </>
            )}
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-6">
        {/* Hero Title & Capsule Date Control */}
        <section className="text-center space-y-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#1d1d1f]">
              บ้านพัก Swan HILL
            </h1>
            <p className="text-[13px] sm:text-sm text-[#86868b]">
              เลือกวันที่หรือแตะที่บ้านบนภาพเพื่อเช็ควันว่างแบบเรียลไทม์
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#fbfbfd] border border-black/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.04)]">
            <button
              type="button"
              onClick={() => handleShiftDate(-1)}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#1d1d1f] hover:bg-[#f2f2f7] active:scale-95 transition-all cursor-pointer"
              aria-label="วันก่อนหน้า"
              title="วันก่อนหน้า"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <label className="relative h-9 px-3.5 rounded-full hover:bg-[#f2f2f7] flex items-center gap-2 cursor-pointer transition-colors">
              <Calendar className="w-4 h-4 text-[#6e6e73] shrink-0" />
              <span className="text-[13px] sm:text-sm font-medium text-[#1d1d1f] whitespace-nowrap">
                {formatThaiDate(selectedDate)}
              </span>
              {isViewingToday && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a] border border-[#248a3d]/20">
                  วันนี้
                </span>
              )}
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) syncDateAndMonth(e.target.value);
                }}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                aria-label="เลือกวันที่"
              />
            </label>

            <button
              type="button"
              onClick={() => handleShiftDate(1)}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#1d1d1f] hover:bg-[#f2f2f7] active:scale-95 transition-all cursor-pointer"
              aria-label="วันถัดไป"
              title="วันถัดไป"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {!isViewingToday && (
              <button
                type="button"
                onClick={() => syncDateAndMonth(todayStr)}
                className="h-9 px-3.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-xs font-medium text-[#1d1d1f] transition-colors cursor-pointer mr-0.5"
              >
                วันนี้
              </button>
            )}
          </div>
        </section>

        {/* Main 2-Column Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: Interactive 3D Resort House Map */}
          <div className="lg:col-span-7 bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] shadow-[0_12px_40px_-16px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-[13px] sm:text-sm font-medium text-[#1d1d1f]">
                  แผนผังบ้านพัก • {formatThaiDate(selectedDate)}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#edf8f0] text-[#1d6f3a] border border-[#248a3d]/20">
                  ว่าง {availableCount}/{rooms.length} หลัง
                </span>
              </div>

              <div className="flex items-center gap-3 text-[11px] text-[#6e6e73]">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#248a3d]" />
                  ว่าง
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#d70015]/85" />
                  ไม่ว่าง
                </span>
              </div>
            </div>

            <div className="relative w-full aspect-video bg-[#e5e5ea] overflow-hidden select-none">
              <img
                src="/swan-hill-masterplan.jpg"
                alt="แผนผังบ้านพัก Swan HILL"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/10 pointer-events-none" />

              {rooms.map((room) => {
                const coords = PIN_COORDINATES[room.roomNumber] || { top: '50%', left: '50%' };
                const status = getRoomStatusOnDate(room, selectedDate);
                const isSelected = selectedRoom?.roomNumber === room.roomNumber;

                const pinColor =
                  status === 'available'
                    ? 'bg-[#248a3d]/95 text-[#fbfbfd] border-[#fbfbfd]/90'
                    : status === 'occupied'
                    ? 'bg-[#d70015]/90 text-[#fbfbfd] border-[#fbfbfd]/90'
                    : 'bg-neutral-500/95 text-[#fbfbfd] border-[#fbfbfd]/90';

                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setSelectedRoomNumber(room.roomNumber)}
                    style={{ top: coords.top, left: coords.left }}
                    className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-pointer transition-all duration-200 ${
                      isSelected ? 'scale-115 z-30' : 'hover:scale-110 z-20'
                    }`}
                    title={`บ้าน ${room.roomNumber} (${
                      status === 'available'
                        ? 'ว่าง'
                        : status === 'occupied'
                        ? 'ไม่ว่าง'
                        : 'ปิดปรับปรุง'
                    })`}
                  >
                    <span
                      className={`flex items-center justify-center h-8 min-w-8 sm:h-9 sm:min-w-9 px-2 rounded-full border-2 shadow-lg text-xs sm:text-[13px] font-semibold tracking-tight transition-all ${pinColor} ${
                        isSelected ? 'ring-4 ring-[#fbfbfd]/90 shadow-xl' : ''
                      }`}
                    >
                      {room.roomNumber}
                    </span>
                  </button>
                );
              })}

              <div className="absolute bottom-3 left-3 bg-[#fbfbfd]/85 backdrop-blur-md text-[#1d1d1f] px-3 py-1 rounded-full text-[11px] font-normal shadow-xs border border-[#fbfbfd]/70 pointer-events-none">
                แตะที่หมายเลขบ้านเพื่อดูปฏิทินวันว่างรายเดือน
              </div>
            </div>
          </div>

          {/* RIGHT: Dynamic Monthly Availability Calendar */}
          <div className="lg:col-span-5 bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] shadow-[0_12px_40px_-16px_rgba(0,0,0,0.08)] p-5 space-y-4">
            {/* Capsule House Selector */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {rooms.map((room) => {
                const isSelected = selectedRoom?.roomNumber === room.roomNumber;
                const status = getRoomStatusOnDate(room, selectedDate);
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setSelectedRoomNumber(room.roomNumber)}
                    className={`h-8 px-3 rounded-full text-xs font-medium flex items-center gap-1.5 shrink-0 transition-all cursor-pointer border ${
                      isSelected
                        ? 'bg-[#1d1d1f] text-[#fbfbfd] border-[#1d1d1f] shadow-xs'
                        : 'bg-[#f2f2f7] text-[#1d1d1f] border-transparent hover:bg-black/[0.07]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        status === 'available'
                          ? 'bg-[#30a14e]'
                          : status === 'occupied'
                          ? 'bg-[#e04850]'
                          : 'bg-neutral-400'
                      }`}
                    />
                    <span>{room.roomNumber}</span>
                  </button>
                );
              })}
            </div>

            {/* Selected House Summary */}
            {selectedRoom && (
              <div className="flex items-center justify-between gap-3 pt-1 pb-3.5 border-b border-black/[0.06]">
                <div className="flex items-center gap-3 min-w-0">
                  <HouseLogo roomNumber={selectedRoom.roomNumber} size="md" />
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-semibold text-[#1d1d1f] truncate">
                      {selectedRoom.name}
                    </h2>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#86868b] mt-0.5">
                      <span className="truncate">{selectedRoom.type}</span>
                      <span className="flex items-center gap-1 shrink-0">
                        <Users className="w-3 h-3" />
                        {selectedRoom.capacity} ท่าน
                      </span>
                    </div>
                    <p className="text-xs font-medium text-[#1d1d1f] mt-1">
                      ฿{selectedRoom.pricePerNight.toLocaleString()}
                      <span className="text-[#86868b] font-normal"> / คืน</span>
                    </p>
                  </div>
                </div>

                <span
                  className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 border ${
                    selectedRoomStatus === 'available'
                      ? 'bg-[#edf8f0] text-[#1d6f3a] border-[#248a3d]/20'
                      : selectedRoomStatus === 'occupied'
                      ? 'bg-[#fdeff0] text-[#b4232c] border-[#d70015]/15'
                      : 'bg-[#f2f2f7] text-[#6e6e73] border-black/[0.08]'
                  }`}
                >
                  {selectedRoomStatus === 'available'
                    ? 'ว่าง'
                    : selectedRoomStatus === 'occupied'
                    ? 'ไม่ว่าง'
                    : 'ปิดปรับปรุง'}
                </span>
              </div>
            )}

            {/* Month Navigator */}
            <div className="flex items-center justify-between px-1">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#1d1d1f] transition-colors cursor-pointer"
                aria-label="เดือนก่อนหน้า"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-[#1d1d1f]">
                {THAI_MONTHS_FULL[calendarMonth]} {calendarYear + 543}
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#1d1d1f] transition-colors cursor-pointer"
                aria-label="เดือนถัดไป"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* 7-Column Real Calendar Grid */}
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {WEEKDAYS_TH.map((label) => (
                <span
                  key={label}
                  className="text-[11px] font-medium text-[#86868b] py-1"
                >
                  {label}
                </span>
              ))}

              {Array.from({ length: firstWeekdayOfMonth }).map((_, idx) => (
                <div key={`empty-${idx}`} />
              ))}

              {calendarDays.map((item) => {
                let dayStyle = 'bg-[#edf8f0] text-[#1d6f3a] hover:bg-[#dff2e5]';
                if (item.status === 'occupied') {
                  dayStyle = 'bg-[#fdeff0] text-[#b4232c] hover:bg-[#f9dee0]';
                } else if (item.status === 'maintenance') {
                  dayStyle = 'bg-[#f2f2f7] text-[#86868b]';
                }
                if (item.isPast && !item.isSelected) {
                  dayStyle += ' opacity-50';
                }

                return (
                  <button
                    key={item.dateStr}
                    type="button"
                    onClick={() => setSelectedDate(item.dateStr)}
                    title={`${formatThaiDate(item.dateStr)} • ${
                      item.status === 'available'
                        ? 'ว่าง'
                        : item.status === 'occupied'
                        ? 'ไม่ว่าง'
                        : 'ปิดปรับปรุง'
                    }`}
                    className={`aspect-square rounded-full flex items-center justify-center text-xs font-medium transition-all cursor-pointer active:scale-95 ${dayStyle} ${
                      item.isSelected
                        ? 'ring-2 ring-[#1d1d1f] ring-offset-1 ring-offset-[#fbfbfd] font-semibold z-10'
                        : item.isToday
                        ? 'ring-1 ring-black/20'
                        : ''
                    }`}
                  >
                    {item.day}
                  </button>
                );
              })}
            </div>

            {/* Compact Legend */}
            <div className="pt-2 border-t border-black/[0.06] flex items-center justify-center gap-4 text-[11px] text-[#6e6e73]">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#edf8f0] border border-[#248a3d]/40" />
                ว่าง
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#fdeff0] border border-[#d70015]/35" />
                ไม่ว่าง
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-[#1d1d1f]" />
                วันที่เลือก
              </span>
            </div>
          </div>
        </section>

        {/* All 6 Houses Overview Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[15px] font-semibold text-[#1d1d1f]">
              บ้านพักทั้งหมด ({rooms.length} หลัง)
            </h2>
            <span className="text-xs text-[#86868b]">
              สถานะวันที่ {formatThaiDate(selectedDate)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {rooms.map((room) => {
              const status = getRoomStatusOnDate(room, selectedDate);
              const isSelected = selectedRoom?.roomNumber === room.roomNumber;

              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => setSelectedRoomNumber(room.roomNumber)}
                  className={`text-left w-full bg-[#fbfbfd] rounded-[24px] p-4 border transition-all cursor-pointer flex items-center justify-between gap-3 active:scale-[0.99] ${
                    isSelected
                      ? 'border-[#1d1d1f] shadow-[0_8px_28px_-12px_rgba(0,0,0,0.16)]'
                      : 'border-black/[0.06] hover:border-black/15 shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <HouseLogo roomNumber={room.roomNumber} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#1d1d1f] truncate">
                        {room.name}
                      </p>
                      <p className="text-xs text-[#86868b] truncate mt-0.5">
                        {room.type} • รองรับ {room.capacity} ท่าน
                      </p>
                      <p className="text-xs font-medium text-[#1d1d1f] mt-1">
                        ฿{room.pricePerNight.toLocaleString()}
                        <span className="text-[#86868b] font-normal"> / คืน</span>
                      </p>
                    </div>
                  </div>

                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-medium shrink-0 border ${
                      status === 'available'
                        ? 'bg-[#edf8f0] text-[#1d6f3a] border-[#248a3d]/20'
                        : status === 'occupied'
                        ? 'bg-[#fdeff0] text-[#b4232c] border-[#d70015]/15'
                        : 'bg-[#f2f2f7] text-[#6e6e73] border-black/[0.08]'
                    }`}
                  >
                    {status === 'available'
                      ? 'ว่าง'
                      : status === 'occupied'
                      ? 'ไม่ว่าง'
                      : 'ปิดปรับปรุง'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </main>

      {/* Minimal Footer */}
      <footer className="py-6 border-t border-black/[0.06] mt-4">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#86868b]">
          <span>Swan HILL Resort</span>
          <Link
            to={isAuthenticated ? '/dashboard' : '/login'}
            className="hover:text-[#1d1d1f] transition-colors"
          >
            {isAuthenticated ? 'ไปยังระบบจัดการรีสอร์ท' : 'เข้าสู่ระบบผู้ดูแล'}
          </Link>
        </div>
      </footer>
    </div>
  );
};

export default PublicHomePage;
