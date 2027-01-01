import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Upload,
  X,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Sparkles,
} from 'lucide-react';
import { SWAN_HILL_FRIDGE_CATALOG_78 } from '../data/fridgeCatalog78';
import {
  importPosProductsBatch,
  round2,
  sanitizeDocId,
  type CsvImportProductRow,
} from '../services/posFirestore';
import {
  POS_CATEGORIES,
  POS_UNITS,
  type PosCapitalLoan,
  type PosProduct,
} from '../types';

interface PosCsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingProducts: PosProduct[];
  loans: PosCapitalLoan[];
  isOnline: boolean;
  userName: string;
  onImported: (summaryText: string) => void;
}

interface ParsedRow {
  lineNo: number;
  barcode: string;
  name: string;
  category: string;
  unit: string;
  priceRaw: string;
  costRaw: string;
  stockRaw: string;
  price: number;
  costAvg: number;
  stockQty: number;
  isDuplicate: boolean;
  errors: string[];
}

const CSV_HEADERS = [
  'บาร์โค้ด',
  'ชื่อสินค้า',
  'หมวดหมู่',
  'หน่วยนับ',
  'ราคาขาย',
  'ต้นทุนเฉลี่ย',
  'สต็อกตั้งต้น',
];

const parseCsvLines = (text: string): string[][] => {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell !== ''));
};

const downloadTemplateCsv = () => {
  const sampleRows = [
    CSV_HEADERS,
    ['8851959132012', 'โค้ก 325 มล.', 'เครื่องดื่ม', 'กระป๋อง', '15', '11.5', '24'],
    ['', 'น้ำแข็งหลอดถุงเล็ก', 'น้ำแข็ง/อื่นๆ', 'ถุง', '10', '5', '10'],
  ];

  const csvBody = sampleRows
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
  link.download = 'swanhill-pos-products-template.csv';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const PosCsvImportModal: React.FC<PosCsvImportModalProps> = ({
  isOpen,
  onClose,
  existingProducts,
  loans,
  isOnline,
  userName,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'overwrite'>('skip');
  const [fundingSource, setFundingSource] = useState<
    'cash' | 'transfer' | 'unpaid_capital'
  >('unpaid_capital');
  const [lenderName, setLenderName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const existingByKey = useMemo(() => {
    const m = new Map<string, PosProduct>();
    existingProducts.forEach((p) => {
      m.set(p.id, p);
      if (p.barcode) {
        m.set(p.barcode.trim(), p);
        m.set(sanitizeDocId(p.barcode), p);
      }
    });
    return m;
  }, [existingProducts]);

  const stats = useMemo(() => {
    let invalidCount = 0;
    let duplicateCount = 0;
    let readyCount = 0;
    let estimatedInventoryDelta = 0;
    parsedRows.forEach((r) => {
      if (r.errors.length > 0) {
        invalidCount += 1;
        return;
      }
      if (r.isDuplicate) {
        duplicateCount += 1;
        if (duplicateMode === 'overwrite') {
          readyCount += 1;
          const existing = r.barcode
            ? existingByKey.get(r.barcode) ||
              existingByKey.get(sanitizeDocId(r.barcode))
            : undefined;
          const oldVal = existing
            ? Math.max(0, existing.stockQty || 0) *
              Math.max(0, existing.costAvg || 0)
            : 0;
          const newVal = Math.max(0, r.stockQty) * Math.max(0, r.costAvg);
          estimatedInventoryDelta += newVal - oldVal;
        }
      } else {
        readyCount += 1;
        estimatedInventoryDelta +=
          Math.max(0, r.stockQty) * Math.max(0, r.costAvg);
      }
    });
    return {
      invalidCount,
      duplicateCount,
      readyCount,
      estimatedInventoryDelta: round2(estimatedInventoryDelta),
    };
  }, [parsedRows, duplicateMode, existingByKey]);

  if (!isOpen) return null;

  const handleClose = () => {
    if (isImporting) return;
    setFileName('');
    setParsedRows([]);
    setParseError(null);
    onClose();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    setFileName(file.name);

    try {
      const text = await file.text();
      const allLines = parseCsvLines(text);
      if (allLines.length === 0) {
        setParseError('ไฟล์ CSV ว่างเปล่า');
        setParsedRows([]);
        return;
      }

      const firstCell = (allLines[0][0] || '').replace(/^\uFEFF/, '');
      const secondCell = allLines[0][1] || '';
      const hasHeader =
        firstCell.includes('บาร์โค้ด') ||
        firstCell.toLowerCase().includes('barcode') ||
        secondCell.includes('ชื่อสินค้า') ||
        secondCell.toLowerCase().includes('name');

      const dataLines = hasHeader ? allLines.slice(1) : allLines;
      if (dataLines.length === 0) {
        setParseError('ไม่พบแถวข้อมูลสินค้าใต้หัวตาราง');
        setParsedRows([]);
        return;
      }

      const seenInFile = new Set<string>();
      const built: ParsedRow[] = dataLines.map((cols, idx) => {
        const lineNo = (hasHeader ? 2 : 1) + idx;
        const barcode = (cols[0] || '').trim();
        const name = (cols[1] || '').trim();
        const category = (cols[2] || '').trim() || POS_CATEGORIES[0];
        const unit = (cols[3] || '').trim() || POS_UNITS[0];
        const priceRaw = (cols[4] || '').trim();
        const costRaw = (cols[5] || '').trim();
        const stockRaw = (cols[6] || '').trim();

        const price = priceRaw === '' ? NaN : Number(priceRaw.replace(/,/g, ''));
        const costAvg = costRaw === '' ? 0 : Number(costRaw.replace(/,/g, ''));
        const stockQty = stockRaw === '' ? 0 : Number(stockRaw.replace(/,/g, ''));

        const errors: string[] = [];
        if (!name) errors.push('ไม่มีชื่อสินค้า');
        if (Number.isNaN(price) || price < 0) errors.push('ราคาขายไม่ถูกต้อง');
        if (Number.isNaN(costAvg) || costAvg < 0) errors.push('ต้นทุนไม่ถูกต้อง');
        if (Number.isNaN(stockQty) || stockQty < 0) errors.push('สต็อกไม่ถูกต้อง');

        const sanitized = barcode ? sanitizeDocId(barcode) : '';
        const isDuplicate =
          Boolean(barcode) &&
          (existingByKey.has(barcode) ||
            existingByKey.has(sanitized) ||
            seenInFile.has(sanitized));
        if (barcode && errors.length === 0) {
          seenInFile.add(sanitized);
        }

        return {
          lineNo,
          barcode,
          name,
          category,
          unit,
          priceRaw,
          costRaw,
          stockRaw,
          price: Number.isNaN(price) ? 0 : price,
          costAvg: Number.isNaN(costAvg) ? 0 : costAvg,
          stockQty: Number.isNaN(stockQty) ? 0 : stockQty,
          isDuplicate,
          errors,
        };
      });

      setParsedRows(built);
    } catch (err) {
      console.error('[POS] CSV read error:', err);
      setParseError('อ่านไฟล์ CSV ไม่สำเร็จ');
      setParsedRows([]);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleConfirmImport = async () => {
    if (!isOnline) {
      setParseError('กำลัง Offline ไม่สามารถนำเข้า CSV ได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน');
      return;
    }

    const validRows: CsvImportProductRow[] = parsedRows
      .filter((r) => r.errors.length === 0)
      .map((r) => ({
        barcode: r.barcode || undefined,
        name: r.name,
        category: r.category,
        unit: r.unit,
        price: r.price,
        costAvg: r.costAvg,
        stockQty: r.stockQty,
      }));

    if (validRows.length === 0) return;

    if (
      fundingSource === 'unpaid_capital' &&
      stats.estimatedInventoryDelta > 0 &&
      !lenderName.trim()
    ) {
      setParseError(
        'กรุณาระบุชื่อเจ้าหนี้ทุนสำหรับมูลค่าสต็อกตั้งต้นในไฟล์ CSV เพื่อไม่ให้ Net Worth เด้งกำไรทิพย์'
      );
      return;
    }

    setIsImporting(true);
    setParseError(null);
    try {
      const res = await importPosProductsBatch(
        validRows,
        existingProducts,
        duplicateMode,
        userName,
        {
          paymentSource: fundingSource,
          capitalLenderName:
            fundingSource === 'unpaid_capital' ? lenderName.trim() : undefined,
        }
      );
      const summary = `นำเข้าสำเร็จ ${res.importedCount} • เขียนทับ ${res.overwrittenCount} • ข้าม ${res.skippedCount}`;
      onImported(summary);
      setFileName('');
      setParsedRows([]);
      onClose();
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'นำเข้าข้อมูล CSV ไม่สำเร็จ'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleImportFridgePreset = async () => {
    if (!isOnline) {
      setParseError('กำลัง Offline ไม่สามารถลงชุดสินค้า 78 รายการได้');
      return;
    }
    const existingNames = new Set(
      existingProducts.map((p) => p.name.trim().toLowerCase())
    );
    const toImport = SWAN_HILL_FRIDGE_CATALOG_78.filter(
      (item) =>
        !existingNames.has(item.name.trim().toLowerCase()) &&
        !existingNames.has(item.legacyName.trim().toLowerCase())
    );
    if (toImport.length === 0) {
      onImported('ชุดสินค้าตู้แช่ทั้ง 78 รายการมีอยู่ในระบบครบแล้ว');
      onClose();
      return;
    }

    setIsImporting(true);
    setParseError(null);
    try {
      const res = await importPosProductsBatch(
        toImport,
        existingProducts,
        'skip',
        userName
      );
      const skippedByName = SWAN_HILL_FRIDGE_CATALOG_78.length - toImport.length;
      onImported(
        `ลงชุดสินค้าตู้แช่สำเร็จ ${res.importedCount} รายการ (ตั้งเป็นปุ่มลัดแล้ว • ข้ามซ้ำ ${
          res.skippedCount + skippedByName
        })`
      );
      onClose();
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'ลงชุดสินค้าตู้แช่ไม่สำเร็จ'
      );
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-3xl bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-5 sm:p-6 shadow-2xl space-y-4 my-auto max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#edf8f0] text-[#1d6f3a] flex items-center justify-center">
              <FileSpreadsheet className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                นำเข้าสินค้าจากไฟล์ CSV
              </h3>
              <p className="text-[11px] text-[#6e6e73]">
                รองรับ UTF-8 ภาษาไทย • แบ่งบันทึกชุดละไม่เกิน 400 รายการ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#6e6e73] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 1-Tap Import Preset: 78 Fridge Products as Quick Items */}
        <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#9a5b00] inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>ชุดสินค้าจากรูปตู้แช่ทั้ง 3 ตู้ (78 รายการ • ตั้งเป็นปุ่มลัดให้ครบ)</span>
            </p>
            <p className="text-[11px] text-[#9a5b00]/80 mt-0.5">
              ลงเฉพาะชื่อ หมวดหมู่ หน่วยนับ (ราคา/สต็อกเป็น 0 • เว้นบาร์โค้ดไว้ให้กดดินสอสแกนผูกเองทีหลัง)
            </p>
          </div>
          <button
            type="button"
            disabled={!isOnline || isImporting}
            onClick={() => void handleImportFridgePreset()}
            className="h-9 px-4 rounded-full bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-45 shadow-2xs"
          >
            {isImporting ? 'กำลังลงรายการ...' : 'ลงสินค้า 78 รายการทันที'}
          </button>
        </div>

        {!isOnline && (
          <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 text-[#9a5b00] px-4 py-3 text-xs flex items-center gap-2 shrink-0">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              ขณะนี้กำลัง <strong>Offline</strong> — ล็อกการนำเข้า CSV ชั่วคราว กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน
            </span>
          </div>
        )}

        {/* Template + Upload controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={downloadTemplateCsv}
            className="h-10 px-4 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>ดาวน์โหลดไฟล์ตัวอย่าง CSV</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-10 px-4 rounded-full bg-[#1d1d1f] hover:bg-black text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{fileName ? `เปลี่ยนไฟล์ (${fileName})` : 'เลือกไฟล์ CSV'}</span>
          </button>
        </div>

        {parseError && (
          <div className="rounded-2xl bg-[#fdeff0] text-[#b4232c] px-4 py-2.5 text-xs flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Duplicate Mode + Stats */}
        {parsedRows.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium tabular-nums">
                <span className="px-2.5 py-1 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
                  พร้อมนำเข้า {stats.readyCount}
                </span>
                {stats.duplicateCount > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-[#fff6e5] text-[#9a5b00]">
                    บาร์โค้ดซ้ำ {stats.duplicateCount}
                  </span>
                )}
                {stats.invalidCount > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-[#fdeff0] text-[#b4232c]">
                    ข้อมูลไม่ครบ {stats.invalidCount}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-[#6e6e73]">ถ้าบาร์โค้ดซ้ำ:</span>
                <button
                  type="button"
                  onClick={() => setDuplicateMode('skip')}
                  className={`h-7 px-3 rounded-full text-[11px] font-medium cursor-pointer ${
                    duplicateMode === 'skip'
                      ? 'bg-[#1d1d1f] text-white'
                      : 'bg-[#f2f2f7] text-[#6e6e73]'
                  }`}
                >
                  ข้าม
                </button>
                <button
                  type="button"
                  onClick={() => setDuplicateMode('overwrite')}
                  className={`h-7 px-3 rounded-full text-[11px] font-medium cursor-pointer ${
                    duplicateMode === 'overwrite'
                      ? 'bg-[#9a5b00] text-white'
                      : 'bg-[#f2f2f7] text-[#6e6e73]'
                  }`}
                >
                  เขียนทับ
                </button>
              </div>
            </div>

            {/* Funding source for initial CSV stock cost */}
            {stats.estimatedInventoryDelta > 0 && (
              <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] p-3.5 space-y-2.5 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#1d1d1f]">
                    แหล่งเงินสำหรับมูลค่าสต็อกตั้งต้น
                  </span>
                  <span className="font-bold text-[#1d1d1f] tabular-nums">
                    ฿{stats.estimatedInventoryDelta.toLocaleString('th-TH', { maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFundingSource('unpaid_capital')}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium cursor-pointer ${
                      fundingSource === 'unpaid_capital'
                        ? 'bg-[#1d1d1f] text-white'
                        : 'bg-white text-[#6e6e73] border border-black/[0.08]'
                    }`}
                  >
                    ยังไม่หักเงิน/ทุนลงเพิ่ม
                  </button>
                  <button
                    type="button"
                    onClick={() => setFundingSource('transfer')}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium cursor-pointer ${
                      fundingSource === 'transfer'
                        ? 'bg-[#1d1d1f] text-white'
                        : 'bg-white text-[#6e6e73] border border-black/[0.08]'
                    }`}
                  >
                    หักบัญชีร้าน
                  </button>
                  <button
                    type="button"
                    onClick={() => setFundingSource('cash')}
                    className={`h-8 px-3 rounded-full text-[11px] font-medium cursor-pointer ${
                      fundingSource === 'cash'
                        ? 'bg-[#1d1d1f] text-white'
                        : 'bg-white text-[#6e6e73] border border-black/[0.08]'
                    }`}
                  >
                    หักเงินสดในเก๊ะ
                  </button>
                </div>

                {fundingSource === 'unpaid_capital' && (
                  <div className="space-y-1.5">
                    <input
                      type="text"
                      list="pos-csv-lenders"
                      value={lenderName}
                      onChange={(e) => setLenderName(e.target.value)}
                      placeholder="ชื่อเจ้าหนี้ทุน * (เช่น คิง, แม่, พ่อ)"
                      className="w-full h-9 px-3.5 rounded-full bg-white border border-black/[0.08] text-xs outline-none"
                    />
                    <datalist id="pos-csv-lenders">
                      {loans.map((l) => (
                        <option key={l.id} value={l.lenderName} />
                      ))}
                    </datalist>
                    {loans.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {loans.map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => setLenderName(l.lenderName)}
                            className={`h-6 px-2.5 rounded-full text-[10.5px] font-medium cursor-pointer ${
                              lenderName.trim() === l.lenderName
                                ? 'bg-[#1d1d1f] text-white'
                                : 'bg-white text-[#6e6e73] border border-black/[0.08]'
                            }`}
                          >
                            {l.lenderName}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="text-[10.5px] text-[#6e6e73]">
                      บันทึกเป็นเงินยืมลงทุนคู่กับสต็อกตั้งต้นทันที กัน Net Worth เด้งกำไรทิพย์
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Preview Table */}
            <div className="flex-1 overflow-auto rounded-2xl border border-black/[0.06] bg-white">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead className="sticky top-0 bg-[#f5f5f7] text-[#6e6e73] text-[11px]">
                  <tr>
                    <th className="py-2 px-3 font-medium">แถว</th>
                    <th className="py-2 px-3 font-medium">สถานะ</th>
                    <th className="py-2 px-3 font-medium">บาร์โค้ด</th>
                    <th className="py-2 px-3 font-medium">ชื่อสินค้า</th>
                    <th className="py-2 px-3 font-medium">หมวด/หน่วย</th>
                    <th className="py-2 px-3 font-medium text-right">ขาย</th>
                    <th className="py-2 px-3 font-medium text-right">ทุน</th>
                    <th className="py-2 px-3 font-medium text-right">สต็อก</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05]">
                  {parsedRows.map((r) => {
                    const hasErr = r.errors.length > 0;
                    return (
                      <tr
                        key={r.lineNo}
                        className={
                          hasErr
                            ? 'bg-[#fdeff0]/45'
                            : r.isDuplicate
                            ? 'bg-[#fff6e5]/45'
                            : ''
                        }
                      >
                        <td className="py-2 px-3 text-[#86868b]">{r.lineNo}</td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          {hasErr ? (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#fdeff0] text-[#b4232c]">
                              {r.errors.join(', ')}
                            </span>
                          ) : r.isDuplicate ? (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#fff6e5] text-[#9a5b00]">
                              {duplicateMode === 'overwrite' ? 'จะเขียนทับ' : 'ซ้ำ (ข้าม)'}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
                              <CheckCircle2 className="w-3 h-3" />
                              พร้อม
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px] text-[#6e6e73]">
                          {r.barcode || '-'}
                        </td>
                        <td className="py-2 px-3 font-medium text-[#1d1d1f] max-w-[180px] truncate">
                          {r.name || '-'}
                        </td>
                        <td className="py-2 px-3 text-[#6e6e73] whitespace-nowrap">
                          {r.category} / {r.unit}
                        </td>
                        <td className="py-2 px-3 text-right font-medium">
                          {r.priceRaw || '0'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#6e6e73]">
                          {r.costRaw || '0'}
                        </td>
                        <td className="py-2 px-3 text-right text-[#6e6e73]">
                          {r.stockRaw || '0'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 pt-1 shrink-0">
          <button
            type="button"
            disabled={isImporting}
            onClick={handleClose}
            className="h-10 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            disabled={!isOnline || isImporting || stats.readyCount === 0}
            onClick={() => void handleConfirmImport()}
            className="h-10 px-5 rounded-full bg-[#1d1d1f] hover:bg-black text-white text-xs font-medium cursor-pointer disabled:opacity-40"
          >
            {isImporting
              ? 'กำลังนำเข้าข้อมูล...'
              : `ยืนยันนำเข้า (${stats.readyCount} รายการ)`}
          </button>
        </div>
      </div>
    </div>
  );
};
