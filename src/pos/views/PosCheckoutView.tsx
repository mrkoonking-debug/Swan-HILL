import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Minus,
  Plus,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  X,
  Ban,
  AlertTriangle,
  Star,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Pencil,
  PauseCircle,
  PlayCircle,
  QrCode,
  Settings2,
  Tag,
} from 'lucide-react';
import { PosSegmentedControl } from '../components/PosSegmentedControl';
import { PosSelect } from '../components/PosSelect';
import {
  PosDynamicCapsule,
  type PosCapsuleToast,
} from '../components/PosDynamicCapsule';
import { formatReceiptProductName } from '../utils/posNameUtils';
import {
  normalizeThaiBarcodeInput,
  useHardwareBarcodeScanner,
} from '../utils/hardwareScanner';
import {
  completePosSale,
  createQuickPosDebtor,
  round2,
  savePosProduct,
  subscribeToRecentPosSales,
  subscribeToTodayPosSales,
  updatePosSale,
  voidPosSale,
  type UpdatePosSaleItemInput,
} from '../services/posFirestore';
import {
  formatPromptPayDisplay,
  generatePromptPayQrDataUrl,
  savePosPaymentConfig,
  subscribeToPosPaymentConfig,
  type PosPaymentConfig,
} from '../utils/promptPay';
import {
  formatLocalDate,
  formatThaiDate,
  shiftDateStr,
} from '../../utils/dateUtils';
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
    className: 'bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#14532D]',
  },
  {
    amount: 50,
    className: 'bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0C4A6E]',
  },
  {
    amount: 100,
    className: 'bg-[#FEE2E2] hover:bg-[#FECACA] text-[#7F1D1D]',
  },
  {
    amount: 500,
    className: 'bg-[#F3E8FF] hover:bg-[#E9D5FF] text-[#581C87]',
  },
  {
    amount: 1000,
    className: 'bg-[#F5EFE6] hover:bg-[#EAE0CF] text-[#5C3D12]',
  },
];

interface PosCheckoutViewProps {
  products: PosProduct[];
  debtors: PosDebtor[];
  todaySales: PosSale[];
  isOnline: boolean;
  userName: string;
}

const QUICK_PRICE_PRESETS = [10, 12, 15, 20, 25, 30, 35, 40, 50, 60, 65, 70];

const CartQtyInput: React.FC<{
  qty: number;
  label: string;
  onCommit: (nextQty: number) => void;
}> = ({ qty, label, onCommit }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const trimmed = draft.trim();
    setDraft(null);
    if (!trimmed) return;
    const num = Number(trimmed);
    if (!Number.isNaN(num) && num > 0) {
      onCommit(num);
    }
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      min="1"
      step="1"
      value={draft !== null ? draft : String(qty)}
      onFocus={(e) => {
        setDraft(String(qty));
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
      aria-label={`จำนวน ${label}`}
      className="w-11 h-7 rounded-lg bg-white border border-black/[0.1] text-center text-xs font-bold text-[#1d1d1f] outline-none focus:border-[#2563EB]"
    />
  );
};

type QuickEntryState =
  | {
      mode: 'new_barcode';
      barcode: string;
      fromCamera: boolean;
    }
  | {
      mode: 'set_price';
      product: PosProduct;
      fromCamera: boolean;
    };

interface CartEntry {
  product: PosProduct;
  qty: number;
}

interface HeldCart {
  id: string;
  label: string;
  createdAt: string;
  items: { productId: string; qty: number }[];
  discount: number;
}

const AUTOPRINT_KEY = 'swanhill_pos_autoprint';
const HELD_CARTS_KEY = 'swanhill_pos_held_carts_v1';

const createHoldId = () => `hold-${Date.now()}`;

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
  const todayKey = formatLocalDate(new Date());
  const yesterdayKey = shiftDateStr(todayKey, -1);

  const [subTab, setSubTab] = useState<'sell' | 'today'>('sell');
  const [historyMode, setHistoryMode] = useState<'date' | 'recent'>('date');
  const [historyDate, setHistoryDate] = useState<string>(todayKey);
  const [historyState, setHistoryState] = useState<{
    dateKey: string;
    sales: PosSale[];
  }>({ dateKey: '', sales: [] });
  const [recentCloudSales, setRecentCloudSales] = useState<PosSale[]>([]);
  const [recentCloudLoaded, setRecentCloudLoaded] = useState(false);
  const [scanInput, setScanInput] = useState('');
  const [isQuickGridExpanded, setIsQuickGridExpanded] = useState(
    () => products.filter((p) => p.isActive !== false && p.isQuickItem).length <= 12
  );
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [discountInput, setDiscountInput] = useState('');
  const [heldCarts, setHeldCarts] = useState<HeldCart[]>(() => {
    try {
      const raw = localStorage.getItem(HELD_CARTS_KEY);
      return raw ? (JSON.parse(raw) as HeldCart[]) : [];
    } catch {
      return [];
    }
  });
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('cash');
  const [paymentConfig, setPaymentConfig] = useState<PosPaymentConfig>({
    promptPayId: '',
  });
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [isPromptPayConfigOpen, setIsPromptPayConfigOpen] = useState(false);
  const [promptPayIdInput, setPromptPayIdInput] = useState('');
  const [promptPayNameInput, setPromptPayNameInput] = useState('');
  const [isSavingPromptPay, setIsSavingPromptPay] = useState(false);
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

  // Instant Scan-to-Sell / Quick First-Price modal state
  const [quickEntry, setQuickEntry] = useState<QuickEntryState | null>(null);
  const [quickPriceInput, setQuickPriceInput] = useState('');
  const [quickNameInput, setQuickNameInput] = useState('');
  const [quickLinkSearch, setQuickLinkSearch] = useState('');
  const [quickLinkedProduct, setQuickLinkedProduct] =
    useState<PosProduct | null>(null);
  const [isSavingQuickEntry, setIsSavingQuickEntry] = useState(false);
  const quickPriceRef = useRef<HTMLInputElement>(null);

  // Edit sale modal state
  const [editTarget, setEditTarget] = useState<PosSale | null>(null);
  const [editItems, setEditItems] = useState<UpdatePosSaleItemInput[]>([]);
  const [editDiscountInput, setEditDiscountInput] = useState('');
  const [editPaymentMethod, setEditPaymentMethod] =
    useState<PosPaymentMethod>('cash');
  const [editCashReceived, setEditCashReceived] = useState('');
  const [editDebtorId, setEditDebtorId] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editAddProductId, setEditAddProductId] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Toast
  const [toast, setToast] = useState<PosCapsuleToast | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);

  const showToast = (type: 'ok' | 'err', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastSeqRef.current += 1;
    setToast({ type, text, id: toastSeqRef.current });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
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

  const [quickCategoryFilter, setQuickCategoryFilter] = useState<string>('all');
  const [quickSearch, setQuickSearch] = useState('');

  const quickProducts = useMemo(
    () => activeProducts.filter((p) => p.isQuickItem),
    [activeProducts]
  );

  const quickCategories = useMemo(() => {
    const counts = new Map<string, number>();
    quickProducts.forEach((p) => {
      counts.set(p.category, (counts.get(p.category) || 0) + 1);
    });
    return Array.from(counts.entries());
  }, [quickProducts]);

  const filteredQuickProducts = useMemo(() => {
    const term = quickSearch.trim().toLowerCase();
    return quickProducts.filter((p) => {
      if (quickCategoryFilter !== 'all' && p.category !== quickCategoryFilter) {
        return false;
      }
      if (!term) return true;
      return (
        p.name.toLowerCase().includes(term) ||
        (p.barcode || '').toLowerCase().includes(term)
      );
    });
  }, [quickProducts, quickCategoryFilter, quickSearch]);

  const groupedQuickProducts = useMemo(() => {
    const map = new Map<string, PosProduct[]>();
    filteredQuickProducts.forEach((p) => {
      const catName = p.category || 'อื่นๆ';
      const arr = map.get(catName) || [];
      arr.push(p);
      map.set(catName, arr);
    });
    return Array.from(map.entries()).map(([category, items]) => ({
      category,
      items: [...items].sort((a, b) => a.name.localeCompare(b.name, 'th')),
    }));
  }, [filteredQuickProducts]);

  const hasAnyUnlinkedBarcodeProduct = useMemo(
    () => activeProducts.some((p) => !p.barcode),
    [activeProducts]
  );

  const unlinkedBarcodeProducts = useMemo(() => {
    const base = activeProducts.filter((p) => !p.barcode);
    const term = quickLinkSearch.trim().toLowerCase();
    if (!term) return base.slice(0, 12);
    return base
      .filter((p) => p.name.toLowerCase().includes(term))
      .slice(0, 12);
  }, [activeProducts, quickLinkSearch]);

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

  useEffect(() => {
    const unsub = subscribeToPosPaymentConfig(setPaymentConfig);
    return () => unsub();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(HELD_CARTS_KEY, JSON.stringify(heldCarts));
    } catch {
      // Ignore storage errors
    }
  }, [heldCarts]);

  const totalItems = useMemo(
    () => round2(liveCart.reduce((sum, e) => sum + e.qty, 0)),
    [liveCart]
  );
  const subtotalBeforeDiscount = useMemo(
    () => round2(liveCart.reduce((sum, e) => sum + e.product.price * e.qty, 0)),
    [liveCart]
  );
  // Reactive pack savings: automatically applies when cart has full packs and disappears if reduced/removed
  const autoPackDiscount = useMemo(() => {
    let savings = 0;
    liveCart.forEach(({ product, qty }) => {
      const size = Math.floor(product.packSize || 0);
      const packPrice = product.packPrice || 0;
      if (size >= 2 && packPrice > 0 && product.price * size > packPrice) {
        const fullPacks = Math.floor(qty / size);
        if (fullPacks > 0) {
          savings += fullPacks * (product.price * size - packPrice);
        }
      }
    });
    return round2(Math.min(subtotalBeforeDiscount, savings));
  }, [liveCart, subtotalBeforeDiscount]);
  const manualDiscountAmount = useMemo(() => {
    const raw = Number(discountInput);
    if (Number.isNaN(raw) || raw <= 0) return 0;
    return round2(
      Math.min(Math.max(0, subtotalBeforeDiscount - autoPackDiscount), raw)
    );
  }, [discountInput, subtotalBeforeDiscount, autoPackDiscount]);
  const discountAmount = useMemo(
    () => round2(Math.min(subtotalBeforeDiscount, autoPackDiscount + manualDiscountAmount)),
    [subtotalBeforeDiscount, autoPackDiscount, manualDiscountAmount]
  );
  const totalAmount = useMemo(
    () => round2(subtotalBeforeDiscount - discountAmount),
    [subtotalBeforeDiscount, discountAmount]
  );
  const roundDownChipDelta = useMemo(() => {
    const afterPack = round2(subtotalBeforeDiscount - autoPackDiscount);
    if (afterPack <= 10) return 0;
    const remainder = round2(afterPack % 10);
    return remainder > 0 && remainder <= 9 ? remainder : 0;
  }, [subtotalBeforeDiscount, autoPackDiscount]);

  const handleHoldCurrentCart = () => {
    if (liveCart.length === 0) return;
    const nowIso = new Date().toISOString();
    const firstName = liveCart[0]?.product.name || 'ตะกร้าพักไว้';
    const nextHold: HeldCart = {
      id: createHoldId(),
      label:
        liveCart.length > 1
          ? `${firstName} +${liveCart.length - 1}`
          : firstName,
      createdAt: nowIso,
      items: liveCart.map((e) => ({ productId: e.product.id, qty: e.qty })),
      discount: manualDiscountAmount,
    };
    setHeldCarts((prev) => [nextHold, ...prev].slice(0, 8));
    setCart([]);
    setDiscountInput('');
    setCashReceivedInput('');
    showToast('ok', `พักบิล "${nextHold.label}" ไว้แล้ว`);
  };

  const handleRestoreHeldCart = (held: HeldCart) => {
    const productMap = new Map(products.map((p) => [p.id, p]));
    const restored: CartEntry[] = [];
    held.items.forEach((it) => {
      const prod = productMap.get(it.productId);
      if (prod && it.qty > 0) restored.push({ product: prod, qty: it.qty });
    });

    if (liveCart.length > 0) {
      const autoHold: HeldCart = {
        id: createHoldId(),
        label:
          liveCart.length > 1
            ? `${liveCart[0].product.name} +${liveCart.length - 1}`
            : liveCart[0].product.name,
        createdAt: new Date().toISOString(),
        items: liveCart.map((e) => ({ productId: e.product.id, qty: e.qty })),
        discount: manualDiscountAmount,
      };
      setHeldCarts((prev) =>
        [autoHold, ...prev.filter((h) => h.id !== held.id)].slice(0, 8)
      );
    } else {
      setHeldCarts((prev) => prev.filter((h) => h.id !== held.id));
    }

    setCart(restored);
    setDiscountInput(held.discount > 0 ? String(held.discount) : '');
    setCashReceivedInput('');
    showToast('ok', `ดึงบิล "${held.label}" กลับมาคิดเงินแล้ว`);
  };

  const handleDiscardHeldCart = (heldId: string) => {
    setHeldCarts((prev) => prev.filter((h) => h.id !== heldId));
  };

  const openPromptPayConfig = () => {
    setPromptPayIdInput(paymentConfig.promptPayId);
    setPromptPayNameInput(paymentConfig.accountName || '');
    setIsPromptPayConfigOpen(true);
  };

  const handleSavePromptPay = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถบันทึกเบอร์พร้อมเพย์ได้');
      return;
    }
    const trimmed = promptPayIdInput.trim();
    if (trimmed) {
      try {
        await generatePromptPayQrDataUrl(trimmed, 1);
      } catch (err) {
        showToast(
          'err',
          err instanceof Error ? err.message : 'รูปแบบเบอร์พร้อมเพย์ไม่ถูกต้อง'
        );
        return;
      }
    }
    setIsSavingPromptPay(true);
    try {
      await savePosPaymentConfig(
        { promptPayId: trimmed, accountName: promptPayNameInput.trim() },
        userName
      );
      setIsPromptPayConfigOpen(false);
      showToast('ok', 'บันทึกข้อมูลพร้อมเพย์ของร้านเรียบร้อย');
    } catch {
      showToast('err', 'บันทึกข้อมูลพร้อมเพย์ไม่สำเร็จ');
    } finally {
      setIsSavingPromptPay(false);
    }
  };

  const handleOpenPromptPayQr = async () => {
    if (!paymentConfig.promptPayId) {
      openPromptPayConfig();
      return;
    }
    if (totalAmount <= 0) {
      showToast('err', 'ยอดสุทธิต้องมากกว่า 0 บาทเพื่อสร้าง QR');
      return;
    }
    setQrError(null);
    setQrDataUrl(null);
    setIsQrModalOpen(true);
    try {
      const url = await generatePromptPayQrDataUrl(
        paymentConfig.promptPayId,
        totalAmount
      );
      setQrDataUrl(url);
    } catch (err) {
      setQrError(
        err instanceof Error ? err.message : 'สร้าง QR พร้อมเพย์ไม่สำเร็จ'
      );
    }
  };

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

  const setCartQtyDirect = (productId: string, nextQty: number) => {
    if (Number.isNaN(nextQty)) return;
    if (nextQty <= 0) {
      removeFromCart(productId);
      return;
    }
    setCart((prev) =>
      prev.map((e) =>
        e.product.id === productId ? { ...e, qty: round2(nextQty) } : e
      )
    );
  };

  const removeFromCart = (productId: string) => {
    setCart((prev) => prev.filter((e) => e.product.id !== productId));
  };

  const openQuickNewBarcode = (barcode: string, fromCamera: boolean) => {
    if (fromCamera) setIsScannerOpen(false);
    setQuickEntry({ mode: 'new_barcode', barcode, fromCamera });
    setQuickPriceInput('');
    setQuickNameInput('');
    setQuickLinkSearch('');
    setQuickLinkedProduct(null);
    window.setTimeout(() => quickPriceRef.current?.focus(), 120);
  };

  const openQuickSetPrice = (product: PosProduct, fromCamera: boolean) => {
    if (fromCamera) setIsScannerOpen(false);
    setQuickEntry({ mode: 'set_price', product, fromCamera });
    setQuickPriceInput('');
    setQuickNameInput(product.name);
    setQuickLinkSearch('');
    setQuickLinkedProduct(null);
    window.setTimeout(() => quickPriceRef.current?.focus(), 120);
  };

  const addOrPromptPrice = (product: PosProduct, fromCamera = false): boolean => {
    if (product.price <= 0) {
      openQuickSetPrice(product, fromCamera);
      return false;
    }
    addProductToCart(product, 1);
    return true;
  };

  const handleSaveQuickEntry = async (reopenCamera: boolean) => {
    if (!quickEntry) return;
    const priceNum = Number(quickPriceInput);
    if (quickPriceInput.trim() === '' || Number.isNaN(priceNum) || priceNum <= 0) {
      showToast('err', 'กรุณากรอกราคาขาย (มากกว่า 0 บาท)');
      quickPriceRef.current?.focus();
      return;
    }

    setIsSavingQuickEntry(true);
    try {
      if (quickEntry.mode === 'set_price') {
        const target = quickEntry.product;
        await savePosProduct({
          existingId: target.id,
          barcode: target.barcode,
          name: target.name,
          category: target.category,
          price: priceNum,
          minStock: target.minStock,
          unit: target.unit,
          isQuickItem: false,
          isActive: true,
        });
        addProductToCart({ ...target, price: priceNum }, 1);
        showToast('ok', `ตั้งราคา ฿${formatMoney(priceNum)} + ใส่ตะกร้าแล้ว: ${target.name}`);
      } else if (quickLinkedProduct) {
        const target = quickLinkedProduct;
        await savePosProduct({
          existingId: target.id,
          barcode: quickEntry.barcode,
          name: target.name,
          category: target.category,
          price: priceNum,
          minStock: target.minStock,
          unit: target.unit,
          isQuickItem: false,
          isActive: true,
        });
        addProductToCart(
          { ...target, barcode: quickEntry.barcode, price: priceNum },
          1
        );
        showToast(
          'ok',
          `ผูกบาร์โค้ด + ใส่ตะกร้าแล้ว: ${target.name} (฿${formatMoney(priceNum)})`
        );
      } else {
        const suffix = quickEntry.barcode.slice(-4);
        const finalName =
          quickNameInput.trim() || `สินค้าใหม่ #${suffix || quickEntry.barcode}`;
        const saved = await savePosProduct({
          barcode: quickEntry.barcode,
          name: finalName,
          category: 'เครื่องดื่ม',
          price: priceNum,
          unit: 'ชิ้น',
          isQuickItem: false,
        });
        addProductToCart(saved, 1);
        showToast(
          'ok',
          `บันทึกบาร์โค้ด + ใส่ตะกร้าแล้ว: ${saved.name} (฿${formatMoney(priceNum)})`
        );
      }

      setQuickEntry(null);
      if (reopenCamera) {
        setIsScannerOpen(true);
      }
    } catch (err) {
      console.error('[POS] quick entry error:', err);
      showToast('err', 'บันทึกสินค้าไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setIsSavingQuickEntry(false);
    }
  };

  const addPackProductToCart = (product: PosProduct): string => {
    const packSize = Math.max(2, Math.floor(product.packSize || 6));
    addProductToCart(product, packSize);
    if (
      product.packPrice &&
      product.packPrice > 0 &&
      product.price * packSize > product.packPrice
    ) {
      const packDiscount = round2(product.price * packSize - product.packPrice);
      return `${product.name} ยกแพ็ก x${packSize} (ลดแพ็กอัตโนมัติ -฿${formatMoney(packDiscount)})`;
    }
    return `${product.name} ยกแพ็ก x${packSize}`;
  };

  const findArchivedByCode = (code: string): PosProduct | undefined =>
    products.find(
      (p) =>
        p.isActive === false &&
        (p.barcode === code || p.packBarcode === code || p.id === code)
    );

  const handleBarcodeLookupAndAdd = (
    rawCode: string
  ): { found: boolean; label: string } => {
    const code = rawCode.trim();
    if (!code) return { found: false, label: '-' };

    const packMatch = activeProducts.find(
      (p) => p.packBarcode && p.packBarcode === code
    );
    if (packMatch) {
      if (packMatch.price <= 0) {
        openQuickSetPrice(packMatch, true);
        return { found: true, label: `ตั้งราคาครั้งแรก: ${packMatch.name}` };
      }
      const label = addPackProductToCart(packMatch);
      return { found: true, label };
    }

    const matched = activeProducts.find(
      (p) => p.barcode === code || p.id === code
    );
    if (!matched) {
      const archived = findArchivedByCode(code);
      if (archived) {
        showToast(
          'err',
          `"${archived.name}" ถูกปิดการขายอยู่ — ไปเปิดขายคืนที่หน้า สินค้า`
        );
        return { found: false, label: `${archived.name} (ปิดการขายอยู่)` };
      }
      openQuickNewBarcode(code, true);
      return { found: true, label: `ตั้งราคาด่วน: ${code}` };
    }
    if (matched.price <= 0) {
      openQuickSetPrice(matched, true);
      return { found: true, label: `ตั้งราคาครั้งแรก: ${matched.name}` };
    }
    const existingQty =
      cart.find((e) => e.product.id === matched.id)?.qty ?? 0;
    const nextQty = round2(existingQty + 1);
    const shortName = formatReceiptProductName(matched.name);
    addProductToCart(matched, 1);
    const label =
      nextQty > 1
        ? `${shortName} ×${nextQty} • ฿${formatMoney(round2(matched.price * nextQty))}`
        : `${shortName} • ฿${formatMoney(matched.price)}`;
    showToast('ok', label);
    return {
      found: true,
      label,
    };
  };

  const handleScanKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = normalizeThaiBarcodeInput(scanInput);
    if (!raw) return;

    const packMatch = activeProducts.find(
      (p) => p.packBarcode && p.packBarcode === raw
    );
    if (packMatch) {
      setScanInput('');
      if (packMatch.price <= 0) {
        openQuickSetPrice(packMatch, false);
        return;
      }
      const label = addPackProductToCart(packMatch);
      showToast('ok', `เพิ่มแล้ว: ${label}`);
      return;
    }

    const exact = activeProducts.find(
      (p) => p.barcode === raw || p.id === raw
    );
    if (exact) {
      setScanInput('');
      if (addOrPromptPrice(exact, false)) {
        showToast('ok', `เพิ่มแล้ว: ${exact.name}`);
      }
      return;
    }

    const archived = findArchivedByCode(raw);
    if (archived) {
      setScanInput('');
      showToast(
        'err',
        `"${archived.name}" ถูกปิดการขายอยู่ — ไปเปิดขายคืนที่หน้า สินค้า`
      );
      return;
    }

    if (searchMatches.length === 1) {
      setScanInput('');
      if (addOrPromptPrice(searchMatches[0], false)) {
        showToast('ok', `เพิ่มแล้ว: ${searchMatches[0].name}`);
      }
      return;
    }

    if (/^[0-9A-Za-z-]{4,}$/.test(raw)) {
      setScanInput('');
      openQuickNewBarcode(raw, false);
      return;
    }

    showToast('err', `ไม่พบสินค้า: ${raw}`);
  };

  // Global USB / Bluetooth HID barcode scanner (works WITHOUT clicking any input + auto-fixes Thai keyboard!)
  const isCheckoutOverlayOpen = Boolean(
    isScannerOpen ||
      quickEntry ||
      receiptSale ||
      isQrModalOpen ||
      isPromptPayConfigOpen ||
      voidTarget ||
      editTarget ||
      isQuickDebtorOpen
  );

  useHardwareBarcodeScanner({
    enabled: subTab === 'sell' && !isCheckoutOverlayOpen,
    onScan: (code) => {
      setScanInput('');
      const res = handleBarcodeLookupAndAdd(code);
      if (res.found && res.label.includes('ยกแพ็ก')) {
        showToast('ok', res.label);
      }
    },
  });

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
        discountAmount,
        paymentMethod,
        cashReceived: paymentMethod === 'cash' ? cashReceivedNum : undefined,
        debtor: paymentMethod === 'credit' ? selectedDebtor || undefined : undefined,
        cashierName: userName,
      });

      setCart([]);
      setDiscountInput('');
      setCashReceivedInput('');
      setScanInput('');
      setIsQrModalOpen(false);
      setApprovedOverLimitKey(null);
      setReceiptAutoPrint(autoPrint);
      setReceiptSale(sale);
      const paymentSummary =
        sale.paymentMethod === 'cash'
          ? `ชำระเงินสด ฿${formatMoney(sale.totalAmount)}${
              (sale.cashChange || 0) > 0
                ? ` (ทอน ฿${formatMoney(sale.cashChange || 0)})`
                : ''
            }`
          : sale.paymentMethod === 'transfer'
          ? `ชำระเงินโอน ฿${formatMoney(sale.totalAmount)}`
          : `ติดบิล "${sale.debtorName || 'ลูกหนี้'}" ฿${formatMoney(sale.totalAmount)}`;
      showToast(
        'ok',
        isOnline
          ? `${paymentSummary} • ${sale.receiptNo}`
          : `${paymentSummary} • ${sale.receiptNo} (Offline)`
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

  const openEditSaleModal = (sale: PosSale) => {
    setEditTarget(sale);
    setEditItems(
      sale.items.map((item) => ({
        productId: item.productId,
        barcode: item.barcode,
        name: item.name,
        qty: item.qty,
        price: item.price,
        costAvgAtSale: item.costAvgAtSale,
      }))
    );
    setEditPaymentMethod(sale.paymentMethod);
    setEditDiscountInput(
      sale.discountAmount && sale.discountAmount > 0
        ? String(sale.discountAmount)
        : ''
    );
    setEditCashReceived(
      sale.paymentMethod === 'cash' && sale.cashReceived !== undefined
        ? String(sale.cashReceived)
        : ''
    );
    setEditDebtorId(sale.debtorId || '');
    setEditReason(sale.editReason || '');
    setEditAddProductId('');
  };

  const editSubtotal = useMemo(
    () =>
      round2(
        editItems.reduce(
          (sum, item) => sum + round2(item.price * item.qty),
          0
        )
      ),
    [editItems]
  );

  const editDiscountNum = useMemo(() => {
    const raw = Number(editDiscountInput);
    if (Number.isNaN(raw) || raw <= 0) return 0;
    return round2(Math.min(editSubtotal, raw));
  }, [editDiscountInput, editSubtotal]);

  const editNewTotal = useMemo(
    () => round2(editSubtotal - editDiscountNum),
    [editSubtotal, editDiscountNum]
  );

  const editCashReceivedNum =
    editCashReceived.trim() === '' ? editNewTotal : Number(editCashReceived);
  const editCashChange =
    editPaymentMethod === 'cash' && !Number.isNaN(editCashReceivedNum)
      ? round2(editCashReceivedNum - editNewTotal)
      : 0;

  const handleEditAddProduct = () => {
    if (!editAddProductId) return;
    const prod = products.find((p) => p.id === editAddProductId);
    if (!prod) return;
    setEditItems((prev) => {
      const idx = prev.findIndex((i) => i.productId === prod.id);
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, qty: round2(item.qty + 1) } : item
        );
      }
      const oldMatch = editTarget?.items.find((i) => i.productId === prod.id);
      return [
        ...prev,
        {
          productId: prod.id,
          barcode: prod.barcode,
          name: prod.name,
          qty: 1,
          price: prod.price,
          costAvgAtSale: oldMatch ? oldMatch.costAvgAtSale : prod.costAvg || 0,
        },
      ];
    });
    setEditAddProductId('');
  };

  const handleConfirmEditSale = async () => {
    if (!editTarget) return;
    if (editItems.length === 0) {
      showToast('err', 'กรุณามีสินค้าอย่างน้อย 1 รายการ (หรือใช้ปุ่มยกเลิกบิล)');
      return;
    }
    const debtor =
      editPaymentMethod === 'credit'
        ? debtors.find((d) => d.id === editDebtorId)
        : undefined;
    if (editPaymentMethod === 'credit' && !debtor) {
      showToast('err', 'กรุณาเลือกลูกหนี้สำหรับการลงบิล');
      return;
    }
    if (
      editPaymentMethod === 'cash' &&
      (Number.isNaN(editCashReceivedNum) || editCashReceivedNum < editNewTotal)
    ) {
      showToast('err', 'ยอดรับเงินสดน้อยกว่ายอดสุทธิใหม่');
      return;
    }

    setIsSavingEdit(true);
    try {
      await updatePosSale({
        oldSale: editTarget,
        items: editItems,
        discountAmount: editDiscountNum,
        paymentMethod: editPaymentMethod,
        cashReceived:
          editPaymentMethod === 'cash' ? editCashReceivedNum : undefined,
        debtor,
        editedBy: userName,
        editReason,
      });
      showToast(
        'ok',
        `แก้ไขบิล ${editTarget.receiptNo} และปรับยอดสต็อก/บัญชีเรียบร้อย`
      );
      setEditTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'แก้ไขบิลไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Subscribe to selected past date sales only when viewing history of a non-today date
  useEffect(() => {
    if (subTab !== 'today' || historyMode !== 'date' || historyDate === todayKey) return;
    const unsub = subscribeToTodayPosSales(historyDate, (list) => {
      setHistoryState({ dateKey: historyDate, sales: list });
    });
    return () => unsub();
  }, [subTab, historyMode, historyDate, todayKey]);

  // Also subscribe to latest 50 cloud sales (no dateKey filter) when on Bill History tab
  // so bills from other devices (even with a different device date) are ALWAYS reachable in 1 tap
  useEffect(() => {
    if (subTab !== 'today') return;
    const unsub = subscribeToRecentPosSales(50, (list) => {
      setRecentCloudSales(list);
      setRecentCloudLoaded(true);
    });
    return () => unsub();
  }, [subTab]);

  const isLoadingHistory =
    subTab === 'today' &&
    (historyMode === 'recent'
      ? !recentCloudLoaded
      : historyDate !== todayKey && historyState.dateKey !== historyDate);

  const displayedHistorySales = useMemo(
    () =>
      historyMode === 'recent'
        ? recentCloudSales
        : historyDate === todayKey
        ? todaySales
        : historyState.dateKey === historyDate
        ? historyState.sales
        : [],
    [historyMode, recentCloudSales, historyDate, todayKey, todaySales, historyState]
  );

  const summarizeSales = (salesList: PosSale[]) => {
    let count = 0;
    let total = 0;
    let cash = 0;
    let transfer = 0;
    let credit = 0;
    salesList.forEach((s) => {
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
  };

  // Today's summary (completed only — always shown on Sell tab live strip)
  const todaySummary = useMemo(() => summarizeSales(todaySales), [todaySales]);

  // Selected history date summary
  const historySummary = useMemo(
    () => summarizeSales(displayedHistorySales),
    [displayedHistorySales]
  );

  const historyDateLabel =
    historyMode === 'recent'
      ? 'บิลล่าสุดทั้งหมด (ทุกวัน)'
      : historyDate === todayKey
      ? `วันนี้ (${formatThaiDate(historyDate)})`
      : historyDate === yesterdayKey
      ? `เมื่อวาน (${formatThaiDate(historyDate)})`
      : formatThaiDate(historyDate);

  const paymentBadge = (method: PosPaymentMethod) => {
    if (method === 'cash') {
      return (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
          เงินสด
        </span>
      );
    }
    if (method === 'transfer') {
      return (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#e8f2ff] text-[#0057b8]">
          เงินโอน
        </span>
      );
    }
    return (
      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#fff6e5] text-[#9a5b00]">
        ติดบิล
      </span>
    );
  };

  return (
    <div className="space-y-4 font-['Prompt'] pb-24 md:pb-10">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <PosSegmentedControl<'sell' | 'today'>
          options={[
            {
              value: 'sell',
              label: 'ขายหน้าร้าน',
              icon: <ShoppingCart className="w-4 h-4" />,
            },
            {
              value: 'today',
              label: `ประวัติบิล (${todaySales.length})`,
              icon: <Receipt className="w-4 h-4" />,
            },
          ]}
          value={subTab}
          onChange={setSubTab}
          size="md"
        />

        {subTab === 'sell' && (
          <button
            type="button"
            onClick={() => setIsScannerOpen(true)}
            className="h-11 px-5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-xs transition-all"
          >
            <Camera className="w-4.5 h-4.5" />
            <span>สแกนขายให้ลูกค้า</span>
          </button>
        )}
      </div>

      {/* SELL TAB */}
      {subTab === 'sell' && (
        <div className="space-y-4">
          {/* Today's Live Sales Summary Strip */}
          <div className="bg-white rounded-2xl border border-black/[0.06] px-4 py-3 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 tabular-nums">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="text-xs font-medium text-[#6e6e73]">ยอดขายวันนี้:</span>
                <span className="text-lg font-bold text-[#1d1d1f]">
                  ฿{formatMoney(todaySummary.total)}
                </span>
                <span className="text-xs text-[#86868b]">
                  ({todaySummary.count} บิล)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                <span className="px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
                  เงินสด ฿{formatMoney(todaySummary.cash)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#e8f2ff] text-[#0057b8]">
                  โอน ฿{formatMoney(todaySummary.transfer)}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#fff6e5] text-[#9a5b00]">
                  ลงบิล ฿{formatMoney(todaySummary.credit)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setHistoryDate(yesterdayKey);
                  setSubTab('today');
                }}
                className="h-8 px-3 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium cursor-pointer transition-colors"
              >
                ดูยอดเมื่อวาน
              </button>
              <button
                type="button"
                onClick={() => {
                  setHistoryDate(todayKey);
                  setSubTab('today');
                }}
                className="h-8 px-3 rounded-full bg-[#eef5ff] hover:bg-[#dbeafe] text-[#1d4ed8] text-xs font-medium cursor-pointer transition-colors"
              >
                ประวัติบิล
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* 1. USB Barcode / Search Box (Top-left on desktop, #1 on mobile) */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-black/[0.04] p-3.5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)] relative">
              <div className="relative">
                <Search className="w-5 h-5 text-[#667085] absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  ref={scanInputRef}
                  type="text"
                  value={scanInput}
                  onChange={(e) => setScanInput(normalizeThaiBarcodeInput(e.target.value))}
                  onKeyDown={handleScanKeyDown}
                  placeholder="ยิงบาร์โค้ดได้เลย (ไม่ต้องกดช่อง • รองรับคีย์บอร์ดไทย) หรือพิมพ์ชื่อ..."
                  className="w-full h-12 pl-12 pr-4 rounded-full bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#2563EB]/40 focus:ring-4 focus:ring-[#2563EB]/10 text-base text-[#1d1d1f] placeholder-[#667085] outline-none transition-all"
                />
              </div>

              {searchMatches.length > 0 && (
                <div className="mt-2 rounded-2xl bg-white border border-black/[0.08] divide-y divide-black/[0.05] overflow-hidden shadow-sm">
                  {searchMatches.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setScanInput('');
                        if (addOrPromptPrice(p, false)) {
                          showToast('ok', `เพิ่มแล้ว: ${p.name}`);
                        }
                      }}
                      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[#f5f5f7] cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {p.imageDataUrl && (
                          <img
                            src={p.imageDataUrl}
                            alt={p.name}
                            className="w-10 h-10 rounded-xl object-contain p-0.5 border border-black/[0.08] bg-white shrink-0 shadow-2xs"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#1d1d1f] truncate">
                            {p.name}
                          </p>
                          <p className="text-[11px] text-[#86868b] font-mono tabular-nums">
                            {p.barcode || 'ไม่มีบาร์โค้ด'} • คงเหลือ {p.stockQty} {p.unit}
                          </p>
                        </div>
                      </div>
                      <span className="text-sm font-semibold text-[#1d1d1f] tabular-nums shrink-0">
                        ฿{formatMoney(p.price)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
          </div>

          {/* 2. Cart & Payment — IMMEDIATELY BELOW scanner on mobile, sticky right column on desktop! */}
          <div className="lg:col-span-5 lg:row-span-2 lg:col-start-8 lg:row-start-1 bg-white rounded-2xl border border-black/[0.04] p-4 sm:p-5 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.10)] space-y-4 lg:sticky lg:top-20">
            {/* Held Carts Bar */}
            {heldCarts.length > 0 && (
              <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 p-2.5 space-y-1.5">
                <p className="text-[11px] font-semibold text-[#9a5b00] px-1">
                  บิลที่พักไว้ ({heldCarts.length}) — แตะเพื่อดึงกลับมาคิดเงิน
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {heldCarts.map((h) => (
                    <div
                      key={h.id}
                      className="inline-flex items-center gap-1 rounded-full bg-white border border-[#d97706]/25 pl-2.5 pr-1 py-1 text-[11px] font-medium text-[#1d1d1f] shadow-2xs"
                    >
                      <button
                        type="button"
                        onClick={() => handleRestoreHeldCart(h)}
                        className="inline-flex items-center gap-1 cursor-pointer hover:text-[#2563EB]"
                      >
                        <PlayCircle className="w-3.5 h-3.5 text-[#D97706]" />
                        <span className="max-w-[130px] truncate">{h.label}</span>
                        <span className="text-[#86868b] tabular-nums">
                          ({formatTimeShort(h.createdAt)})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDiscardHeldCart(h.id)}
                        className="w-4.5 h-4.5 rounded-full hover:bg-[#fdeff0] hover:text-[#b4232c] flex items-center justify-center cursor-pointer"
                        title="ลบบิลที่พักไว้"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#1d1d1f] tabular-nums">
                ตะกร้าสินค้า ({totalItems} ชิ้น)
              </span>
              {liveCart.length > 0 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleHoldCurrentCart}
                    className="h-7 px-2.5 rounded-full bg-[#fff6e5] hover:bg-[#fdeccb] text-[#9a5b00] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    title="พักบิลนี้ไว้ก่อนเพื่อคิดเงินลูกค้าคิวถัดไป"
                  >
                    <PauseCircle className="w-3.5 h-3.5" />
                    <span>พักบิล</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCart([]);
                      setDiscountInput('');
                    }}
                    className="text-xs text-[#b4232c] hover:underline cursor-pointer"
                  >
                    ล้างตะกร้า
                  </button>
                </div>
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
                      <CartQtyInput
                        qty={qty}
                        label={product.name}
                        onCommit={(v) => setCartQtyDirect(product.id, v)}
                      />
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

            {/* Discount & Total */}
            <div className="border-t border-[#E5E8EE] pt-3 space-y-2.5 tabular-nums">
              {liveCart.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-1.5 text-[#6e6e73] font-medium">
                    <Tag className="w-3.5 h-3.5 text-[#EA580C]" />
                    <span>ส่วนลดท้ายบิล</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    {roundDownChipDelta > 0 && manualDiscountAmount !== roundDownChipDelta && (
                      <button
                        type="button"
                        onClick={() => setDiscountInput(String(roundDownChipDelta))}
                        className="h-7 px-2.5 rounded-full bg-[#fff6e5] hover:bg-[#fdeccb] text-[#9a5b00] text-[11px] font-semibold cursor-pointer"
                        title="ปัดเศษลงให้เป็นเลขถ้วน"
                      >
                        ปัดเศษ -฿{formatMoney(roundDownChipDelta)}
                      </button>
                    )}
                    <div className="flex items-center gap-1 bg-[#F2F4F7] rounded-full px-3 h-8">
                      <span className="text-[#86868b]">-฿</span>
                      <input
                        type="number"
                        min="0"
                        max={subtotalBeforeDiscount}
                        step="1"
                        value={discountInput}
                        onChange={(e) => setDiscountInput(e.target.value)}
                        placeholder="0"
                        className="w-16 bg-transparent text-xs font-bold text-[#1d1d1f] text-right outline-none"
                      />
                    </div>
                  </div>
                </div>
              )}

              {autoPackDiscount > 0 && (
                <div className="flex items-center justify-between text-xs rounded-xl bg-[#EEF5FF] text-[#1D4ED8] px-3 py-1.5 font-semibold">
                  <span>ส่วนลดยกแพ็กอัตโนมัติ</span>
                  <span>-฿{formatMoney(autoPackDiscount)}</span>
                </div>
              )}

              {discountAmount > 0 && (
                <div className="flex items-center justify-between text-xs text-[#6e6e73]">
                  <span>รวมก่อนลด ฿{formatMoney(subtotalBeforeDiscount)}</span>
                  <span className="text-[#b4232c] font-semibold">
                    ส่วนลดรวม -฿{formatMoney(discountAmount)}
                  </span>
                </div>
              )}

              <div className="flex items-baseline justify-between">
                <span className="text-base font-bold text-[#344054]">ยอดสุทธิ</span>
                <span className="text-3xl font-extrabold text-[#1d1d1f]">
                  ฿{formatMoney(totalAmount)}
                </span>
              </div>
            </div>

            {/* Payment Method — Sliding Capsule Track */}
            <div className="relative p-1 rounded-full bg-[#E5E8EE] grid grid-cols-3 gap-0">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-full shadow-[0_2px_8px_rgba(15,23,42,0.16)] will-change-transform"
                style={{
                  backgroundColor:
                    paymentMethod === 'cash'
                      ? '#16A34A'
                      : paymentMethod === 'transfer'
                      ? '#2563EB'
                      : '#D97706',
                  transform:
                    paymentMethod === 'cash'
                      ? 'translate3d(0%, 0, 0)'
                      : paymentMethod === 'transfer'
                      ? 'translate3d(100%, 0, 0)'
                      : 'translate3d(200%, 0, 0)',
                  transition:
                    'transform 300ms cubic-bezier(0.22, 1, 0.36, 1), background-color 250ms ease',
                }}
              />
              <button
                type="button"
                onClick={() => setPaymentMethod('cash')}
                className={`relative z-10 h-10 rounded-full text-sm font-semibold cursor-pointer transition-colors duration-200 ${
                  paymentMethod === 'cash'
                    ? 'text-white'
                    : 'text-[#475467] hover:text-[#1d1d1f]'
                }`}
              >
                เงินสด
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('transfer')}
                className={`relative z-10 h-10 rounded-full text-sm font-semibold cursor-pointer transition-colors duration-200 ${
                  paymentMethod === 'transfer'
                    ? 'text-white'
                    : 'text-[#475467] hover:text-[#1d1d1f]'
                }`}
              >
                เงินโอน
              </button>
              <button
                type="button"
                onClick={() => setPaymentMethod('credit')}
                className={`relative z-10 h-10 rounded-full text-sm font-semibold cursor-pointer transition-colors duration-200 ${
                  paymentMethod === 'credit'
                    ? 'text-white'
                    : 'text-[#475467] hover:text-[#1d1d1f]'
                }`}
              >
                ติดบิล
              </button>
            </div>

            {/* Cash Options — Flush Alignment + Borderless Pastel Capsule Banknotes */}
            {paymentMethod === 'cash' && (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#475467] px-1">
                    รับเงิน (บาท)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={cashReceivedInput}
                    onChange={(e) => setCashReceivedInput(e.target.value)}
                    placeholder={String(totalAmount)}
                    className="w-full h-12 px-5 rounded-full bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#16A34A]/50 text-xl font-extrabold text-right tabular-nums outline-none transition-all"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setCashReceivedInput(String(totalAmount))}
                    className="h-11 rounded-full bg-[#334155] hover:bg-[#1E293B] text-white text-sm font-bold active:scale-[0.97] transition-all cursor-pointer"
                  >
                    พอดี
                  </button>
                  {THAI_BANKNOTES.map((note) => (
                    <button
                      key={note.amount}
                      type="button"
                      onClick={() => setCashReceivedInput(String(note.amount))}
                      className={`h-11 rounded-full text-sm font-extrabold tabular-nums active:scale-[0.97] transition-all cursor-pointer ${note.className}`}
                    >
                      ฿{note.amount}
                    </button>
                  ))}
                </div>
                <div className="flex items-center justify-between rounded-full bg-[#ECFDF3] px-5 py-3 tabular-nums">
                  <span className="text-sm font-semibold text-[#15803D]">เงินทอน</span>
                  <span
                    className={`text-2xl font-extrabold ${
                      cashChange < 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'
                    }`}
                  >
                    ฿{formatMoney(Math.max(0, cashChange))}
                  </span>
                </div>
              </div>
            )}

            {/* Transfer PromptPay QR Panel */}
            {paymentMethod === 'transfer' && (
              <div className="rounded-2xl bg-[#EEF5FF] border border-[#2563EB]/20 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1D4ED8] inline-flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 shrink-0" />
                      <span>QR พร้อมเพย์ฝังยอดเงินอัตโนมัติ</span>
                    </p>
                    <p className="text-[11px] text-[#1D4ED8]/80 truncate mt-0.5">
                      {paymentConfig.promptPayId
                        ? `${formatPromptPayDisplay(paymentConfig.promptPayId)}${
                            paymentConfig.accountName
                              ? ` • ${paymentConfig.accountName}`
                              : ''
                          }`
                        : 'ยังไม่ได้ตั้งค่าเบอร์พร้อมเพย์ของร้าน'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openPromptPayConfig}
                    className="h-8 px-3 rounded-full bg-white hover:bg-white/80 text-[#1D4ED8] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer shadow-2xs"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>{paymentConfig.promptPayId ? 'แก้เบอร์' : 'ตั้งค่า'}</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={totalAmount <= 0}
                  onClick={() => void handleOpenPromptPayQr()}
                  className="w-full h-11 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.985] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 shadow-xs transition-all tabular-nums"
                >
                  <QrCode className="w-4.5 h-4.5" />
                  <span>
                    {paymentConfig.promptPayId
                      ? `แสดง QR ให้ลูกค้าสแกน (฿${formatMoney(totalAmount)})`
                      : 'ตั้งค่าเบอร์พร้อมเพย์เพื่อสร้าง QR'}
                  </span>
                </button>
              </div>
            )}

            {/* Credit / Debtor Selector */}
            {paymentMethod === 'credit' && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <PosSelect
                    value={selectedDebtorId}
                    onChange={setSelectedDebtorId}
                    placeholder="-- เลือกลูกหนี้ --"
                    options={debtors.map((d) => ({
                      value: d.id,
                      label: `${d.name} (${d.group === 'resort_guest' ? 'แขกบ้านพัก' : 'ทั่วไป'})`,
                      sublabel: d.balance > 0 ? `ค้างชำระ ฿${formatMoney(d.balance)}` : 'ไม่มียอดค้าง',
                    }))}
                  />
                  <button
                    type="button"
                    onClick={() => setIsQuickDebtorOpen((v) => !v)}
                    className="h-11 px-3.5 rounded-xl bg-[#F2F4F7] hover:bg-[#E5E8EE] text-[#1d1d1f] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>เพิ่มด่วน</span>
                  </button>
                </div>

                {isQuickDebtorOpen && (
                  <div className="rounded-xl bg-[#F5F7FA] border border-black/[0.05] p-3 space-y-2">
                    <input
                      ref={newDebtorNameRef}
                      type="text"
                      placeholder="ชื่อลูกหนี้ / ชื่อแขก *"
                      className="w-full h-10 px-3.5 rounded-xl bg-white text-xs outline-none border border-black/[0.06]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <PosSelect
                        value={newDebtorGroup}
                        onChange={(v) =>
                          setNewDebtorGroup(v as 'resort_guest' | 'general')
                        }
                        options={[
                          { value: 'resort_guest', label: 'แขกบ้านพัก' },
                          { value: 'general', label: 'ลูกค้าทั่วไป' },
                        ]}
                        buttonClassName="h-10 bg-white text-xs"
                      />
                      <input
                        ref={newDebtorRoomRef}
                        type="text"
                        placeholder="เลขห้อง (ถ้ามี)"
                        className="h-10 px-3 rounded-xl bg-white text-xs outline-none border border-black/[0.06]"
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
              className={`w-full h-14 px-4 rounded-full active:scale-[0.985] text-white text-base font-bold cursor-pointer disabled:bg-[#CBD5E1] disabled:text-[#64748B] disabled:cursor-not-allowed transition-all shadow-xs tabular-nums truncate ${
                paymentMethod === 'cash'
                  ? 'bg-[#16A34A] hover:bg-[#15803D]'
                  : paymentMethod === 'transfer'
                  ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                  : 'bg-[#D97706] hover:bg-[#B45309]'
              }`}
            >
              {isSubmittingSale
                ? 'กำลังบันทึกบิล...'
                : paymentMethod === 'cash'
                ? `ยืนยันรับเงินสด • ฿${formatMoney(totalAmount)}`
                : paymentMethod === 'transfer'
                ? `ยืนยันรับเงินโอน • ฿${formatMoney(totalAmount)}`
                : `ยืนยันติดบิล${selectedDebtor ? ` (${selectedDebtor.name})` : ''} • ฿${formatMoney(totalAmount)}`}
            </button>
          </div>

          {/* 3. Collapsible Quick Items Grid — Below Cart on Mobile, Under Scanner on Desktop */}
          <div className="lg:col-span-7 lg:col-start-1 lg:row-start-2 bg-white rounded-2xl border border-black/[0.04] p-4 sm:p-5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)] space-y-3.5">
            <button
              type="button"
              onClick={() => setIsQuickGridExpanded((v) => !v)}
              className="w-full flex items-center justify-between gap-2 px-0.5 cursor-pointer text-left"
            >
              <span className="text-[15px] font-bold text-[#1d1d1f] inline-flex items-center gap-2">
                <Star className="w-4 h-4 text-[#EA8A00] fill-[#EA8A00]" />
                <span>ปุ่มลัดสินค้าไม่มีบาร์โค้ด</span>
                <span className="text-xs font-semibold text-[#667085] tabular-nums">
                  ({quickProducts.length})
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] bg-[#EEF5FF] px-3 py-1 rounded-full shrink-0">
                <span>{isQuickGridExpanded ? 'พับเก็บ' : 'เปิดดูปุ่มลัด'}</span>
                {isQuickGridExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
            </button>

            {isQuickGridExpanded && (
              <>
                {quickProducts.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                      <button
                        type="button"
                        onClick={() => setQuickCategoryFilter('all')}
                        className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                          quickCategoryFilter === 'all'
                            ? 'bg-[#1d1d1f] text-white'
                            : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]'
                        }`}
                      >
                        ทั้งหมด ({quickProducts.length})
                      </button>
                      {quickCategories.map(([catName, cnt]) => (
                        <button
                          key={catName}
                          type="button"
                          onClick={() => setQuickCategoryFilter(catName)}
                          className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                            quickCategoryFilter === catName
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]'
                          }`}
                        >
                          {catName} ({cnt})
                        </button>
                      ))}
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={quickSearch}
                        onChange={(e) => setQuickSearch(e.target.value)}
                        placeholder="กรองปุ่มลัดเร็ว เช่น น้ำแข็ง, ไข่, leo, coke..."
                        className="w-full h-9 pl-9 pr-8 rounded-full bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#2563EB]/40 text-xs text-[#1d1d1f] outline-none"
                      />
                      {quickSearch && (
                        <button
                          type="button"
                          onClick={() => setQuickSearch('')}
                          className="w-6 h-6 rounded-full hover:bg-black/5 flex items-center justify-center text-[#6e6e73] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {quickProducts.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#667085]">
                    ยังไม่มีปุ่มลัด • ไปที่หน้า "สินค้า" แล้วกดรูปดาวเฉพาะของที่ไม่มีบาร์โค้ด (เช่น น้ำแข็ง/ไข่)
                  </div>
                ) : filteredQuickProducts.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#667085]">
                    ไม่พบปุ่มลัดที่ตรงกับคำค้นหา
                  </div>
                ) : (
                  <div className="space-y-4">
                    {groupedQuickProducts.map((group) => {
                      const groupStyle = getCategoryStyle(group.category);
                      return (
                        <div key={group.category} className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2 px-0.5">
                            <span
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${groupStyle.badgeBg} ${groupStyle.badgeText}`}
                            >
                              <span>{group.category}</span>
                              <span className="opacity-75">({group.items.length})</span>
                            </span>
                            <div className="flex-1 h-px bg-black/[0.06]" />
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                            {group.items.map((p) => {
                              const cat = getCategoryStyle(p.category);
                              return (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    addOrPromptPrice(p, false);
                                  }}
                                  className={`p-3.5 rounded-2xl active:scale-[0.97] text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 min-h-[118px] ${cat.cardBg}`}
                                >
                                  <div className="space-y-1.5">
                                    <div className="flex items-start justify-between gap-2">
                                      <span
                                        className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full ${cat.badgeBg} ${cat.badgeText}`}
                                      >
                                        {p.category}
                                      </span>
                                      {p.imageDataUrl && (
                                        <img
                                          src={p.imageDataUrl}
                                          alt={p.name}
                                          className="w-11 h-11 rounded-xl object-contain border border-black/[0.08] bg-white shrink-0 shadow-2xs"
                                        />
                                      )}
                                    </div>
                                    <p className="text-[14px] font-bold text-[#1d1d1f] line-clamp-2 leading-snug">
                                      {p.name}
                                    </p>
                                  </div>
                                  <div className="flex items-center justify-between gap-1 tabular-nums">
                                    <span className="text-lg font-extrabold text-[#1d1d1f]">
                                      ฿{formatMoney(p.price)}
                                    </span>
                                    <span
                                      className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                                        p.stockQty <= 0
                                          ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                          : p.stockQty <= 5
                                          ? 'bg-[#FEF3C7] text-[#92400E]'
                                          : 'bg-white/80 text-[#475467]'
                                      }`}
                                    >
                                      {p.stockQty} {p.unit}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
        </div>
      )}

      {/* BILL HISTORY & VOID TAB (Today / Yesterday / Any Date) */}
      {subTab === 'today' && (
        <div className="space-y-4">
          {/* Date Selector Bar */}
          <div className="bg-white rounded-2xl border border-black/[0.06] p-3 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-full bg-[#eef5ff] text-[#2563EB] flex items-center justify-center shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#1d1d1f] truncate">
                  สรุปยอดขาย • {historyDateLabel}
                </p>
                <p className="text-[11px] text-[#86868b]">
                  เลือกดูประวัติบิลย้อนหลังได้ทุกวัน (นับเฉพาะบิลที่สำเร็จ)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setHistoryMode('date');
                  setHistoryDate(shiftDateStr(historyDate, -1));
                }}
                className="w-9 h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] flex items-center justify-center cursor-pointer"
                title="วันก่อนหน้า"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setHistoryMode('date');
                  setHistoryDate(yesterdayKey);
                }}
                className={`h-9 px-3.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                  historyMode === 'date' && historyDate === yesterdayKey
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f]'
                }`}
              >
                เมื่อวาน
              </button>
              <button
                type="button"
                onClick={() => {
                  setHistoryMode('date');
                  setHistoryDate(todayKey);
                }}
                className={`h-9 px-3.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                  historyMode === 'date' && historyDate === todayKey
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f]'
                }`}
              >
                วันนี้
              </button>
              <button
                type="button"
                onClick={() => setHistoryMode('recent')}
                className={`h-9 px-3.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                  historyMode === 'recent'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-[#EEF5FF] hover:bg-[#DBEAFE] text-[#1D4ED8]'
                }`}
              >
                ล่าสุดทั้งหมด
              </button>
              <button
                type="button"
                disabled={historyMode === 'date' && historyDate >= todayKey}
                onClick={() => {
                  setHistoryMode('date');
                  setHistoryDate(shiftDateStr(historyDate, 1));
                }}
                className="w-9 h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                title="วันถัดไป"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <input
                type="date"
                max={todayKey}
                value={historyDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setHistoryMode('date');
                    setHistoryDate(e.target.value);
                  }
                }}
                className="h-9 px-3 rounded-full bg-[#f2f2f7] border border-transparent focus:bg-white focus:border-black/15 text-xs font-medium text-[#1d1d1f] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 tabular-nums">
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">บิลที่ขายได้</p>
              <p className="text-lg font-bold text-[#1d1d1f]">
                {historySummary.count}
              </p>
              <p className="text-[10px] text-[#86868b] mt-0.5">ไม่รวมบิลยกเลิก</p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">ยอดขายรวม</p>
              <p className="text-lg font-bold text-[#1d1d1f]">
                ฿{formatMoney(historySummary.total)}
              </p>
              <p className="text-[10px] text-[#86868b] mt-0.5">เงินสด + โอน + ลงบิล</p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">รับเงินสด</p>
              <p className="text-lg font-bold text-[#1d6f3a]">
                ฿{formatMoney(historySummary.cash)}
              </p>
              <p className="text-[10px] text-[#86868b] mt-0.5">เข้าเก๊ะเงินสด</p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5">
              <p className="text-[11px] text-[#86868b]">รับเงินโอน</p>
              <p className="text-lg font-bold text-[#0057b8]">
                ฿{formatMoney(historySummary.transfer)}
              </p>
              <p className="text-[10px] text-[#86868b] mt-0.5">เข้าบัญชีร้าน</p>
            </div>
            <div className="bg-[#fbfbfd] rounded-[22px] border border-black/[0.06] p-3.5 col-span-2 sm:col-span-1">
              <p className="text-[11px] text-[#86868b]">ยอดลงบิล</p>
              <p className="text-lg font-bold text-[#9a5b00]">
                ฿{formatMoney(historySummary.credit)}
              </p>
              <p className="text-[10px] text-[#86868b] mt-0.5">บันทึกเป็นลูกหนี้</p>
            </div>
          </div>

          <div className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] overflow-hidden shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)]">
            {isLoadingHistory ? (
              <div className="p-10 text-center text-xs text-[#86868b]">
                กำลังโหลดประวัติบิลวันที่ {formatThaiDate(historyDate)}...
              </div>
            ) : displayedHistorySales.length === 0 ? (
              <div className="p-10 text-center space-y-2.5">
                <Receipt className="w-8 h-8 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium text-[#1d1d1f]">
                  ไม่มีรายการขายใน{historyDateLabel}
                </p>
                {historyMode === 'date' && recentCloudSales.length > 0 ? (
                  <div className="pt-1 space-y-2">
                    <p className="text-xs text-[#1D4ED8] font-medium">
                      พบบิลล่าสุดในคลาวด์ {recentCloudSales.length} บิล (ล่าสุดวันที่{' '}
                      {formatThaiDate(recentCloudSales[0].dateKey)})
                    </p>
                    <button
                      type="button"
                      onClick={() => setHistoryMode('recent')}
                      className="h-9 px-4 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
                    >
                      เปิดดูบิลล่าสุดทั้งหมดจากทุกเครื่อง
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[#86868b]">
                    ลองกดปุ่ม "ล่าสุดทั้งหมด" หรือ "เมื่อวาน" เพื่อดูบิลจากทุกเครื่อง
                  </p>
                )}
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {displayedHistorySales.map((s) => {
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
                            {historyMode === 'recent'
                              ? `${formatThaiDate(s.dateKey)} ${formatTimeShort(s.createdAt)} น.`
                              : `${formatTimeShort(s.createdAt)} น.`}
                          </span>
                          {paymentBadge(s.paymentMethod)}
                          {s.editedAt && !isVoided && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#eef5ff] text-[#1d4ed8]">
                              แก้ไขแล้ว
                            </span>
                          )}
                          {isVoided && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#fdeff0] text-[#b4232c]">
                              ยกเลิกแล้ว
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#6e6e73] truncate">
                          {s.totalItems} ชิ้น
                          {s.debtorName ? ` • ลูกหนี้: ${s.debtorName}` : ''}
                          {s.editReason && !isVoided ? ` • แก้ไข: ${s.editReason}` : ''}
                          {s.voidReason ? ` • เหตุผล: ${s.voidReason}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0 tabular-nums">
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
                            onClick={() => openEditSaleModal(s)}
                            className="h-8 px-3 rounded-full bg-[#eef5ff] hover:bg-[#dbeafe] text-[#1d4ed8] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                        )}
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

      {/* PromptPay Customer-Facing QR Modal */}
      {isQrModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setIsQrModalOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold text-[#1D4ED8] inline-flex items-center gap-1.5">
                <QrCode className="w-4 h-4" />
                <span>สแกนจ่ายพร้อมเพย์</span>
              </span>
              <button
                type="button"
                onClick={() => setIsQrModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] flex items-center justify-center text-[#6e6e73] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] border border-black/[0.06] p-4 flex flex-col items-center space-y-2.5 tabular-nums">
              {qrError ? (
                <p className="text-xs text-[#b4232c] py-8">{qrError}</p>
              ) : qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="PromptPay QR Code"
                  className="w-56 h-56 rounded-2xl bg-white p-2 border border-black/[0.08] shadow-xs"
                />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center text-xs text-[#86868b]">
                  กำลังสร้าง QR...
                </div>
              )}

              <div>
                <p className="text-[11px] text-[#6e6e73]">ยอดชำระเงินโอน</p>
                <p className="text-3xl font-extrabold text-[#1d1d1f]">
                  ฿{formatMoney(totalAmount)}
                </p>
              </div>
              <div className="text-xs text-[#475467]">
                {paymentConfig.accountName && (
                  <p className="font-semibold text-[#1d1d1f]">
                    {paymentConfig.accountName}
                  </p>
                )}
                <p className="font-mono text-[#6e6e73]">
                  พร้อมเพย์: {formatPromptPayDisplay(paymentConfig.promptPayId)}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={isSubmittingSale || liveCart.length === 0}
                onClick={() => void handleCompleteSale()}
                className="w-full h-12 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold cursor-pointer disabled:opacity-45 shadow-xs"
              >
                {isSubmittingSale
                  ? 'กำลังบันทึกบิล...'
                  : 'ลูกค้าโอนแล้ว • ยืนยันปิดบิล'}
              </button>
              <button
                type="button"
                onClick={() => setIsQrModalOpen(false)}
                className="w-full h-9 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer"
              >
                ปิดหน้าต่าง QR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PromptPay Setup Modal */}
      {isPromptPayConfigOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isSavingPromptPay) setIsPromptPayConfigOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                ตั้งค่าพร้อมเพย์ร้าน Swan HILL
              </h3>
              <button
                type="button"
                disabled={isSavingPromptPay}
                onClick={() => setIsPromptPayConfigOpen(false)}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] flex items-center justify-center text-[#6e6e73] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  เบอร์มือถือพร้อมเพย์ (10 หลัก) หรือเลขบัตร/ผู้เสียภาษี (13 หลัก) *
                </label>
                <input
                  type="text"
                  value={promptPayIdInput}
                  onChange={(e) => setPromptPayIdInput(e.target.value)}
                  placeholder="เช่น 092-398-5962"
                  className="w-full h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  ชื่อบัญชีที่แสดงให้ลูกค้าเห็น (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={promptPayNameInput}
                  onChange={(e) => setPromptPayNameInput(e.target.value)}
                  placeholder="เช่น ร้านมินิมาร์ท Swan HILL"
                  className="w-full h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
              </div>
              <p className="text-[11px] text-[#86868b] px-1">
                ตั้งครั้งเดียวซิงก์ใช้ได้ทุกเครื่อง QR สร้างตามมาตรฐานพร้อมเพย์ไทยและฝังยอดเงินอัตโนมัติ (ใช้ตอน Offline ได้ด้วย)
              </p>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isSavingPromptPay}
                onClick={() => setIsPromptPayConfigOpen(false)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSavingPromptPay}
                onClick={() => void handleSavePromptPay()}
                className="h-10 px-5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isSavingPromptPay ? 'กำลังบันทึก...' : 'บันทึกพร้อมเพย์'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Instant Scan-to-Sell / Quick First-Price Modal */}
      {quickEntry && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!isSavingQuickEntry) setQuickEntry(null);
          }}
        >
          <div
            className="w-full sm:max-w-md bg-[#fbfbfd] rounded-t-[28px] sm:rounded-[28px] border border-black/[0.08] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-black/[0.06] bg-white flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-[#1d1d1f]">
                  {quickEntry.mode === 'set_price'
                    ? 'ตั้งราคาขายครั้งแรก'
                    : 'สแกนเจอสินค้าใหม่ — ตั้งราคาขายทันที'}
                </h3>
                <p className="text-xs text-[#667085] truncate font-mono mt-0.5">
                  {quickEntry.mode === 'set_price'
                    ? quickEntry.product.name
                    : `บาร์โค้ด: ${quickEntry.barcode}`}
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingQuickEntry}
                onClick={() => setQuickEntry(null)}
                className="w-9 h-9 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#6e6e73] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Big Price Input + Quick Price Chips */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-[#1d1d1f]">
                  ราคาขาย (บาท) *
                </label>
                <input
                  ref={quickPriceRef}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.5"
                  value={quickPriceInput}
                  onChange={(e) => setQuickPriceInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveQuickEntry(false);
                    }
                  }}
                  placeholder="พิมพ์ราคา เช่น 20"
                  className="w-full h-14 px-5 rounded-2xl bg-white border-2 border-[#2563EB]/40 focus:border-[#2563EB] text-2xl font-extrabold text-center text-[#1d1d1f] tabular-nums outline-none shadow-2xs"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {QUICK_PRICE_PRESETS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setQuickPriceInput(String(amt))}
                      className={`h-8 px-3 rounded-full text-xs font-bold tabular-nums cursor-pointer transition-colors ${
                        quickPriceInput === String(amt)
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-[#EEF2F6] hover:bg-[#E2E8F0] text-[#1d1d1f]'
                      }`}
                    >
                      ฿{amt}
                    </button>
                  ))}
                </div>
              </div>

              {/* For unknown barcode: optional name OR link to existing no-barcode product */}
              {quickEntry.mode === 'new_barcode' && (
                <div className="space-y-3 pt-1">
                  {quickLinkedProduct ? (
                    <div className="rounded-2xl bg-[#EEF5FF] border border-[#93C5FD] p-3.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-[#1D4ED8]">
                          จะผูกบาร์โค้ดนี้เข้ากับรายการเดิม:
                        </p>
                        <p className="text-sm font-bold text-[#1d1d1f] truncate">
                          {quickLinkedProduct.name}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setQuickLinkedProduct(null)}
                        className="h-8 px-3 rounded-full bg-white text-xs font-semibold text-[#475467] border border-black/[0.08] cursor-pointer shrink-0"
                      >
                        เปลี่ยน
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-[#475467] mb-1">
                          ชื่อสินค้า (ไม่บังคับ — ปล่อยว่างไว้มาแก้ทีหลังได้)
                        </label>
                        <input
                          type="text"
                          value={quickNameInput}
                          onChange={(e) => setQuickNameInput(e.target.value)}
                          placeholder={`ปล่อยว่างจะตั้งเป็น "สินค้าใหม่ #${quickEntry.barcode.slice(-4)}"`}
                          className="w-full h-11 px-4 rounded-full bg-white border border-black/[0.1] text-sm text-[#1d1d1f] outline-none"
                        />
                      </div>

                      {hasAnyUnlinkedBarcodeProduct && (
                        <div className="rounded-2xl bg-white border border-black/[0.08] p-3 space-y-2">
                          <p className="text-[11px] font-semibold text-[#667085]">
                            หรือแตะผูกกับรายการในตู้แช่ที่ยังไม่มีบาร์โค้ด (ค้นหาไทย/อังกฤษได้):
                          </p>
                          <div className="relative">
                            <input
                              type="text"
                              value={quickLinkSearch}
                              onChange={(e) => setQuickLinkSearch(e.target.value)}
                              placeholder="พิมพ์ค้นหา เช่น leo, coke, spy, โออิชิ..."
                              className="w-full h-9 pl-3.5 pr-8 rounded-full bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#2563EB]/40 text-xs text-[#1d1d1f] outline-none"
                            />
                            {quickLinkSearch && (
                              <button
                                type="button"
                                onClick={() => setQuickLinkSearch('')}
                                className="w-6 h-6 rounded-full hover:bg-black/5 flex items-center justify-center text-[#6e6e73] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                                aria-label="ล้างคำค้นหา"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="max-h-36 overflow-y-auto divide-y divide-black/[0.05]">
                            {unlinkedBarcodeProducts.length === 0 ? (
                              <p className="py-3 text-center text-[11px] text-[#86868b]">
                                ไม่พบ "{quickLinkSearch.trim()}" ในรายการที่ยังไม่มีบาร์โค้ด
                              </p>
                            ) : (
                              unlinkedBarcodeProducts.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    setQuickLinkedProduct(p);
                                    if (p.price > 0 && !quickPriceInput) {
                                      setQuickPriceInput(String(p.price));
                                    }
                                  }}
                                  className="w-full py-2 px-2 text-left text-xs font-medium text-[#1d1d1f] hover:bg-[#F2F4F7] rounded-lg flex items-center justify-between gap-2 cursor-pointer"
                                >
                                  <span className="truncate">{p.name}</span>
                                  <span className="text-[11px] text-[#2563EB] font-semibold shrink-0">
                                    เลือกผูก
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              <p className="text-[11px] text-[#667085] leading-relaxed">
                บันทึกแล้วครั้งหน้าสแกนขวดเดิมจะขึ้นราคาให้อัตโนมัติทันที (แก้ไขชื่อ/สต็อกทีหลังได้ที่เมนู สินค้า)
              </p>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-black/[0.06] bg-white flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
              {quickEntry.fromCamera && (
                <button
                  type="button"
                  disabled={isSavingQuickEntry}
                  onClick={() => void handleSaveQuickEntry(true)}
                  className="h-11 px-4 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSavingQuickEntry ? 'กำลังบันทึก...' : 'บันทึก + สแกนชิ้นต่อไป'}
                </button>
              )}
              <button
                type="button"
                disabled={isSavingQuickEntry}
                onClick={() => void handleSaveQuickEntry(false)}
                className="h-11 px-5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold cursor-pointer disabled:opacity-50 shadow-xs"
              >
                {isSavingQuickEntry
                  ? 'กำลังบันทึก...'
                  : 'บันทึก + ใส่ตะกร้าทันที'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Continuous Camera Scanner */}
      <PosCameraScanner
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        title="สแกนขายให้ลูกค้า"
        modeBadge={{ label: 'โหมดขายให้ลูกค้า', className: 'bg-[#2563EB] text-white' }}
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
        autoPrintEnabled={autoPrint}
        onToggleAutoPrint={toggleAutoPrint}
        onClose={() => setReceiptSale(null)}
      />

      {/* Edit Completed Sale Modal */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!isSavingEdit) setEditTarget(null);
          }}
        >
          <div
            className="w-full sm:max-w-lg bg-[#fbfbfd] rounded-t-[28px] sm:rounded-[28px] border border-black/[0.08] shadow-2xl max-h-[92dvh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-[#1d1d1f]">
                  แก้ไขบิลย้อนหลัง
                </h3>
                <p className="text-xs font-mono text-[#6e6e73] truncate">
                  {editTarget.receiptNo} • {formatThaiDate(editTarget.dateKey)}{' '}
                  {formatTimeShort(editTarget.createdAt)} น.
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditTarget(null)}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#6e6e73] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Items List */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1d1d1f]">
                  รายการสินค้าในบิล ({editItems.length} รายการ)
                </p>
                {editItems.length === 0 ? (
                  <div className="rounded-2xl bg-[#fdeff0] text-[#b4232c] px-4 py-3 text-xs">
                    ไม่มีสินค้าในบิล กรุณาเพิ่มสินค้าด้านล่าง หรือปิดแล้วใช้ปุ่ม "ยกเลิกบิล"
                  </div>
                ) : (
                  <div className="space-y-2">
                    {editItems.map((item, idx) => (
                      <div
                        key={item.productId}
                        className="rounded-2xl bg-white border border-black/[0.06] p-3 space-y-2 tabular-nums"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs sm:text-sm font-semibold text-[#1d1d1f] break-words">
                            {item.name}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setEditItems((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="w-7 h-7 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] flex items-center justify-center shrink-0 cursor-pointer"
                            title="ลบรายการนี้ออกจากบิล"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="text-[#86868b]">ราคา/ชิ้น:</span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              value={item.price}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Number(e.target.value) || 0
                                );
                                setEditItems((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, price: val } : row
                                  )
                                );
                              }}
                              className="w-20 h-8 px-2.5 rounded-full bg-[#f2f2f7] text-xs font-semibold text-[#1d1d1f] text-right outline-none"
                            />
                            <span className="text-[#86868b]">฿</span>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="inline-flex items-center gap-1 bg-[#f2f2f7] rounded-full p-0.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditItems((prev) =>
                                    prev
                                      .map((row, i) =>
                                        i === idx
                                          ? { ...row, qty: round2(row.qty - 1) }
                                          : row
                                      )
                                      .filter((row) => row.qty > 0)
                                  )
                                }
                                className="w-7 h-7 rounded-full bg-white text-[#1d1d1f] flex items-center justify-center shadow-2xs cursor-pointer"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="min-w-7 text-center text-xs font-bold text-[#1d1d1f]">
                                {item.qty}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditItems((prev) =>
                                    prev.map((row, i) =>
                                      i === idx
                                        ? { ...row, qty: round2(row.qty + 1) }
                                        : row
                                    )
                                  )
                                }
                                className="w-7 h-7 rounded-full bg-white text-[#1d1d1f] flex items-center justify-center shadow-2xs cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <span className="text-xs font-bold text-[#1d1d1f] min-w-[60px] text-right">
                              ฿{formatMoney(round2(item.price * item.qty))}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Add Product into Bill */}
                <div className="flex items-center gap-2 pt-1">
                  <div className="flex-1 min-w-0">
                    <PosSelect
                      value={editAddProductId}
                      onChange={setEditAddProductId}
                      placeholder="+ เลือกสินค้าเพื่อเพิ่มเข้าบิล..."
                      options={activeProducts.map((p) => ({
                        value: p.id,
                        label: p.name,
                        sublabel: `฿${formatMoney(p.price)} • คงเหลือ ${p.stockQty} ${p.unit}`,
                      }))}
                    />
                  </div>
                  <button
                    type="button"
                    disabled={!editAddProductId}
                    onClick={handleEditAddProduct}
                    className="h-10 px-4 rounded-full bg-[#1d1d1f] hover:bg-black text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-40"
                  >
                    เพิ่ม
                  </button>
                </div>
              </div>

              {/* Payment Method */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#1d1d1f]">วิธีชำระเงิน</p>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'cash',
                        label: 'เงินสด',
                        activeClass: 'bg-[#16A34A] text-white shadow-xs',
                      },
                      {
                        id: 'transfer',
                        label: 'โอน',
                        activeClass: 'bg-[#2563EB] text-white shadow-xs',
                      },
                      {
                        id: 'credit',
                        label: 'ลงบิล',
                        activeClass: 'bg-[#EA580C] text-white shadow-xs',
                      },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setEditPaymentMethod(m.id)}
                      className={`h-10 rounded-full text-xs font-semibold cursor-pointer transition-all ${
                        editPaymentMethod === m.id
                          ? m.activeClass
                          : 'bg-[#f2f2f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {editPaymentMethod === 'cash' && (
                  <div className="rounded-2xl bg-white border border-black/[0.06] p-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
                    <div className="flex items-center gap-2">
                      <span className="text-[#6e6e73]">รับเงินมา:</span>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={editCashReceived}
                        onChange={(e) => setEditCashReceived(e.target.value)}
                        placeholder={String(editNewTotal)}
                        className="w-24 h-8 px-3 rounded-full bg-[#f2f2f7] text-xs font-semibold text-[#1d1d1f] text-right outline-none"
                      />
                      <span className="text-[#6e6e73]">บาท</span>
                    </div>
                    <span
                      className={`font-semibold ${
                        editCashChange < 0 ? 'text-[#b4232c]' : 'text-[#1d6f3a]'
                      }`}
                    >
                      เงินทอน: ฿{formatMoney(Math.max(0, editCashChange))}
                    </span>
                  </div>
                )}

                {editPaymentMethod === 'credit' && (
                  <PosSelect
                    value={editDebtorId}
                    onChange={setEditDebtorId}
                    placeholder="-- เลือกลูกหนี้ --"
                    options={debtors.map((d) => ({
                      value: d.id,
                      label: d.name,
                      sublabel: `ค้างอยู่ ฿${formatMoney(d.balance || 0)}`,
                    }))}
                  />
                )}
              </div>

              {/* Discount & Reason */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    ส่วนลดท้ายบิล (บาท)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={editDiscountInput}
                    onChange={(e) => setEditDiscountInput(e.target.value)}
                    placeholder="0"
                    className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-bold text-right text-[#1d1d1f] tabular-nums outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    หมายเหตุการแก้ไข (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder="เช่น เปลี่ยนวิธีจ่าย / แก้จำนวน"
                    className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] text-xs text-[#1d1d1f] outline-none"
                  />
                </div>
              </div>

              {/* Before / After Reconciliation Preview */}
              <div className="rounded-2xl bg-[#eef5ff] border border-[#2563EB]/20 px-4 py-3 text-xs space-y-1.5 tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[#1d4ed8]">ยอดเดิม → ยอดใหม่</span>
                  <span className="font-bold text-[#1d1d1f]">
                    ฿{formatMoney(editTarget.totalAmount)} → ฿
                    {formatMoney(editNewTotal)}
                  </span>
                </div>
                <p className="text-[11px] text-[#1d4ed8]/85 leading-relaxed">
                  ระบบจะปรับสต็อกสินค้า, ยอดขายของวันที่ {formatThaiDate(editTarget.dateKey)}, ยอดลูกหนี้ และกระเป๋าเงินร้านให้ตรงกันอัตโนมัติ
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-black/[0.06] bg-white flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSavingEdit || editItems.length === 0}
                onClick={() => void handleConfirmEditSale()}
                className="h-10 px-5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isSavingEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไขบิล'}
              </button>
            </div>
          </div>
        </div>
      )}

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

            {voidTarget.paymentMethod === 'credit' &&
              voidTarget.debtorId &&
              (() => {
                const d = debtors.find((x) => x.id === voidTarget.debtorId);
                if (!d || d.balance >= voidTarget.totalAmount) return null;
                return (
                  <div className="rounded-2xl bg-[#fdeff0] border border-[#d70015]/25 text-[#b4232c] px-4 py-3 text-xs leading-relaxed">
                    <strong>ข้อควรระวัง:</strong> ลูกหนี้ "{d.name}" มียอดค้างปัจจุบัน ฿
                    {formatMoney(d.balance)} น้อยกว่ายอดบิลนี้ (อาจมีการรับชำระหนี้ไปแล้ว) หากยกเลิกบิลนี้ยอดหนี้จะติดลบ กรุณาตรวจสอบประวัติรับชำระหนี้ก่อน
                  </div>
                );
              })()}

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

      {/* Apple Minimal Capsule Notification */}
      <PosDynamicCapsule toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
