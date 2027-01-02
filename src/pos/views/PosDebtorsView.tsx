import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  Copy,
  History,
  Home,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { PosSegmentedControl } from '../components/PosSegmentedControl';
import { PosSelect } from '../components/PosSelect';
import { formatThaiDate } from '../../utils/dateUtils';
import { formatReceiptProductName } from '../utils/posNameUtils';
import {
  createQuickPosDebtor,
  deleteDebtPayment,
  fetchActiveResortBookingsReadOnly,
  fetchDebtorHistory,
  receiveDebtPayment,
  reimburseResortWagePayment,
  round2,
  subscribeToPosCapitalLoans,
  updateDebtPayment,
  updatePosDebtor,
  type ResortBookingLinkOption,
} from '../services/posFirestore';
import type {
  PosCapitalLoan,
  PosDebtor,
  PosDebtPayment,
  PosSale,
} from '../types';

interface PosDebtorsViewProps {
  debtors: PosDebtor[];
  isOnline: boolean;
  userName: string;
}

const formatMoney = (val: number): string =>
  val.toLocaleString('th-TH', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

const formatDateTimeShort = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${formatThaiDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
};

const buildLineDebtSummary = (
  debtor: PosDebtor,
  creditSales: PosSale[],
  payments: PosDebtPayment[]
): string => {
  const lines: string[] = [
    'สรุปยอดค้างชำระ มินิมาร์ท Swan HILL',
    `ชื่อ: ${debtor.name}${
      debtor.linkedRoomNumber ? ` (ห้อง ${debtor.linkedRoomNumber})` : ''
    }`,
    '--------------------------------',
  ];

  const activeSales = creditSales.filter((s) => s.status === 'completed');
  if (activeSales.length === 0) {
    lines.push('ยังไม่มีรายการลงบิล');
  } else {
    lines.push('รายการลงบิล:');
    activeSales.forEach((s) => {
      lines.push(`• ${formatThaiDate(s.dateKey)} (${s.receiptNo}) ฿${formatMoney(s.totalAmount)}`);
      s.items.forEach((item) => {
        lines.push(
          `   - ${formatReceiptProductName(item.name)} x${item.qty} = ฿${formatMoney(item.subtotal)}`
        );
      });
    });
  }

  if (payments.length > 0) {
    lines.push('--------------------------------');
    lines.push('ประวัติรับชำระ:');
    payments.forEach((p) => {
      const mLabel =
        p.method === 'cash'
          ? 'เงินสด'
          : p.method === 'transfer'
          ? 'โอน'
          : p.wageBearer === 'resort'
          ? p.offsetLoanLenderName
            ? `หักค่าแรง • ฝั่งบ้าน (หักกลบทุน ${p.offsetLoanLenderName})`
            : 'หักค่าแรง • ฝั่งบ้าน (รอชดเชยคืนร้าน)'
          : 'หักค่าแรง • ฝั่งมินิมาร์ท';
      lines.push(
        `• ${formatThaiDate(p.dateKey)} (${mLabel}) -฿${formatMoney(p.amount)}${
          p.note ? ` [${p.note}]` : ''
        }`
      );
    });
  }

  lines.push('--------------------------------');
  lines.push(`ยอดรวมค้างชำระสุทธิ: ฿${formatMoney(Math.max(0, debtor.balance))}`);
  lines.push('ขอบคุณมากครับ 🙏');
  return lines.join('\n');
};

export const PosDebtorsView: React.FC<PosDebtorsViewProps> = ({
  debtors,
  isOnline,
  userName,
}) => {
  const [groupFilter, setGroupFilter] = useState<'all' | 'resort_guest' | 'general'>('all');
  const [onlyOwing, setOnlyOwing] = useState(false);
  const [search, setSearch] = useState('');

  // Add debtor form
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addGroup, setAddGroup] = useState<'resort_guest' | 'general'>('resort_guest');
  const [bookingOptions, setBookingOptions] = useState<ResortBookingLinkOption[]>([]);
  const [isLoadingBookings, setIsLoadingBookings] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [isSavingDebtor, setIsSavingDebtor] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);
  const roomRef = useRef<HTMLInputElement>(null);
  const creditLimitRef = useRef<HTMLInputElement>(null);

  // Edit debtor / credit limit modal
  const [editTarget, setEditTarget] = useState<PosDebtor | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRoom, setEditRoom] = useState('');
  const [editGroup, setEditGroup] = useState<'resort_guest' | 'general'>('general');
  const [editCreditLimit, setEditCreditLimit] = useState('');
  const [isUpdatingDebtor, setIsUpdatingDebtor] = useState(false);

  // Capital loans (for resort wage deduction offset)
  const [loans, setLoans] = useState<PosCapitalLoan[]>([]);

  useEffect(() => {
    const unsub = subscribeToPosCapitalLoans(setLoans);
    return () => unsub();
  }, []);

  const openLoans = useMemo(
    () => loans.filter((l) => (l.remainingAmount || 0) > 0),
    [loans]
  );

  // History modal
  const [detailDebtor, setDetailDebtor] = useState<PosDebtor | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSales, setDetailSales] = useState<PosSale[]>([]);
  const [detailPayments, setDetailPayments] = useState<PosDebtPayment[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Repayment modal
  const [payTarget, setPayTarget] = useState<PosDebtor | null>(null);
  const [payMethod, setPayMethod] = useState<'cash' | 'transfer' | 'wage_deduction'>('cash');
  const [wageBearer, setWageBearer] = useState<'minimart' | 'resort'>('minimart');
  const [offsetLoanId, setOffsetLoanId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [isPaying, setIsPaying] = useState(false);

  // Reimburse resort wage modal
  const [reimburseTarget, setReimburseTarget] = useState<PosDebtPayment | null>(null);
  const [reimburseMethod, setReimburseMethod] = useState<'transfer' | 'cash'>('transfer');
  const [isReimbursing, setIsReimbursing] = useState(false);

  // Edit / Delete debt payment modals
  const [editPayTarget, setEditPayTarget] = useState<PosDebtPayment | null>(null);
  const [editPayAmount, setEditPayAmount] = useState('');
  const [editPayMethod, setEditPayMethod] = useState<'cash' | 'transfer'>('cash');
  const [editPayNote, setEditPayNote] = useState('');
  const [isUpdatingPay, setIsUpdatingPay] = useState(false);
  const [deletePayTarget, setDeletePayTarget] = useState<PosDebtPayment | null>(null);
  const [isDeletingPay, setIsDeletingPay] = useState(false);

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

  const openEditPayment = (p: PosDebtPayment) => {
    if (p.method === 'wage_deduction') return;
    setEditPayTarget(p);
    setEditPayAmount(String(p.amount));
    setEditPayMethod(p.method);
    setEditPayNote(p.note || '');
  };

  const handleConfirmUpdatePayment = async () => {
    if (!editPayTarget) return;
    const amt = Number(editPayAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      showToast('err', 'กรุณากรอกจำนวนเงินมากกว่า 0 บาท');
      return;
    }
    setIsUpdatingPay(true);
    try {
      const updated = await updateDebtPayment(editPayTarget, {
        amount: amt,
        method: editPayMethod,
        note: editPayNote,
      });
      setDetailPayments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setEditPayTarget(null);
      showToast('ok', 'แก้ไขรายการรับชำระหนี้และปรับยอดบัญชีเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'แก้ไขรายการรับชำระหนี้ไม่สำเร็จ'
      );
    } finally {
      setIsUpdatingPay(false);
    }
  };

  const handleConfirmDeletePayment = async () => {
    if (!deletePayTarget) return;
    setIsDeletingPay(true);
    try {
      await deleteDebtPayment(deletePayTarget);
      setDetailPayments((prev) =>
        prev.filter((item) => item.id !== deletePayTarget.id)
      );
      setDeletePayTarget(null);
      showToast('ok', 'ลบรายการรับชำระและคืนยอดหนี้/กระเป๋าเงินร้านเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบรายการรับชำระหนี้ไม่สำเร็จ'
      );
    } finally {
      setIsDeletingPay(false);
    }
  };

  const loadBookings = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถดึงรายการจองบ้านพักได้');
      return;
    }
    setIsLoadingBookings(true);
    try {
      const list = await fetchActiveResortBookingsReadOnly();
      setBookingOptions(list);
    } catch (err) {
      console.warn('[POS] load bookings warning:', err);
      showToast('err', 'ดึงรายการจองบ้านพักไม่สำเร็จ');
    } finally {
      setIsLoadingBookings(false);
    }
  };

  const openAddForm = () => {
    setIsAddOpen(true);
    setSelectedBookingId('');
    if (isOnline && bookingOptions.length === 0) {
      void loadBookings();
    }
  };

  const handleSelectBooking = (bookingId: string) => {
    setSelectedBookingId(bookingId);
    const found = bookingOptions.find((b) => b.id === bookingId);
    if (!found) return;
    if (nameRef.current) nameRef.current.value = found.guestName;
    if (phoneRef.current) phoneRef.current.value = found.guestPhone || '';
    if (roomRef.current) roomRef.current.value = found.roomNumber || '';
  };

  const handleCreateDebtor = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawName = nameRef.current?.value.trim() || '';
    const rawPhone = phoneRef.current?.value.trim() || '';
    const rawRoom = roomRef.current?.value.trim() || '';
    const rawLimit = creditLimitRef.current?.value.trim() || '';
    const parsedLimit = rawLimit ? Number(rawLimit) : 0;

    if (!rawName) {
      showToast('err', 'กรุณากรอกชื่อลูกหนี้');
      nameRef.current?.focus();
      return;
    }

    setIsSavingDebtor(true);
    try {
      await createQuickPosDebtor({
        name: rawName,
        phone: rawPhone || undefined,
        group: addGroup,
        linkedRoomNumber: addGroup === 'resort_guest' ? rawRoom || undefined : undefined,
        linkedBookingId:
          addGroup === 'resort_guest' && selectedBookingId
            ? selectedBookingId
            : undefined,
        creditLimit: !Number.isNaN(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
      });
      setIsAddOpen(false);
      setSelectedBookingId('');
      showToast('ok', `เพิ่มรายชื่อ "${rawName}" เรียบร้อย`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เพิ่มลูกหนี้ไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsSavingDebtor(false);
    }
  };

  const handleSaveEditDebtor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (!editName.trim()) {
      showToast('err', 'กรุณากรอกชื่อลูกหนี้');
      return;
    }
    const parsedLimit = editCreditLimit.trim() ? Number(editCreditLimit) : 0;
    if (Number.isNaN(parsedLimit) || parsedLimit < 0) {
      showToast('err', 'กรุณากรอกวงเงินเครดิตให้ถูกต้อง');
      return;
    }
    setIsUpdatingDebtor(true);
    try {
      await updatePosDebtor(editTarget.id, {
        name: editName.trim(),
        phone: editPhone.trim(),
        group: editGroup,
        linkedRoomNumber: editGroup === 'resort_guest' ? editRoom.trim() : '',
        creditLimit: parsedLimit,
      });
      setEditTarget(null);
      showToast('ok', 'อัปเดตข้อมูลและวงเงินเครดิตเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'อัปเดตข้อมูลไม่สำเร็จ'
      );
    } finally {
      setIsUpdatingDebtor(false);
    }
  };

  const openHistoryModal = async (debtor: PosDebtor) => {
    setDetailDebtor(debtor);
    setDetailSales([]);
    setDetailPayments([]);
    setDetailLoading(true);
    try {
      const res = await fetchDebtorHistory(debtor.id);
      setDetailSales(res.creditSales);
      setDetailPayments(res.payments);
    } catch (err) {
      console.warn('[POS] fetch debtor history error:', err);
      showToast('err', 'ดึงประวัติลูกหนี้ไม่สำเร็จ');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleCopyLineSummary = async () => {
    if (!detailDebtor) return;
    const latestDebtor =
      debtors.find((d) => d.id === detailDebtor.id) || detailDebtor;
    const text = buildLineDebtSummary(latestDebtor, detailSales, detailPayments);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedId(latestDebtor.id);
    showToast('ok', 'คัดลอกสรุปยอดค้างสำหรับส่ง LINE แล้ว');
    window.setTimeout(() => setCopiedId(null), 2000);
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amt = Number(payAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      showToast('err', 'กรุณากรอกจำนวนเงินมากกว่า 0');
      return;
    }

    const selectedLoan =
      payMethod === 'wage_deduction' && wageBearer === 'resort' && offsetLoanId
        ? openLoans.find((l) => l.id === offsetLoanId)
        : undefined;

    setIsPaying(true);
    try {
      await receiveDebtPayment({
        debtor: payTarget,
        amount: amt,
        method: payMethod,
        wageBearer: payMethod === 'wage_deduction' ? wageBearer : undefined,
        offsetLoan: selectedLoan,
        note: payNote.trim() || undefined,
        userName,
      });
      setPayTarget(null);
      setPayAmount('');
      setPayNote('');
      setOffsetLoanId('');
      const label =
        payMethod === 'cash'
          ? 'เงินสด'
          : payMethod === 'transfer'
          ? 'โอน'
          : wageBearer === 'resort'
          ? 'หักค่าแรง (ฝั่งรีสอร์ต/บ้าน)'
          : 'หักค่าแรง (ฝั่งมินิมาร์ท)';
      showToast('ok', `รับชำระหนี้ ฿${formatMoney(amt)} (${label}) เรียบร้อย`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'รับชำระหนี้ไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsPaying(false);
    }
  };

  const handleConfirmReimburse = async () => {
    if (!reimburseTarget) return;
    setIsReimbursing(true);
    try {
      const updated = await reimburseResortWagePayment(
        reimburseTarget,
        reimburseMethod,
        userName
      );
      setDetailPayments((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setReimburseTarget(null);
      showToast(
        'ok',
        `บันทึกฝั่งบ้านโอนคืน ฿${formatMoney(updated.amount)} (${
          reimburseMethod === 'cash' ? 'เงินสด' : 'บัญชีร้าน'
        }) แล้ว`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'บันทึกการโอนชดเชยไม่สำเร็จ'
      );
    } finally {
      setIsReimbursing(false);
    }
  };

  // Stats
  const kpi = useMemo(() => {
    let total = 0;
    let guestTotal = 0;
    let guestCount = 0;
    let generalTotal = 0;
    let generalCount = 0;
    debtors.forEach((d) => {
      const bal = Math.max(0, d.balance || 0);
      total += bal;
      if (d.group === 'resort_guest') {
        guestTotal += bal;
        if (bal > 0) guestCount += 1;
      } else {
        generalTotal += bal;
        if (bal > 0) generalCount += 1;
      }
    });
    return {
      total: round2(total),
      guestTotal: round2(guestTotal),
      guestCount,
      generalTotal: round2(generalTotal),
      generalCount,
    };
  }, [debtors]);

  const filteredDebtors = useMemo(() => {
    const term = search.trim().toLowerCase();
    return debtors.filter((d) => {
      if (groupFilter !== 'all' && d.group !== groupFilter) return false;
      if (onlyOwing && (d.balance || 0) <= 0) return false;
      if (!term) return true;
      return (
        d.name.toLowerCase().includes(term) ||
        (d.linkedRoomNumber || '').toLowerCase().includes(term) ||
        (d.phone || '').toLowerCase().includes(term)
      );
    });
  }, [debtors, groupFilter, onlyOwing, search]);

  return (
    <div className="space-y-4 font-['Prompt'] pb-24 md:pb-10">
      {/* KPI Row — Clean White Borderless Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
        <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-[#667085]">ยอดลูกหนี้ค้างรับรวม</p>
          <p className="text-2xl font-extrabold text-[#1d1d1f] mt-1">
            ฿{formatMoney(kpi.total)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#D97706]" />
            <span>แขกบ้านพัก ({kpi.guestCount} คนมียอดค้าง)</span>
          </p>
          <p className="text-2xl font-extrabold text-[#B45309] mt-1">
            ฿{formatMoney(kpi.guestTotal)}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
          <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
            <span>ลูกค้าทั่วไป/คนสนิท ({kpi.generalCount} คนมียอดค้าง)</span>
          </p>
          <p className="text-2xl font-extrabold text-[#1D4ED8] mt-1">
            ฿{formatMoney(kpi.generalTotal)}
          </p>
        </div>
      </div>

      {/* Filter & Add Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <PosSegmentedControl<'all' | 'resort_guest' | 'general'>
          options={[
            { value: 'all', label: 'ทั้งหมด' },
            { value: 'resort_guest', label: 'แขกบ้านพัก' },
            { value: 'general', label: 'ลูกค้าทั่วไป' },
          ]}
          value={groupFilter}
          onChange={setGroupFilter}
          size="md"
        />

        <button
          type="button"
          onClick={openAddForm}
          className="h-11 px-5 rounded-full bg-[#334155] hover:bg-[#1E293B] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>เพิ่มลูกหนี้</span>
        </button>
      </div>

      {/* Add Debtor Form */}
      {isAddOpen && (
        <form
          onSubmit={handleCreateDebtor}
          className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-5 shadow-[0_12px_40px_-16px_rgba(0,0,0,0.1)] space-y-3.5 max-w-2xl"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#1d1d1f] inline-flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" />
              <span>เพิ่มรายชื่อลูกหนี้</span>
            </h3>
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="w-8 h-8 rounded-full bg-[#f2f2f7] flex items-center justify-center text-[#6e6e73] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <PosSegmentedControl<'resort_guest' | 'general'>
            options={[
              { value: 'resort_guest', label: 'แขกบ้านพัก', icon: <Home className="w-4 h-4" /> },
              { value: 'general', label: 'ลูกค้าทั่วไป / คนสนิท', icon: <Users className="w-4 h-4" /> },
            ]}
            value={addGroup}
            onChange={setAddGroup}
            size="md"
            fullWidth
          />

          {addGroup === 'resort_guest' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#6e6e73]">
                  ผูกกับการจองบ้านพัก (อ่านอย่างเดียว ไม่แก้ข้อมูลบ้านพัก)
                </label>
                <button
                  type="button"
                  onClick={() => void loadBookings()}
                  disabled={isLoadingBookings}
                  className="text-[11px] text-[#1d1d1f] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${isLoadingBookings ? 'animate-spin' : ''}`} />
                  <span>รีเฟรชรายการจอง</span>
                </button>
              </div>
              <PosSelect
                value={selectedBookingId}
                onChange={handleSelectBooking}
                placeholder="-- ไม่ผูก (กรอกชื่อเอง) หรือเลือกรายการจอง --"
                options={[
                  { value: '', label: 'ไม่ผูก (กรอกชื่อเอง)' },
                  ...bookingOptions.map((b) => ({
                    value: b.id,
                    label: `ห้อง ${b.roomNumber} • ${b.guestName}`,
                    sublabel: `${formatThaiDate(b.checkInDate)} - ${formatThaiDate(b.checkOutDate)}`,
                  })),
                ]}
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className={addGroup === 'resort_guest' ? '' : 'sm:col-span-2'}>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                ชื่อลูกหนี้ / ชื่อแขก *
              </label>
              <input
                ref={nameRef}
                type="text"
                required
                placeholder="เช่น คุณสมชาย"
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
              />
            </div>

            {addGroup === 'resort_guest' && (
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  เลขห้อง
                </label>
                <input
                  ref={roomRef}
                  type="text"
                  placeholder="เช่น S1"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                เบอร์โทร (ถ้ามี)
              </label>
              <input
                ref={phoneRef}
                type="text"
                placeholder="08x-xxx-xxxx"
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                วงเงินเครดิตสูงสุด (บาท — เว้นว่างหรือ 0 = ไม่จำกัด)
              </label>
              <input
                ref={creditLimitRef}
                type="number"
                min="0"
                step="0.01"
                placeholder="เช่น 1000"
                className="w-full sm:max-w-[240px] h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm tabular-nums outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setIsAddOpen(false)}
              className="h-9 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSavingDebtor}
              className="h-9 px-5 rounded-full bg-[#1d1d1f] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              {isSavingDebtor ? 'กำลังบันทึก...' : 'บันทึกรายชื่อ'}
            </button>
          </div>
        </form>
      )}

      {/* Search Bar */}
      <div className="bg-[#fbfbfd] rounded-[24px] border border-black/[0.06] p-3 flex flex-col sm:flex-row sm:items-center gap-2 shadow-[0_4px_20px_-14px_rgba(0,0,0,0.06)]">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#86868b] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อ ห้องพัก หรือเบอร์โทร..."
            className="w-full h-10 pl-10 pr-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => setOnlyOwing((v) => !v)}
          className={`h-10 px-4 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer shrink-0 ${
            onlyOwing
              ? 'bg-[#1d1d1f] text-white'
              : 'bg-[#f2f2f7] text-[#6e6e73] hover:text-[#1d1d1f]'
          }`}
        >
          เฉพาะคนมียอดค้าง
        </button>
      </div>

      {/* Debtors List */}
      <div className="bg-white rounded-[26px] border border-[#D5D9E0] overflow-hidden shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)]">
        {filteredDebtors.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-[#86868b] mx-auto" />
            <p className="text-sm font-medium text-[#1d1d1f]">
              ไม่พบรายชื่อลูกหนี้
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/[0.05]">
            {filteredDebtors.map((d) => {
              const bal = Math.max(0, d.balance || 0);
              const hasBalance = bal > 0;
              const limit = round2(d.creditLimit || 0);
              const hasLimit = limit > 0;
              const pct = hasLimit ? (bal / limit) * 100 : 0;
              const isOver = hasLimit && bal >= limit;
              const isNear = hasLimit && pct >= 80 && !isOver;
              return (
                <div
                  key={d.id}
                  className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#1d1d1f] truncate">
                        {d.name}
                      </span>
                      <span
                        className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                          d.group === 'resort_guest'
                            ? 'bg-[#fff6e5] text-[#9a5b00]'
                            : 'bg-[#e8f2ff] text-[#0057b8]'
                        }`}
                      >
                        {d.group === 'resort_guest'
                          ? `แขกบ้านพัก${d.linkedRoomNumber ? ` • ${d.linkedRoomNumber}` : ''}`
                          : 'ลูกค้าทั่วไป'}
                      </span>
                      {!hasBalance && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
                          ชำระครบแล้ว
                        </span>
                      )}
                      {hasLimit && (
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full tabular-nums ${
                            isOver
                              ? 'bg-[#fdeff0] text-[#b4232c]'
                              : isNear
                              ? 'bg-[#fff6e5] text-[#9a5b00]'
                              : 'bg-[#edf8f0] text-[#1d6f3a]'
                          }`}
                        >
                          {isOver
                            ? bal > limit
                              ? `เกินวงเงิน (${Math.round(pct)}%)`
                              : 'เต็มวงเงิน (100%)'
                            : isNear
                            ? `ใกล้เต็ม (${Math.round(pct)}%)`
                            : `วงเงินปกติ (${Math.round(pct)}%)`}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#86868b] tabular-nums">
                      {d.phone ? `${d.phone} • ` : ''}
                      ลงบิลสะสม ฿{formatMoney(d.totalCharged || 0)} • ชำระแล้ว ฿
                      {formatMoney(d.totalPaid || 0)}
                      {hasLimit ? ` • วงเงิน ฿${formatMoney(limit)}` : ''}
                    </p>
                    {hasLimit && (
                      <div className="w-full max-w-xs h-1.5 rounded-full bg-black/[0.06] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isOver
                              ? 'bg-[#d70015]'
                              : isNear
                              ? 'bg-[#d97706]'
                              : 'bg-[#248a3d]'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                        />
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span
                      className={`text-base font-bold mr-1 ${
                        hasBalance ? 'text-[#b4232c]' : 'text-[#1d6f3a]'
                      }`}
                    >
                      ฿{formatMoney(bal)}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        setEditTarget(d);
                        setEditName(d.name);
                        setEditPhone(d.phone || '');
                        setEditRoom(d.linkedRoomNumber || '');
                        setEditGroup(d.group);
                        setEditCreditLimit(d.creditLimit ? String(d.creditLimit) : '');
                      }}
                      className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] flex items-center justify-center cursor-pointer"
                      title="แก้ไขข้อมูล / วงเงินเครดิต"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void openHistoryModal(d)}
                      className="h-8 px-3 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" />
                      <span>ประวัติ / LINE</span>
                    </button>

                    {hasBalance && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayTarget(d);
                          setPayMethod('cash');
                          setWageBearer('minimart');
                          setOffsetLoanId('');
                          setPayAmount(String(round2(d.balance)));
                          setPayNote('');
                        }}
                        className="h-9 px-3.5 rounded-full bg-[#28A745] hover:bg-[#218838] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shadow-xs"
                      >
                        <Banknote className="w-3.5 h-3.5" />
                        <span>รับชำระหนี้</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* History & Copy LINE Modal */}
      {detailDebtor && (() => {
        const liveDebtor =
          debtors.find((d) => d.id === detailDebtor.id) || detailDebtor;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
            onClick={() => setDetailDebtor(null)}
          >
            <div
              className="w-full max-w-lg bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-5 shadow-2xl space-y-4 my-auto max-h-[85vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2 shrink-0">
                <div>
                  <h3 className="text-base font-semibold text-[#1d1d1f]">
                    {liveDebtor.name}
                    {liveDebtor.linkedRoomNumber
                      ? ` (ห้อง ${liveDebtor.linkedRoomNumber})`
                      : ''}
                  </h3>
                  <p className="text-xs text-[#6e6e73] tabular-nums">
                    ยอดค้างสุทธิ{' '}
                    <strong className="text-[#b4232c]">
                      ฿{formatMoney(Math.max(0, liveDebtor.balance || 0))}
                    </strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailDebtor(null)}
                  className="w-8 h-8 rounded-full bg-[#f2f2f7] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={detailLoading}
                onClick={() => void handleCopyLineSummary()}
                className="w-full h-10 rounded-full bg-[#06c755] hover:bg-[#05b24c] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
              >
                {copiedId === liveDebtor.id ? (
                  <Check className="w-4 h-4" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span>
                  {copiedId === liveDebtor.id
                    ? 'คัดลอกข้อความส่ง LINE แล้ว!'
                    : 'คัดลอกสรุปยอดค้างส่ง LINE'}
                </span>
              </button>

              <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                {detailLoading ? (
                  <p className="text-xs text-[#86868b] text-center py-6">
                    กำลังโหลดประวัติ...
                  </p>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-[#1d1d1f]">
                        รายการลงบิล ({detailSales.filter((s) => s.status === 'completed').length})
                      </p>
                      {detailSales.length === 0 ? (
                        <p className="text-xs text-[#86868b]">ยังไม่มีรายการลงบิล</p>
                      ) : (
                        detailSales.map((s) => (
                          <div
                            key={s.id}
                            className={`rounded-2xl bg-[#f5f5f7] p-3 text-xs space-y-1 ${
                              s.status === 'voided' ? 'opacity-60 line-through' : ''
                            }`}
                          >
                            <div className="flex justify-between gap-2 tabular-nums">
                              <span className="font-mono font-medium">
                                {s.receiptNo} • {formatThaiDate(s.dateKey)}
                              </span>
                              <span className="font-bold">
                                ฿{formatMoney(s.totalAmount)}
                              </span>
                            </div>
                            <div className="text-[11px] text-[#6e6e73] space-y-0.5">
                              {s.items.map((item, i) => (
                                <p key={`${item.productId}-${i}`}>
                                  - {item.name} x{item.qty} = ฿
                                  {formatMoney(item.subtotal)}
                                </p>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-[#1d1d1f]">
                        ประวัติรับชำระหนี้ ({detailPayments.length})
                      </p>
                      {detailPayments.length === 0 ? (
                        <p className="text-xs text-[#86868b]">ยังไม่มีประวัติรับชำระ</p>
                      ) : (
                        detailPayments.map((p) => {
                          const isWage = p.method === 'wage_deduction';
                          return (
                            <div
                              key={p.id}
                              className={`rounded-2xl p-3 text-xs space-y-1 tabular-nums ${
                                isWage ? 'bg-[#f3e8ff]/75' : 'bg-[#edf8f0]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={`font-semibold ${
                                        isWage ? 'text-[#6b21a8]' : 'text-[#1d6f3a]'
                                      }`}
                                    >
                                      {isWage
                                        ? 'หักค่าแรง'
                                        : p.method === 'cash'
                                        ? 'รับชำระ (เงินสด)'
                                        : 'รับชำระ (โอน)'}
                                    </span>
                                    {isWage && (
                                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-white/80 text-[#6b21a8]">
                                        {p.wageBearer === 'resort'
                                          ? p.offsetLoanLenderName
                                            ? `ฝั่งบ้าน • หักกลบทุน ${p.offsetLoanLenderName}`
                                            : 'ฝั่งบ้าน/รีสอร์ต'
                                          : 'ฝั่งมินิมาร์ท'}
                                      </span>
                                    )}
                                  </div>
                                  <p
                                    className={`text-[11px] ${
                                      isWage ? 'text-[#6b21a8]/80' : 'text-[#1d6f3a]/75'
                                    }`}
                                  >
                                    {formatDateTimeShort(p.createdAt)} • โดย {p.createdBy}
                                    {p.note ? ` • ${p.note}` : ''}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`font-bold ${
                                      isWage ? 'text-[#6b21a8]' : 'text-[#1d6f3a]'
                                    }`}
                                  >
                                    -฿{formatMoney(p.amount)}
                                  </span>
                                  {!isWage && (
                                    <button
                                      type="button"
                                      onClick={() => openEditPayment(p)}
                                      className="w-7 h-7 rounded-full bg-white/80 hover:bg-white text-[#1d4ed8] flex items-center justify-center cursor-pointer"
                                      title="แก้ไขรายการรับชำระหนี้"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {(!isWage ||
                                    (p.pendingResortReimbursement &&
                                      !p.offsetLoanId &&
                                      !p.reimbursedAt)) && (
                                    <button
                                      type="button"
                                      onClick={() => setDeletePayTarget(p)}
                                      className="w-7 h-7 rounded-full bg-white/80 hover:bg-white text-[#b4232c] flex items-center justify-center cursor-pointer"
                                      title="ลบรายการและคืนยอดหนี้"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                              {p.pendingResortReimbursement && (
                                <div className="rounded-xl bg-[#fff6e5] text-[#9a5b00] px-2.5 py-2 text-[10.5px] font-medium flex flex-wrap items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5">
                                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                    <span>
                                      ฝั่งบ้าน/รีสอร์ตยังไม่ได้โอนเงินชดเชยคืนร้าน
                                    </span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setReimburseTarget(p);
                                      setReimburseMethod('transfer');
                                    }}
                                    className="h-6 px-2.5 rounded-full bg-[#9a5b00] hover:bg-[#7a4700] text-white text-[10px] font-semibold cursor-pointer shrink-0"
                                  >
                                    บันทึกฝั่งบ้านโอนคืนแล้ว
                                  </button>
                                </div>
                              )}
                              {!p.pendingResortReimbursement && p.reimbursedAt && (
                                <div className="rounded-xl bg-[#edf8f0] text-[#1d6f3a] px-2.5 py-1.5 text-[10.5px] font-medium inline-flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5 shrink-0" />
                                  <span>
                                    ฝั่งบ้านโอนคืนแล้ว (
                                    {p.reimbursedMethod === 'cash'
                                      ? 'เงินสด'
                                      : 'บัญชีร้าน'}
                                    ) • {formatDateTimeShort(p.reimbursedAt)}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Debt Repayment Modal */}
      {payTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isPaying) setPayTarget(null);
          }}
        >
          <form
            onSubmit={handleConfirmPayment}
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                รับชำระหนี้เก่า
              </h3>
              <p className="text-xs text-[#6e6e73] mt-0.5 tabular-nums">
                {payTarget.name} • คงค้าง{' '}
                <strong className="text-[#b4232c]">
                  ฿{formatMoney(payTarget.balance)}
                </strong>
              </p>
            </div>

            <PosSegmentedControl<'cash' | 'transfer' | 'wage_deduction'>
              options={[
                { value: 'cash', label: 'เงินสด' },
                { value: 'transfer', label: 'โอนเงิน' },
                { value: 'wage_deduction', label: 'หักค่าแรง' },
              ]}
              value={payMethod}
              onChange={setPayMethod}
              size="md"
              fullWidth
            />

            {payMethod === 'wage_deduction' && (
              <div className="space-y-2.5 rounded-2xl bg-[#f3e8ff]/55 border border-[#6b21a8]/15 p-3">
                <p className="text-[11px] font-semibold text-[#6b21a8]">
                  ผู้รับภาระค่าแรง
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setWageBearer('minimart');
                      setOffsetLoanId('');
                    }}
                    className={`h-8 px-2.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                      wageBearer === 'minimart'
                        ? 'bg-[#6b21a8] text-white'
                        : 'bg-white text-[#6b21a8] border border-[#6b21a8]/20'
                    }`}
                  >
                    ฝั่งมินิมาร์ท
                  </button>
                  <button
                    type="button"
                    onClick={() => setWageBearer('resort')}
                    className={`h-8 px-2.5 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                      wageBearer === 'resort'
                        ? 'bg-[#6b21a8] text-white'
                        : 'bg-white text-[#6b21a8] border border-[#6b21a8]/20'
                    }`}
                  >
                    ฝั่งรีสอร์ต/บ้าน
                  </button>
                </div>

                {wageBearer === 'resort' && (
                  <div className="space-y-1.5">
                    <label className="block text-[11px] text-[#6b21a8]">
                      เลือกเจ้าหนี้เงินยืมทุนเพื่อหักกลบ (ไม่บังคับ)
                    </label>
                    <select
                      value={offsetLoanId}
                      onChange={(e) => setOffsetLoanId(e.target.value)}
                      className="w-full h-9 px-3 rounded-full bg-white text-[11px] text-[#1d1d1f] outline-none border border-[#6b21a8]/20"
                    >
                      <option value="">
                        -- ไม่หักกลบ (รอฝั่งบ้านโอนเงินชดเชยคืนร้าน) --
                      </option>
                      {openLoans.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.lenderName} (คงค้าง ฿{formatMoney(l.remainingAmount)})
                        </option>
                      ))}
                    </select>
                    {!offsetLoanId && (
                      <p className="text-[10.5px] text-[#9a5b00] bg-[#fff6e5] rounded-xl px-2.5 py-1.5">
                        ระบบจะขึ้นเตือนในประวัติว่า "ฝั่งบ้าน/รีสอร์ตยังไม่ได้โอนเงินชดเชยคืนร้าน"
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#6e6e73]">
                  จำนวนเงินที่รับชำระ (บาท) *
                </label>
                <button
                  type="button"
                  onClick={() => setPayAmount(String(round2(payTarget.balance)))}
                  className="text-[11px] font-medium text-[#1d6f3a] hover:underline cursor-pointer"
                >
                  จ่ายเต็มจำนวน
                </button>
              </div>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max={round2(payTarget.balance + 0.01)}
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-base font-bold text-right tabular-nums outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                หมายเหตุ (เช่น ทำงานอะไร / วันที่)
              </label>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder={
                  payMethod === 'wage_deduction'
                    ? 'เช่น ทำความสะอาดห้อง S1 วันที่ 20/12'
                    : 'เช่น จ่ายตอนเช็กเอาท์'
                }
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-xs outline-none"
              />
            </div>

            <div
              className={`rounded-2xl px-3.5 py-2.5 text-[11px] leading-relaxed ${
                payMethod === 'wage_deduction'
                  ? 'bg-[#f3e8ff] text-[#6b21a8]'
                  : 'bg-[#edf8f0] text-[#1d6f3a]'
              }`}
            >
              {payMethod === 'wage_deduction' ? (
                wageBearer === 'minimart' ? (
                  <>
                    ลดยอดหนี้ + บันทึกค่าใช้จ่ายร้าน (หมวดค่าแรง) •{' '}
                    <strong>ไม่บวกยอดขายและไม่กระทบเงินสด/บัญชีร้าน (0 บาท)</strong>
                  </>
                ) : offsetLoanId ? (
                  <>
                    ลดยอดหนี้ + หักลดยอดเงินยืมลงทุนคงค้าง •{' '}
                    <strong>ไม่บวกยอดขายและไม่กระทบเงินสด/บัญชีร้าน (0 บาท)</strong>
                  </>
                ) : (
                  <>
                    ลดยอดหนี้ + บันทึกติดป้ายรอฝั่งบ้านโอนชดเชย •{' '}
                    <strong>ไม่บวกยอดขายและไม่กระทบเงินสด/บัญชีร้าน (0 บาท)</strong>
                  </>
                )
              ) : (
                <>
                  ระบบจะลดยอดหนี้คงค้างและบวกเงินเข้ายอดรับชำระหนี้วันนี้{' '}
                  <strong>โดยไม่บวกเป็นยอดขายซ้ำ</strong>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isPaying}
                onClick={() => setPayTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isPaying}
                className="h-10 px-5 rounded-full bg-[#1d1d1f] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isPaying ? 'กำลังบันทึก...' : 'ยืนยันรับชำระหนี้'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Debtor / Credit Limit Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isUpdatingDebtor) setEditTarget(null);
          }}
        >
          <form
            onSubmit={handleSaveEditDebtor}
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              แก้ไขข้อมูล & วงเงินเครดิต
            </h3>

            <PosSegmentedControl<'resort_guest' | 'general'>
              options={[
                { value: 'resort_guest', label: 'แขกบ้านพัก' },
                { value: 'general', label: 'ลูกค้าทั่วไป' },
              ]}
              value={editGroup}
              onChange={setEditGroup}
              size="sm"
              fullWidth
            />

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                ชื่อลูกหนี้ *
              </label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {editGroup === 'resort_guest' && (
                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    เลขห้อง
                  </label>
                  <input
                    type="text"
                    value={editRoom}
                    onChange={(e) => setEditRoom(e.target.value)}
                    className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                  />
                </div>
              )}
              <div className={editGroup === 'resort_guest' ? '' : 'col-span-2'}>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  เบอร์โทร
                </label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                วงเงินเครดิตสูงสุด (บาท — 0 หรือว่าง = ไม่จำกัด)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={editCreditLimit}
                onChange={(e) => setEditCreditLimit(e.target.value)}
                placeholder="ไม่จำกัด"
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-semibold text-right tabular-nums outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isUpdatingDebtor}
                onClick={() => setEditTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isUpdatingDebtor}
                className="h-10 px-5 rounded-full bg-[#1d1d1f] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isUpdatingDebtor ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reimburse Resort Wage Confirmation Modal */}
      {reimburseTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isReimbursing) setReimburseTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                บันทึกฝั่งบ้านโอนคืนร้านแล้ว
              </h3>
              <p className="text-xs text-[#6e6e73] mt-0.5 tabular-nums">
                ยอดชดเชย <strong>฿{formatMoney(reimburseTarget.amount)}</strong> (จาก{' '}
                {reimburseTarget.debtorName})
              </p>
            </div>

            <PosSegmentedControl<'transfer' | 'cash'>
              options={[
                { value: 'transfer', label: 'บัญชีธนาคารร้าน' },
                { value: 'cash', label: 'เงินสดในเก๊ะ' },
              ]}
              value={reimburseMethod}
              onChange={setReimburseMethod}
              size="md"
              fullWidth
            />

            <div className="rounded-2xl bg-[#edf8f0] text-[#1d6f3a] px-3.5 py-2.5 text-[11px] leading-relaxed">
              บวกเงินคืนเข้ากระเป๋าเงินร้านและปลดป้ายเตือน (ถ้าเลือกเงินสดจะรวมในเก๊ะวันนี้ด้วย){' '}
              <strong>ไม่บวกเป็นยอดขายซ้ำ</strong>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isReimbursing}
                onClick={() => setReimburseTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isReimbursing}
                onClick={() => void handleConfirmReimburse()}
                className="h-10 px-5 rounded-full bg-[#1d1d1f] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isReimbursing ? 'กำลังบันทึก...' : 'ยืนยันรับเงินคืน'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Debt Payment Modal */}
      {editPayTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isUpdatingPay) setEditPayTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              แก้ไขรายการรับชำระหนี้
            </h3>
            <p className="text-xs text-[#6e6e73]">
              ลูกหนี้: <strong>{editPayTarget.debtorName}</strong> •{' '}
              {formatThaiDate(editPayTarget.dateKey)}
            </p>
            <PosSegmentedControl<'cash' | 'transfer'>
              options={[
                { value: 'cash', label: 'เงินสด' },
                { value: 'transfer', label: 'โอนเงิน' },
              ]}
              value={editPayMethod}
              onChange={setEditPayMethod}
              size="sm"
              fullWidth
            />
            <div className="space-y-2.5">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จำนวนเงิน (บาท) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={editPayAmount}
                  onChange={(e) => setEditPayAmount(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-bold text-right tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  หมายเหตุ
                </label>
                <input
                  type="text"
                  value={editPayNote}
                  onChange={(e) => setEditPayNote(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-xs outline-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isUpdatingPay}
                onClick={() => setEditPayTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isUpdatingPay}
                onClick={() => void handleConfirmUpdatePayment()}
                className="h-10 px-5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isUpdatingPay ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Debt Payment Confirm Modal */}
      {deletePayTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingPay) setDeletePayTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              ยืนยันลบรายการรับชำระหนี้?
            </h3>
            <p className="text-xs text-[#6e6e73] leading-relaxed">
              ลบรายการรับชำระ <strong>฿{formatMoney(deletePayTarget.amount)}</strong> ของ{' '}
              <strong>{deletePayTarget.debtorName}</strong> ระบบจะคืนยอดหนี้ค้างชำระ + หักยอดออกจากกระเป๋าเงินร้านและสรุปวันที่{' '}
              {formatThaiDate(deletePayTarget.dateKey)} อัตโนมัติ
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingPay}
                onClick={() => setDeletePayTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingPay}
                onClick={() => void handleConfirmDeletePayment()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isDeletingPay ? 'กำลังลบ...' : 'ยืนยันลบ'}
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
