import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Award,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import { PosSegmentedControl } from '../components/PosSegmentedControl';
import { PosSelect } from '../components/PosSelect';
import {
  formatLocalDate,
  formatThaiDate,
  shiftDateStr,
  THAI_MONTHS_FULL,
} from '../../utils/dateUtils';
import {
  addPosCashTransfer,
  addPosExpense,
  deleteCapitalLoanTransaction,
  deletePosCashTransfer,
  deletePosExpense,
  fetchMonthTopSellers,
  hashPosPin,
  recalculatePosStoreWallet,
  recordCapitalLoanTransaction,
  resetPosTestData,
  round2,
  savePosSecurityPin,
  subscribeToMonthDailySummaries,
  subscribeToPosCapitalLoans,
  subscribeToPosCashTransfers,
  subscribeToPosDailySummary,
  subscribeToPosExpenses,
  subscribeToPosSecurityPin,
  subscribeToPosStoreWallet,
  updatePosExpense,
  type PosSecurityPinConfig,
  type PosTopSellerItem,
} from '../services/posFirestore';
import {
  POS_EXPENSE_CATEGORIES,
  type PosCapitalLoan,
  type PosCapitalLoanTransaction,
  type PosCashTransfer,
  type PosDailySummary,
  type PosExpense,
  type PosStoreWallet,
} from '../types';

interface PosFinanceViewProps {
  isOnline: boolean;
  userName: string;
}

const formatMoney = (val: number): string =>
  val.toLocaleString('th-TH', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

const THAI_DAYS_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'] as const;
const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

const shiftMonthStr = (ym: string, deltaMonths: number): string => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const formatShortMonthPill = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const beShort = String(y + 543).slice(-2);
  return `${THAI_MONTHS_SHORT[m - 1] || ''} ${beShort}`;
};

const formatDayPillParts = (
  dateStr: string,
  todayKey: string,
  yesterdayKey: string
): { top: string; bottom: string } => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const top =
    dateStr === todayKey
      ? 'วันนี้'
      : dateStr === yesterdayKey
      ? 'เมื่อวาน'
      : THAI_DAYS_SHORT[dt.getDay()] || '';
  const bottom = `${d} ${THAI_MONTHS_SHORT[(m || 1) - 1] || ''}`;
  return { top, bottom };
};

const formatMonthLabel = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return `${THAI_MONTHS_FULL[m - 1] || ''} ${y + 543}`;
};

const formatTimeShort = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${formatThaiDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
};

const DEFAULT_WALLET: PosStoreWallet = {
  cashBalance: 0,
  bankBalance: 0,
  totalInventoryCostValue: 0,
  totalReceivables: 0,
  totalLoanOutstanding: 0,
};

export const PosFinanceView: React.FC<PosFinanceViewProps> = ({
  isOnline,
  userName,
}) => {
  const todayKey = formatLocalDate(new Date());
  const yesterdayKey = shiftDateStr(todayKey, -1);
  const defaultMonth = todayKey.slice(0, 7);

  const [subTab, setSubTab] = useState<
    'dashboard' | 'capital' | 'expenses' | 'transfers'
  >('dashboard');
  const [selectedDateKey, setSelectedDateKey] = useState(todayKey);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const dayStripRef = useRef<HTMLDivElement>(null);
  const monthStripRef = useRef<HTMLDivElement>(null);
  const swipeTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  const recentDays: string[] = [];
  for (let i = 29; i >= 0; i--) {
    recentDays.push(shiftDateStr(todayKey, -i));
  }
  if (selectedDateKey && !recentDays.includes(selectedDateKey)) {
    recentDays.unshift(selectedDateKey);
  }

  const recentMonths: string[] = [];
  for (let i = 11; i >= 0; i--) {
    recentMonths.push(shiftMonthStr(defaultMonth, -i));
  }
  if (selectedMonth && !recentMonths.includes(selectedMonth)) {
    recentMonths.unshift(selectedMonth);
  }

  useEffect(() => {
    if (subTab !== 'dashboard') return;
    const el = dayStripRef.current?.querySelector<HTMLElement>(
      `[data-day="${selectedDateKey}"]`
    );
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selectedDateKey, subTab]);

  useEffect(() => {
    if (subTab !== 'dashboard') return;
    const el = monthStripRef.current?.querySelector<HTMLElement>(
      `[data-month="${selectedMonth}"]`
    );
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [selectedMonth, subTab]);

  const [wallet, setWallet] = useState<PosStoreWallet>(DEFAULT_WALLET);
  const [selectedDaySummary, setSelectedDaySummary] =
    useState<PosDailySummary | null>(null);
  const [monthSummaries, setMonthSummaries] = useState<PosDailySummary[]>([]);
  const [loans, setLoans] = useState<PosCapitalLoan[]>([]);
  const [expenses, setExpenses] = useState<PosExpense[]>([]);
  const [cashTransfers, setCashTransfers] = useState<PosCashTransfer[]>([]);

  // Cash transfer form state
  const [transferDirection, setTransferDirection] = useState<
    'cash_to_bank' | 'bank_to_cash'
  >('cash_to_bank');
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNote, setTransferNote] = useState('');
  const [isSavingTransfer, setIsSavingTransfer] = useState(false);
  const [deleteTransferTarget, setDeleteTransferTarget] =
    useState<PosCashTransfer | null>(null);
  const [isDeletingTransfer, setIsDeletingTransfer] = useState(false);

  const [isRecalculating, setIsRecalculating] = useState(false);

  // Top sellers (on-demand per selectedMonth)
  const [topSellers, setTopSellers] = useState<PosTopSellerItem[] | null>(null);
  const [topSellersMonth, setTopSellersMonth] = useState<string>('');
  const [topSellerSort, setTopSellerSort] = useState<'qty' | 'profit'>('qty');
  const [isLoadingTopSellers, setIsLoadingTopSellers] = useState(false);

  // Optional Owner PIN Lock (OFF by default — protects Finance when non-family staff help)
  const [pinConfig, setPinConfig] = useState<PosSecurityPinConfig>({
    enabled: false,
    pinHash: '',
  });
  const [isPinUnlocked, setIsPinUnlocked] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('swanhill_pos_finance_unlocked') === '1';
    } catch {
      return false;
    }
  });
  const [pinEntryInput, setPinEntryInput] = useState('');
  const [pinEntryError, setPinEntryError] = useState<string | null>(null);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [newPinInput, setNewPinInput] = useState('');
  const [isSavingPin, setIsSavingPin] = useState(false);

  // Reset test data modal
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetKeepProducts, setResetKeepProducts] = useState(true);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [isResettingData, setIsResettingData] = useState(false);

  // Borrow form state
  const [borrowLenderName, setBorrowLenderName] = useState('');
  const [borrowAmount, setBorrowAmount] = useState('');
  const [borrowMethod, setBorrowMethod] = useState<'cash' | 'transfer'>('transfer');
  const [borrowNote, setBorrowNote] = useState('');
  const [isSavingBorrow, setIsSavingBorrow] = useState(false);

  // Repay loan modal
  const [repayTarget, setRepayTarget] = useState<PosCapitalLoan | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayMethod, setRepayMethod] = useState<'cash' | 'transfer'>('transfer');
  const [repayNote, setRepayNote] = useState('');
  const [isSavingRepay, setIsSavingRepay] = useState(false);

  // Delete capital loan transaction confirm modal
  const [deleteLoanTxTarget, setDeleteLoanTxTarget] = useState<{
    loan: PosCapitalLoan;
    tx: PosCapitalLoanTransaction;
  } | null>(null);
  const [isDeletingLoanTx, setIsDeletingLoanTx] = useState(false);

  // Expense form state (add / edit)
  const [editingExpense, setEditingExpense] = useState<PosExpense | null>(null);
  const [expCategory, setExpCategory] = useState<string>(POS_EXPENSE_CATEGORIES[0]);
  const [expTitle, setExpTitle] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<'cash' | 'transfer'>('cash');
  const [expNote, setExpNote] = useState('');
  const [isSavingExpense, setIsSavingExpense] = useState(false);
  const [deleteExpenseTarget, setDeleteExpenseTarget] = useState<PosExpense | null>(
    null
  );
  const [isDeletingExpense, setIsDeletingExpense] = useState(false);

  // Toast
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ type, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3400);
  };

  useEffect(() => {
    const unsubWallet = subscribeToPosStoreWallet(setWallet);
    const unsubLoans = subscribeToPosCapitalLoans(setLoans);
    const unsubExpenses = subscribeToPosExpenses(setExpenses, 100);
    const unsubTransfers = subscribeToPosCashTransfers(setCashTransfers, 100);
    const unsubPin = subscribeToPosSecurityPin(setPinConfig);
    return () => {
      unsubWallet();
      unsubLoans();
      unsubExpenses();
      unsubTransfers();
      unsubPin();
    };
  }, []);

  useEffect(() => {
    const unsubDay = subscribeToPosDailySummary(
      selectedDateKey,
      setSelectedDaySummary
    );
    return () => unsubDay();
  }, [selectedDateKey]);

  useEffect(() => {
    const unsubMonth = subscribeToMonthDailySummaries(
      selectedMonth,
      setMonthSummaries
    );
    return () => unsubMonth();
  }, [selectedMonth]);

  // Store Health Formula: (Cash + Bank + Inventory Cost + Receivables) - Loan Outstanding
  const storeHealth = useMemo(() => {
    const totalAssets = round2(
      wallet.cashBalance +
        wallet.bankBalance +
        wallet.totalInventoryCostValue +
        wallet.totalReceivables
    );
    const netWorth = round2(totalAssets - wallet.totalLoanOutstanding);
    return { totalAssets, netWorth };
  }, [wallet]);

  // Selected Day P&L (works for today, yesterday, or any past date — 1 doc read)
  const dayPnl = useMemo(() => {
    const d = selectedDaySummary;
    const totalSales = round2(d?.totalSales ?? 0);
    const totalCogs = round2(d?.totalCogs ?? 0);
    const totalExpenses = round2(d?.totalExpenses ?? 0);
    const totalWriteOff = round2(d?.totalWriteOffCost ?? 0);
    const grossProfit = round2(totalSales - totalCogs);
    const netProfit = round2(grossProfit - totalExpenses - totalWriteOff);
    return {
      totalSales,
      totalCogs,
      totalExpenses,
      totalWriteOff,
      grossProfit,
      netProfit,
      salesCount: d?.salesCount ?? 0,
      cashSales: round2(d?.cashSales ?? 0),
      transferSales: round2(d?.transferSales ?? 0),
      creditSales: round2(d?.creditSales ?? 0),
    };
  }, [selectedDaySummary]);

  // Monthly P&L
  const monthPnl = useMemo(() => {
    let totalSales = 0;
    let totalCogs = 0;
    let totalExpenses = 0;
    let totalWriteOff = 0;
    let salesCount = 0;
    let cashSales = 0;
    let transferSales = 0;
    let creditSales = 0;
    monthSummaries.forEach((d) => {
      totalSales += d.totalSales ?? 0;
      totalCogs += d.totalCogs ?? 0;
      totalExpenses += d.totalExpenses ?? 0;
      totalWriteOff += d.totalWriteOffCost ?? 0;
      salesCount += d.salesCount ?? 0;
      cashSales += d.cashSales ?? 0;
      transferSales += d.transferSales ?? 0;
      creditSales += d.creditSales ?? 0;
    });
    const cleanSales = round2(totalSales);
    const cleanCogs = round2(totalCogs);
    const cleanExpenses = round2(totalExpenses);
    const cleanWriteOff = round2(totalWriteOff);
    const grossProfit = round2(cleanSales - cleanCogs);
    const netProfit = round2(grossProfit - cleanExpenses - cleanWriteOff);
    return {
      totalSales: cleanSales,
      totalCogs: cleanCogs,
      totalExpenses: cleanExpenses,
      totalWriteOff: cleanWriteOff,
      grossProfit,
      netProfit,
      salesCount,
      cashSales: round2(cashSales),
      transferSales: round2(transferSales),
      creditSales: round2(creditSales),
    };
  }, [monthSummaries]);

  const loanStats = useMemo(() => {
    let borrowed = 0;
    let repaid = 0;
    let remaining = 0;
    loans.forEach((l) => {
      borrowed += l.borrowedAmount || 0;
      repaid += l.repaidAmount || 0;
      remaining += l.remainingAmount || 0;
    });
    return {
      borrowed: round2(borrowed),
      repaid: round2(repaid),
      remaining: round2(remaining),
    };
  }, [loans]);

  const handleLoadTopSellers = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถโหลดสินค้าขายดีได้');
      return;
    }
    setIsLoadingTopSellers(true);
    try {
      const list = await fetchMonthTopSellers(selectedMonth);
      setTopSellers(list);
      setTopSellersMonth(selectedMonth);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'โหลดอันดับสินค้าขายดีไม่สำเร็จ'
      );
    } finally {
      setIsLoadingTopSellers(false);
    }
  };

  const sortedTopSellers = useMemo(() => {
    if (!topSellers) return [];
    const copy = [...topSellers];
    if (topSellerSort === 'profit') {
      copy.sort((a, b) => b.totalProfit - a.totalProfit);
    } else {
      copy.sort((a, b) => b.totalQty - a.totalQty);
    }
    return copy.slice(0, 10);
  }, [topSellers, topSellerSort]);

  const handleConfirmResetTestData = async () => {
    const cleaned = resetConfirmText.trim().toUpperCase();
    if (cleaned !== 'RESET' && cleaned !== 'ยืนยัน') {
      showToast('err', 'กรุณาพิมพ์คำว่า RESET หรือ ยืนยัน ก่อนกดล้างข้อมูล');
      return;
    }
    setIsResettingData(true);
    try {
      const res = await resetPosTestData({ keepProducts: resetKeepProducts });
      setIsResetModalOpen(false);
      setResetConfirmText('');
      setTopSellers(null);
      showToast(
        'ok',
        resetKeepProducts
          ? `ล้างข้อมูลทดสอบเรียบร้อย (ลบ ${res.clearedDocs} รายการ • รีเซ็ตสต็อก ${res.resetProducts} สินค้าเป็น 0)`
          : `ล้างข้อมูล POS ทั้งหมดเรียบร้อย (${res.clearedDocs} รายการ)`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ล้างข้อมูลทดสอบไม่สำเร็จ'
      );
    } finally {
      setIsResettingData(false);
    }
  };

  const handleRecalculateWallet = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถคำนวณยอด Wallet ใหม่ได้');
      return;
    }
    setIsRecalculating(true);
    try {
      const res = await recalculatePosStoreWallet();
      showToast(
        'ok',
        `คำนวณ Wallet ใหม่เรียบร้อย • สต็อก ฿${formatMoney(
          res.totalInventoryCostValue
        )} • ลูกหนี้ ฿${formatMoney(res.totalReceivables)} • เงินยืม ฿${formatMoney(
          res.totalLoanOutstanding
        )}`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'คำนวณยอด Wallet ไม่สำเร็จ'
      );
    } finally {
      setIsRecalculating(false);
    }
  };

  const handleBorrowSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = borrowLenderName.trim();
    const amt = Number(borrowAmount);
    if (!cleanName) {
      showToast('err', 'กรุณาระบุชื่อผู้ให้ยืมลงทุน');
      return;
    }
    if (Number.isNaN(amt) || amt <= 0) {
      showToast('err', 'กรุณากรอกจำนวนเงินมากกว่า 0');
      return;
    }

    const existing = loans.find(
      (l) => l.lenderName.trim().toLowerCase() === cleanName.toLowerCase()
    );
    setIsSavingBorrow(true);
    try {
      await recordCapitalLoanTransaction({
        existingLoan: existing,
        lenderName: existing?.lenderName || cleanName,
        type: 'borrow',
        amount: amt,
        method: borrowMethod,
        note: borrowNote.trim() || undefined,
        userName,
      });
      setBorrowAmount('');
      setBorrowNote('');
      showToast('ok', `บันทึกยืมทุนจาก "${cleanName}" ฿${formatMoney(amt)} เรียบร้อย`);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'บันทึกเงินยืมลงทุนไม่สำเร็จ'
      );
    } finally {
      setIsSavingBorrow(false);
    }
  };

  const handleRepaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!repayTarget) return;
    const amt = Number(repayAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      showToast('err', 'กรุณากรอกจำนวนเงินมากกว่า 0');
      return;
    }

    setIsSavingRepay(true);
    try {
      await recordCapitalLoanTransaction({
        existingLoan: repayTarget,
        lenderName: repayTarget.lenderName,
        type: 'repay',
        amount: amt,
        method: repayMethod,
        note: repayNote.trim() || undefined,
        userName,
      });
      setRepayTarget(null);
      setRepayAmount('');
      setRepayNote('');
      showToast(
        'ok',
        `บันทึกคืนทุนให้ "${repayTarget.lenderName}" ฿${formatMoney(amt)} เรียบร้อย`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'บันทึกคืนทุนไม่สำเร็จ'
      );
    } finally {
      setIsSavingRepay(false);
    }
  };

  const handleConfirmDeleteLoanTx = async () => {
    if (!deleteLoanTxTarget) return;
    setIsDeletingLoanTx(true);
    try {
      await deleteCapitalLoanTransaction(
        deleteLoanTxTarget.loan,
        deleteLoanTxTarget.tx
      );
      setDeleteLoanTxTarget(null);
      showToast('ok', 'ลบรายการเงินยืม/คืนทุน และคืนยอดกระเป๋าเงินร้านเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบรายการเงินทุนไม่สำเร็จ'
      );
    } finally {
      setIsDeletingLoanTx(false);
    }
  };

  const resetExpenseForm = () => {
    setEditingExpense(null);
    setExpCategory(POS_EXPENSE_CATEGORIES[0]);
    setExpTitle('');
    setExpAmount('');
    setExpMethod('cash');
    setExpNote('');
  };

  const handleExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!expTitle.trim()) {
      showToast('err', 'กรุณากรอกชื่อรายการค่าใช้จ่าย');
      return;
    }
    if (Number.isNaN(amt) || amt <= 0) {
      showToast('err', 'กรุณากรอกจำนวนเงินมากกว่า 0');
      return;
    }

    setIsSavingExpense(true);
    try {
      if (editingExpense) {
        await updatePosExpense(editingExpense, {
          category: expCategory,
          title: expTitle.trim(),
          amount: amt,
          paymentMethod: expMethod,
          note: expNote.trim() || undefined,
        });
        showToast('ok', 'แก้ไขค่าใช้จ่ายเรียบร้อย');
      } else {
        await addPosExpense({
          category: expCategory,
          title: expTitle.trim(),
          amount: amt,
          paymentMethod: expMethod,
          note: expNote.trim() || undefined,
          userName,
        });
        showToast('ok', `บันทึกค่าใช้จ่าย ฿${formatMoney(amt)} เรียบร้อย`);
      }
      resetExpenseForm();
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'บันทึกค่าใช้จ่ายไม่สำเร็จ'
      );
    } finally {
      setIsSavingExpense(false);
    }
  };

  const handleConfirmDeleteExpense = async () => {
    if (!deleteExpenseTarget) return;
    setIsDeletingExpense(true);
    try {
      await deletePosExpense(deleteExpenseTarget);
      if (editingExpense?.id === deleteExpenseTarget.id) {
        resetExpenseForm();
      }
      setDeleteExpenseTarget(null);
      showToast('ok', 'ลบค่าใช้จ่ายและคืนยอดกระเป๋าเงินร้านเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบค่าใช้จ่ายไม่สำเร็จ'
      );
    } finally {
      setIsDeletingExpense(false);
    }
  };

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(transferAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      showToast('err', 'กรุณากรอกจำนวนเงินมากกว่า 0');
      return;
    }
    setIsSavingTransfer(true);
    try {
      await addPosCashTransfer({
        direction: transferDirection,
        amount: amt,
        note: transferNote.trim() || undefined,
        userName,
      });
      setTransferAmount('');
      setTransferNote('');
      showToast(
        'ok',
        transferDirection === 'cash_to_bank'
          ? `บันทึกนำเงินสดฝากบัญชีร้าน ฿${formatMoney(amt)} เรียบร้อย`
          : `บันทึกเบิกเงินจากบัญชีใส่เก๊ะ ฿${formatMoney(amt)} เรียบร้อย`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'บันทึกรายการโยกเงินไม่สำเร็จ'
      );
    } finally {
      setIsSavingTransfer(false);
    }
  };

  const handleConfirmDeleteTransfer = async () => {
    if (!deleteTransferTarget) return;
    setIsDeletingTransfer(true);
    try {
      await deletePosCashTransfer(deleteTransferTarget);
      setDeleteTransferTarget(null);
      showToast('ok', 'ลบรายการโยกเงินและคืนยอดกระเป๋าเดิมเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบรายการโยกเงินไม่สำเร็จ'
      );
    } finally {
      setIsDeletingTransfer(false);
    }
  };

  const renderPnlCard = (
    title: string,
    subtitle: string,
    data: typeof dayPnl
  ) => (
    <div className="bg-white rounded-[26px] border border-[#D5D9E0] p-5 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)] space-y-3 tabular-nums">
      <div>
        <h3 className="text-sm font-semibold text-[#1d1d1f]">{title}</h3>
        <p className="text-[11px] text-[#86868b]">
          {subtitle} • {data.salesCount} บิล
        </p>
      </div>

      <div className="space-y-2 text-xs">
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <span className="text-[#1d1d1f] font-medium">ยอดขายรวม</span>
            <span className="font-bold text-[#1d1d1f]">
              ฿{formatMoney(data.totalSales)}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[10px] font-medium">
            <span className="px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
              เงินสด ฿{formatMoney(data.cashSales)}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#e8f2ff] text-[#0057b8]">
              โอน ฿{formatMoney(data.transferSales)}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#fff6e5] text-[#9a5b00]">
              ลงบิล ฿{formatMoney(data.creditSales)}
            </span>
          </div>
        </div>
        <div className="flex justify-between pt-1">
          <span className="text-[#6e6e73]">- ต้นทุนของที่ขายไป</span>
          <span className="font-medium text-[#b4232c]">
            -฿{formatMoney(data.totalCogs)}
          </span>
        </div>
        <div className="flex justify-between border-t border-black/[0.05] pt-1.5">
          <span className="text-[#6e6e73] font-medium">กำไรจากการขาย (ก่อนหักค่าใช้จ่าย)</span>
          <span className="font-semibold text-[#1d1d1f]">
            ฿{formatMoney(data.grossProfit)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6e6e73]">- ค่าใช้จ่ายร้าน</span>
          <span className="font-medium text-[#b4232c]">
            -฿{formatMoney(data.totalExpenses)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6e6e73]">- ของเสีย / แตกหัก / เบิกใช้เอง</span>
          <span className="font-medium text-[#9a5b00]">
            -฿{formatMoney(data.totalWriteOff)}
          </span>
        </div>
      </div>

      <div className="border-t border-black/[0.08] pt-3 space-y-0.5">
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold text-[#1d1d1f]">กำไรสุทธิจริง</span>
          <span
            className={`text-2xl font-bold ${
              data.netProfit >= 0 ? 'text-[#1d6f3a]' : 'text-[#b4232c]'
            }`}
          >
            {data.netProfit < 0 ? '-' : ''}฿{formatMoney(Math.abs(data.netProfit))}
          </span>
        </div>
        <p className="text-[10px] text-[#86868b]">
          (ยอดขายรวม - ต้นทุนของที่ขาย - ค่าใช้จ่ายร้าน - ของเสีย)
        </p>
      </div>
    </div>
  );

  const downloadCsvFile = (filename: string, rows: string[][]) => {
    const csvBody = rows
      .map((r) =>
        r
          .map((cell) =>
            cell.includes(',') || cell.includes('"') || cell.includes('\n')
              ? `"${cell.replace(/"/g, '""')}"`
              : cell
          )
          .join(',')
      )
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csvBody], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportMonthSalesCsv = () => {
    const sorted = [...monthSummaries].sort((a, b) =>
      a.dateKey.localeCompare(b.dateKey)
    );
    const rows: string[][] = [
      [
        'วันที่',
        'จำนวนบิล',
        'ยอดขายรวม',
        'ขายเงินสด',
        'ขายโอน',
        'ลงบิล/ลูกหนี้',
        'ต้นทุนของที่ขาย',
        'ค่าใช้จ่ายร้าน',
        'ของเสีย/เบิกใช้เอง',
        'กำไรสุทธิ',
      ],
      ...sorted.map((s) => {
        const cashNet = round2(s.cashSales || 0);
        const gross = round2((s.totalSales || 0) - (s.totalCogs || 0));
        const net = round2(gross - (s.totalExpenses || 0) - (s.totalWriteOffCost || 0));
        return [
          s.dateKey,
          String(s.salesCount || 0),
          String(round2(s.totalSales || 0)),
          String(cashNet),
          String(round2(s.transferSales || 0)),
          String(round2(s.creditSales || 0)),
          String(round2(s.totalCogs || 0)),
          String(round2(s.totalExpenses || 0)),
          String(round2(s.totalWriteOffCost || 0)),
          String(net),
        ];
      }),
    ];
    downloadCsvFile(`swanhill-sales-${selectedMonth}.csv`, rows);
    showToast('ok', `ส่งออกสรุปยอดขายเดือน ${formatMonthLabel(selectedMonth)} แล้ว`);
  };

  const handleExportMonthExpensesCsv = () => {
    const filtered = expenses
      .filter((e) => e.dateKey.startsWith(selectedMonth))
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    const rows: string[][] = [
      ['วันที่', 'หมวดหมู่', 'รายการ', 'วิธีจ่าย', 'จำนวนเงิน', 'หมายเหตุ', 'ผู้บันทึก'],
      ...filtered.map((e) => [
        e.dateKey,
        e.category,
        e.title,
        e.paymentMethod === 'cash'
          ? 'เงินสด'
          : e.paymentMethod === 'transfer'
          ? 'บัญชีร้าน'
          : 'หักค่าแรง',
        String(round2(e.amount)),
        e.note || '',
        e.createdBy || '',
      ]),
    ];
    downloadCsvFile(`swanhill-expenses-${selectedMonth}.csv`, rows);
    showToast(
      'ok',
      `ส่งออกค่าใช้จ่ายเดือน ${formatMonthLabel(selectedMonth)} (${filtered.length} รายการ) แล้ว`
    );
  };

  const handleUnlockPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinEntryError(null);
    const hashed = await hashPosPin(pinEntryInput);
    if (hashed === pinConfig.pinHash) {
      setIsPinUnlocked(true);
      setPinEntryInput('');
      try {
        sessionStorage.setItem('swanhill_pos_finance_unlocked', '1');
      } catch {
        // Ignore
      }
    } else {
      setPinEntryError('รหัส PIN ไม่ถูกต้อง กรุณาลองใหม่');
      setPinEntryInput('');
    }
  };

  const handleLockFinanceNow = () => {
    setIsPinUnlocked(false);
    try {
      sessionStorage.removeItem('swanhill_pos_finance_unlocked');
    } catch {
      // Ignore
    }
  };

  const handleSavePinSetting = async (enable: boolean) => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline กรุณาต่อเน็ตก่อนตั้งค่า PIN');
      return;
    }
    setIsSavingPin(true);
    try {
      await savePosSecurityPin(enable, enable ? newPinInput : null, userName);
      if (enable) {
        setIsPinUnlocked(true);
        try {
          sessionStorage.setItem('swanhill_pos_finance_unlocked', '1');
        } catch {
          // Ignore
        }
        showToast('ok', 'เปิดใช้งานรหัส PIN ล็อกหน้าเงินทุนเรียบร้อย');
      } else {
        showToast('ok', 'ปิดรหัส PIN ล็อกหน้าเงินทุนแล้ว');
      }
      setNewPinInput('');
      setIsPinModalOpen(false);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'บันทึกการตั้งค่า PIN ไม่สำเร็จ'
      );
    } finally {
      setIsSavingPin(false);
    }
  };

  if (pinConfig.enabled && !isPinUnlocked) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-4 font-['Prompt']">
        <form
          onSubmit={(e) => void handleUnlockPin(e)}
          className="w-full max-w-xs bg-white rounded-[28px] border border-black/[0.08] p-6 shadow-xl space-y-4 text-center"
        >
          <div className="w-12 h-12 rounded-full bg-[#EEF5FF] text-[#2563EB] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#1d1d1f]">
              หน้าเงินทุน & กำไร ถูกล็อกด้วย PIN
            </h2>
            <p className="text-xs text-[#667085] mt-1">
              กรอกรหัส PIN 4 หลักของเจ้าของร้านเพื่อดูข้อมูลการเงิน
            </p>
          </div>
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            autoFocus
            value={pinEntryInput}
            onChange={(e) =>
              setPinEntryInput(e.target.value.replace(/\D/g, '').slice(0, 4))
            }
            placeholder="••••"
            className="w-full h-14 px-4 rounded-2xl bg-[#F2F4F7] focus:bg-white border-2 border-transparent focus:border-[#2563EB] text-center text-2xl font-extrabold tracking-[0.5em] text-[#1d1d1f] outline-none"
          />
          {pinEntryError && (
            <p className="text-xs font-medium text-[#b4232c]">{pinEntryError}</p>
          )}
          <button
            type="submit"
            disabled={pinEntryInput.length !== 4}
            className="w-full h-11 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold cursor-pointer disabled:opacity-40"
          >
            ปลดล็อก
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4 font-['Prompt'] pb-24 md:pb-10">
      {/* Sub Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <PosSegmentedControl<'dashboard' | 'capital' | 'expenses' | 'transfers'>
          options={[
            {
              value: 'dashboard',
              label: 'ภาพรวม & สุขภาพร้าน',
              icon: <Activity className="w-4 h-4" />,
            },
            {
              value: 'capital',
              label: `เงินยืมลงทุน (${loans.length})`,
              icon: <Users className="w-4 h-4" />,
            },
            {
              value: 'expenses',
              label: 'ค่าใช้จ่ายร้าน',
              icon: <Receipt className="w-4 h-4" />,
            },
            {
              value: 'transfers',
              label: 'โยกเงิน',
              icon: <ArrowLeftRight className="w-4 h-4" />,
            },
          ]}
          value={subTab}
          onChange={setSubTab}
          size="md"
        />

        {subTab === 'dashboard' && (
          <div className="w-full flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportMonthSalesCsv}
              className="h-9 px-3.5 rounded-full bg-white hover:bg-black/[0.04] text-[#1d1d1f] border border-black/[0.08] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="ส่งออกสรุปยอดขายรายวันของเดือนที่เลือกเป็น Excel/CSV"
            >
              <Download className="w-3.5 h-3.5 text-[#16A34A]" />
              <span>ส่งออกยอดขาย CSV</span>
            </button>
            <button
              type="button"
              onClick={handleExportMonthExpensesCsv}
              className="h-9 px-3.5 rounded-full bg-white hover:bg-black/[0.04] text-[#1d1d1f] border border-black/[0.08] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
              title="ส่งออกรายการค่าใช้จ่ายของเดือนที่เลือกเป็น Excel/CSV"
            >
              <Download className="w-3.5 h-3.5 text-[#D97706]" />
              <span>ส่งออกค่าใช้จ่าย CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setNewPinInput('');
                setIsPinModalOpen(true);
              }}
              className={`h-9 px-3.5 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                pinConfig.enabled
                  ? 'bg-[#EEF5FF] text-[#1D4ED8] border-[#93C5FD]'
                  : 'bg-white hover:bg-black/[0.04] text-[#1d1d1f] border-black/[0.08]'
              }`}
              title="ตั้งค่ารหัส PIN 4 หลักล็อกหน้าเงินทุนเมื่อให้คนอื่นช่วยขาย"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{pinConfig.enabled ? 'PIN: เปิดอยู่' : 'ตั้งรหัส PIN'}</span>
            </button>
            {pinConfig.enabled && (
              <button
                type="button"
                onClick={handleLockFinanceNow}
                className="h-9 px-3 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                title="ล็อกหน้าเงินทุนทันที"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>ล็อกทันที</span>
              </button>
            )}
            <button
              type="button"
              disabled={!isOnline || isRecalculating}
              onClick={() => void handleRecalculateWallet()}
              className="h-9 px-3.5 rounded-full bg-white hover:bg-black/[0.04] text-[#1d1d1f] border border-black/[0.08] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shadow-2xs"
              title="คำนวณยอดสต็อก ลูกหนี้ และเงินยืมลงทุนใน Wallet ใหม่จากข้อมูลจริง"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#2563EB] ${isRecalculating ? 'animate-spin' : ''}`}
              />
              <span>
                {isRecalculating ? 'กำลังคำนวณ...' : 'คำนวณยอด Wallet ใหม่'}
              </span>
            </button>
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => {
                setResetKeepProducts(true);
                setResetConfirmText('');
                setIsResetModalOpen(true);
              }}
              className="h-9 px-3.5 rounded-full bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shadow-2xs"
              title="ล้างข้อมูลทดสอบทั้งหมดก่อนเปิดร้านจริง"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ล้างข้อมูลทดสอบ</span>
            </button>
          </div>
        )}
      </div>

      {/* DASHBOARD TAB */}
      {subTab === 'dashboard' && (
        <div className="space-y-4">
          {!isOnline && (
            <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 text-[#9a5b00] px-4 py-3 text-xs flex items-center gap-2">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                กำลัง <strong>Offline</strong> — ปุ่ม "คำนวณยอด Wallet ใหม่" ถูกปิดชั่วคราวจนกว่าจะเชื่อมต่ออินเทอร์เน็ต
              </span>
            </div>
          )}

          {/* Store Health (Net Worth Check) - Bright Apple Light Theme */}
          <div className="bg-white text-[#1d1d1f] rounded-[28px] p-5 sm:p-6 shadow-sm border border-black/[0.08] space-y-5 tabular-nums">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF3] text-[#15803D] text-xs font-semibold">
                  <TrendingUp className="w-3.5 h-3.5" />
                  <span>สรุปฐานะเงินร้าน (กำไรสะสมจริง)</span>
                </span>
                <p
                  className={`text-3xl sm:text-4xl font-extrabold tracking-tight ${
                    storeHealth.netWorth < 0 ? 'text-[#C92A2A]' : 'text-[#1d1d1f]'
                  }`}
                >
                  {storeHealth.netWorth < 0 ? '-' : ''}฿
                  {formatMoney(Math.abs(storeHealth.netWorth))}
                </p>
                <p className="text-xs text-[#667085]">
                  ถ้าขายของในร้านหมด + เก็บหนี้ครบ - คืนเงินยืมทุนทั้งหมด จะเหลือกำไรสุทธิของร้านเท่านี้
                </p>
              </div>
              <div className="rounded-2xl bg-[#F2F4F7] border border-black/[0.05] px-4 py-3 text-xs space-y-0.5 shrink-0">
                <p className="text-[#475467] font-medium">ทรัพย์สินรวมของร้าน</p>
                <p className="text-lg font-bold text-[#1d1d1f]">
                  {storeHealth.totalAssets < 0 ? '-' : ''}฿
                  {formatMoney(Math.abs(storeHealth.totalAssets))}
                </p>
                <p className="text-[11px] text-[#667085]">เงินสด + บัญชี + สต็อก + ลูกหนี้</p>
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              <div className="rounded-2xl bg-[#F0FDF4] border border-[#BBF7D0]/80 p-3.5">
                <p className="text-[#166534] text-[11px] font-semibold">เงินสดในเก๊ะ</p>
                <p
                  className={`text-base font-bold mt-1 ${
                    wallet.cashBalance < 0 ? 'text-[#C92A2A]' : 'text-[#14532D]'
                  }`}
                >
                  {wallet.cashBalance < 0 ? '-' : ''}฿
                  {formatMoney(Math.abs(wallet.cashBalance))}
                </p>
                <p className="text-[11px] text-[#475467] mt-0.5">เงินสดหน้าร้านที่มีตอนนี้</p>
              </div>
              <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE]/80 p-3.5">
                <p className="text-[#1E40AF] text-[11px] font-semibold">เงินในบัญชีร้าน</p>
                <p
                  className={`text-base font-bold mt-1 ${
                    wallet.bankBalance < 0 ? 'text-[#C92A2A]' : 'text-[#1E3A8A]'
                  }`}
                >
                  {wallet.bankBalance < 0 ? '-' : ''}฿
                  {formatMoney(Math.abs(wallet.bankBalance))}
                </p>
                <p className="text-[11px] text-[#475467] mt-0.5">เงินโอนเข้าบัญชีร้าน</p>
              </div>
              <div className="rounded-2xl bg-[#FFFBEB] border border-[#FDE68A]/90 p-3.5">
                <p className="text-[#B45309] text-[11px] font-semibold">มูลค่าสต็อก (ทุน)</p>
                <p className="text-base font-bold text-[#78350F] mt-1">
                  ฿{formatMoney(wallet.totalInventoryCostValue)}
                </p>
                <p className="text-[11px] text-[#475467] mt-0.5">ราคาทุนของที่ยังอยู่บนชั้น</p>
              </div>
              <div className="rounded-2xl bg-[#FDF2F8] border border-[#FBCFE8]/90 p-3.5">
                <p className="text-[#9D174D] text-[11px] font-semibold">ลูกหนี้ค้างรับ</p>
                <p className="text-base font-bold text-[#831843] mt-1">
                  ฿{formatMoney(wallet.totalReceivables)}
                </p>
                <p className="text-[11px] text-[#475467] mt-0.5">ยอดลงบิลที่ยังเก็บไม่ได้</p>
              </div>
              <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] p-3.5 col-span-2 lg:col-span-1">
                <p className="text-[#B91C1C] text-[11px] font-semibold">- เงินยืมลงทุนคงค้าง</p>
                <p className="text-base font-bold text-[#991B1B] mt-1">
                  -฿{formatMoney(wallet.totalLoanOutstanding)}
                </p>
                <p className="text-[11px] text-[#7F1D1D]/80 mt-0.5">เงินทุนที่ยืมมา ยังไม่คืน</p>
              </div>
            </div>
          </div>

          {/* Swipeable Horizontal Date & Month Strips */}
          <div className="bg-white rounded-[24px] border border-black/[0.08] p-3.5 shadow-2xs space-y-3">
            {/* Day Strip */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1d1d1f] inline-flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-[#2563EB]" />
                  <span>ดูยอดรายวัน</span>
                  <span className="text-[11px] font-normal text-[#667085]">
                    (ปัดซ้าย-ขวาเลือกวันได้)
                  </span>
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedDateKey(shiftDateStr(selectedDateKey, -1))}
                    className="w-7 h-7 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f] flex items-center justify-center cursor-pointer"
                    title="วันก่อนหน้า"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={selectedDateKey >= todayKey}
                    onClick={() => setSelectedDateKey(shiftDateStr(selectedDateKey, 1))}
                    className="w-7 h-7 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f] flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                    title="วันถัดไป"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <label
                    className="relative h-7 px-2.5 rounded-full bg-[#EEF5FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    title="เลือกจากปฏิทิน"
                  >
                    <Calendar className="w-3 h-3" />
                    <span>ปฏิทิน</span>
                    <input
                      type="date"
                      max={todayKey}
                      value={selectedDateKey}
                      onChange={(e) => {
                        if (e.target.value) setSelectedDateKey(e.target.value);
                      }}
                      className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    />
                  </label>
                </div>
              </div>

              <div
                ref={dayStripRef}
                className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {recentDays.map((dKey) => {
                  const active = dKey === selectedDateKey;
                  const { top, bottom } = formatDayPillParts(
                    dKey,
                    todayKey,
                    yesterdayKey
                  );
                  return (
                    <button
                      key={dKey}
                      type="button"
                      data-day={dKey}
                      onClick={() => setSelectedDateKey(dKey)}
                      className={`shrink-0 snap-center min-w-[64px] px-3 py-2 rounded-2xl text-center transition-all cursor-pointer tabular-nums ${
                        active
                          ? 'bg-[#2563EB] text-white shadow-sm'
                          : 'bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f]'
                      }`}
                    >
                      <div
                        className={`text-[10px] font-semibold leading-tight ${
                          active ? 'text-white/85' : 'text-[#667085]'
                        }`}
                      >
                        {top}
                      </div>
                      <div className="text-xs font-bold leading-tight mt-0.5 whitespace-nowrap">
                        {bottom}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Month Strip */}
            <div className="pt-2.5 border-t border-black/[0.06] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#1d1d1f]">
                  ดูยอดรายเดือน
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedMonth(shiftMonthStr(selectedMonth, -1))}
                    className="w-7 h-7 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f] flex items-center justify-center cursor-pointer"
                    title="เดือนก่อนหน้า"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={selectedMonth >= defaultMonth}
                    onClick={() => setSelectedMonth(shiftMonthStr(selectedMonth, 1))}
                    className="w-7 h-7 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#1d1d1f] flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                    title="เดือนถัดไป"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                ref={monthStripRef}
                className="flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {recentMonths.map((ym) => {
                  const active = ym === selectedMonth;
                  return (
                    <button
                      key={ym}
                      type="button"
                      data-month={ym}
                      onClick={() => setSelectedMonth(ym)}
                      className={`shrink-0 snap-center h-8 px-3.5 rounded-full text-xs font-semibold transition-all cursor-pointer whitespace-nowrap tabular-nums ${
                        active
                          ? 'bg-[#16A34A] text-white shadow-xs'
                          : 'bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#344054]'
                      }`}
                    >
                      {formatShortMonthPill(ym)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) swipeTouchStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              const start = swipeTouchStartRef.current;
              swipeTouchStartRef.current = null;
              const t = e.changedTouches[0];
              if (!start || !t) return;
              const dx = t.clientX - start.x;
              const dy = t.clientY - start.y;
              if (Math.abs(dx) >= 65 && Math.abs(dx) > Math.abs(dy) * 2) {
                if (dx > 0) {
                  setSelectedDateKey(shiftDateStr(selectedDateKey, -1));
                } else if (selectedDateKey < todayKey) {
                  setSelectedDateKey(shiftDateStr(selectedDateKey, 1));
                }
              }
            }}
          >
            {renderPnlCard(
              selectedDateKey === todayKey
                ? 'ยอดขาย & กำไรวันนี้'
                : selectedDateKey === yesterdayKey
                ? 'ยอดขาย & กำไรเมื่อวาน'
                : 'ยอดขาย & กำไรรายวัน',
              formatThaiDate(selectedDateKey),
              dayPnl
            )}
            {renderPnlCard(
              'ยอดขาย & กำไรรายเดือน',
              formatMonthLabel(selectedMonth),
              monthPnl
            )}
          </div>

          {/* Top Sellers (On-demand per selected month — 0 reads unless clicked) */}
          <div className="bg-white rounded-[26px] border border-[#D5D9E0] p-5 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)] space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-full bg-[#fff6e5] text-[#d97706] flex items-center justify-center shrink-0">
                  <Award className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[#1d1d1f]">
                    อันดับสินค้าขายดี • {formatMonthLabel(selectedMonth)}
                  </h3>
                  <p className="text-[11px] text-[#86868b]">
                    กดโหลดเมื่อต้องการดูเพื่อประหยัดโควตาอ่านข้อมูล
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {topSellers !== null && topSellersMonth === selectedMonth && (
                  <PosSegmentedControl<'qty' | 'profit'>
                    options={[
                      { value: 'qty', label: 'ขายได้เยอะสุด' },
                      { value: 'profit', label: 'กำไรสูงสุด' },
                    ]}
                    value={topSellerSort}
                    onChange={setTopSellerSort}
                    size="sm"
                  />
                )}
                <button
                  type="button"
                  disabled={!isOnline || isLoadingTopSellers}
                  onClick={() => void handleLoadTopSellers()}
                  className="h-9 px-4 rounded-full bg-[#1d1d1f] hover:bg-black text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isLoadingTopSellers ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {isLoadingTopSellers
                      ? 'กำลังวิเคราะห์...'
                      : topSellersMonth === selectedMonth
                      ? 'อัปเดตอันดับ'
                      : 'ดูสินค้าขายดี'}
                  </span>
                </button>
              </div>
            </div>

            {topSellers !== null && topSellersMonth === selectedMonth && (
              sortedTopSellers.length === 0 ? (
                <p className="text-xs text-[#86868b] text-center py-6">
                  ยังไม่มีรายการขายสำเร็จในเดือน {formatMonthLabel(selectedMonth)}
                </p>
              ) : (
                <div className="divide-y divide-black/[0.05] tabular-nums">
                  {sortedTopSellers.map((item, idx) => (
                    <div
                      key={item.productId}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-6 h-6 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 ${
                            idx === 0
                              ? 'bg-[#FEF3C7] text-[#B45309]'
                              : idx === 1
                              ? 'bg-[#F1F5F9] text-[#475569]'
                              : idx === 2
                              ? 'bg-[#FFEDD5] text-[#C2410C]'
                              : 'bg-[#f2f2f7] text-[#6e6e73]'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-[#1d1d1f] truncate">
                            {item.name}
                          </p>
                          <p className="text-[11px] text-[#86868b]">
                            ขายไป {item.billCount} บิล • ยอดขาย ฿
                            {formatMoney(item.totalRevenue)}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-bold text-[#1d1d1f]">
                          {item.totalQty} ชิ้น
                        </p>
                        <p
                          className={`text-[11px] font-semibold ${
                            item.totalProfit >= 0
                              ? 'text-[#1d6f3a]'
                              : 'text-[#b4232c]'
                          }`}
                        >
                          กำไร ฿{formatMoney(item.totalProfit)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* CAPITAL LOANS TAB */}
      {subTab === 'capital' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
            <div className="bg-[#fbfbfd] rounded-[24px] border border-black/[0.06] p-4">
              <p className="text-[11px] text-[#86868b]">ยืมลงทุนสะสมรวม</p>
              <p className="text-xl font-bold text-[#1d1d1f]">
                ฿{formatMoney(loanStats.borrowed)}
              </p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[24px] border border-black/[0.06] p-4">
              <p className="text-[11px] text-[#86868b]">คืนทุนแล้วรวม</p>
              <p className="text-xl font-bold text-[#1d6f3a]">
                ฿{formatMoney(loanStats.repaid)}
              </p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[24px] border border-black/[0.06] p-4">
              <p className="text-[11px] text-[#86868b]">เงินยืมคงค้างรวม</p>
              <p className="text-xl font-bold text-[#b4232c]">
                ฿{formatMoney(loanStats.remaining)}
              </p>
            </div>
          </div>

          {/* Borrow Form */}
          <form
            onSubmit={handleBorrowSubmit}
            className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] p-5 shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)] space-y-3.5 max-w-2xl"
          >
            <h3 className="text-sm font-semibold text-[#1d1d1f] inline-flex items-center gap-1.5">
              <ArrowDownLeft className="w-4 h-4 text-[#1d6f3a]" />
              <span>บันทึกยืมเงินมาลงทุนเข้าร้าน</span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  ชื่อผู้ให้ยืมลงทุน *
                </label>
                <input
                  type="text"
                  list="pos-lender-names"
                  required
                  value={borrowLenderName}
                  onChange={(e) => setBorrowLenderName(e.target.value)}
                  placeholder="เช่น คิง, แม่, พ่อ"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
                <datalist id="pos-lender-names">
                  {loans.map((l) => (
                    <option key={l.id} value={l.lenderName} />
                  ))}
                </datalist>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จำนวนเงิน (บาท) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={borrowAmount}
                  onChange={(e) => setBorrowAmount(e.target.value)}
                  placeholder="เช่น 10000"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-semibold text-right tabular-nums outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  รับเงินเข้าช่องทาง
                </label>
                <PosSegmentedControl<'cash' | 'transfer'>
                  options={[
                    { value: 'transfer', label: 'บัญชีธนาคารร้าน' },
                    { value: 'cash', label: 'เงินสดในเก๊ะ' },
                  ]}
                  value={borrowMethod}
                  onChange={setBorrowMethod}
                  size="sm"
                  fullWidth
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  หมายเหตุ (ถ้ามี)
                </label>
                <input
                  type="text"
                  value={borrowNote}
                  onChange={(e) => setBorrowNote(e.target.value)}
                  placeholder="เช่น ทุนซื้อของรอบแรก"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSavingBorrow}
              className="w-full sm:w-auto h-11 px-6 rounded-full bg-[#28A745] hover:bg-[#218838] text-white text-sm font-bold cursor-pointer disabled:opacity-50 shadow-sm"
            >
              {isSavingBorrow ? 'กำลังบันทึก...' : 'บันทึกเงินยืมลงทุน'}
            </button>
          </form>

          {/* Lenders List */}
          <div className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] overflow-hidden shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)]">
            {loans.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Wallet className="w-8 h-8 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium text-[#1d1d1f]">
                  ยังไม่มีรายการเงินยืมลงทุน
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {loans.map((l) => {
                  const hasRemain = (l.remainingAmount || 0) > 0;
                  const recentTx = [...(l.transactions || [])].sort((a, b) =>
                    b.createdAt.localeCompare(a.createdAt)
                  );
                  return (
                    <div key={l.id} className="p-4 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 tabular-nums">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-[#1d1d1f]">
                              {l.lenderName}
                            </span>
                            {!hasRemain && (
                              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
                                คืนครบแล้ว
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#86868b]">
                            ยืม ฿{formatMoney(l.borrowedAmount || 0)} • คืนแล้ว ฿
                            {formatMoney(l.repaidAmount || 0)}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`text-base font-bold ${
                              hasRemain ? 'text-[#b4232c]' : 'text-[#1d6f3a]'
                            }`}
                          >
                            คงค้าง ฿{formatMoney(Math.max(0, l.remainingAmount || 0))}
                          </span>
                          {hasRemain && (
                            <button
                              type="button"
                              onClick={() => {
                                setRepayTarget(l);
                                setRepayAmount(String(round2(l.remainingAmount)));
                                setRepayMethod('transfer');
                                setRepayNote('');
                              }}
                              className="h-8 px-3 rounded-full bg-[#1d1d1f] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              <span>โอนคืนทุน</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {recentTx.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                          {recentTx.map((tx) => {
                            const canDelete =
                              tx.method === 'cash' || tx.method === 'transfer';
                            return (
                              <span
                                key={tx.id}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full ${
                                  tx.type === 'borrow'
                                    ? 'bg-[#f2f2f7] text-[#1d1d1f]'
                                    : 'bg-[#edf8f0] text-[#1d6f3a]'
                                }`}
                              >
                                <span>
                                  {tx.type === 'borrow' ? 'ยืม' : 'คืน'} ฿
                                  {formatMoney(tx.amount)} (
                                  {tx.method === 'cash'
                                    ? 'เงินสด'
                                    : tx.method === 'transfer'
                                    ? 'โอน'
                                    : tx.method === 'stock_in'
                                    ? 'ทุนของเข้า'
                                    : 'หักค่าแรง'}
                                  ) • {formatThaiDate(tx.createdAt)}
                                  {tx.note ? ` • ${tx.note}` : ''}
                                </span>
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteLoanTxTarget({ loan: l, tx })
                                    }
                                    className="w-4.5 h-4.5 rounded-full bg-black/[0.08] hover:bg-[#b4232c] hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                                    title="ลบรายการนี้และคืนยอดเงิน"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* EXPENSES TAB */}
      {subTab === 'expenses' && (
        <div className="space-y-4">
          <form
            onSubmit={handleExpenseSubmit}
            className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] p-5 shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)] space-y-3.5 max-w-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#1d1d1f] inline-flex items-center gap-1.5">
                <Plus className="w-4 h-4" />
                <span>
                  {editingExpense
                    ? 'แก้ไขรายการค่าใช้จ่าย'
                    : 'บันทึกค่าใช้จ่ายร้าน'}
                </span>
              </h3>
              {editingExpense && (
                <button
                  type="button"
                  onClick={resetExpenseForm}
                  className="text-xs text-[#6e6e73] hover:text-[#1d1d1f] cursor-pointer"
                >
                  ยกเลิกการแก้ไข
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  หมวดหมู่
                </label>
                <PosSelect
                  value={expCategory}
                  onChange={setExpCategory}
                  options={POS_EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  ชื่อรายการ *
                </label>
                <input
                  type="text"
                  required
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                  placeholder="เช่น ค่าถุงหิ้ว 6x14 / ค่าน้ำแข็ง"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จำนวนเงิน (บาท) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-semibold text-right tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จ่ายจาก
                </label>
                <PosSegmentedControl<'cash' | 'transfer'>
                  options={[
                    { value: 'cash', label: 'เงินสด' },
                    { value: 'transfer', label: 'บัญชีร้าน' },
                  ]}
                  value={expMethod}
                  onChange={setExpMethod}
                  size="sm"
                  fullWidth
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  หมายเหตุ (ถ้ามี)
                </label>
                <input
                  type="text"
                  value={expNote}
                  onChange={(e) => setExpNote(e.target.value)}
                  placeholder="รายละเอียดเพิ่มเติม"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSavingExpense}
              className="w-full sm:w-auto h-11 px-6 rounded-full bg-[#007AFF] hover:bg-[#0066D6] text-white text-sm font-bold cursor-pointer disabled:opacity-50 shadow-sm"
            >
              {isSavingExpense
                ? 'กำลังบันทึก...'
                : editingExpense
                ? 'บันทึกการแก้ไข'
                : 'บันทึกค่าใช้จ่าย'}
            </button>
          </form>

          {/* Expenses List */}
          <div className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] overflow-hidden shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)]">
            {expenses.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Receipt className="w-8 h-8 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium text-[#1d1d1f]">
                  ยังไม่มีรายการค่าใช้จ่าย
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {expenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[#1d1d1f] truncate">
                          {exp.title}
                        </span>
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#f2f2f7] text-[#6e6e73]">
                          {exp.category}
                        </span>
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                            exp.paymentMethod === 'cash'
                              ? 'bg-[#edf8f0] text-[#1d6f3a]'
                              : exp.paymentMethod === 'transfer'
                              ? 'bg-[#e8f2ff] text-[#0057b8]'
                              : 'bg-[#f3e8ff] text-[#6b21a8]'
                          }`}
                        >
                          {exp.paymentMethod === 'cash'
                            ? 'เงินสด'
                            : exp.paymentMethod === 'transfer'
                            ? 'บัญชีร้าน'
                            : 'หักค่าแรง'}
                        </span>
                      </div>
                      <p className="text-xs text-[#86868b] truncate">
                        {formatTimeShort(exp.createdAt)} • โดย {exp.createdBy}
                        {exp.note ? ` • ${exp.note}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="text-sm font-bold text-[#b4232c] mr-1">
                        -฿{formatMoney(exp.amount)}
                      </span>
                      {exp.paymentMethod === 'wage_deduction' ? (
                        <span
                          className="text-[10px] font-medium px-2.5 py-1 rounded-full bg-[#f3e8ff] text-[#6b21a8]"
                          title="รายการที่ผูกกับการรับชำระหนี้ลูกหนี้แบบหักค่าแรง — ล็อกเพื่อไม่ให้ยอดหนี้เพี้ยน"
                        >
                          ล็อก (หักค่าแรง)
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingExpense(exp);
                              setExpCategory(exp.category);
                              setExpTitle(exp.title);
                              setExpAmount(String(exp.amount));
                              setExpMethod(exp.paymentMethod as 'cash' | 'transfer');
                              setExpNote(exp.note || '');
                            }}
                            className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center cursor-pointer"
                            title="แก้ไข"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteExpenseTarget(exp)}
                            className="w-8 h-8 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] flex items-center justify-center cursor-pointer"
                            title="ลบ"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* CASH TRANSFERS TAB (Cash Drawer <-> Store Bank) */}
      {subTab === 'transfers' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
            <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
              <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#16A34A]" />
                <span>เงินสดในเก๊ะปัจจุบัน</span>
              </p>
              <p className="text-2xl font-extrabold text-[#15803D] mt-1">
                ฿{formatMoney(wallet.cashBalance)}
              </p>
            </div>
            <div className="bg-white rounded-2xl border border-black/[0.04] p-4 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
              <p className="text-xs font-medium text-[#667085] inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#2563EB]" />
                <span>เงินในบัญชีร้านปัจจุบัน</span>
              </p>
              <p className="text-2xl font-extrabold text-[#1D4ED8] mt-1">
                ฿{formatMoney(wallet.bankBalance)}
              </p>
            </div>
          </div>

          <form
            onSubmit={handleTransferSubmit}
            className="bg-white rounded-2xl border border-black/[0.04] p-5 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.08)] space-y-4 max-w-2xl"
          >
            <h3 className="text-sm font-bold text-[#1d1d1f] inline-flex items-center gap-2">
              <ArrowLeftRight className="w-4 h-4 text-[#0D9488]" />
              <span>โยกเงินระหว่างเก๊ะ ↔ บัญชีร้าน</span>
            </h3>

            <PosSegmentedControl<'cash_to_bank' | 'bank_to_cash'>
              options={[
                { value: 'cash_to_bank', label: 'เก๊ะเงินสด → ฝากบัญชีร้าน' },
                { value: 'bank_to_cash', label: 'บัญชีร้าน → เบิกใส่เก๊ะ' },
              ]}
              value={transferDirection}
              onChange={setTransferDirection}
              size="md"
              fullWidth
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จำนวนเงินที่โยก (บาท) *
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  placeholder="เช่น 1000"
                  className="w-full h-11 px-4 rounded-full bg-[#F2F4F7] focus:bg-white text-sm font-bold text-right tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  หมายเหตุ (ถ้ามี)
                </label>
                <input
                  type="text"
                  value={transferNote}
                  onChange={(e) => setTransferNote(e.target.value)}
                  placeholder={
                    transferDirection === 'cash_to_bank'
                      ? 'เช่น นำเงินสดฝากตู้ CDM'
                      : 'เช่น เบิกแบงก์ย่อยไว้ทอน'
                  }
                  className="w-full h-11 px-4 rounded-full bg-[#F2F4F7] focus:bg-white text-sm outline-none"
                />
              </div>
            </div>

            <div className="rounded-2xl bg-[#EBF8F6] text-[#0F766E] px-4 py-2.5 text-[11.5px] leading-relaxed">
              ระบบจะปรับยอดเงินสดและบัญชีร้านสวนทางกันเท่าๆ กันในธุรกรรมเดียว{' '}
              <strong>ยอด Net Worth คงเดิม 100%</strong> (ไม่นับเป็นยอดขายหรือค่าใช้จ่าย และรวมในสูตรปิดกะนับเงินสดอัตโนมัติ)
            </div>

            <button
              type="submit"
              disabled={isSavingTransfer}
              className="w-full sm:w-auto h-11 px-6 rounded-full bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-bold cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {isSavingTransfer ? 'กำลังบันทึก...' : 'บันทึกรายการโยกเงิน'}
            </button>
          </form>

          {/* Transfer History */}
          <div className="bg-white rounded-2xl border border-black/[0.04] overflow-hidden shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)]">
            {cashTransfers.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <ArrowLeftRight className="w-8 h-8 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium text-[#1d1d1f]">
                  ยังไม่มีประวัติการโยกเงิน
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {cashTransfers.map((tr) => {
                  const isToBank = tr.direction === 'cash_to_bank';
                  return (
                    <div
                      key={tr.id}
                      className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
                              isToBank
                                ? 'bg-[#EEF5FF] text-[#1D4ED8]'
                                : 'bg-[#ECFDF3] text-[#15803D]'
                            }`}
                          >
                            {isToBank
                              ? 'เก๊ะเงินสด → บัญชีร้าน'
                              : 'บัญชีร้าน → เก๊ะเงินสด'}
                          </span>
                        </div>
                        <p className="text-xs text-[#667085] truncate">
                          {formatTimeShort(tr.createdAt)} • โดย {tr.createdBy}
                          {tr.note ? ` • ${tr.note}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span className="text-sm font-bold text-[#1d1d1f] mr-1">
                          ฿{formatMoney(tr.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setDeleteTransferTarget(tr)}
                          className="w-8 h-8 rounded-full bg-[#FFEBE9] hover:bg-[#FFD8D4] text-[#C92A2A] flex items-center justify-center cursor-pointer"
                          title="ลบรายการโยกเงิน"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Repay Loan Modal */}
      {repayTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isSavingRepay) setRepayTarget(null);
          }}
        >
          <form
            onSubmit={handleRepaySubmit}
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                โอนคืนเงินยืมลงทุน
              </h3>
              <p className="text-xs text-[#6e6e73] mt-0.5 tabular-nums">
                {repayTarget.lenderName} • คงค้าง{' '}
                <strong className="text-[#b4232c]">
                  ฿{formatMoney(repayTarget.remainingAmount)}
                </strong>
              </p>
            </div>

            <PosSegmentedControl<'transfer' | 'cash'>
              options={[
                { value: 'transfer', label: 'บัญชีธนาคารร้าน' },
                { value: 'cash', label: 'เงินสดในเก๊ะ' },
              ]}
              value={repayMethod}
              onChange={setRepayMethod}
              size="md"
              fullWidth
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-[#6e6e73]">
                  จำนวนเงินที่คืน (บาท) *
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setRepayAmount(String(round2(repayTarget.remainingAmount)))
                  }
                  className="text-[11px] font-medium text-[#1d6f3a] hover:underline cursor-pointer"
                >
                  คืนทั้งหมด
                </button>
              </div>
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={round2(repayTarget.remainingAmount + 0.01)}
                required
                value={repayAmount}
                onChange={(e) => setRepayAmount(e.target.value)}
                className="w-full h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-base font-bold text-right tabular-nums outline-none"
              />
            </div>

            <input
              type="text"
              value={repayNote}
              onChange={(e) => setRepayNote(e.target.value)}
              placeholder="หมายเหตุ (ถ้ามี)"
              className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-xs outline-none"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingRepay}
                onClick={() => setRepayTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isSavingRepay}
                className="h-10 px-5 rounded-full bg-[#1d1d1f] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isSavingRepay ? 'กำลังบันทึก...' : 'ยืนยันคืนทุน'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Cash Transfer Confirm Modal */}
      {deleteTransferTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingTransfer) setDeleteTransferTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-white rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-[#1d1d1f]">
              ยืนยันลบรายการโยกเงิน?
            </h3>
            <p className="text-xs text-[#475467] leading-relaxed">
              ลบรายการ{' '}
              <strong>
                {deleteTransferTarget.direction === 'cash_to_bank'
                  ? 'เก๊ะเงินสด → บัญชีร้าน'
                  : 'บัญชีร้าน → เก๊ะเงินสด'}
              </strong>{' '}
              จำนวน <strong>฿{formatMoney(deleteTransferTarget.amount)}</strong> และคืนยอดกลับเข้ากระเป๋าเดิมและสรุปวันที่{' '}
              {formatThaiDate(deleteTransferTarget.dateKey)} อัตโนมัติ
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingTransfer}
                onClick={() => setDeleteTransferTarget(null)}
                className="h-10 px-4 rounded-full bg-[#F2F4F7] text-xs font-semibold cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingTransfer}
                onClick={() => void handleConfirmDeleteTransfer()}
                className="h-10 px-5 rounded-full bg-[#C92A2A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isDeletingTransfer ? 'กำลังลบ...' : 'ยืนยันลบ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Test Data Modal */}
      {isResetModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isResettingData) setIsResetModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#fdeff0] text-[#b4232c] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[#1d1d1f]">
                  ล้างข้อมูลทดสอบ POS ก่อนเปิดร้านจริง
                </h3>
                <p className="text-xs text-[#6e6e73] mt-0.5">
                  ลบยอดขาย บิล กะ สต็อกเข้า-ออก ลูกหนี้ เงินยืม ค่าใช้จ่าย และรีเซ็ต Wallet เป็น 0 (ไม่กระทบฝั่งบ้านพักและไม่ลบค่า AI/พร้อมเพย์)
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setResetKeepProducts(true)}
                className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                  resetKeepProducts
                    ? 'bg-[#edf8f0] border-[#16A34A]/40'
                    : 'bg-white border-black/[0.08]'
                }`}
              >
                <p className="text-xs font-semibold text-[#1d1d1f]">
                  เก็บรายชื่อสินค้า + บาร์โค้ดไว้ (แนะนำ)
                </p>
                <p className="text-[11px] text-[#6e6e73] mt-0.5">
                  ล้างยอดขาย/บัญชีทั้งหมด และรีเซ็ตจำนวนสต็อกกับทุนเฉลี่ยของสินค้าเป็น 0
                </p>
              </button>

              <button
                type="button"
                onClick={() => setResetKeepProducts(false)}
                className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer ${
                  !resetKeepProducts
                    ? 'bg-[#fdeff0] border-[#b4232c]/40'
                    : 'bg-white border-black/[0.08]'
                }`}
              >
                <p className="text-xs font-semibold text-[#b4232c]">
                  ล้างข้อมูล POS ทั้งหมด (ลบรายชื่อสินค้าด้วย)
                </p>
                <p className="text-[11px] text-[#6e6e73] mt-0.5">
                  เริ่มต้นมินิมาร์ทใหม่ว่างเปล่า 100%
                </p>
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6e6e73]">
                พิมพ์คำว่า <strong className="text-[#b4232c]">RESET</strong> หรือ{' '}
                <strong className="text-[#b4232c]">ยืนยัน</strong> เพื่อปลดล็อกปุ่มลบ
              </label>
              <input
                type="text"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="พิมพ์ RESET หรือ ยืนยัน"
                className="w-full h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-[#b4232c]/40 text-sm font-semibold outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isResettingData}
                onClick={() => setIsResetModalOpen(false)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={
                  isResettingData ||
                  (resetConfirmText.trim().toUpperCase() !== 'RESET' &&
                    resetConfirmText.trim() !== 'ยืนยัน')
                }
                onClick={() => void handleConfirmResetTestData()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-semibold cursor-pointer disabled:opacity-40"
              >
                {isResettingData ? 'กำลังล้างข้อมูล...' : 'ยืนยันล้างข้อมูลทดสอบ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Capital Loan Transaction Confirm Modal */}
      {deleteLoanTxTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingLoanTx) setDeleteLoanTxTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              ยืนยันลบรายการเงินทุน?
            </h3>
            <p className="text-xs text-[#6e6e73] leading-relaxed">
              ลบรายการ{' '}
              <strong>
                {deleteLoanTxTarget.tx.type === 'borrow' ? 'ยืมทุน' : 'คืนทุน'} ฿
                {formatMoney(deleteLoanTxTarget.tx.amount)}
              </strong>{' '}
              ของ <strong>{deleteLoanTxTarget.loan.lenderName}</strong> ระบบจะปรับยอดคงค้างและคืนยอด
              {deleteLoanTxTarget.tx.method === 'cash'
                ? 'เงินสดในเก๊ะ'
                : 'บัญชีร้าน'}{' '}
              ให้อัตโนมัติ
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingLoanTx}
                onClick={() => setDeleteLoanTxTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingLoanTx}
                onClick={() => void handleConfirmDeleteLoanTx()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isDeletingLoanTx ? 'กำลังลบ...' : 'ยืนยันลบ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Expense Confirm Modal */}
      {deleteExpenseTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingExpense) setDeleteExpenseTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              ยืนยันลบรายการค่าใช้จ่าย?
            </h3>
            <p className="text-xs text-[#6e6e73] leading-relaxed">
              ลบ "{deleteExpenseTarget.title}" (฿
              {formatMoney(deleteExpenseTarget.amount)})
              {deleteExpenseTarget.paymentMethod === 'wage_deduction'
                ? ' (รายการหักค่าแรง — ไม่กระทบเงินสด/บัญชีร้าน)'
                : ` และคืนเงินกลับเข้า${
                    deleteExpenseTarget.paymentMethod === 'cash'
                      ? 'เงินสดในเก๊ะ'
                      : 'บัญชีร้าน'
                  } อัตโนมัติ`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingExpense}
                onClick={() => setDeleteExpenseTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingExpense}
                onClick={() => void handleConfirmDeleteExpense()}
                className="h-10 px-5 rounded-full bg-[#b4232c] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isDeletingExpense ? 'กำลังลบ...' : 'ยืนยันลบ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner PIN Settings Modal */}
      {isPinModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isSavingPin) setIsPinModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1d1d1f]">
                รหัส PIN ล็อกหน้าเงินทุน & กำไร
              </h3>
              <button
                type="button"
                disabled={isSavingPin}
                onClick={() => setIsPinModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] flex items-center justify-center text-[#6e6e73] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#667085] leading-relaxed">
              เหมาะเวลาให้คนช่วยขาย (เช่น แม่บ้าน/พนักงานชั่วคราว) ใช้มือถือหรือ iPad คิดเงินหน้าร้าน แต่ไม่ให้เปิดดูยอดกำไรและเงินทุนของร้าน
            </p>
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6e6e73]">
                {pinConfig.enabled
                  ? 'ตั้งรหัส PIN 4 หลักใหม่ (ถ้าต้องการเปลี่ยน)'
                  : 'ตั้งรหัส PIN 4 หลัก (ตัวเลขเท่านั้น)'}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPinInput}
                onChange={(e) =>
                  setNewPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))
                }
                placeholder="เช่น 1234"
                className="w-full h-12 px-4 rounded-2xl bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-[#2563EB] text-center text-xl font-bold tracking-[0.4em] outline-none"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {pinConfig.enabled ? (
                <button
                  type="button"
                  disabled={isSavingPin || !isOnline}
                  onClick={() => void handleSavePinSetting(false)}
                  className="h-10 px-4 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] text-xs font-semibold cursor-pointer disabled:opacity-45"
                >
                  ปิดรหัส PIN
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSavingPin}
                  onClick={() => setIsPinModalOpen(false)}
                  className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isSavingPin || !isOnline || newPinInput.length !== 4}
                  onClick={() => void handleSavePinSetting(true)}
                  className="h-10 px-5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                >
                  {isSavingPin ? 'กำลังบันทึก...' : 'บันทึกรหัส PIN'}
                </button>
              </div>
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
