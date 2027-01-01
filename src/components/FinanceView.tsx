import React, { useState } from 'react';
import {
  DollarSign,
  TrendingUp,
  Calendar,
  Sun,
  Moon,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { Booking, TimeRangeFilter } from '../types/pms';
import {
  formatLocalDate,
  formatThaiDate,
  shiftDateStr,
  THAI_MONTHS_FULL,
} from '../utils/dateUtils';
import { LiquidSegmentedControl } from './LiquidSegmentedControl';

interface FinanceViewProps {
  bookings: Booking[];
}

const formatMonthThai = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return `${THAI_MONTHS_FULL[m - 1] || ''} ${y + 543}`;
};

export const FinanceView: React.FC<FinanceViewProps> = ({ bookings }) => {
  const now = new Date();
  const todayStr = formatLocalDate(now);
  const yesterdayStr = shiftDateStr(todayStr, -1);
  const currentMonthPrefix = todayStr.slice(0, 7); // "YYYY-MM"
  const currentYearPrefix = todayStr.slice(0, 4);  // "YYYY"
  const thaiYear = now.getFullYear() + 543;

  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('daily');
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthPrefix);

  const activeBookings = bookings.filter(b => !b.deletedAt && b.status !== 'cancelled');

  // Filter bookings based on time range & selected date/month
  const filteredBookings = activeBookings.filter(b => {
    if (timeRange === 'daily') {
      const hasDateTx = b.transactions?.some(t => t.paidAt && t.paidAt.slice(0, 10) === selectedDate);
      return b.checkInDate === selectedDate || hasDateTx;
    }
    if (timeRange === 'monthly') {
      const hasMonthTx = b.transactions?.some(t => t.paidAt && t.paidAt.slice(0, 7) === selectedMonth);
      return b.checkInDate.startsWith(selectedMonth) || hasMonthTx;
    }
    // yearly
    return b.checkInDate.startsWith(currentYearPrefix);
  });

  // Calculate revenue for the selected range
  const totalReceived = filteredBookings.reduce((sum, b) => {
    if (timeRange === 'daily') {
      const dateTxSum = b.transactions
        ?.filter(t => t.paidAt && t.paidAt.slice(0, 10) === selectedDate)
        .reduce((s, t) => s + t.amount, 0);
      if (dateTxSum && dateTxSum > 0) return sum + dateTxSum;
      return sum + (b.checkInDate === selectedDate ? b.paidAmount : 0);
    }
    if (timeRange === 'monthly') {
      const monthTxSum = b.transactions
        ?.filter(t => t.paidAt && t.paidAt.slice(0, 7) === selectedMonth)
        .reduce((s, t) => s + t.amount, 0);
      if (monthTxSum && monthTxSum > 0) return sum + monthTxSum;
      return sum + (b.checkInDate.startsWith(selectedMonth) ? b.paidAmount : 0);
    }
    return sum + b.paidAmount;
  }, 0);

  const totalBookingsCount = filteredBookings.length;

  // Paid bookings list for the selected period
  const paidBookings = filteredBookings.filter(b => b.paidAmount > 0);

  const periodLabel =
    timeRange === 'daily'
      ? selectedDate === todayStr
        ? `วันนี้ (${formatThaiDate(selectedDate)})`
        : selectedDate === yesterdayStr
        ? `เมื่อวาน (${formatThaiDate(selectedDate)})`
        : formatThaiDate(selectedDate)
      : timeRange === 'monthly'
      ? formatMonthThai(selectedMonth)
      : `ทั้งปี ${thaiYear}`;

  return (
    <div className="space-y-4 pb-28 md:pb-8 font-['Prompt']">
      {/* Time Range Filter Bar */}
      <div className="bg-white p-3.5 md:p-4 rounded-[24px] border border-black/[0.06] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base md:text-lg font-semibold text-[#1d1d1f] flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-emerald-600" />
            <span>สรุปยอดรายรับของรีสอร์ท Swan HILL</span>
          </h2>
          <p className="text-xs text-[#86868b] mt-0.5 font-normal">เลือกดูยอดเงินแบบ รายวัน / รายเดือน / รายปี</p>
        </div>

        {/* Sliding Capsule Filter Tabs */}
        <div className="w-full sm:w-auto min-w-0">
          <LiquidSegmentedControl<TimeRangeFilter>
            options={[
              { value: 'daily', label: 'รายวัน', icon: <Sun className="w-3.5 h-3.5" /> },
              { value: 'monthly', label: 'รายเดือน', icon: <Moon className="w-3.5 h-3.5" /> },
              { value: 'yearly', label: 'รายปี', icon: <BarChart3 className="w-3.5 h-3.5" /> },
            ]}
            value={timeRange}
            onChange={(val) => setTimeRange(val)}
            variant="light"
            size="md"
            fullWidth
            className="w-full sm:w-auto"
          />
        </div>
      </div>

      {/* Date / Month Picker Bar for Historical Lookup */}
      {timeRange === 'daily' && (
        <div className="bg-white p-3 rounded-2xl border border-black/[0.06] shadow-2xs flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#1d1d1f] inline-flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-emerald-600" />
            <span>ดูยอดรายวัน: {periodLabel}</span>
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedDate(shiftDateStr(selectedDate, -1))}
              className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] flex items-center justify-center cursor-pointer"
              title="วันก่อนหน้า"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(yesterdayStr)}
              className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                selectedDate === yesterdayStr
                  ? 'bg-[#1d1d1f] text-white'
                  : 'bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f]'
              }`}
            >
              เมื่อวาน
            </button>
            <button
              type="button"
              onClick={() => setSelectedDate(todayStr)}
              className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                selectedDate === todayStr
                  ? 'bg-[#1d1d1f] text-white'
                  : 'bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f]'
              }`}
            >
              วันนี้
            </button>
            <button
              type="button"
              disabled={selectedDate >= todayStr}
              onClick={() => setSelectedDate(shiftDateStr(selectedDate, 1))}
              className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              title="วันถัดไป"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <input
              type="date"
              max={todayStr}
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="h-8 px-3 rounded-full bg-[#f2f2f7] border border-transparent focus:bg-white focus:border-black/15 text-xs font-medium text-[#1d1d1f] outline-none"
            />
          </div>
        </div>
      )}

      {timeRange === 'monthly' && (
        <div className="bg-white p-3 rounded-2xl border border-black/[0.06] shadow-2xs flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[#1d1d1f] inline-flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-emerald-600" />
            <span>ดูยอดรายเดือน: {periodLabel}</span>
          </span>
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => {
              if (e.target.value) setSelectedMonth(e.target.value);
            }}
            className="h-8 px-3 rounded-full bg-[#f2f2f7] border border-transparent focus:bg-white focus:border-black/15 text-xs font-medium text-[#1d1d1f] outline-none"
          />
        </div>
      )}

      {/* 2 Big Number Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <div className="bg-[#edf8f0] p-4 sm:p-5 rounded-[24px] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.06)]">
          <p className="text-xs font-medium text-[#1d6f3a]">
            ยอดเงินที่ได้รับ • {periodLabel}
          </p>
          <h3 className="text-2xl md:text-3xl font-bold text-[#104724] mt-1 tabular-nums">
            ฿{totalReceived.toLocaleString()}
          </h3>
          <p className="text-xs text-[#1d6f3a]/80 font-normal mt-2 flex items-center gap-1.5">
            <TrendingUp className="w-4 h-4 text-[#1d6f3a]" /> ยอดเงินเข้าบัญชีตามการชำระจริงของช่วงเวลาที่เลือก
          </p>
        </div>

        <div className="bg-white border border-black/[0.06] p-4 sm:p-5 rounded-[24px] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.06)]">
          <p className="text-xs font-medium text-[#86868b]">
            จำนวนห้องที่จอง • {periodLabel}
          </p>
          <h3 className="text-2xl md:text-3xl font-bold text-[#1d1d1f] mt-1 tabular-nums">
            {totalBookingsCount} <span className="text-base text-[#86868b] font-normal">ห้อง</span>
          </h3>
          <p className="text-xs text-[#86868b] font-normal mt-2">
            จำนวนรายการเข้าพักหรือรับเงินในช่วงเวลาที่เลือก
          </p>
        </div>
      </div>

      {/* Transaction List */}
      <div className="bg-white rounded-[24px] border border-black/[0.06] shadow-[0_4px_20px_-14px_rgba(0,0,0,0.06)] p-4">
        <h3 className="text-xs sm:text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2">
          <Calendar className="w-4 h-4 text-emerald-600" />
          <span>ประวัติรายการรับเงิน • {periodLabel} ({paidBookings.length} รายการ)</span>
        </h3>

        {paidBookings.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400 font-normal">
            ไม่มีรายการรับเงินใน{periodLabel}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {paidBookings.map((b) => (
              <div key={b.id} className="py-2.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs sm:text-sm font-medium text-slate-900">{b.guestName}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    บ้าน <b className="text-slate-800 font-semibold">{b.roomNumber}</b> &bull; เข้าพัก {formatThaiDate(b.checkInDate)} - {formatThaiDate(b.checkOutDate)}
                  </p>
                </div>

                <div className="text-right">
                  <span className="text-xs sm:text-sm font-bold text-emerald-700">
                    +฿{b.paidAmount.toLocaleString()}
                  </span>
                  <span className="text-[10px] font-medium text-emerald-600 flex items-center justify-end gap-1 mt-0.5">
                    <CheckCircle2 className="w-3 h-3 text-emerald-500" /> 
                    {b.paymentStatus === 'paid' ? 'ชำระครบแล้ว' : 'มัดจำแล้ว'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
