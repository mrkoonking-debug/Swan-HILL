import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Lock,
  Minus,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { formatLocalDate, formatThaiDate } from '../../utils/dateUtils';
import {
  closePosShift,
  deletePosShift,
  openPosShift,
  round2,
  subscribeToPosDailySummary,
  subscribeToPosShifts,
  updatePosShift,
} from '../services/posFirestore';
import type { PosDailySummary, PosSale, PosShift } from '../types';

interface PosShiftViewProps {
  todaySales: PosSale[];
  userName: string;
}

const formatMoney = (val: number): string =>
  val.toLocaleString('th-TH', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

const formatTime = (iso?: string): string => {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const THAI_DENOMS = [1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;

const createEmptyDenoms = (): Record<number, number> => ({
  1000: 0,
  500: 0,
  100: 0,
  50: 0,
  20: 0,
  10: 0,
  5: 0,
  2: 0,
  1: 0,
});

export const PosShiftView: React.FC<PosShiftViewProps> = ({
  todaySales,
  userName,
}) => {
  const todayKey = formatLocalDate(new Date());
  const [dailySummary, setDailySummary] = useState<PosDailySummary | null>(null);
  const [shifts, setShifts] = useState<PosShift[]>([]);

  const [openingFloatInput, setOpeningFloatInput] = useState('1000');
  const [isOpening, setIsOpening] = useState(false);

  const [countedCashInput, setCountedCashInput] = useState('');
  const [showDenomCounter, setShowDenomCounter] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, number>>(
    createEmptyDenoms
  );

  const denomTotal = useMemo(
    () =>
      round2(
        THAI_DENOMS.reduce((sum, d) => sum + d * (denomCounts[d] || 0), 0)
      ),
    [denomCounts]
  );

  const updateDenomCount = (denom: number, nextCount: number) => {
    const clean = Math.max(0, Math.floor(Number.isNaN(nextCount) ? 0 : nextCount));
    setDenomCounts((prev) => {
      const updated = { ...prev, [denom]: clean };
      const sum = round2(
        THAI_DENOMS.reduce((acc, d) => acc + d * (updated[d] || 0), 0)
      );
      setCountedCashInput(String(sum));
      return updated;
    });
  };

  const resetDenomCounts = () => {
    setDenomCounts(createEmptyDenoms());
    setCountedCashInput('');
  };
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [isClosing, setIsClosing] = useState(false);

  // Edit / Delete / Expand shift state
  const [expandedShiftId, setExpandedShiftId] = useState<string | null>(null);
  const [editShiftTarget, setEditShiftTarget] = useState<PosShift | null>(null);
  const [editShiftFloat, setEditShiftFloat] = useState('');
  const [editShiftCounted, setEditShiftCounted] = useState('');
  const [isSavingShiftEdit, setIsSavingShiftEdit] = useState(false);
  const [deleteShiftTarget, setDeleteShiftTarget] = useState<PosShift | null>(null);
  const [isDeletingShift, setIsDeletingShift] = useState(false);

  // Toast
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ type, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(() => {
    const unsubSummary = subscribeToPosDailySummary(todayKey, setDailySummary);
    const unsubShifts = subscribeToPosShifts(setShifts, 30);
    return () => {
      unsubSummary();
      unsubShifts();
    };
  }, [todayKey]);

  const activeOpenShift = useMemo(
    () => shifts.find((s) => s.status === 'open') || null,
    [shifts]
  );

  const closedShifts = useMemo(
    () => shifts.filter((s) => s.status === 'closed'),
    [shifts]
  );

  // Breakdown from todaySales + dailySummary
  const calc = useMemo(() => {
    let grossCashSales = 0;
    let voidedCashSales = 0;
    let fallbackTransferSales = 0;
    let fallbackCreditSales = 0;

    todaySales.forEach((s) => {
      if (s.paymentMethod === 'cash') {
        grossCashSales += s.totalAmount;
        if (s.status === 'voided') voidedCashSales += s.totalAmount;
      } else if (s.paymentMethod === 'transfer' && s.status === 'completed') {
        fallbackTransferSales += s.totalAmount;
      } else if (s.paymentMethod === 'credit' && s.status === 'completed') {
        fallbackCreditSales += s.totalAmount;
      }
    });

    const netCashSales = round2(
      dailySummary?.cashSales ?? grossCashSales - voidedCashSales
    );
    const transferSales = round2(
      dailySummary?.transferSales ?? fallbackTransferSales
    );
    const creditSales = round2(
      dailySummary?.creditSales ?? fallbackCreditSales
    );
    const debtRepaidCash = round2(dailySummary?.debtRepaidCash ?? 0);
    const debtRepaidTransfer = round2(dailySummary?.debtRepaidTransfer ?? 0);
    const debtRepaidWage = round2(dailySummary?.debtRepaidWage ?? 0);
    const cashExpenses = round2(dailySummary?.cashExpenses ?? 0);
    const cashStockIn = round2(dailySummary?.cashStockIn ?? 0);
    const cashCapitalIn = round2(dailySummary?.cashCapitalIn ?? 0);
    const cashCapitalOut = round2(dailySummary?.cashCapitalOut ?? 0);
    const cashReimbursed = round2(dailySummary?.cashReimbursed ?? 0);
    const cashTransferIn = round2(dailySummary?.cashTransferIn ?? 0);
    const cashTransferOut = round2(dailySummary?.cashTransferOut ?? 0);
    const openingFloat = round2(activeOpenShift?.openingFloat ?? 0);

    // STRICT: Expected Cash includes ALL cash in/out recorded in daily summary (wage deduction excluded)
    const expectedCash = round2(
      openingFloat +
        netCashSales +
        debtRepaidCash +
        cashCapitalIn +
        cashReimbursed +
        cashTransferIn -
        cashExpenses -
        cashStockIn -
        cashCapitalOut -
        cashTransferOut
    );
    const totalTransferToday = round2(transferSales + debtRepaidTransfer);

    return {
      grossCashSales: round2(grossCashSales),
      voidedCashSales: round2(voidedCashSales),
      netCashSales,
      transferSales,
      creditSales,
      debtRepaidCash,
      debtRepaidTransfer,
      debtRepaidWage,
      cashExpenses,
      cashStockIn,
      cashCapitalIn,
      cashCapitalOut,
      cashReimbursed,
      cashTransferIn,
      cashTransferOut,
      totalTransferToday,
      openingFloat,
      expectedCash,
    };
  }, [todaySales, dailySummary, activeOpenShift]);

  const countedNum =
    countedCashInput.trim() === '' ? NaN : Number(countedCashInput);
  const cashDiff = !Number.isNaN(countedNum)
    ? round2(countedNum - calc.expectedCash)
    : null;

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = Number(openingFloatInput);
    if (Number.isNaN(val) || val < 0) {
      showToast('err', 'กรุณากรอกเงินทอนตั้งต้นที่ถูกต้อง');
      return;
    }
    setIsOpening(true);
    try {
      await openPosShift({ openingFloat: val, userName });
      setCountedCashInput('');
      showToast('ok', `เปิดกะเรียบร้อย • เงินทอนตั้งต้น ฿${formatMoney(val)}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เปิดกะไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsOpening(false);
    }
  };

  const openEditShiftModal = (shift: PosShift) => {
    setEditShiftTarget(shift);
    setEditShiftFloat(String(shift.openingFloat));
    setEditShiftCounted(
      shift.countedCash !== undefined ? String(shift.countedCash) : ''
    );
  };

  const handleConfirmEditShift = async () => {
    if (!editShiftTarget) return;
    const floatVal = Number(editShiftFloat);
    if (Number.isNaN(floatVal) || floatVal < 0) {
      showToast('err', 'กรุณากรอกเงินทอนตั้งต้นที่ถูกต้อง');
      return;
    }
    const countedVal =
      editShiftTarget.status === 'closed' ? Number(editShiftCounted) : undefined;
    if (
      editShiftTarget.status === 'closed' &&
      (countedVal === undefined || Number.isNaN(countedVal) || countedVal < 0)
    ) {
      showToast('err', 'กรุณากรอกเงินสดที่นับได้จริงที่ถูกต้อง');
      return;
    }
    setIsSavingShiftEdit(true);
    try {
      await updatePosShift(editShiftTarget, {
        openingFloat: floatVal,
        ...(countedVal !== undefined ? { countedCash: countedVal } : {}),
      });
      setEditShiftTarget(null);
      showToast('ok', 'แก้ไขข้อมูลกะเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'แก้ไขข้อมูลกะไม่สำเร็จ'
      );
    } finally {
      setIsSavingShiftEdit(false);
    }
  };

  const handleConfirmDeleteShift = async () => {
    if (!deleteShiftTarget) return;
    setIsDeletingShift(true);
    try {
      await deletePosShift(deleteShiftTarget.id);
      setDeleteShiftTarget(null);
      showToast('ok', 'ลบประวัติกะเรียบร้อย (ไม่กระทบยอดขายหรือสต็อก)');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบกะไม่สำเร็จ'
      );
    } finally {
      setIsDeletingShift(false);
    }
  };

  const handleCopyShiftLineSummary = async (shift: PosShift) => {
    const snap = shift.summarySnapshot;
    const isClosed = shift.status === 'closed';
    const totalSales = isClosed
      ? round2(snap?.totalSales ?? 0)
      : round2(
          dailySummary?.totalSales ??
            calc.netCashSales + calc.transferSales + calc.creditSales
        );
    const cashSales = isClosed ? round2(snap?.cashSales ?? 0) : calc.netCashSales;
    const transferSales = isClosed
      ? round2(snap?.transferSales ?? 0)
      : calc.transferSales;
    const creditSales = isClosed
      ? round2(snap?.creditSales ?? 0)
      : calc.creditSales;
    const debtCash = isClosed
      ? round2(snap?.debtRepaidCash ?? 0)
      : calc.debtRepaidCash;
    const debtTransfer = isClosed
      ? round2(snap?.debtRepaidTransfer ?? 0)
      : calc.debtRepaidTransfer;
    const expected = isClosed ? round2(shift.expectedCash) : calc.expectedCash;
    const counted = isClosed ? round2(shift.countedCash ?? 0) : null;
    const diff = isClosed ? round2(shift.cashDiff ?? 0) : null;

    const lines = [
      `📊 สรุป${isClosed ? 'ปิดกะ' : 'ยอดระหว่างกะ'} Swan HILL มินิมาร์ท`,
      `วันที่: ${formatThaiDate(shift.dateKey)} (${formatTime(shift.openedAt)}${
        isClosed ? ` - ${formatTime(shift.closedAt)}` : ''
      } น.)`,
      '------------------------------',
      `• ยอดขายรวม: ฿${formatMoney(totalSales)}`,
      `  - เงินสด: ฿${formatMoney(cashSales)}`,
      `  - โอนเข้าบัญชี: ฿${formatMoney(transferSales)}`,
      `  - ลงบิลลูกหนี้: ฿${formatMoney(creditSales)}`,
      `• รับชำระหนี้เก่า: ฿${formatMoney(round2(debtCash + debtTransfer))} (สด ฿${formatMoney(
        debtCash
      )} / โอน ฿${formatMoney(debtTransfer)})`,
      '------------------------------',
      `• เงินทอนตั้งต้น: ฿${formatMoney(shift.openingFloat)}`,
      `• เงินสดควรมีในเก๊ะ: ฿${formatMoney(expected)}`,
      ...(counted !== null && diff !== null
        ? [
            `• เงินสดนับได้จริง: ฿${formatMoney(counted)} (${
              diff === 0
                ? 'ตรงพอดี ฿0'
                : diff > 0
                ? `เกิน +฿${formatMoney(diff)}`
                : `ขาด -฿${formatMoney(Math.abs(diff))}`
            })`,
          ]
        : []),
      `ผู้บันทึก: ${shift.closedBy || userName}`,
    ];
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    showToast('ok', 'คัดลอกสรุปยอดกะสำหรับส่ง LINE แล้ว');
  };

  const handleConfirmCloseShift = async () => {
    if (!activeOpenShift) return;
    if (Number.isNaN(countedNum) || countedNum < 0) {
      showToast('err', 'กรุณากรอกเงินสดที่นับได้จริง');
      return;
    }
    setIsClosing(true);
    try {
      await closePosShift({
        shift: activeOpenShift,
        expectedCash: calc.expectedCash,
        countedCash: countedNum,
        summarySnapshot: {
          dateKey: todayKey,
          cashSales: calc.netCashSales,
          transferSales: calc.transferSales,
          creditSales: calc.creditSales,
          debtRepaidCash: calc.debtRepaidCash,
          debtRepaidTransfer: calc.debtRepaidTransfer,
          debtRepaidWage: calc.debtRepaidWage,
          cashExpenses: calc.cashExpenses,
          cashStockIn: calc.cashStockIn,
          cashCapitalIn: calc.cashCapitalIn,
          cashCapitalOut: calc.cashCapitalOut,
          cashReimbursed: calc.cashReimbursed,
          cashTransferIn: calc.cashTransferIn,
          cashTransferOut: calc.cashTransferOut,
          totalSales: round2(
            dailySummary?.totalSales ??
              calc.netCashSales + calc.transferSales + calc.creditSales
          ),
        },
        closedBy: userName,
      });
      setConfirmCloseOpen(false);
      setCountedCashInput('');
      setDenomCounts(createEmptyDenoms());
      setShowDenomCounter(false);
      showToast('ok', 'ปิดกะและบันทึกยอดเรียบร้อย');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ปิดกะไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsClosing(false);
    }
  };

  return (
    <div className="space-y-4 font-['Prompt'] pb-24 md:pb-10">
      {/* Top Day Summary KPIs — Clean White Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#0D9488]" />
            <span>เงินสดที่ควรมีในลิ้นชัก</span>
          </p>
          <p className="text-2xl font-extrabold text-[#0F766E] mt-1">
            ฿{formatMoney(calc.expectedCash)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
            <span>ยอดโอนวันนี้ (ขาย + รับหนี้)</span>
          </p>
          <p className="text-2xl font-extrabold text-[#1D4ED8] mt-1">
            ฿{formatMoney(calc.totalTransferToday)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#D97706]" />
            <span>ยอดลงบิลใหม่วันนี้</span>
          </p>
          <p className="text-2xl font-extrabold text-[#B45309] mt-1">
            ฿{formatMoney(calc.creditSales)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
            <span>รับชำระหนี้เก่าวันนี้</span>
          </p>
          <p className="text-2xl font-extrabold text-[#15803D] mt-1">
            ฿{formatMoney(calc.debtRepaidCash + calc.debtRepaidTransfer)}
          </p>
          {calc.debtRepaidWage > 0 && (
            <p className="text-[10.5px] text-[#6D28D9] font-medium mt-0.5">
              + หักค่าแรง ฿{formatMoney(calc.debtRepaidWage)} (ไม่เข้าเก๊ะ)
            </p>
          )}
        </div>
      </div>

      {/* Open Shift Card OR Active Shift Closing Card */}
      {!activeOpenShift ? (
        <form
          onSubmit={handleOpenShift}
          className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] p-5 shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)] space-y-4 max-w-xl"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-[#edf8f0] text-[#1d6f3a] flex items-center justify-center shrink-0">
              <Play className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#1d1d1f]">
                เปิดกะการทำงาน ({formatThaiDate(todayKey)})
              </h2>
              <p className="text-xs text-[#6e6e73]">
                ระบุเงินทอนตั้งต้นที่มีอยู่ในลิ้นชักตอนเริ่มกะ
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-[#6e6e73]">
              เงินทอนตั้งต้นในลิ้นชัก (บาท)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={openingFloatInput}
              onChange={(e) => setOpeningFloatInput(e.target.value)}
              className="w-full h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-base font-bold text-right tabular-nums outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {closedShifts[0]?.countedCash !== undefined && (
                <button
                  type="button"
                  onClick={() =>
                    setOpeningFloatInput(String(closedShifts[0].countedCash))
                  }
                  className="h-7 px-3 rounded-full bg-[#EBF8F6] hover:bg-[#D4F0EB] text-[#0F766E] text-xs font-semibold tabular-nums cursor-pointer"
                >
                  ยอดปิดกะล่าสุด ฿{formatMoney(closedShifts[0].countedCash)}
                </button>
              )}
              {[0, 500, 1000, 1500, 2000].map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setOpeningFloatInput(String(v))}
                  className="h-7 px-3 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-xs font-medium tabular-nums cursor-pointer"
                >
                  ฿{v.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={isOpening}
            className="w-full h-13 rounded-full bg-[#0D9488] hover:bg-[#0F766E] text-white text-base font-bold cursor-pointer disabled:opacity-50 shadow-xs"
          >
            {isOpening ? 'กำลังเปิดกะ...' : 'เปิดกะการทำงาน'}
          </button>
        </form>
      ) : (
        <div className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] p-5 shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)] space-y-4 max-w-2xl">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-[#edf8f0] text-[#1d6f3a] flex items-center justify-center shrink-0">
                <Clock className="w-4.5 h-4.5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#1d1d1f]">
                  กะที่กำลังเปิดอยู่ ({formatThaiDate(activeOpenShift.dateKey)})
                </h2>
                <p className="text-xs text-[#6e6e73]">
                  เปิดกะเมื่อ {formatTime(activeOpenShift.openedAt)} น.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyShiftLineSummary(activeOpenShift)}
                className="h-8 px-3 rounded-full bg-[#edf8f0] hover:bg-[#dff2e5] text-[#1d6f3a] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                title="คัดลอกสรุปยอดวันนี้ส่ง LINE"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>ส่ง LINE</span>
              </button>
              <button
                type="button"
                onClick={() => openEditShiftModal(activeOpenShift)}
                className="h-8 px-3 rounded-full bg-[#eef5ff] hover:bg-[#dbeafe] text-[#1d4ed8] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                title="แก้ไขเงินทอนตั้งต้น"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>แก้เงินทอน</span>
              </button>
              <button
                type="button"
                onClick={() => setDeleteShiftTarget(activeOpenShift)}
                className="w-8 h-8 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] flex items-center justify-center cursor-pointer"
                title="ยกเลิกกะนี้"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <span className="px-3 py-1 rounded-full bg-[#edf8f0] text-[#1d6f3a] text-xs font-semibold">
                กำลังเปิดกะ
              </span>
            </div>
          </div>

          {/* Formula Breakdown */}
          <div className="rounded-[22px] bg-[#f5f5f7] border border-black/[0.05] p-4 space-y-2 text-xs tabular-nums">
            <div className="flex justify-between">
              <span className="text-[#6e6e73]">เงินทอนตั้งต้นในลิ้นชัก</span>
              <span className="font-semibold">฿{formatMoney(calc.openingFloat)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6e6e73]">
                + ยอดขายเงินสด (สุทธิ)
                {calc.voidedCashSales > 0 && (
                  <span className="text-[11px] text-[#b4232c] ml-1">
                    (ขาย ฿{formatMoney(calc.grossCashSales)} - ยกเลิก ฿
                    {formatMoney(calc.voidedCashSales)})
                  </span>
                )}
              </span>
              <span className="font-semibold text-[#1d6f3a]">
                +฿{formatMoney(calc.netCashSales)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6e6e73]">+ รับชำระหนี้เก่า (เงินสด)</span>
              <span className="font-semibold text-[#1d6f3a]">
                +฿{formatMoney(calc.debtRepaidCash)}
              </span>
            </div>
            {calc.cashCapitalIn > 0 && (
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">+ ยืมทุนเข้าเก๊ะ (เงินสด)</span>
                <span className="font-semibold text-[#1d6f3a]">
                  +฿{formatMoney(calc.cashCapitalIn)}
                </span>
              </div>
            )}
            {calc.cashReimbursed > 0 && (
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">+ ฝั่งบ้านชดเชยค่าแรง (เงินสด)</span>
                <span className="font-semibold text-[#1d6f3a]">
                  +฿{formatMoney(calc.cashReimbursed)}
                </span>
              </div>
            )}
            {calc.cashTransferIn > 0 && (
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">+ โยกเงินจากบัญชีใส่เก๊ะ</span>
                <span className="font-semibold text-[#1d6f3a]">
                  +฿{formatMoney(calc.cashTransferIn)}
                </span>
              </div>
            )}
            {calc.cashTransferOut > 0 && (
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">- โยกเงินสดจากเก๊ะฝากบัญชี</span>
                <span className="font-semibold text-[#b4232c]">
                  -฿{formatMoney(calc.cashTransferOut)}
                </span>
              </div>
            )}
            {calc.cashExpenses > 0 && (
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">- ค่าใช้จ่ายร้าน (เงินสด)</span>
                <span className="font-semibold text-[#b4232c]">
                  -฿{formatMoney(calc.cashExpenses)}
                </span>
              </div>
            )}
            {calc.cashStockIn > 0 && (
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">- รับของเข้าจ่ายเงินสด</span>
                <span className="font-semibold text-[#b4232c]">
                  -฿{formatMoney(calc.cashStockIn)}
                </span>
              </div>
            )}
            {calc.cashCapitalOut > 0 && (
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">- คืนทุนจ่ายเงินสด</span>
                <span className="font-semibold text-[#b4232c]">
                  -฿{formatMoney(calc.cashCapitalOut)}
                </span>
              </div>
            )}
            <div className="border-t border-black/[0.08] pt-2 flex justify-between items-baseline">
              <span className="text-sm font-semibold text-[#1d1d1f]">
                เงินสดที่ควรมีในลิ้นชัก
              </span>
              <span className="text-xl font-bold text-[#1d1d1f]">
                ฿{formatMoney(calc.expectedCash)}
              </span>
            </div>
            <div className="border-t border-black/[0.05] pt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#6e6e73]">
              <span>ยอดขายโอน: ฿{formatMoney(calc.transferSales)}</span>
              <span>รับหนี้โอน: ฿{formatMoney(calc.debtRepaidTransfer)}</span>
              <span>ลงบิลใหม่: ฿{formatMoney(calc.creditSales)}</span>
              {calc.debtRepaidWage > 0 && (
                <span className="text-[#6b21a8] font-medium">
                  รับหนี้หักค่าแรง: ฿{formatMoney(calc.debtRepaidWage)} (ไม่รวมในเก๊ะ)
                </span>
              )}
            </div>
          </div>

          {/* Counted Cash Input + Built-in Thai Cash Denomination Counter */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#6e6e73]">
                เงินสดที่นับได้จริงตอนปิดกะ (บาท) *
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowDenomCounter((v) => !v)}
                  className={`h-7 px-3 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                    showDenomCounter
                      ? 'bg-[#0D9488] text-white'
                      : 'bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f]'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>{showDenomCounter ? 'ซ่อนตัวนับแบงก์' : 'ช่วยนับแบงก์/เหรียญ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCountedCashInput(String(calc.expectedCash))}
                  className="h-7 px-3 rounded-full bg-[#EBF8F6] hover:bg-[#D4F0EB] text-[#0F766E] text-[11px] font-semibold cursor-pointer transition-colors tabular-nums"
                >
                  เติมยอดตรง (฿{formatMoney(calc.expectedCash)})
                </button>
              </div>
            </div>

            {showDenomCounter && (
              <div className="rounded-2xl bg-[#F8FAFC] border border-black/[0.08] p-3.5 space-y-2.5 tabular-nums">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#0F766E]">
                    ใส่จำนวนใบ/เหรียญ ระบบคูณรวมให้อัตโนมัติ
                  </p>
                  <button
                    type="button"
                    onClick={resetDenomCounts}
                    className="h-7 px-2.5 rounded-full bg-white border border-black/[0.08] text-[11px] font-medium text-[#6e6e73] hover:text-[#1d1d1f] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>ล้าง</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {THAI_DENOMS.map((d) => {
                    const count = denomCounts[d] || 0;
                    const subtotal = d * count;
                    return (
                      <div
                        key={d}
                        className="flex items-center justify-between gap-2 bg-white rounded-xl border border-black/[0.06] px-2.5 py-1.5"
                      >
                        <span className="text-xs font-bold text-[#1d1d1f] min-w-[3.6rem]">
                          {d >= 20 ? `แบงก์ ${d}` : `เหรียญ ${d}`}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => updateDenomCount(d, count - 1)}
                            className="w-7 h-7 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            value={count === 0 ? '' : count}
                            placeholder="0"
                            onChange={(e) =>
                              updateDenomCount(d, Number(e.target.value))
                            }
                            className="w-12 h-7 rounded-lg bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#0D9488] text-center text-xs font-bold text-[#1d1d1f] outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => updateDenomCount(d, count + 1)}
                            className="w-7 h-7 rounded-full bg-[#0D9488] text-white flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        <span className="text-xs font-semibold text-[#0F766E] min-w-[3.8rem] text-right">
                          ฿{subtotal.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-1.5 border-t border-black/[0.06] text-xs font-bold">
                  <span className="text-[#475467]">รวมเงินสดที่นับได้จากตัวช่วย</span>
                  <span className="text-base text-[#0F766E]">
                    ฿{formatMoney(denomTotal)}
                  </span>
                </div>
              </div>
            )}
            <input
              type="number"
              min="0"
              step="0.01"
              value={countedCashInput}
              onChange={(e) => setCountedCashInput(e.target.value)}
              placeholder="พิมพ์ยอดเงินสดที่นับได้จริง..."
              className="w-full h-12 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-base font-bold text-right tabular-nums outline-none"
            />
            {cashDiff !== null && (
              <div className="flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs font-semibold tabular-nums bg-[#f5f5f7]">
                <span className="text-[#6e6e73]">ส่วนต่างเงินสด (นับได้ - ควรมี)</span>
                <span
                  className={
                    cashDiff === 0
                      ? 'text-[#1d6f3a]'
                      : cashDiff > 0
                      ? 'text-[#0057b8]'
                      : 'text-[#b4232c]'
                  }
                >
                  {cashDiff === 0
                    ? 'ตรงพอดี (฿0)'
                    : cashDiff > 0
                    ? `เงินเกิน +฿${formatMoney(cashDiff)}`
                    : `เงินขาด -฿${formatMoney(Math.abs(cashDiff))}`}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={Number.isNaN(countedNum) || countedNum < 0}
            onClick={() => setConfirmCloseOpen(true)}
            className="w-full h-13 rounded-full bg-[#0D9488] hover:bg-[#0F766E] text-white text-base font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40 shadow-xs"
          >
            <Lock className="w-4.5 h-4.5" />
            <span>ปิดกะและบันทึกยอด</span>
          </button>
        </div>
      )}

      {/* Closed Shift History */}
      <div className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] overflow-hidden shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)]">
        <div className="px-4 py-3.5 border-b border-black/[0.06]">
          <h3 className="text-sm font-semibold text-[#1d1d1f]">
            ประวัติการปิดกะ ({closedShifts.length})
          </h3>
        </div>
        {closedShifts.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#86868b]">
            ยังไม่มีประวัติการปิดกะ
          </div>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {closedShifts.map((s) => {
              const diff = round2(s.cashDiff ?? 0);
              const isExpanded = expandedShiftId === s.id;
              const snap = s.summarySnapshot;
              return (
                <div key={s.id} className="p-3.5 sm:p-4 space-y-2.5 tabular-nums">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedShiftId(isExpanded ? null : s.id)
                      }
                      className="text-left space-y-0.5 min-w-0 flex-1 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#1d1d1f]">
                          {formatThaiDate(s.dateKey)}
                        </span>
                        <span className="text-xs text-[#86868b]">
                          {formatTime(s.openedAt)} - {formatTime(s.closedAt)} น.
                        </span>
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                            diff === 0
                              ? 'bg-[#edf8f0] text-[#1d6f3a]'
                              : diff > 0
                              ? 'bg-[#e8f2ff] text-[#0057b8]'
                              : 'bg-[#fdeff0] text-[#b4232c]'
                          }`}
                        >
                          {diff === 0
                            ? 'ตรงพอดี'
                            : diff > 0
                            ? `เกิน +฿${formatMoney(diff)}`
                            : `ขาด -฿${formatMoney(Math.abs(diff))}`}
                        </span>
                      </div>
                      <p className="text-xs text-[#6e6e73]">
                        ทอนตั้งต้น ฿{formatMoney(s.openingFloat)} • ควรมี ฿
                        {formatMoney(s.expectedCash)} • นับจริง ฿
                        {formatMoney(s.countedCash ?? 0)}
                        {s.closedBy ? ` • ปิดโดย ${s.closedBy}` : ''}
                      </p>
                    </button>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyShiftLineSummary(s)}
                        className="h-8 px-3 rounded-full bg-[#edf8f0] hover:bg-[#dff2e5] text-[#1d6f3a] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        title="คัดลอกสรุปปิดกะส่ง LINE"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>ส่ง LINE</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedShiftId(isExpanded ? null : s.id)
                        }
                        className="h-8 px-3 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span>{isExpanded ? 'ซ่อน' : 'ดูยอดวันนั้น'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditShiftModal(s)}
                        className="w-8 h-8 rounded-full bg-[#eef5ff] hover:bg-[#dbeafe] text-[#1d4ed8] flex items-center justify-center cursor-pointer"
                        title="แก้ไขยอดปิดกะ"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteShiftTarget(s)}
                        className="w-8 h-8 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] flex items-center justify-center cursor-pointer"
                        title="ลบประวัติกะนี้"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.05] p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                      <div>
                        <p className="text-[10px] text-[#86868b]">ยอดขายรวมวันนั้น</p>
                        <p className="font-bold text-[#1d1d1f]">
                          ฿{formatMoney(snap?.totalSales ?? 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#86868b]">ขายเงินสด</p>
                        <p className="font-semibold text-[#1d6f3a]">
                          ฿{formatMoney(snap?.cashSales ?? 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#86868b]">ขายเงินโอน</p>
                        <p className="font-semibold text-[#0057b8]">
                          ฿{formatMoney(snap?.transferSales ?? 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#86868b]">ขายลงบิล</p>
                        <p className="font-semibold text-[#9a5b00]">
                          ฿{formatMoney(snap?.creditSales ?? 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#86868b]">รับหนี้เก่า (สด/โอน)</p>
                        <p className="font-semibold text-[#1d6f3a]">
                          ฿{formatMoney((snap?.debtRepaidCash ?? 0) + (snap?.debtRepaidTransfer ?? 0))}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#86868b]">ค่าใช้จ่ายเงินสด</p>
                        <p className="font-semibold text-[#b4232c]">
                          -฿{formatMoney(snap?.cashExpenses ?? 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#86868b]">รับของเข้าเงินสด</p>
                        <p className="font-semibold text-[#b4232c]">
                          -฿{formatMoney(snap?.cashStockIn ?? 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[#86868b]">โยกเงินเก๊ะ (เข้า/ออก)</p>
                        <p className="font-medium text-[#1d1d1f]">
                          +฿{formatMoney(snap?.cashTransferIn ?? 0)} / -฿
                          {formatMoney(snap?.cashTransferOut ?? 0)}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Shift Modal */}
      {editShiftTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isSavingShiftEdit) setEditShiftTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              {editShiftTarget.status === 'open'
                ? 'แก้ไขเงินทอนตั้งต้น'
                : `แก้ไขยอดปิดกะ (${formatThaiDate(editShiftTarget.dateKey)})`}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  เงินทอนตั้งต้นในลิ้นชัก (บาท)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editShiftFloat}
                  onChange={(e) => setEditShiftFloat(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-bold text-right tabular-nums outline-none"
                />
              </div>
              {editShiftTarget.status === 'closed' && (
                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    เงินสดที่นับได้จริงตอนปิดกะ (บาท)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editShiftCounted}
                    onChange={(e) => setEditShiftCounted(e.target.value)}
                    className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-bold text-right tabular-nums outline-none"
                  />
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingShiftEdit}
                onClick={() => setEditShiftTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSavingShiftEdit}
                onClick={() => void handleConfirmEditShift()}
                className="h-10 px-5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isSavingShiftEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Shift Confirm Modal */}
      {deleteShiftTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingShift) setDeleteShiftTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              ยืนยันลบกะวันที่ {formatThaiDate(deleteShiftTarget.dateKey)}?
            </h3>
            <p className="text-xs text-[#6e6e73] leading-relaxed">
              ลบเฉพาะบันทึกการเปิด/ปิดกะนี้ (ไม่ลบยอดขาย สต็อก หรือยอดเงินในระบบ)
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingShift}
                onClick={() => setDeleteShiftTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingShift}
                onClick={() => void handleConfirmDeleteShift()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isDeletingShift ? 'กำลังลบ...' : 'ยืนยันลบ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Close Shift Modal */}
      {confirmCloseOpen && activeOpenShift && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isClosing) setConfirmCloseOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              ยืนยันปิดกะการทำงาน?
            </h3>
            <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">เงินสดที่ควรมี</span>
                <span className="font-semibold">฿{formatMoney(calc.expectedCash)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6e6e73]">เงินสดที่นับได้จริง</span>
                <span className="font-bold">฿{formatMoney(countedNum)}</span>
              </div>
              <div className="flex justify-between border-t border-black/[0.06] pt-1.5">
                <span className="text-[#6e6e73]">ส่วนต่าง</span>
                <span
                  className={`font-bold ${
                    cashDiff === 0
                      ? 'text-[#1d6f3a]'
                      : (cashDiff ?? 0) > 0
                      ? 'text-[#0057b8]'
                      : 'text-[#b4232c]'
                  }`}
                >
                  {cashDiff === 0
                    ? '฿0 (ตรงพอดี)'
                    : `${(cashDiff ?? 0) > 0 ? '+' : '-'}฿${formatMoney(
                        Math.abs(cashDiff ?? 0)
                      )}`}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isClosing}
                onClick={() => setConfirmCloseOpen(false)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isClosing}
                onClick={() => void handleConfirmCloseShift()}
                className="h-10 px-5 rounded-full bg-[#1d1d1f] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isClosing ? 'กำลังปิดกะ...' : 'ยืนยันปิดกะ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-20 md:bottom-8 right-4 md:right-8 z-50 px-5 py-3 rounded-full shadow-xl text-xs sm:text-sm font-medium flex items-center gap-2 ${
            toast.type === 'ok'
              ? 'bg-[#1d1d1f] text-[#fbfbfd]'
              : 'bg-[#b4232c] text-white'
          }`}
        >
          {toast.type === 'ok' ? (
            <Check className="w-4 h-4 text-[#30d158] shrink-0" />
          ) : (
            <X className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
};
