import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
  Ban,
  AlertTriangle,
  Star,
} from 'lucide-react';
import { LiquidSegmentedControl } from '../../components/LiquidSegmentedControl';
import {
  completePosSale,
  createQuickPosDebtor,
  round2,
  voidPosSale,
} from '../services/posFirestore';
import type {
  PosDebtor,
  PosPaymentMethod,
  PosProduct,
  PosSale,
} from '../types';
import { PosCameraScanner } from '../components/PosCameraScanner';
import { PosReceiptModal } from '../components/PosReceiptModal';
import { getCategoryStyle } from '../utils/posTheme';

const THAI_BANKNOTES: { amount: number; className: string }[] = [
  {
    amount: 20,
    className:
      'bg-[#E3F5E8] hover:bg-[#CDEFD7] text-[#17692C] border-[#7FD197]',
  },
  {
    amount: 50,
    className:
      'bg-[#E0F2FE] hover:bg-[#CBE8FD] text-[#035388] border-[#7CC4FA]',
  },
  {
    amount: 100,
    className:
      'bg-[#FDE8E8] hover:bg-[#FBD1D1] text-[#A81C1C] border-[#F59E9E]',
  },
  {
    amount: 500,
    className:
      'bg-[#F3E8FF] hover:bg-[#E7D4FF] text-[#6B21A8] border-[#C9A0F5]',
  },
  {
    amount: 1000,
    className:
      'bg-[#F7EFE1] hover:bg-[#EFE0C6] text-[#6E4914] border-[#D8B87E]',
  },
];

interface PosCheckoutViewProps {
  products: PosProduct[];
  debtors: PosDebtor[];
  todaySales: PosSale[];
  isOnline: boolean;
  userName: string;
}

interface CartEntry {
  product: PosProduct;
  qty: number;
}

const AUTOPRINT_KEY = 'swanhill_pos_autoprint';

const formatTimeShort = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const formatMoney = (val: number): string =>
  val.toLocaleString('th-TH', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

export const PosCheckoutView: React.FC<PosCheckoutViewProps> = ({
  products,
  debtors,
  todaySales,
  isOnline,
  userName,
}) => {
  const [subTab, setSubTab] = useState<'sell' | 'today'>('sell');
  const [scanInput, setScanInput] = useState('');
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('cash');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [selectedDebtorId, setSelectedDebtorId] = useState('');
  const [isQuickDebtorOpen, setIsQuickDebtorOpen] = useState(false);
  const [newDebtorGroup, setNewDebtorGroup] = useState<'resort_guest' | 'general'>('resort_guest');
  const [isCreatingDebtor, setIsCreatingDebtor] = useState(false);
  const newDebtorNameRef = useRef<HTMLInputElement>(null);
  const newDebtorRoomRef = useRef<HTMLInputElement>(null);
  const newDebtorPhoneRef = useRef<HTMLInputElement>(null);
  const newDebtorLimitRef = useRef<HTMLInputElement>(null);
  const scanInputRef = useRef<HTMLInputElement>(null);
  const [approvedOverLimitKey, setApprovedOverLimitKey] = useState<string | null>(null);

  const [autoPrint, setAutoPrint] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTOPRINT_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);

  // Receipt modal state
  const [receiptSale, setReceiptSale] = useState<PosSale | null>(null);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);

  // Void modal state
  const [voidTarget, setVoidTarget] = useState<PosSale | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);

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
    }, 3000);
  };

  const toggleAutoPrint = () => {
    setAutoPrint((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(AUTOPRINT_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const activeProducts = useMemo(
    () => products.filter((p) => p.isActive !== false),
    [products]
  );

  const quickProducts = useMemo(
    () => activeProducts.filter((p) => p.isQuickItem),
    [activeProducts]
  );

  const searchMatches = useMemo(() => {
    const term = scanInput.trim().toLowerCase();
    if (!term) return [];
    return activeProducts
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.barcode || '').toLowerCase().includes(term)
      )
      .slice(0, 8);
  }, [activeProducts, scanInput]);

  // Keep cart product snapshots fresh with latest stock/price from Firestore listener
  const liveCart = useMemo(() => {
    const map = new Map(products.map((p) => [p.id, p]));
    return cart.map((entry) => ({
      product: map.get(entry.product.id) || entry.product,
      qty: entry.qty,
    }));
  }, [cart, products]);

  const totalItems = useMemo(
    () => round2(liveCart.reduce((sum, e) => sum + e.qty, 0)),
    [liveCart]
  );
  const totalAmount = useMemo(
    () => round2(liveCart.reduce((sum, e) => sum + e.product.price * e.qty, 0)),
    [liveCart]
  );

  const cashReceivedNum =
    cashReceivedInput.trim() === '' ? totalAmount : Number(cashReceivedInput);
  const cashChange =
    paymentMethod === 'cash' && !Number.isNaN(cashReceivedNum)
      ? round2(cashReceivedNum - totalAmount)
      : 0;

  const selectedDebtor = useMemo(
    () => debtors.find((d) => d.id === selectedDebtorId) || null,
    [debtors, selectedDebtorId]
  );

  // Live Credit Limit Check
  const creditCheck = useMemo(() => {
    const oldBalance = round2(Math.max(0, selectedDebtor?.balance || 0));
    const projectedBalance = round2(oldBalance + totalAmount);
    const limit = round2(selectedDebtor?.creditLimit || 0);
    const hasLimit = Boolean(selectedDebtor) && limit > 0;
    const ratio = hasLimit ? projectedBalance / limit : 0;
    const isOverLimit = hasLimit && projectedBalance > limit;
    const isNearLimit = hasLimit && !isOverLimit && ratio >= 0.8;
    const overAmount = isOverLimit ? round2(projectedBalance - limit) : 0;
    const approvalKey = selectedDebtor ? `${selectedDebtor.id}:${totalAmount}` : '';
    return {
      oldBalance,
      projectedBalance,
      limit,
      hasLimit,
      pct: Math.round(ratio * 100),
      isOverLimit,
      isNearLimit,
      overAmount,
      approvalKey,
    };
  }, [selectedDebtor, totalAmount]);

  const isOverLimitApproved =
    !creditCheck.isOverLimit || approvedOverLimitKey === creditCheck.approvalKey;

  const addProductToCart = (product: PosProduct, qtyToAdd = 1) => {
    setCart((prev) => {
      const idx = prev.findIndex((e) => e.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], product, qty: round2(next[idx].qty + qtyToAdd) };
        return next;
      }
      return [...prev, { product, qty: round2(qtyToAdd) }];
    });
  };

  const updateCartQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((e) =>
          e.product.id === productId ? { ...e, qty: round2(e.qty + delta) } : e
        )
        .filter((e) => e.qty > 0)
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((e) => e.product.id !== productId));
  };

  const handleBarcodeLookupAndAdd = (
    rawCode: string
  ): { found: boolean; label: string } => {
    const code = rawCode.trim();
    if (!code) return { found: false, label: '-' };
    const matched = activeProducts.find(
      (p) => p.barcode === code || p.id === code
    );
    if (!matched) {
      return { found: false, label: code };
    }
    addProductToCart(matched, 1);
    return { found: true, label: matched.name };
  };

  const handleScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = scanInput.trim();
    if (!raw) return;

    const res = handleBarcodeLookupAndAdd(raw);
    if (res.found) {
      setScanInput('');
      showToast('ok', `เพิ่มแล้ว: ${res.label}`);
      return;
    }

    if (searchMatches.length === 1) {
      addProductToCart(searchMatches[0], 1);
      setScanInput('');
      showToast('ok', `เพิ่มแล้ว: ${searchMatches[0].name}`);
      return;
    }

    showToast('err', `ไม่พบสินค้า: ${raw}`);
  };

  const handleCreateQuickDebtor = async () => {
    const rawName = newDebtorNameRef.current?.value.trim() || '';
    const rawRoom = newDebtorRoomRef.current?.value.trim() || '';
    const rawPhone = newDebtorPhoneRef.current?.value.trim() || '';
    const rawLimit = newDebtorLimitRef.current?.value.trim() || '';
    const parsedLimit = rawLimit ? Number(rawLimit) : 0;

    if (!rawName) {
      showToast('err', 'กรุณากรอกชื่อลูกหนี้');
      newDebtorNameRef.current?.focus();
      return;
    }
    setIsCreatingDebtor(true);
    try {
      const created = await createQuickPosDebtor({
        name: rawName,
        group: newDebtorGroup,
        linkedRoomNumber: rawRoom || undefined,
        phone: rawPhone || undefined,
        creditLimit: !Number.isNaN(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined,
      });
      setSelectedDebtorId(created.id);
      setIsQuickDebtorOpen(false);
      if (newDebtorNameRef.current) newDebtorNameRef.current.value = '';
      if (newDebtorRoomRef.current) newDebtorRoomRef.current.value = '';
      if (newDebtorPhoneRef.current) newDebtorPhoneRef.current.value = '';
      if (newDebtorLimitRef.current) newDebtorLimitRef.current.value = '';
      showToast('ok', `เพิ่มลูกหนี้ "${created.name}" แล้ว`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'เพิ่มลูกหนี้ไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsCreatingDebtor(false);
    }
  };

  const handleCompleteSale = async () => {
    if (liveCart.length === 0) {
      showToast('err', 'ยังไม่มีสินค้าในตะกร้า');
      return;
    }
    if (paymentMethod === 'cash') {
      if (Number.isNaN(cashReceivedNum) || cashReceivedNum < totalAmount) {
        showToast('err', 'ยอดรับเงินสดน้อยกว่ายอดสุทธิ');
        return;
      }
    }
    if (paymentMethod === 'credit' && !selectedDebtor) {
      showToast('err', 'กรุณาเลือกลูกหนี้ก่อนลงบิล');
      return;
    }
    if (paymentMethod === 'credit' && creditCheck.isOverLimit && !isOverLimitApproved) {
      showToast('err', 'กรุณาติ๊กอนุมัติให้ลงบิลเกินวงเงินเครดิตก่อนปิดบิล');
      return;
    }

    setIsSubmittingSale(true);
    try {
      const sale = await completePosSale({
        items: liveCart,
        paymentMethod,
        cashReceived: paymentMethod === 'cash' ? cashReceivedNum : undefined,
        debtor: paymentMethod === 'credit' ? selectedDebtor || undefined : undefined,
        cashierName: userName,
      });

      setCart([]);
      setCashReceivedInput('');
      setScanInput('');
      setApprovedOverLimitKey(null);
      setReceiptAutoPrint(autoPrint);
      setReceiptSale(sale);
      showToast(
        'ok',
        isOnline
          ? `บันทึกบิล ${sale.receiptNo} เรียบร้อย`
          : `บันทึกบิล ${sale.receiptNo} (Offline - รอซิงก์)`
      );
      window.setTimeout(() => scanInputRef.current?.focus(), 100);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'บันทึกการขายไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsSubmittingSale(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setIsVoiding(true);
    try {
      await voidPosSale(voidTarget, userName, voidReason);
      setVoidTarget(null);
      setVoidReason('');
      showToast('ok', `ยกเลิกบิล ${voidTarget.receiptNo} และคืนสต็อกเรียบร้อย`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ยกเลิกบิลไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsVoiding(false);
    }
  };

  // Today's summary (completed only)
  const todaySummary = useMemo(() => {
    let count = 0;
    let total = 0;
    let cash = 0;
    let transfer = 0;
    let credit = 0;
    todaySales.forEach((s) => {
      if (s.status !== 'completed') return;
      count += 1;
      total += s.totalAmount;
      if (s.paymentMethod === 'cash') cash += s.totalAmount;
      else if (s.paymentMethod === 'transfer') transfer += s.totalAmount;
      else credit += s.totalAmount;
    });
    return {
      count,
      total: round2(total),
      cash: round2(cash),
      transfer: round2(transfer),
      credit: round2(credit),
    };
  }, [todaySales]);

  const paymentBadge = (method: PosPaymentMethod) => {
    if (method === 'cash') {
      return (
        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
          เงินสด
        </span>
      );
    }
    if (method === 'transfer') {
      return (
        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#e8f2ff] text-[#0057b8]">
          โอน
        </span>
      );
    }
    return (
      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#fff6e5] text-[#9a5b00]">
        ลงบิล
      </span>
    );
  };

  return (
    <div className="space-y-4 font-['Prompt'] pb-24 md:pb-10">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <LiquidSegmentedControl<'sell' | 'today'>
          options={[
            {
              value: 'sell',
              label: 'ขายหน้าร้าน',
              icon: <ShoppingCart className="w-3.5 h-3.5" />,
            },
            {
              value: 'today',
              label: `บิลวันนี้ (${todaySales.length})`,
              icon: <Receipt className="w-3.5 h-3.5" />,
            },
          ]}
          value={subTab}
          onChange={setSubTab}
          variant="emerald"
          size="md"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleAutoPrint}
            className={`h-11 px-4 rounded-2xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${
              autoPrint
                ? 'bg-[#007AFF]/10 text-[#0055B8] border-[#80BCFF]'
                : 'bg-white text-[#475467] border-[#D5D9E0] hover:text-[#1d1d1f]'
            }`}
            title="พิมพ์ใบเสร็จอัตโนมัติหลังขาย (สำหรับ PC)"
          >
            <Printer className="w-4 h-4" />
            <span>Auto-Print: {autoPrint ? 'เปิด' : 'ปิด'}</span>
          </button>

          {subTab === 'sell' && (
            <button
              type="button"
              onClick={() => setIsScannerOpen(true)}
              className="h-11 px-5 rounded-2xl bg-[#007AFF] hover:bg-[#0066D6] active:scale-[0.98] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-sm transition-all"
            >
              <Camera className="w-4.5 h-4.5" />
              <span>สแกนกล้อง</span>
            </button>
          )}
        </div>
      </div>

      {/* SELL TAB */}
      {subTab === 'sell' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Scanner + Quick Items */}
          <div className="lg:col-span-7 space-y-4">
            {/* USB Barcode / Search Box */}
            <div className="bg-white rounded-[24px] border border-[#D5D9E0] p-3.5 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)] relative">
              <div className="relative">
                <Search className="w-5 h-5 text-[#007AFF] absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  ref={scanInputRef}
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  onKeyDown={handleScanKeyDown}
                  placeholder="ยิงบาร์โค้ด USB แล้วกด Enter หรือพิมพ์ชื่อสินค้า..."
                  className="w-full h-12 pl-12 pr-4 rounded-2xl bg-[#F2F4F7] focus:bg-white border border-[#D5D9E0] focus:border-[#007AFF] focus:ring-4 focus:ring-[#007AFF]/15 text-base text-[#1d1d1f] placeholder-[#667085] outline-none transition-all"
                />
              </div>

              {searchMatches.length > 0 && (
                <div className="mt-2 rounded-2xl bg-white border border-black/[0.08] divide-y divide-black/[0.05] overflow-hidden shadow-sm">
                  {searchMatches.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        addProductToCart(p, 1);
                        setScanInput('');
                        showToast('ok', `เพิ่มแล้ว: ${p.name}`);
                      }}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#f5f5f7] cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#1d1d1f] truncate">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-[#86868b] font-mono tabular-nums">
                          {p.barcode || 'ไม่มีบาร์โค้ด'} • คงเหลือ {p.stockQty} {p.unit}
                        </p>
                      </div>
                      <span className="text-sm font-semibold text-[#1d1d1f] tabular-nums shrink-0">
                        ฿{formatMoney(p.price)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Quick Items Grid */}
            <div className="bg-white rounded-[26px] border border-[#D5D9E0] p-4 sm:p-5 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)] space-y-3.5">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[15px] font-bold text-[#1d1d1f] inline-flex items-center gap-2">
                  <Star className="w-4 h-4 text-[#FF9500] fill-[#FF9500]" />
                  <span>ปุ่มลัดสินค้าขายดี / ไม่มีบาร์โค้ด</span>
                </span>
                <span className="text-xs font-semibold text-[#667085] tabular-nums">
                  {quickProducts.length} รายการ
                </span>
              </div>

              {quickProducts.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#667085]">
                  ยังไม่มีปุ่มลัด • ไปที่เมนู "สินค้า & รับเข้า" แล้วกดรูปดาวเพื่อปักหมุด
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {quickProducts.map((p) => {
                    const cat = getCategoryStyle(p.category);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => addProductToCart(p, 1)}
                        className={`relative overflow-hidden p-3.5 rounded-[20px] active:scale-[0.97] text-left transition-all cursor-pointer space-y-2 border-2 shadow-[0_2px_8px_-4px_rgba(15,23,42,0.08)] ${cat.cardBg} ${cat.cardBorder}`}
                      >
                        <span className={`absolute top-0 left-0 right-0 h-1.5 ${cat.bar}`} />
                        <span
                          className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full mt-0.5 ${cat.badgeBg} ${cat.badgeText}`}
                        >
                          {p.category}
                        </span>
                        <p className="text-[14px] font-bold text-[#1d1d1f] line-clamp-2 leading-snug min-h-[2.4rem]">
                          {p.name}
                        </p>
                        <div className="flex items-center justify-between gap-1 tabular-nums pt-0.5">
                          <span className="text-lg font-extrabold text-[#1d1d1f]">
                            ฿{formatMoney(p.price)}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                              p.stockQty <= 0
                                ? 'bg-[#FFEBE9] text-[#C92A2A] border border-[#FFB8B2]'
                                : p.stockQty <= 5
                                ? 'bg-[#FFF3E0] text-[#B86000] border border-[#FFD699]'
                                : 'bg-white text-[#475467] border border-[#D5D9E0]'
                            }`}
                          >
                            {p.stockQty} {p.unit}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Cart & Payment */}
          <div className="lg:col-span-5 bg-white rounded-[26px] border border-[#D5D9E0] p-4 sm:p-5 shadow-[0_6px_24px_-8px_rgba(15,23,42,0.12)] space-y-4 lg:sticky lg:top-20">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[#1d1d1f] tabular-nums">
                ตะกร้าสินค้า ({totalItems} ชิ้น)
              </span>
              {liveCart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs text-[#b4232c] hover:underline cursor-pointer"
                >
                  ล้างตะกร้า
                </button>
              )}
            </div>

            {liveCart.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <ShoppingCart className="w-8 h-8 text-[#86868b]/70 mx-auto" />
                <p className="text-xs text-[#86868b]">
                  ยิงบาร์โค้ด หรือแตะปุ่มลัดเพื่อเริ่มขาย
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-0.5">
                {liveCart.map(({ product, qty }) => (
                  <div
                    key={product.id}
                    className="rounded-2xl bg-[#f5f5f7] px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#1d1d1f] truncate">
                        {product.name}
                      </p>
                      <p className="text-[11px] text-[#6e6e73] tabular-nums">
                        ฿{formatMoney(product.price)} x {qty} ={' '}
                        <strong className="text-[#1d1d1f]">
                          ฿{formatMoney(product.price * qty)}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0 tabular-nums">
                      <button
                        type="button"
                        onClick={() => updateCartQty(product.id, -1)}
                        className="w-7 h-7 rounded-full bg-white border border-black/[0.08] flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center text-xs font-semibold">
                        {qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(product.id, 1)}
                        className="w-7 h-7 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFromCart(product.id)}
                        className="w-7 h-7 rounded-full text-[#86868b] hover:text-[#b4232c] flex items-center justify-center cursor-pointer ml-0.5"
                        aria-label="ลบรายการ"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Total */}
            <div className="border-t border-[#E5E8EE] pt-3.5 flex items-baseline justify-between tabular-nums">
              <span className="text-base font-bold text-[#344054]">ยอดสุทธิ</span>
              <span className="text-3xl font-extrabold text-[#1d1d1f]">
                ฿{formatMoney(totalAmount)}
              </span>
            </div>

            {/* Payment Method — Color-Coded to prevent mis-taps */}
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`h-12 rounded-2xl text-sm font-bold border-2 cursor-pointer transition-all ${
                  paymentMethod === 'cash'
                    ? 'bg-[#28A745] text-white border-[#218838] shadow-sm'
                    : 'bg-[#F2F4F7] text-[#344054] border-[#D5D9E0] hover:bg-[#E6F6EA]'
                }`}
              >
                เงินสด
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('transfer')}
                className={`h-12 rounded-2xl text-sm font-bold border-2 cursor-pointer transition-all ${
                  paymentMethod === 'transfer'
                    ? 'bg-[#007AFF] text-white border-[#0066D6] shadow-sm'
                    : 'bg-[#F2F4F7] text-[#344054] border-[#D5D9E0] hover:bg-[#E5F1FF]'
                }`}
              >
                โอน
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('credit')}
                className={`h-12 rounded-2xl text-sm font-bold border-2 cursor-pointer transition-all ${
                  paymentMethod === 'credit'
                    ? 'bg-[#E8590C] text-white border-[#C94A08] shadow-sm'
                    : 'bg-[#F2F4F7] text-[#344054] border-[#D5D9E0] hover:bg-[#FFF3E0]'
                }`}
              >
                ลงบิล
              </button>
            </div>

            {/* Cash Options — Thai Banknote Colors */}
            {paymentMethod === 'cash' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <label className="text-sm font-bold text-[#344054] shrink-0">
                    รับเงิน
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={cashReceivedInput}
                    onChange={(e) => setCashReceivedInput(e.target.value)}
                    placeholder={String(totalAmount)}
                    className="flex-1 h-12 px-4 rounded-2xl bg-[#F2F4F7] focus:bg-white border-2 border-[#D5D9E0] focus:border-[#28A745] text-xl font-extrabold text-right tabular-nums outline-none"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setCashReceivedInput(String(totalAmount))}
                    className="h-11 rounded-2xl bg-[#0040A8] hover:bg-[#003185] text-white text-sm font-bold border-2 border-[#002D78] shadow-xs active:scale-[0.97] transition-all cursor-pointer"
                  >
                    พอดี
                  </button>
                  {THAI_BANKNOTES.map((note) => (
                    <button
                      key={note.amount}
                      type="button"
                      onClick={() => setCashReceivedInput(String(note.amount))}
                      className={`h-11 rounded-2xl text-sm font-extrabold border-2 tabular-nums shadow-xs active:scale-[0.97] transition-all cursor-pointer ${note.className}`}
                    >
                      ฿{note.amount}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between rounded-2xl bg-[#E6F6EA] border-2 border-[#A5DFB3] px-4 py-3 tabular-nums">
                  <span className="text-sm font-bold text-[#1A7331]">เงินทอน</span>
                  <span
                    className={`text-2xl font-extrabold ${
                      cashChange < 0 ? 'text-[#C92A2A]' : 'text-[#1A7331]'
                    }`}
                  >
                    ฿{formatMoney(Math.max(0, cashChange))}
                  </span>
                </div>
              </div>
            )}

            {/* Transfer Info */}
            {paymentMethod === 'transfer' && (
              <div className="rounded-2xl bg-[#e8f2ff]/70 text-[#0057b8] px-3.5 py-2.5 text-xs">
                ยอดโอนเข้าบัญชีร้าน <strong>฿{formatMoney(totalAmount)}</strong>{' '}
                (ไม่บวกเงินสดในเก๊ะ)
              </div>
            )}

            {/* Credit / Debtor Selector */}
            {paymentMethod === 'credit' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <select
                    value={selectedDebtorId}
                    onChange={(e) => setSelectedDebtorId(e.target.value)}
                    className="flex-1 h-10 px-3.5 rounded-full bg-[#f2f2f7] text-xs font-medium text-[#1d1d1f] outline-none"
                  >
                    <option value="">-- เลือกลูกหนี้ --</option>
                    {debtors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.group === 'resort_guest' ? 'แขกบ้านพัก' : 'ทั่วไป'})
                        {d.balance > 0 ? ` • ค้าง ฿${formatMoney(d.balance)}` : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setIsQuickDebtorOpen((v) => !v)}
                    className="h-10 px-3 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>เพิ่มด่วน</span>
                  </button>
                </div>

                {isQuickDebtorOpen && (
                  <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] p-3 space-y-2">
                    <input
                      ref={newDebtorNameRef}
                      type="text"
                      placeholder="ชื่อลูกหนี้ / ชื่อแขก *"
                      className="w-full h-9 px-3.5 rounded-full bg-white text-xs outline-none border border-black/[0.06]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={newDebtorGroup}
                        onChange={(e) =>
                          setNewDebtorGroup(e.target.value as 'resort_guest' | 'general')
                        }
                        className="h-9 px-3 rounded-full bg-white text-xs outline-none border border-black/[0.06]"
                      >
                        <option value="resort_guest">แขกบ้านพัก</option>
                        <option value="general">ลูกค้าทั่วไป</option>
                      </select>
                      <input
                        ref={newDebtorRoomRef}
                        type="text"
                        placeholder="เลขห้อง (ถ้ามี)"
                        className="h-9 px-3 rounded-full bg-white text-xs outline-none border border-black/[0.06]"
                      />
                    </div>
                    <div className="flex gap-2">
                      <input
                        ref={newDebtorPhoneRef}
                        type="text"
                        placeholder="เบอร์โทร (ถ้ามี)"
                        className="flex-1 h-9 px-3 rounded-full bg-white text-xs outline-none border border-black/[0.06]"
                      />
                      <input
                        ref={newDebtorLimitRef}
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="วงเงิน (ถ้ามี)"
                        className="w-28 h-9 px-3 rounded-full bg-white text-xs outline-none border border-black/[0.06] tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isCreatingDebtor}
                      onClick={() => void handleCreateQuickDebtor()}
                      className="w-full h-9 px-4 rounded-full bg-[#1d1d1f] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                    >
                      {isCreatingDebtor ? 'กำลังบันทึก...' : 'บันทึกลูกหนี้ใหม่'}
                    </button>
                  </div>
                )}

                {selectedDebtor && (
                  <div className="space-y-2 tabular-nums">
                    <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.05] px-3.5 py-2.5 text-[11px] flex flex-wrap items-center justify-between gap-1">
                      <span className="text-[#6e6e73]">
                        ค้างเดิม ฿{formatMoney(creditCheck.oldBalance)} + บิลนี้ ฿
                        {formatMoney(totalAmount)}
                      </span>
                      <span className="font-bold text-[#1d1d1f]">
                        = ฿{formatMoney(creditCheck.projectedBalance)}
                        {creditCheck.hasLimit
                          ? ` / ฿${formatMoney(creditCheck.limit)}`
                          : ' (ไม่จำกัด)'}
                      </span>
                    </div>

                    {creditCheck.isNearLimit && (
                      <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/30 text-[#9a5b00] px-3.5 py-2 text-[11px] font-medium flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          ใกล้เต็มวงเงินเครดิตแล้ว ({creditCheck.pct}% ของวงเงิน ฿
                          {formatMoney(creditCheck.limit)})
                        </span>
                      </div>
                    )}

                    {creditCheck.isOverLimit && (
                      <div className="rounded-2xl bg-[#fdeff0] border border-[#d70015]/25 text-[#b4232c] px-3.5 py-2.5 space-y-2 text-[11px]">
                        <div className="flex items-start gap-2 font-semibold">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <span>
                            เกินวงเงินเครดิต ฿{formatMoney(creditCheck.overAmount)} (
                            {creditCheck.pct}% ของวงเงิน ฿
                            {formatMoney(creditCheck.limit)})
                          </span>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer font-medium text-[#1d1d1f] bg-white/80 rounded-xl px-2.5 py-2">
                          <input
                            type="checkbox"
                            checked={isOverLimitApproved}
                            onChange={(e) =>
                              setApprovedOverLimitKey(
                                e.target.checked ? creditCheck.approvalKey : null
                              )
                            }
                            className="w-4 h-4 accent-[#b4232c] rounded cursor-pointer"
                          />
                          <span>อนุมัติให้ลงบิลเกินวงเงินสำหรับบิลนี้</span>
                        </label>
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded-2xl bg-[#fff6e5]/80 text-[#9a5b00] px-3.5 py-2 text-[11px]">
                  ลงบิลจะตัดสต็อกและบวกยอดหนี้ <strong>เงินสดในลิ้นชัก = +0 บาท</strong>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={
                isSubmittingSale ||
                liveCart.length === 0 ||
                (paymentMethod === 'credit' &&
                  creditCheck.isOverLimit &&
                  !isOverLimitApproved)
              }
              onClick={() => void handleCompleteSale()}
              className="w-full h-14 rounded-2xl bg-[#28A745] hover:bg-[#218838] active:scale-[0.985] text-white text-base font-extrabold cursor-pointer disabled:bg-[#98A2B3] disabled:opacity-70 disabled:cursor-not-allowed transition-all shadow-md tabular-nums"
            >
              {isSubmittingSale
                ? 'กำลังบันทึกบิล...'
                : `ยืนยันชำระเงิน • ฿${formatMoney(totalAmount)}`}
            </button>
          </div>
        </div>
      )}

      {/* TODAY'S SALES & VOID TAB */}
      {subTab === 'today' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">บิลสำเร็จวันนี้</p>
              <p className="text-lg font-bold text-[#1d1d1f]">
                {todaySummary.count}
              </p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">ยอดขายรวม</p>
              <p className="text-lg font-bold text-[#1d1d1f]">
                ฿{formatMoney(todaySummary.total)}
              </p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">เงินสด</p>
              <p className="text-lg font-bold text-[#1d6f3a]">
                ฿{formatMoney(todaySummary.cash)}
              </p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">โอน</p>
              <p className="text-lg font-bold text-[#0057b8]">
                ฿{formatMoney(todaySummary.transfer)}
              </p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5 col-span-2 sm:col-span-1">
              <p className="text-[11px] text-[#86868b]">ลงบิล</p>
              <p className="text-lg font-bold text-[#9a5b00]">
                ฿{formatMoney(todaySummary.credit)}
              </p>
            </div>
          </div>

          <div className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] overflow-hidden shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)]">
            {todaySales.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Receipt className="w-8 h-8 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium text-[#1d1d1f]">
                  ยังไม่มีรายการขายวันนี้
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {todaySales.map((s) => {
                  const isVoided = s.status === 'voided';
                  return (
                    <div
                      key={s.id}
                      className={`p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isVoided ? 'bg-[#f5f5f7]/60 opacity-75' : ''
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-xs font-mono font-semibold ${
                              isVoided ? 'line-through text-[#86868b]' : 'text-[#1d1d1f]'
                            }`}
                          >
                            {s.receiptNo}
                          </span>
                          <span className="text-[11px] text-[#86868b] tabular-nums">
                            {formatTimeShort(s.createdAt)} น.
                          </span>
                          {paymentBadge(s.paymentMethod)}
                          {isVoided && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#fdeff0] text-[#b4232c]">
                              ยกเลิกแล้ว
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#6e6e73] truncate">
                          {s.totalItems} ชิ้น
                          {s.debtorName ? ` • ลูกหนี้: ${s.debtorName}` : ''}
                          {s.voidReason ? ` • เหตุผล: ${s.voidReason}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        <span
                          className={`text-sm font-bold mr-1 ${
                            isVoided ? 'line-through text-[#86868b]' : 'text-[#1d1d1f]'
                          }`}
                        >
                          ฿{formatMoney(s.totalAmount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setReceiptAutoPrint(false);
                            setReceiptSale(s);
                          }}
                          className="h-8 px-3 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Receipt className="w-3.5 h-3.5" />
                          <span>ใบเสร็จ</span>
                        </button>
                        {!isVoided && (
                          <button
                            type="button"
                            onClick={() => {
                              setVoidTarget(s);
                              setVoidReason('');
                            }}
                            className="h-8 px-3 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>ยกเลิกบิล</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Continuous Camera Scanner */}
      <PosCameraScanner
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onScanBarcode={handleBarcodeLookupAndAdd}
        cart={liveCart}
        onUpdateQty={updateCartQty}
        onProceedToPay={() => {
          setIsScannerOpen(false);
          setSubTab('sell');
        }}
      />

      {/* 7-Eleven Thermal + Digital Receipt Modal */}
      <PosReceiptModal
        sale={receiptSale}
        autoPrint={receiptAutoPrint}
        onClose={() => setReceiptSale(null)}
      />

      {/* Void Sale Confirmation Modal */}
      {voidTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isVoiding) setVoidTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-[#fdeff0] text-[#b4232c] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3 className="text-base font-semibold text-[#1d1d1f]">
                  ยืนยันยกเลิกบิล?
                </h3>
                <p className="text-xs font-mono text-[#6e6e73]">
                  {voidTarget.receiptNo} • ฿{formatMoney(voidTarget.totalAmount)}
                </p>
              </div>
            </div>

            <div className="rounded-2xl bg-[#fff6e5] text-[#9a5b00] px-4 py-3 text-xs leading-relaxed">
              ระบบจะเปลี่ยนสถานะบิลเป็น "ยกเลิก" (ไม่ลบข้อมูลทิ้ง) และคืนสต็อก + หักลบยอดขาย/เงินในเก๊ะ/หนี้/กระเป๋าเงินร้านกลับคืนให้อัตโนมัติ
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                เหตุผลที่ยกเลิก (ไม่บังคับ)
              </label>
              <input
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="เช่น กดผิด / ลูกค้าเปลี่ยนใจ"
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] text-xs text-[#1d1d1f] outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isVoiding}
                onClick={() => setVoidTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <button
                type="button"
                disabled={isVoiding}
                onClick={() => void handleConfirmVoid()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isVoiding ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกบิล'}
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
