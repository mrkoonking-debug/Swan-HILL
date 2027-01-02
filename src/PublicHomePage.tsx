import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Calendar,
  Users,
  ArrowRight,
  MapPin,
  Phone,
  ExternalLink,
  Store,
  RotateCw,
} from 'lucide-react';
import { clearAppCacheAndReload } from './utils/cacheUtils';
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

const ROOM_SHORT_LABEL: Record<string, string> = {
  S1: 'หลังกลาง',
  S2: 'หลังกลาง',
  S3: 'หลังใหญ่',
  S4: 'หลังใหญ่',
  S5: 'บ้านแฝดซ้าย',
  S6: 'บ้านแฝดขวา',
};

const ROOM_PHOTO_MAP: Record<string, string> = {
  S1: '/rooms/cabin-medium.jpg',
  S2: '/rooms/cabin-medium.jpg',
  S3: '/rooms/cabin-large.jpg',
  S4: '/rooms/cabin-large.jpg',
  S5: '/rooms/cabin-twin.jpg',
  S6: '/rooms/cabin-twin.jpg',
};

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
  const [isClearingCache, setIsClearingCache] = useState(false);

  const handleRecache = async () => {
    setIsClearingCache(true);
    await clearAppCacheAndReload();
  };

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
    <div className="min-h-[100dvh] bg-[#f5f5f7] text-[#1d1d1f] font-['Prompt'] flex flex-col">
      {/* Permanently Fixed Minimal Glass Header (never disappears on mobile scroll) */}
      <header className="fixed top-0 inset-x-0 z-40 pt-[env(safe-area-inset-top)] bg-[#fbfbfd]/90 backdrop-blur-xl border-b border-black/[0.06] shadow-[0_2px_12px_-6px_rgba(0,0,0,0.06)]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center shrink-0">
            <img
              src="/swan-hill-dark.png"
              alt="Swan HILL"
              className="h-7 sm:h-8 w-auto object-contain"
            />
          </Link>

          {isAuthenticated && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleRecache()}
                disabled={isClearingCache}
                className="h-9 px-2.5 sm:px-3 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] active:scale-95 text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                title="ล้างแคชและโหลดข้อมูลล่าสุด (รีแคช)"
                aria-label="รีแคช"
              >
                <RotateCw className={`w-3.5 h-3.5 shrink-0 ${isClearingCache ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">รีแคช</span>
              </button>
              <Link
                to="/pos"
                className="h-9 px-3.5 rounded-full bg-[#edf8f0] hover:bg-[#dff2e5] active:scale-[0.98] text-[#1d6f3a] border border-[#248a3d]/20 text-xs sm:text-[13px] font-semibold flex items-center gap-1.5 transition-all shrink-0"
              >
                <Store className="w-3.5 h-3.5" />
                <span>POS</span>
              </Link>
              <Link
                to="/dashboard"
                className="h-9 px-3.5 sm:px-4 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.98] text-[#fbfbfd] text-xs sm:text-[13px] font-medium flex items-center gap-1.5 transition-all shadow-xs shrink-0"
              >
                <span>หน้าจัดการ</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 pt-[calc(5.25rem+env(safe-area-inset-top))] pb-7 sm:pt-[calc(6rem+env(safe-area-inset-top))] sm:pb-10 space-y-6">
        {/* Hero Title & Zero-Shift Capsule Date Control */}
        <section className="text-center space-y-4">
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#1d1d1f]">
              บ้านพัก Swan HILL
            </h1>
            <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#fbfbfd] border border-black/[0.06] text-xs font-medium text-[#515154] shadow-[0_1px_4px_rgba(0,0,0,0.03)]">
              <MapPin className="w-3.5 h-3.5 text-[#1d6f3a] shrink-0" />
              <span>บ้านบึงไม้ ต.ชะอม สระบุรี • เดินไปจุดลงทะเบียนน้ำตกโกรกอีดกได้เลย</span>
            </div>
            <p className="text-[13px] sm:text-sm text-[#86868b]">
              เลือกวันที่หรือแตะที่บ้านบนภาพเพื่อเช็ควันว่างแบบเรียลไทม์
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-full bg-[#fbfbfd] border border-black/[0.08] shadow-[0_2px_10px_rgba(0,0,0,0.04)] tabular-nums">
            <button
              type="button"
              onClick={() => handleShiftDate(-1)}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#1d1d1f] hover:bg-[#f2f2f7] active:scale-95 transition-colors cursor-pointer shrink-0"
              aria-label="วันก่อนหน้า"
              title="วันก่อนหน้า"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <label className="relative h-9 w-[148px] px-3 rounded-full hover:bg-[#f2f2f7] flex items-center justify-center gap-2 cursor-pointer transition-colors shrink-0">
              <Calendar className="w-4 h-4 text-[#6e6e73] shrink-0" />
              <span className="text-[13px] sm:text-sm font-medium text-[#1d1d1f] whitespace-nowrap tabular-nums">
                {formatThaiDate(selectedDate)}
              </span>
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
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#1d1d1f] hover:bg-[#f2f2f7] active:scale-95 transition-colors cursor-pointer shrink-0"
              aria-label="วันถัดไป"
              title="วันถัดไป"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={isViewingToday}
              onClick={() => syncDateAndMonth(todayStr)}
              className={`h-9 w-[60px] rounded-full text-xs font-medium flex items-center justify-center transition-colors shrink-0 ${
                isViewingToday
                  ? 'bg-[#edf8f0] text-[#1d6f3a] cursor-default'
                  : 'bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] cursor-pointer'
              }`}
            >
              วันนี้
            </button>
          </div>
        </section>

        {/* Main 2-Column Grid */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: Interactive 3D Resort House Map */}
          <div className="lg:col-span-7 bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] shadow-[0_12px_40px_-16px_rgba(0,0,0,0.08)] overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-black/[0.06] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-[13px] sm:text-sm font-medium text-[#1d1d1f]">
                  แผนผังบ้านพัก •{' '}
                  <span className="tabular-nums inline-block min-w-[96px]">
                    {formatThaiDate(selectedDate)}
                  </span>
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#edf8f0] text-[#1d6f3a] border border-[#248a3d]/20 tabular-nums min-w-[88px] text-center">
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
                    className={`h-8 px-3 rounded-full text-xs font-medium flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer border ${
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
                  <img
                    src={ROOM_PHOTO_MAP[selectedRoom.roomNumber] || '/rooms/cabin-medium.jpg'}
                    alt={`บ้าน ${selectedRoom.roomNumber}`}
                    className="w-14 h-12 rounded-[14px] object-cover border border-black/[0.06] shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-[15px] font-semibold text-[#1d1d1f] whitespace-nowrap">
                        บ้าน {selectedRoom.roomNumber}
                      </h2>
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#f2f2f7] text-[#6e6e73] truncate">
                        {ROOM_SHORT_LABEL[selectedRoom.roomNumber] || selectedRoom.type}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#86868b] mt-0.5 tabular-nums">
                      <span className="flex items-center gap-1 shrink-0">
                        <Users className="w-3 h-3" />
                        {selectedRoom.capacity} ท่าน
                      </span>
                      <span>•</span>
                      <span className="font-medium text-[#1d1d1f]">
                        ฿{selectedRoom.pricePerNight.toLocaleString()}
                        <span className="text-[#86868b] font-normal"> / คืน</span>
                      </span>
                    </div>
                  </div>
                </div>

                <span
                  className={`px-3 py-1 rounded-full text-xs font-medium shrink-0 border min-w-[68px] text-center ${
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
                className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#1d1d1f] transition-colors cursor-pointer shrink-0"
                aria-label="เดือนก่อนหน้า"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-semibold text-[#1d1d1f] tabular-nums min-w-[140px] text-center">
                {THAI_MONTHS_FULL[calendarMonth]} {calendarYear + 543}
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#1d1d1f] transition-colors cursor-pointer shrink-0"
                aria-label="เดือนถัดไป"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* 7-Column Real Calendar Grid (fixed min-height to prevent height jump) */}
            <div className="grid grid-cols-7 gap-1.5 text-center min-h-[264px] content-start tabular-nums">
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
                    className={`aspect-square rounded-full flex items-center justify-center text-xs font-medium transition-colors cursor-pointer active:scale-95 tabular-nums ${dayStyle} ${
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

        {/* All 6 Houses Minimal Overview Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[15px] font-semibold text-[#1d1d1f]">
              บ้านพักทั้งหมด ({rooms.length} หลัง)
            </h2>
            <span className="text-xs text-[#86868b] tabular-nums">
              สถานะวันที่ {formatThaiDate(selectedDate)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {rooms.map((room) => {
              const status = getRoomStatusOnDate(room, selectedDate);
              const isSelected = selectedRoom?.roomNumber === room.roomNumber;
              const photoSrc = ROOM_PHOTO_MAP[room.roomNumber] || '/rooms/cabin-medium.jpg';

              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => setSelectedRoomNumber(room.roomNumber)}
                  className={`text-left w-full bg-[#fbfbfd] rounded-[24px] overflow-hidden border transition-all cursor-pointer flex flex-col active:scale-[0.99] ${
                    isSelected
                      ? 'ring-2 ring-[#1d1d1f]/85 border-transparent shadow-[0_12px_32px_-14px_rgba(0,0,0,0.16)]'
                      : 'border-black/[0.06] hover:border-black/15 shadow-[0_4px_20px_-14px_rgba(0,0,0,0.08)]'
                  }`}
                >
                  <div className="relative aspect-[16/10] w-full bg-[#e5e5ea] overflow-hidden">
                    <img
                      src={photoSrc}
                      alt={`บ้าน ${room.roomNumber} Swan HILL`}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#fbfbfd]/88 backdrop-blur-md text-[#1d1d1f] text-xs font-semibold border border-white/70 shadow-xs">
                      บ้าน {room.roomNumber}
                    </span>
                    <span
                      className={`absolute top-3 right-3 px-3 py-1 rounded-full text-[11px] font-medium backdrop-blur-md border min-w-[64px] text-center shadow-xs ${
                        status === 'available'
                          ? 'bg-[#edf8f0]/92 text-[#1d6f3a] border-[#248a3d]/25'
                          : status === 'occupied'
                          ? 'bg-[#fdeff0]/92 text-[#b4232c] border-[#d70015]/20'
                          : 'bg-[#f2f2f7]/92 text-[#6e6e73] border-black/[0.08]'
                      }`}
                    >
                      {status === 'available'
                        ? 'ว่าง'
                        : status === 'occupied'
                        ? 'ไม่ว่าง'
                        : 'ปิดปรับปรุง'}
                    </span>
                  </div>

                  <div className="p-4 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-[#1d1d1f] whitespace-nowrap">
                          {ROOM_SHORT_LABEL[room.roomNumber] || room.type}
                        </p>
                      </div>
                      <p className="text-xs text-[#86868b] mt-0.5 tabular-nums flex items-center gap-1">
                        <Users className="w-3 h-3 shrink-0" />
                        <span>รองรับ {room.capacity} ท่าน</span>
                      </p>
                    </div>
                    <p className="text-sm font-semibold text-[#1d1d1f] tabular-nums shrink-0">
                      ฿{room.pricePerNight.toLocaleString()}
                      <span className="text-xs text-[#86868b] font-normal"> / คืน</span>
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Location USP, Contact & FAQ Section (Apple-minimal + SEO/GEO facts) */}
        <section className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] shadow-[0_12px_40px_-16px_rgba(0,0,0,0.06)] p-5 sm:p-7 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a] text-[11px] font-medium border border-[#248a3d]/20">
                <MapPin className="w-3 h-3" />
                ทำเลดีที่สุดสำหรับสายเดินป่า
              </span>
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-[#1d1d1f]">
                เดินจากบ้านพักถึงจุดลงทะเบียนน้ำตกโกรกอีดกได้เลย
              </h2>
              <p className="text-[13px] text-[#6e6e73] leading-relaxed">
                ตั้งอยู่ในหมู่บ้านบึงไม้ ต.ชะอม อ.แก่งคอย จ.สระบุรี ใกล้จุดลงทะเบียนและจุดรถรับส่งขึ้นน้ำตกโกรกอีดกแบบเดินเท้าถึง
                ตื่นเช้ามารอรถได้สบายไม่ต้องวนหาที่จอด ลงเขาเสร็จเดินกลับอาบน้ำพักผ่อนและสั่งหมูกระทะส่งถึงหน้าบ้านได้ทันที
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <a
                href="tel:0813330474"
                className="h-10 px-5 rounded-full bg-[#1d1d1f] hover:bg-black active:scale-[0.98] text-[#fbfbfd] text-xs font-medium inline-flex items-center gap-2 transition-all shadow-xs"
              >
                <Phone className="w-3.5 h-3.5" />
                <span className="tabular-nums">โทรสอบถาม 081-333-0474</span>
              </a>
              <a
                href="https://www.google.com/maps/search/?api=1&query=%E0%B8%88%E0%B8%B8%E0%B8%94%E0%B8%A5%E0%B8%87%E0%B8%97%E0%B8%B0%E0%B9%80%E0%B8%9A%E0%B8%B5%E0%B8%A2%E0%B8%99%E0%B8%99%E0%B9%89%E0%B8%B3%E0%B8%95%E0%B8%81%E0%B9%82%E0%B8%81%E0%B8%A3%E0%B8%81%E0%B8%AD%E0%B8%B5%E0%B8%94%E0%B8%81+%E0%B8%9A%E0%B9%89%E0%B8%B2%E0%B8%99%E0%B8%9A%E0%B8%B6%E0%B8%87%E0%B9%84%E0%B8%A1%E0%B9%89+%E0%B8%8A%E0%B8%B0%E0%B8%AD%E0%B8%A1+%E0%B8%AA%E0%B8%A3%E0%B8%B0%E0%B8%9A%E0%B8%B8%E0%B8%A3%E0%B8%B5"
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-4 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] active:scale-[0.98] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1.5 transition-all"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#6e6e73]" />
                <span>เปิดแผนที่ Google Maps</span>
              </a>
            </div>
          </div>

          <div className="pt-5 border-t border-black/[0.06] space-y-3">
            <h3 className="text-sm font-semibold text-[#1d1d1f]">คำถามที่พบบ่อย</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-[20px] bg-[#f5f5f7] p-4 space-y-1">
                <p className="text-[13px] font-semibold text-[#1d1d1f]">
                  อยู่ใกล้น้ำตกโกรกอีดกแค่ไหน?
                </p>
                <p className="text-xs text-[#6e6e73] leading-relaxed">
                  อยู่ในบ้านบึงไม้ ต.ชะอม ใกล้จุดลงทะเบียนและจุดขึ้นรถไปน้ำตกโกรกอีดก สามารถเดินจากบ้านพักไปขึ้นรถได้เลย
                </p>
              </div>
              <div className="rounded-[20px] bg-[#f5f5f7] p-4 space-y-1">
                <p className="text-[13px] font-semibold text-[#1d1d1f]">
                  บ้านพักมีกี่แบบ ราคาเท่าไหร่?
                </p>
                <p className="text-xs text-[#6e6e73] leading-relaxed tabular-nums">
                  มี 6 หลัง 3 แบบ: บ้านแฝด S5–S6 (1,000.-/2 ท่าน), หลังกลาง S1–S2 (1,200.-/2 ท่าน), หลังใหญ่ S3–S4 (1,500.-/4 ท่าน)
                </p>
              </div>
              <div className="rounded-[20px] bg-[#f5f5f7] p-4 space-y-1">
                <p className="text-[13px] font-semibold text-[#1d1d1f]">
                  มีบริการอาหารหรือหมูกระทะไหม?
                </p>
                <p className="text-xs text-[#6e6e73] leading-relaxed tabular-nums">
                  มีบริการสั่งหมูกระทะส่งถึงหน้าบ้านพัก (ชุดเล็ก 350.- / ชุดใหญ่ 500.-) พร้อมเต็นท์และโต๊ะนั่งชิลทุกหลัง
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Minimal Footer with Discreet Admin Login Link */}
      <footer className="py-6 border-t border-black/[0.06] mt-4">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#86868b]">
          <span>Swan HILL Resort</span>
          <Link
            to={isAuthenticated ? '/dashboard' : '/login'}
            className="text-[11px] text-[#86868b]/80 hover:text-[#1d1d1f] transition-colors"
          >
            {isAuthenticated ? 'ไปยังระบบจัดการรีสอร์ท' : 'เข้าสู่ระบบผู้ดูแล'}
          </Link>
        </div>
      </footer>
    </div>
  );
};

export default PublicHomePage;
