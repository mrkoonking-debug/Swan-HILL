import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ClipboardCheck,
  History,
  PackageMinus,
  Pencil,
  Search,
  Trash2,
  X,
  Camera,
} from 'lucide-react';
import { PosSegmentedControl } from '../components/PosSegmentedControl';
import { PosSelect } from '../components/PosSelect';
import { PosCameraScanner } from '../components/PosCameraScanner';
import { formatThaiDate } from '../../utils/dateUtils';
import {
  interceptBarcodeInputKeyDown,
  normalizeStrictBarcodeField,
  useHardwareBarcodeScanner,
} from '../utils/hardwareScanner';
import {
  applyStockTakeBatch,
  deleteStockAdjustment,
  recordStockAdjustment,
  reverseStockInMovement,
  round2,
  subscribeToPosStockMovements,
  updateStockAdjustment,
} from '../services/posFirestore';
import {
  POS_CATEGORIES,
  type PosProduct,
  type PosStockMovement,
  type PosStockMovementType,
} from '../types';

interface PosStockViewProps {
  products: PosProduct[];
  userName: string;
}

type WriteOffType = Extract<
  PosStockMovementType,
  'expired' | 'damaged' | 'internal_use' | 'adjust'
>;

const MOVEMENT_META: Record<
  PosStockMovementType,
  { label: string; className: string }
> = {
  stock_in: { label: 'รับของเข้า', className: 'bg-[#edf8f0] text-[#1d6f3a]' },
  sale: { label: 'ขายหน้าร้าน', className: 'bg-[#e8f2ff] text-[#0057b8]' },
  void_return: { label: 'คืนจากยกเลิกบิล', className: 'bg-[#f2f2f7] text-[#1d1d1f]' },
  expired: { label: 'หมดอายุ', className: 'bg-[#fdeff0] text-[#b4232c]' },
  damaged: { label: 'แตกหัก/เสียหาย', className: 'bg-[#fff6e5] text-[#9a5b00]' },
  internal_use: { label: 'เบิกใช้เอง/ในบ้าน', className: 'bg-[#f3e8ff] text-[#6b21a8]' },
  adjust: { label: 'ปรับยอดสต็อก', className: 'bg-[#f2f2f7] text-[#6e6e73]' },
};

const WRITEOFF_OPTIONS: { id: WriteOffType; label: string }[] = [
  { id: 'expired', label: 'หมดอายุ' },
  { id: 'damaged', label: 'แตกหัก/เสียหาย' },
  { id: 'internal_use', label: 'เบิกใช้เอง/คนในบ้าน' },
  { id: 'adjust', label: 'ปรับยอดสต็อก' },
];

const formatDateTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${formatThaiDate(d)} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
};

const formatMoney = (val: number): string =>
  val.toLocaleString('th-TH', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

export const PosStockView: React.FC<PosStockViewProps> = ({
  products,
  userName,
}) => {
  const [subTab, setSubTab] = useState<'writeoff' | 'stocktake' | 'history'>('writeoff');
  const [movements, setMovements] = useState<PosStockMovement[]>([]);

  // Stock Take (Cycle Count) state
  const [stCategory, setStCategory] = useState<string>('all');
  const [stSearch, setStSearch] = useState('');
  const [stCounts, setStCounts] = useState<Record<string, string>>({});
  const [stNote, setStNote] = useState('');
  const [isApplyingStockTake, setIsApplyingStockTake] = useState(false);
  const [isStScannerOpen, setIsStScannerOpen] = useState(false);
  const [stHighlightId, setStHighlightId] = useState<string | null>(null);

  // Write-off form state
  const [barcodeScan, setBarcodeScan] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [writeOffType, setWriteOffType] = useState<WriteOffType>('expired');
  const [adjustDirection, setAdjustDirection] = useState<'sub' | 'add'>('sub');
  const [qtyInput, setQtyInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  // History filter state
  const [typeFilter, setTypeFilter] = useState<'all' | PosStockMovementType>('all');
  const [historySearch, setHistorySearch] = useState('');

  // Edit / Delete movement state
  const [editMvTarget, setEditMvTarget] = useState<PosStockMovement | null>(null);
  const [editMvType, setEditMvType] = useState<WriteOffType>('expired');
  const [editMvDir, setEditMvDir] = useState<'sub' | 'add'>('sub');
  const [editMvQty, setEditMvQty] = useState('');
  const [editMvNote, setEditMvNote] = useState('');
  const [isUpdatingMv, setIsUpdatingMv] = useState(false);

  const [deleteMvTarget, setDeleteMvTarget] = useState<PosStockMovement | null>(null);
  const [isDeletingMv, setIsDeletingMv] = useState(false);

  const [reverseStockInTarget, setReverseStockInTarget] =
    useState<PosStockMovement | null>(null);
  const [isReversingStockIn, setIsReversingStockIn] = useState(false);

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
    const unsub = subscribeToPosStockMovements(setMovements, 150);
    return () => unsub();
  }, []);

  const activeProducts = useMemo(
    () => products.filter((p) => p.isActive !== false),
    [products]
  );

  const stockTakeProducts = useMemo(() => {
    const term = stSearch.trim().toLowerCase();
    return activeProducts.filter((p) => {
      if (stCategory !== 'all' && p.category !== stCategory) return false;
      if (!term) return true;
      return (
        p.name.toLowerCase().includes(term) ||
        (p.barcode || '').toLowerCase().includes(term)
      );
    });
  }, [activeProducts, stCategory, stSearch]);

  const stockTakeSummary = useMemo(() => {
    let countedItems = 0;
    let changedItems = 0;
    let totalShortageQty = 0;
    let totalSurplusQty = 0;
    let netCostDelta = 0;
    const entries: { product: PosProduct; countedQty: number; diff: number }[] = [];

    activeProducts.forEach((p) => {
      const raw = stCounts[p.id];
      if (raw === undefined || raw.trim() === '') return;
      const num = Number(raw);
      if (Number.isNaN(num) || num < 0) return;
      countedItems += 1;
      const diff = round2(num - (p.stockQty || 0));
      if (diff !== 0) {
        changedItems += 1;
        if (diff < 0) totalShortageQty = round2(totalShortageQty + Math.abs(diff));
        else totalSurplusQty = round2(totalSurplusQty + diff);
        netCostDelta = round2(netCostDelta + diff * Math.max(0, p.costAvg || 0));
        entries.push({ product: p, countedQty: num, diff });
      }
    });

    return {
      countedItems,
      changedItems,
      totalShortageQty,
      totalSurplusQty,
      netCostDelta,
      entries,
    };
  }, [activeProducts, stCounts]);

  const handleStockTakeScan = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const found = activeProducts.find(
      (p) => p.barcode === code || p.packBarcode === code || p.id === code
    );
    if (!found) {
      showToast('err', `ไม่พบบาร์โค้ด ${code} ในรายการสินค้า`);
      return;
    }
    setStCategory('all');
    setStSearch(found.name);
    setStHighlightId(found.id);
    showToast('ok', `พบสินค้า: ${found.name} (ในระบบ ${found.stockQty} ${found.unit})`);
  };

  const handleApplyStockTake = async () => {
    if (stockTakeSummary.entries.length === 0) {
      showToast('ok', 'ยอดนับจริงตรงกับในระบบทุกตัวแล้ว');
      return;
    }
    setIsApplyingStockTake(true);
    try {
      const res = await applyStockTakeBatch(
        stockTakeSummary.entries.map((e) => ({
          product: e.product,
          countedQty: e.countedQty,
        })),
        stNote || 'ตรวจนับสต็อกจริง',
        userName
      );
      setStCounts({});
      setStNote('');
      setStHighlightId(null);
      showToast(
        'ok',
        `ปรับสต็อกตามยอดนับจริงแล้ว ${res.adjustedCount} รายการ`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'บันทึกตรวจนับสต็อกไม่สำเร็จ'
      );
    } finally {
      setIsApplyingStockTake(false);
    }
  };

  const selectedProduct = useMemo(
    () => activeProducts.find((p) => p.id === selectedProductId) || null,
    [activeProducts, selectedProductId]
  );

  const qtyNum = Number(qtyInput) || 0;
  const qtyDelta =
    writeOffType === 'adjust' && adjustDirection === 'add'
      ? round2(Math.abs(qtyNum))
      : round2(-Math.abs(qtyNum));

  const previewNewStock = selectedProduct
    ? round2(selectedProduct.stockQty + qtyDelta)
    : 0;
  const previewCostDelta = selectedProduct
    ? round2(qtyDelta * Math.max(0, selectedProduct.costAvg || 0))
    : 0;

  const filteredMovements = useMemo(() => {
    const term = historySearch.trim().toLowerCase();
    return movements.filter((m) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (!term) return true;
      return (
        m.productName.toLowerCase().includes(term) ||
        (m.note || '').toLowerCase().includes(term) ||
        (m.createdBy || '').toLowerCase().includes(term)
      );
    });
  }, [movements, typeFilter, historySearch]);

  const handleSelectBarcode = (rawCode: string) => {
    const code = normalizeStrictBarcodeField(rawCode);
    if (!code) return;
    const found = activeProducts.find(
      (p) => p.barcode === code || p.packBarcode === code || p.id === code
    );
    if (found) {
      setSelectedProductId(found.id);
      setBarcodeScan('');
      showToast('ok', `เลือกสินค้า: ${found.name}`);
    } else {
      showToast('err', `ไม่พบบาร์โค้ด ${code}`);
    }
  };

  useHardwareBarcodeScanner({
    enabled:
      !isScannerOpen &&
      !isStScannerOpen &&
      !editMvTarget &&
      !deleteMvTarget,
    onScan: (code) => {
      if (subTab === 'stocktake') {
        handleStockTakeScan(code);
      } else {
        handleSelectBarcode(code);
      }
    },
  });

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    handleSelectBarcode(barcodeScan);
  };

  const openEditMovement = (m: PosStockMovement) => {
    if (
      m.type !== 'expired' &&
      m.type !== 'damaged' &&
      m.type !== 'internal_use' &&
      m.type !== 'adjust'
    ) {
      return;
    }
    setEditMvTarget(m);
    setEditMvType(m.type);
    setEditMvDir(m.qtyDelta >= 0 ? 'add' : 'sub');
    setEditMvQty(String(Math.abs(m.qtyDelta)));
    setEditMvNote(m.note || '');
  };

  const handleConfirmUpdateMovement = async () => {
    if (!editMvTarget) return;
    const num = Number(editMvQty);
    if (Number.isNaN(num) || num <= 0) {
      showToast('err', 'กรุณากรอกจำนวนมากกว่า 0');
      return;
    }
    const nextDelta =
      editMvType === 'adjust' && editMvDir === 'add'
        ? round2(Math.abs(num))
        : round2(-Math.abs(num));
    setIsUpdatingMv(true);
    try {
      await updateStockAdjustment({
        oldMovement: editMvTarget,
        type: editMvType,
        qtyDelta: nextDelta,
        note: editMvNote,
      });
      setEditMvTarget(null);
      showToast('ok', 'แก้ไขรายการตัดสต็อกและปรับยอดคืนเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'แก้ไขรายการสต็อกไม่สำเร็จ'
      );
    } finally {
      setIsUpdatingMv(false);
    }
  };

  const handleConfirmDeleteMovement = async () => {
    if (!deleteMvTarget) return;
    setIsDeletingMv(true);
    try {
      await deleteStockAdjustment(deleteMvTarget);
      setDeleteMvTarget(null);
      showToast('ok', 'ลบรายการและคืนยอดสต็อก/กระเป๋าเงินร้านเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบรายการสต็อกไม่สำเร็จ'
      );
    } finally {
      setIsDeletingMv(false);
    }
  };

  const handleConfirmReverseStockIn = async () => {
    if (!reverseStockInTarget) return;
    setIsReversingStockIn(true);
    try {
      await reverseStockInMovement(reverseStockInTarget);
      setReverseStockInTarget(null);
      showToast('ok', 'ยกเลิกรับของเข้าและคืนสต็อก/ทุน/กระเป๋าเงินร้านเรียบร้อย');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ยกเลิกรับของเข้าไม่สำเร็จ'
      );
    } finally {
      setIsReversingStockIn(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProduct) {
      showToast('err', 'กรุณาเลือกสินค้า');
      return;
    }
    if (qtyNum <= 0 || Number.isNaN(qtyNum)) {
      showToast('err', 'กรุณากรอกจำนวนมากกว่า 0');
      return;
    }

    setIsSaving(true);
    try {
      await recordStockAdjustment({
        product: selectedProduct,
        type: writeOffType,
        qtyDelta,
        note: noteInput.trim() || undefined,
        userName,
      });
      setQtyInput('');
      setNoteInput('');
      showToast(
        'ok',
        `${MOVEMENT_META[writeOffType].label}เรียบร้อย (${qtyDelta > 0 ? '+' : ''}${qtyDelta} ${selectedProduct.unit})`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'บันทึกตัดสต็อกไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-4 font-['Prompt'] pb-24 md:pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PosSegmentedControl<'writeoff' | 'stocktake' | 'history'>
          options={[
            {
              value: 'writeoff',
              label: 'ตัดสต็อก / ปรับยอด',
              icon: <PackageMinus className="w-4 h-4" />,
            },
            {
              value: 'stocktake',
              label: 'ตรวจนับสต็อก',
              icon: <ClipboardCheck className="w-4 h-4" />,
            },
            {
              value: 'history',
              label: `ประวัติ (${movements.length})`,
              icon: <History className="w-4 h-4" />,
            },
          ]}
          value={subTab}
          onChange={setSubTab}
          size="md"
        />
      </div>

      {/* WRITE-OFF / ADJUST TAB */}
      {subTab === 'writeoff' && (
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-[26px] border border-[#D5D9E0] p-5 sm:p-6 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)] space-y-4 max-w-2xl"
        >
          <div>
            <h2 className="text-sm font-semibold text-[#1d1d1f]">
              ตัดสต็อกแบบไม่ใช่การขาย / ปรับยอด
            </h2>
            <p className="text-xs text-[#6e6e73] mt-0.5">
              หักจำนวนสินค้าและปรับมูลค่าสต็อกราคาทุนในกระเป๋าเงินร้านอัตโนมัติ (รองรับ Offline)
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                ยิงบาร์โค้ดเพื่อเลือกสินค้า (Enter)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={barcodeScan}
                  onKeyDown={(e) => {
                    if (interceptBarcodeInputKeyDown(e, setBarcodeScan)) return;
                    handleBarcodeEnter(e);
                  }}
                  onChange={(e) =>
                    setBarcodeScan(normalizeStrictBarcodeField(e.target.value))
                  }
                  placeholder="ยิงบาร์โค้ดที่นี่..."
                  className="flex-1 min-w-0 h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-black/15 text-sm font-mono outline-none"
                />
                <button
                  type="button"
                  onClick={() => setIsScannerOpen(true)}
                  className="h-11 px-4 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                  title="สแกนบาร์โค้ดด้วยกล้อง"
                >
                  <Camera className="w-4 h-4" />
                  <span className="hidden sm:inline">สแกนตัดสต็อก</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                เลือกสินค้า *
              </label>
              <PosSelect
                value={selectedProductId}
                onChange={setSelectedProductId}
                placeholder="-- เลือกสินค้า --"
                options={activeProducts.map((p) => ({
                  value: p.id,
                  label: p.name,
                  sublabel: `คงเหลือ ${p.stockQty} ${p.unit} • ทุน ฿${p.costAvg.toFixed(2)}`,
                }))}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#6e6e73]">
              ประเภทการตัดจ่าย *
            </label>
            <PosSegmentedControl<WriteOffType>
              options={WRITEOFF_OPTIONS.map((opt) => ({
                value: opt.id,
                label: opt.label,
              }))}
              value={writeOffType}
              onChange={setWriteOffType}
              size="sm"
            />
          </div>

          {writeOffType === 'adjust' && (
            <PosSegmentedControl<'sub' | 'add'>
              options={[
                { value: 'sub', label: 'ลดสต็อก (-)' },
                { value: 'add', label: 'เพิ่มสต็อก (+)' },
              ]}
              value={adjustDirection}
              onChange={setAdjustDirection}
              size="md"
              fullWidth
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                จำนวน ({selectedProduct?.unit || 'หน่วย'}) *
              </label>
              <input
                type="number"
                min="0"
                step="any"
                required
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                placeholder="เช่น 1"
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-medium outline-none tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                หมายเหตุ (ถ้ามี)
              </label>
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="เช่น ขวดแตก / คนในบ้านหยิบกิน"
                className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
              />
            </div>
          </div>

          {selectedProduct && (
            <div className="rounded-[22px] bg-[#f5f5f7] border border-black/[0.05] p-4 grid grid-cols-3 gap-3 text-center tabular-nums">
              <div>
                <span className="text-[11px] text-[#86868b] block">
                  สต็อกเดิม → ใหม่
                </span>
                <span className="text-sm font-semibold text-[#1d1d1f]">
                  {selectedProduct.stockQty} → {previewNewStock}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#86868b] block">
                  ทุนเฉลี่ย/หน่วย
                </span>
                <span className="text-sm font-semibold text-[#1d1d1f]">
                  ฿{selectedProduct.costAvg.toFixed(2)}
                </span>
              </div>
              <div>
                <span className="text-[11px] text-[#86868b] block">
                  ผลต่อมูลค่าสต็อก
                </span>
                <span
                  className={`text-sm font-semibold ${
                    previewCostDelta < 0
                      ? 'text-[#b4232c]'
                      : previewCostDelta > 0
                      ? 'text-[#1d6f3a]'
                      : 'text-[#1d1d1f]'
                  }`}
                >
                  {previewCostDelta > 0 ? '+' : ''}฿{formatMoney(previewCostDelta)}
                </span>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSaving || !selectedProduct || qtyNum <= 0}
            className="w-full h-13 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-base font-bold cursor-pointer disabled:opacity-45 shadow-xs transition-colors"
          >
            {isSaving ? 'กำลังบันทึก...' : 'ยืนยันบันทึกรายการ'}
          </button>
        </form>
      )}

      {/* HISTORY TAB */}
      {subTab === 'history' && (
        <div className="space-y-3">
          <div className="bg-[#fbfbfd] rounded-[24px] border border-black/[0.06] p-3 space-y-2.5 shadow-[0_4px_20px_-14px_rgba(0,0,0,0.06)]">
            <div className="relative">
              <Search className="w-4 h-4 text-[#86868b] absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="ค้นหาชื่อสินค้า หมายเหตุ หรือผู้บันทึก..."
                className="w-full h-10 pl-10 pr-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
              />
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setTypeFilter('all')}
                className={`h-7 px-3 rounded-full text-[11px] font-medium whitespace-nowrap cursor-pointer shrink-0 ${
                  typeFilter === 'all'
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-[#f2f2f7] text-[#6e6e73]'
                }`}
              >
                ทั้งหมด
              </button>
              {(Object.keys(MOVEMENT_META) as PosStockMovementType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`h-7 px-3 rounded-full text-[11px] font-medium whitespace-nowrap cursor-pointer shrink-0 ${
                    typeFilter === t
                      ? 'bg-[#1d1d1f] text-white'
                      : 'bg-[#f2f2f7] text-[#6e6e73]'
                  }`}
                >
                  {MOVEMENT_META[t].label}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-[26px] border border-[#D5D9E0] overflow-hidden shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)]">
            {filteredMovements.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <ArrowLeftRight className="w-8 h-8 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium text-[#1d1d1f]">
                  ยังไม่มีประวัติความเคลื่อนไหว
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {filteredMovements.map((m) => {
                  const meta = MOVEMENT_META[m.type] || MOVEMENT_META.adjust;
                  const isPos = m.qtyDelta > 0;
                  return (
                    <div
                      key={m.id}
                      className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[#1d1d1f] truncate">
                            {m.productName}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${meta.className}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="text-xs text-[#86868b] truncate">
                          {formatDateTime(m.createdAt)} • โดย {m.createdBy}
                          {m.packNote ? ` • ${m.packNote}` : ''}
                          {m.note ? ` • ${m.note}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 tabular-nums">
                        {m.unitCost !== undefined && (
                          <span className="text-[11px] text-[#86868b]">
                            ทุน ฿{formatMoney(m.unitCost)}
                          </span>
                        )}
                        <span
                          className={`text-sm font-bold min-w-[3rem] text-right ${
                            isPos ? 'text-[#1d6f3a]' : 'text-[#b4232c]'
                          }`}
                        >
                          {isPos ? '+' : ''}
                          {m.qtyDelta}
                        </span>
                        {(m.type === 'expired' ||
                          m.type === 'damaged' ||
                          m.type === 'internal_use' ||
                          m.type === 'adjust') && (
                          <div className="flex items-center gap-1 ml-1">
                            <button
                              type="button"
                              onClick={() => openEditMovement(m)}
                              className="w-8 h-8 rounded-full bg-[#eef5ff] hover:bg-[#dbeafe] text-[#1d4ed8] flex items-center justify-center cursor-pointer"
                              title="แก้ไขรายการตัดสต็อก"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteMvTarget(m)}
                              className="w-8 h-8 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] flex items-center justify-center cursor-pointer"
                              title="ลบและคืนยอดสต็อก"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                        {m.type === 'stock_in' && (
                          <button
                            type="button"
                            onClick={() => setReverseStockInTarget(m)}
                            className="h-8 px-3 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] text-xs font-medium inline-flex items-center gap-1 cursor-pointer ml-1"
                            title="ยกเลิกรับของเข้าและคืนยอดเงิน/ทุนเฉลี่ย"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ยกเลิกรับเข้า</span>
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

      {/* Edit Stock Adjustment Modal */}
      {editMvTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isUpdatingMv) setEditMvTarget(null);
          }}
        >
          <div
            className="w-full max-w-md bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-[#1d1d1f]">
                  แก้ไขรายการตัดสต็อก / ปรับยอด
                </h3>
                <p className="text-xs text-[#6e6e73]">{editMvTarget.productName}</p>
              </div>
              <button
                type="button"
                disabled={isUpdatingMv}
                onClick={() => setEditMvTarget(null)}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] flex items-center justify-center text-[#6e6e73] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6e6e73]">ประเภท</label>
              <PosSegmentedControl<WriteOffType>
                options={WRITEOFF_OPTIONS.map((opt) => ({
                  value: opt.id,
                  label: opt.label,
                }))}
                value={editMvType}
                onChange={setEditMvType}
                size="sm"
              />
            </div>

            {editMvType === 'adjust' && (
              <PosSegmentedControl<'sub' | 'add'>
                options={[
                  { value: 'sub', label: 'ลดสต็อก (-)' },
                  { value: 'add', label: 'เพิ่มสต็อก (+)' },
                ]}
                value={editMvDir}
                onChange={setEditMvDir}
                size="sm"
                fullWidth
              />
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จำนวน *
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={editMvQty}
                  onChange={(e) => setEditMvQty(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-semibold tabular-nums outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  หมายเหตุ
                </label>
                <input
                  type="text"
                  value={editMvNote}
                  onChange={(e) => setEditMvNote(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isUpdatingMv}
                onClick={() => setEditMvTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isUpdatingMv}
                onClick={() => void handleConfirmUpdateMovement()}
                className="h-10 px-5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isUpdatingMv ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Stock Adjustment Confirm Modal */}
      {deleteMvTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isDeletingMv) setDeleteMvTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              ยืนยันลบรายการสต็อก?
            </h3>
            <p className="text-xs text-[#6e6e73] leading-relaxed">
              ลบรายการ <strong>{deleteMvTarget.productName}</strong> (
              {deleteMvTarget.qtyDelta > 0 ? '+' : ''}
              {deleteMvTarget.qtyDelta}) ระบบจะคืนจำนวนสต็อก มูลค่าสต็อก และยอดของเสียของวันที่{' '}
              {formatThaiDate(deleteMvTarget.dateKey)} ให้อัตโนมัติ
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isDeletingMv}
                onClick={() => setDeleteMvTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isDeletingMv}
                onClick={() => void handleConfirmDeleteMovement()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isDeletingMv ? 'กำลังลบ...' : 'ยืนยันลบ'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reverse Stock-In Confirm Modal */}
      {reverseStockInTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isReversingStockIn) setReverseStockInTarget(null);
          }}
        >
          <div
            className="w-full max-w-sm bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-[#1d1d1f]">
              ยืนยันยกเลิกรับของเข้า?
            </h3>
            <p className="text-xs text-[#6e6e73] leading-relaxed">
              ยกเลิกรับเข้า <strong>{reverseStockInTarget.productName}</strong> (+
              {reverseStockInTarget.qtyDelta} ชิ้น • ทุน ฿
              {formatMoney(reverseStockInTarget.unitCost || 0)}/ชิ้น)
              ระบบจะหักสต็อกออก คำนวณทุนเฉลี่ยกลับ และคืนยอดเงิน
              {reverseStockInTarget.paymentSource === 'cash'
                ? 'สดในเก๊ะ'
                : reverseStockInTarget.paymentSource === 'unpaid_capital'
                ? 'ยืมลงทุนคงค้าง'
                : 'ในบัญชีร้าน'}{' '}
              ให้อัตโนมัติ (ต้องเชื่อมต่อเน็ต)
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isReversingStockIn}
                onClick={() => setReverseStockInTarget(null)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-xs font-medium cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isReversingStockIn}
                onClick={() => void handleConfirmReverseStockIn()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isReversingStockIn ? 'กำลังยกเลิก...' : 'ยืนยันยกเลิกรับเข้า'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STOCK TAKE (CYCLE COUNT) TAB */}
      {subTab === 'stocktake' && (
        <div className="space-y-4">
          <div className="bg-white rounded-[26px] border border-[#D5D9E0] p-4 sm:p-5 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)] space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-[#1d1d1f]">
                  ตรวจนับสต็อกจริง (Cycle Count)
                </h2>
                <p className="text-xs text-[#667085] mt-0.5">
                  เดินนับของจริงบนชั้น/ตู้แช่แล้วกรอกเฉพาะตัวที่นับ — ระบบคำนวณส่วนต่างและปรับยอดรวดเดียว
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsStScannerOpen(true)}
                className="h-10 px-4 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
              >
                <Camera className="w-4 h-4" />
                <span>สแกนหาของเพื่อนับ</span>
              </button>
            </div>

            {/* Category filter pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setStCategory('all')}
                className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  stCategory === 'all'
                    ? 'bg-[#7C3AED] text-white'
                    : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]'
                }`}
              >
                ทั้งหมด ({activeProducts.length})
              </button>
              {POS_CATEGORIES.map((cat) => {
                const count = activeProducts.filter((p) => p.category === cat).length;
                if (count === 0) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setStCategory(cat)}
                    className={`h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      stCategory === cat
                        ? 'bg-[#7C3AED] text-white'
                        : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]'
                    }`}
                  >
                    {cat} ({count})
                  </button>
                );
              })}
            </div>

            {/* Search */}
            <div className="relative">
              <Search className="w-4 h-4 text-[#86868b] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stSearch}
                onChange={(e) => setStSearch(e.target.value)}
                placeholder="ค้นหาชื่อสินค้า (ไทย/อังกฤษ) หรือบาร์โค้ด..."
                className="w-full h-10 pl-10 pr-9 rounded-full bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#7C3AED]/40 text-sm text-[#1d1d1f] outline-none"
              />
              {stSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setStSearch('');
                    setStHighlightId(null);
                  }}
                  className="w-7 h-7 rounded-full hover:bg-black/5 flex items-center justify-center text-[#6e6e73] absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Summary & Submit Bar when user started counting */}
            {stockTakeSummary.countedItems > 0 && (
              <div className="rounded-2xl bg-[#F5F3FF] border border-[#C4B5FD] p-3.5 space-y-2.5 tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#5B21B6]">
                      นับแล้ว {stockTakeSummary.countedItems} รายการ
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white text-[#5B21B6] font-semibold">
                      ต่างจากระบบ {stockTakeSummary.changedItems} ตัว
                    </span>
                    {stockTakeSummary.totalShortageQty > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#FEE2E2] text-[#B91C1C] font-semibold">
                        ขาด -{stockTakeSummary.totalShortageQty}
                      </span>
                    )}
                    {stockTakeSummary.totalSurplusQty > 0 && (
                      <span className="px-2 py-0.5 rounded-full bg-[#DCFCE7] text-[#15803D] font-semibold">
                        เกิน +{stockTakeSummary.totalSurplusQty}
                      </span>
                    )}
                    {stockTakeSummary.netCostDelta !== 0 && (
                      <span className="text-[#5B21B6] font-semibold">
                        (มูลค่าทุน {stockTakeSummary.netCostDelta > 0 ? '+' : ''}฿
                        {formatMoney(stockTakeSummary.netCostDelta)})
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setStCounts({})}
                    className="text-[11px] font-semibold text-[#6D28D9] underline cursor-pointer"
                  >
                    ล้างตัวเลขที่กรอก
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={stNote}
                    onChange={(e) => setStNote(e.target.value)}
                    placeholder="หมายเหตุรอบนับ (เช่น นับตู้แช่ประจำสัปดาห์)"
                    className="flex-1 h-10 px-4 rounded-full bg-white border border-[#C4B5FD] text-xs text-[#1d1d1f] outline-none"
                  />
                  <button
                    type="button"
                    disabled={
                      isApplyingStockTake || stockTakeSummary.changedItems === 0
                    }
                    onClick={() => void handleApplyStockTake()}
                    className="h-10 px-5 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-45 shrink-0 shadow-xs"
                  >
                    {isApplyingStockTake
                      ? 'กำลังปรับสต็อก...'
                      : `บันทึกปรับสต็อก (${stockTakeSummary.changedItems} รายการ)`}
                  </button>
                </div>
              </div>
            )}

            {/* Product List for Counting */}
            <div className="divide-y divide-black/[0.06] border border-black/[0.06] rounded-2xl overflow-hidden bg-white max-h-[58vh] overflow-y-auto tabular-nums">
              {stockTakeProducts.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#86868b]">
                  ไม่พบสินค้าที่ตรงกับคำค้นหา
                </div>
              ) : (
                stockTakeProducts.map((p) => {
                  const raw = stCounts[p.id] ?? '';
                  const hasVal = raw.trim() !== '' && !Number.isNaN(Number(raw));
                  const diff = hasVal ? round2(Number(raw) - (p.stockQty || 0)) : null;
                  const isHighlighted = stHighlightId === p.id;
                  return (
                    <div
                      key={p.id}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 ${
                        isHighlighted
                          ? 'bg-[#F5F3FF]'
                          : diff !== null && diff !== 0
                          ? 'bg-[#FFFBEB]'
                          : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs sm:text-sm font-semibold text-[#1d1d1f] truncate">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-[#667085]">
                          ในระบบ:{' '}
                          <strong className="text-[#1d1d1f]">
                            {p.stockQty} {p.unit}
                          </strong>
                          {diff !== null && (
                            <span
                              className={`ml-2 font-bold ${
                                diff === 0
                                  ? 'text-[#15803D]'
                                  : diff > 0
                                  ? 'text-[#2563EB]'
                                  : 'text-[#B91C1C]'
                              }`}
                            >
                              {diff === 0
                                ? '✓ ตรง'
                                : diff > 0
                                ? `เกิน +${diff}`
                                : `หาย ${diff}`}
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setStCounts((prev) => ({
                              ...prev,
                              [p.id]: String(Math.max(0, p.stockQty || 0)),
                            }))
                          }
                          className="h-9 px-2.5 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[11px] font-semibold text-[#475467] cursor-pointer"
                          title="กดถ้านับแล้วตรงกับในระบบ"
                        >
                          ตรง
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="0"
                          step="1"
                          value={raw}
                          onChange={(e) =>
                            setStCounts((prev) => ({
                              ...prev,
                              [p.id]: e.target.value,
                            }))
                          }
                          placeholder="นับจริง"
                          className="w-20 h-9 px-2.5 rounded-xl bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#7C3AED] text-center text-sm font-bold text-[#1d1d1f] outline-none"
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Camera Scanner (Single Mode) */}
      <PosCameraScanner
        isOpen={isScannerOpen}
        mode="single"
        modeBadge={{ label: 'โหมดตัดสต็อก', className: 'bg-[#7C3AED] text-white' }}
        title="สแกนหาสินค้าที่จะตัดสต็อก"
        onClose={() => setIsScannerOpen(false)}
        onScanSingle={handleSelectBarcode}
      />

      {/* Stock Take Camera Scanner */}
      <PosCameraScanner
        isOpen={isStScannerOpen}
        mode="single"
        modeBadge={{ label: 'โหมดตรวจนับสต็อก', className: 'bg-[#7C3AED] text-white' }}
        title="สแกนสินค้าเพื่อนับสต็อกจริง"
        onClose={() => setIsStScannerOpen(false)}
        onScanSingle={handleStockTakeScan}
      />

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
