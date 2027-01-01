import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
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
  deleteStockAdjustment,
  recordStockAdjustment,
  reverseStockInMovement,
  round2,
  subscribeToPosStockMovements,
  updateStockAdjustment,
} from '../services/posFirestore';
import type {
  PosProduct,
  PosStockMovement,
  PosStockMovementType,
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
  const [subTab, setSubTab] = useState<'writeoff' | 'history'>('writeoff');
  const [movements, setMovements] = useState<PosStockMovement[]>([]);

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
    const code = rawCode.trim();
    if (!code) return;
    const found = activeProducts.find(
      (p) => p.barcode === code || p.id === code
    );
    if (found) {
      setSelectedProductId(found.id);
      setBarcodeScan('');
      showToast('ok', `เลือกสินค้า: ${found.name}`);
    } else {
      showToast('err', `ไม่พบบาร์โค้ด ${code}`);
    }
  };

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
        <PosSegmentedControl<'writeoff' | 'history'>
          options={[
            {
              value: 'writeoff',
              label: 'ตัดสต็อก / ปรับยอด',
              icon: <PackageMinus className="w-4 h-4" />,
            },
            {
              value: 'history',
              label: `ประวัติเคลื่อนไหว (${movements.length})`,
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
                  onChange={(e) => setBarcodeScan(e.target.value)}
                  onKeyDown={handleBarcodeEnter}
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

      {/* Camera Scanner (Single Mode) */}
      <PosCameraScanner
        isOpen={isScannerOpen}
        mode="single"
        modeBadge={{ label: 'โหมดตัดสต็อก', className: 'bg-[#7C3AED] text-white' }}
        title="สแกนหาสินค้าที่จะตัดสต็อก"
        onClose={() => setIsScannerOpen(false)}
        onScanSingle={handleSelectBarcode}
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
