import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Upload,
  X,
  WifiOff,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  ClipboardPaste,
  Copy,
  Sparkles,
  Check,
  ImagePlus,
  Loader2,
} from 'lucide-react';
import {
  importPosProductsBatch,
  receiveStockIn,
  round2,
  sanitizeDocId,
  type CsvImportProductRow,
} from '../services/posFirestore';
import { extractBulkProductsFromImage } from '../services/posProductLookup';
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
  geminiApiKey?: string;
  onOpenAiKeySettings?: () => void;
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
  matchedExistingProduct?: PosProduct;
  matchedExistingName?: string;
  matchKind?: 'barcode' | 'exact_name' | 'similar_name';
  /** When an existing product has stockQty > 0 in the pasted/CSV bill, receive stock & average cost automatically */
  isAutoStockIn: boolean;
  selected: boolean;
  errors: string[];
}

const AI_SHELF_IMPORT_PROMPT = `ช่วยอ่านรายการสินค้าทั้งหมดจากรูปภาพที่แนบมา (รองรับทั้งรูปชั้นวางสินค้า และรูปใบเสร็จ/คำสั่งซื้อจากแม็คโครหรือร้านส่ง) สำหรับนำเข้าสู่ระบบ POS ร้านมินิมาร์ทในประเทศไทย

กฎเหล็ก (ต้องทำตามเป๊ะๆ):
1. ตอบกลับเป็น "กล่องข้อความ (Code Block)" ล้วนๆ เท่านั้น ห้ามมีคำเกริ่น ห้ามมีคำอธิบายท้ายข้อความ ห้ามใส่เลขลำดับหน้าบรรทัด
2. ใช้รูปแบบบรรทัดละ 1 สินค้า คั่นด้วยเครื่องหมาย | ทั้งหมด 6 ช่อง ดังนี้:
   ชื่อสินค้าภาษาไทย รส/ขนาด (Brand English Name) | หมวดหมู่ | หน่วยนับ | ราคาขาย | ต้นทุนต่อชิ้น | จำนวนสต็อก
3. ชื่อสินค้า: ต้องสะกดชื่อแบรนด์ในไทยให้ถูกต้องตามจริง (ห้ามเดามั่ว) ห้ามใส่ราคาเงินบาท (เช่น 20 บ. / 32 บ.) ลงในชื่อสินค้า ให้ระบุเป็นขนาดจริงแทน (เช่น ห่อเล็ก / ห่อกลาง / ห่อใหญ่ / ปาร์ตี้แพ็ก / 140 มล.) และใส่ชื่อภาษาอังกฤษในวงเล็บต่อท้ายเพื่อให้ค้นหาได้ทั้งไทยและอังกฤษ เช่น คาราด้า รสโนริสาหร่าย (Carada Nori Seaweed)
4. ถ้าสินค้าเดียวกันมีหลายสี หลายรส หรือหลายขนาด ให้แยกคนละบรรทัดให้ชัดเจน (แต่ถ้าในบิลแม็คโครสั่งสินค้าตัวเดียวกันซ้ำหลายบรรทัด ให้รวมจำนวนสต็อกเข้าเป็นบรรทัดเดียว)
5. หมวดหมู่ ต้องเลือกใช้เฉพาะ 9 คำนี้เท่านั้น (เขียนให้ตรงคำเป๊ะ):
   เครื่องดื่ม / เบียร์ / แอลกอฮอล์ / ขนม / อาหารสำเร็จรูป / ของสด / ไข่ / เครื่องปรุง / ของใช้ / ซักผ้า / ทำความสะอาด / อาหารสัตว์ / น้ำแข็ง/อื่นๆ
6. หน่วยนับ ต้องเลือกใช้เฉพาะ 8 คำนี้เท่านั้น:
   ชิ้น / ขวด / กระป๋อง / ห่อ / ซอง / กล่อง / ถุง / แพ็ก
   (ขนมถุง/ขนมกรุบกรอบใช้ "ห่อ" • ของซองเล็กๆ เช่น แชมพูซอง/กาแฟซอง/ปรับผ้านุ่มซองใช้ "ซอง" • นมกล่อง/ป๊อกกี้/สบู่กล่องใช้ "กล่อง")
7. กติกาช่อง ราคาขาย | ต้นทุนต่อชิ้น | จำนวนสต็อก:
   - กรณีเป็น "รูปชั้นวางสินค้า": อ่านราคาขายจากสติกเกอร์/ป้ายบนซอง (ไม่เห็นให้ใส่ 0) ส่วนต้นทุนและจำนวนสต็อกให้ใส่ 0
   - กรณีเป็น "รูปบิล/คำสั่งซื้อแม็คโครหรือร้านส่ง":
     * ราคาขาย: ใส่ 0 (เว้นแต่มีระบุ)
     * จำนวนสต็อก: คูณจำนวนชิ้นรวมให้เสร็จ (เช่น สั่ง 2 แพ็ก x 6 ถ้วย = 12)
     * ต้นทุนต่อชิ้น: หารราคาทุนต่อ 1 ชิ้น ทศนิยม 2 ตำแหน่ง (เช่น 400 ÷ 30 = 13.33, 67 ÷ 6 = 11.17)
8. ห้ามมีสินค้าซ้ำกันเองในรายการที่ตอบกลับมา

ตัวอย่างผลลัพธ์ที่ต้องการ:
เลย์ คลาสสิค รสเมี่ยงคำครบรส ห่อใหญ่ (Lay's Classic Mieng Kam) | ขนม | ห่อ | 32 | 0 | 0
ซี-วิท ทับทิม 140 มล. (C-vitt Pomegranate) | เครื่องดื่ม | ขวด | 0 | 13.33 | 30
มาม่า คัพ รสหมูสับ 60 ก. (Mama Cup Minced Pork) | อาหารสำเร็จรูป | ชิ้น | 0 | 11.17 | 12`;

const CSV_HEADERS = [
  'บาร์โค้ด',
  'ชื่อสินค้า',
  'หมวดหมู่',
  'หน่วยนับ',
  'ราคาขาย',
  'ต้นทุนเฉลี่ย',
  'สต็อกตั้งต้น',
];

const normalizeForMatch = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[()[\]{}\-_/.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const extractKeywords = (s: string): string[] =>
  normalizeForMatch(s)
    .split(' ')
    .filter(
      (w) =>
        w.length >= 2 &&
        !['ขวด', 'กระป๋อง', 'ซอง', 'ชิ้น', 'ถุง', 'กล่อง', 'มล', 'ml', 'บ', 'บาท', 'ก', 'กรัม'].includes(
          w
        )
    );

const findNameMatch = (
  candidateName: string,
  existingProducts: PosProduct[]
): { existing: PosProduct; kind: 'exact_name' | 'similar_name' } | null => {
  const normCandidate = normalizeForMatch(candidateName);
  if (!normCandidate) return null;

  for (const p of existingProducts) {
    if (p.isActive === false) continue;
    if (normalizeForMatch(p.name) === normCandidate) {
      return { existing: p, kind: 'exact_name' };
    }
  }

  const candWords = extractKeywords(candidateName);
  if (candWords.length < 3) return null;

  for (const p of existingProducts) {
    if (p.isActive === false) continue;
    const existWords = new Set(extractKeywords(p.name));
    if (existWords.size < 3) continue;
    let overlap = 0;
    candWords.forEach((w) => {
      if (existWords.has(w)) overlap += 1;
    });
    const maxLen = Math.max(candWords.length, existWords.size);
    if (overlap >= 3 && overlap / maxLen >= 0.78) {
      return { existing: p, kind: 'similar_name' };
    }
  }

  return null;
};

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
    ['8851959132012', 'โค้ก 325 มล. (Coca-Cola)', 'เครื่องดื่ม', 'กระป๋อง', '15', '11.5', '24'],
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
  geminiApiKey = '',
  onOpenAiKeySettings,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const aiImageInputRef = useRef<HTMLInputElement>(null);
  const [inputMode, setInputMode] = useState<'paste' | 'csv'>('paste');
  const [pasteText, setPasteText] = useState('');
  const [isEditingPaste, setIsEditingPaste] = useState(true);
  const [showExactDuplicates, setShowExactDuplicates] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [isReadingAiImage, setIsReadingAiImage] = useState(false);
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
    let selectedCount = 0;
    let selectedStockInCount = 0;
    let estimatedInventoryDelta = 0;

    parsedRows.forEach((r) => {
      if (r.errors.length > 0) {
        invalidCount += 1;
        return;
      }
      if (r.isDuplicate || r.matchKind) {
        duplicateCount += 1;
      }
      if (!r.selected) return;

      if (r.isAutoStockIn && r.matchedExistingProduct) {
        selectedCount += 1;
        selectedStockInCount += 1;
        estimatedInventoryDelta +=
          Math.max(0, r.stockQty) * Math.max(0, r.costAvg);
        return;
      }

      if (r.isDuplicate && duplicateMode === 'skip') {
        return;
      }

      selectedCount += 1;
      if (r.isDuplicate && duplicateMode === 'overwrite') {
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
      } else {
        estimatedInventoryDelta +=
          Math.max(0, r.stockQty) * Math.max(0, r.costAvg);
      }
    });

    return {
      invalidCount,
      duplicateCount,
      selectedCount,
      selectedStockInCount,
      estimatedInventoryDelta: round2(estimatedInventoryDelta),
    };
  }, [parsedRows, duplicateMode, existingByKey]);

  const exactDuplicateCount = useMemo(
    () =>
      parsedRows.filter(
        (r) =>
          !r.isAutoStockIn &&
          (r.matchKind === 'exact_name' || r.matchKind === 'barcode')
      ).length,
    [parsedRows]
  );

  const visibleRows = useMemo(
    () =>
      showExactDuplicates
        ? parsedRows
        : parsedRows.filter(
            (r) =>
              r.isAutoStockIn ||
              (r.matchKind !== 'exact_name' && r.matchKind !== 'barcode')
          ),
    [parsedRows, showExactDuplicates]
  );

  if (!isOpen) return null;

  const handleCopyAiPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_SHELF_IMPORT_PROMPT);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = AI_SHELF_IMPORT_PROMPT;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedPrompt(true);
    window.setTimeout(() => setCopiedPrompt(false), 2600);
  };

  const handleClose = () => {
    if (isImporting) return;
    setFileName('');
    setPasteText('');
    setIsEditingPaste(true);
    setParsedRows([]);
    setParseError(null);
    onClose();
  };

  const buildRowsFromMatrix = (
    dataLines: string[][],
    startLineNo: number,
    isPipeOrSimpleList: boolean
  ): ParsedRow[] => {
    const seenBarcodes = new Set<string>();
    const seenNames = new Set<string>();

    return dataLines.map((cols, idx) => {
      const lineNo = startLineNo + idx;
      let barcode = '';
      let name = '';
      let category: string = POS_CATEGORIES[0];
      let unit: string = POS_UNITS[0];
      let priceRaw = '0';
      let costRaw = '0';
      let stockRaw = '0';

      if (isPipeOrSimpleList) {
        // Supports: "ชื่อสินค้า | หมวดหมู่ | หน่วยนับ | ราคาขาย" or just "ชื่อสินค้า"
        name = (cols[0] || '').replace(/^\d+[.)]\s*/, '').trim();
        const rawCat = (cols[1] || '').trim();
        category =
          rawCat === 'ของใช้ส่วนตัว'
            ? 'ของใช้'
            : rawCat || POS_CATEGORIES[0];
        unit = (cols[2] || '').trim() || POS_UNITS[0];
        priceRaw = (cols[3] || '').trim() || '0';
        costRaw = (cols[4] || '').trim() || '0';
        stockRaw = (cols[5] || '').trim() || '0';
        barcode = (cols[6] || '').trim();
      } else {
        barcode = (cols[0] || '').trim();
        name = (cols[1] || '').trim();
        const rawCat = (cols[2] || '').trim();
        category =
          rawCat === 'ของใช้ส่วนตัว'
            ? 'ของใช้'
            : rawCat || POS_CATEGORIES[0];
        unit = (cols[3] || '').trim() || POS_UNITS[0];
        priceRaw = (cols[4] || '').trim();
        costRaw = (cols[5] || '').trim();
        stockRaw = (cols[6] || '').trim();
      }

      const price = priceRaw === '' ? 0 : Number(priceRaw.replace(/,/g, ''));
      const costAvg = costRaw === '' ? 0 : Number(costRaw.replace(/,/g, ''));
      const stockQty = stockRaw === '' ? 0 : Number(stockRaw.replace(/,/g, ''));

      const errors: string[] = [];
      if (!name) errors.push('ไม่มีชื่อสินค้า');
      if (Number.isNaN(price) || price < 0) errors.push('ราคาขายไม่ถูกต้อง');
      if (Number.isNaN(costAvg) || costAvg < 0) errors.push('ต้นทุนไม่ถูกต้อง');
      if (Number.isNaN(stockQty) || stockQty < 0) errors.push('สต็อกไม่ถูกต้อง');

      const sanitized = barcode ? sanitizeDocId(barcode) : '';
      const existingBarcodeDoc = barcode
        ? existingByKey.get(barcode) || existingByKey.get(sanitized)
        : undefined;
      const isBarcodeDup =
        Boolean(barcode) &&
        (Boolean(existingBarcodeDoc) || seenBarcodes.has(sanitized));

      let matchKind: ParsedRow['matchKind'];
      let matchedExistingName: string | undefined;
      let matchedExistingProduct: PosProduct | undefined;

      const normName = normalizeForMatch(name);
      if (isBarcodeDup) {
        matchKind = 'barcode';
        matchedExistingProduct = existingBarcodeDoc;
        matchedExistingName = existingBarcodeDoc?.name || 'ซ้ำในรายการเดียวกัน';
      } else if (normName && seenNames.has(normName)) {
        matchKind = 'exact_name';
        matchedExistingName = 'ซ้ำในชุดที่วางนี้';
      } else if (name) {
        const found = findNameMatch(name, existingProducts);
        if (found) {
          matchKind = found.kind;
          matchedExistingProduct = found.existing;
          matchedExistingName = found.existing.name;
        }
      }

      if (barcode && errors.length === 0) seenBarcodes.add(sanitized);
      if (normName && errors.length === 0) seenNames.add(normName);

      const cleanPrice = Number.isNaN(price) ? 0 : price;
      const cleanCost = Number.isNaN(costAvg) ? 0 : costAvg;
      const cleanStock = Number.isNaN(stockQty) ? 0 : stockQty;

      // If this row matches an existing store product AND includes incoming stock qty > 0,
      // treat it as an automatic Stock-In (Moving Average Cost) instead of hiding/skipping it!
      const isAutoStockIn = Boolean(
        errors.length === 0 && matchedExistingProduct && cleanStock > 0
      );

      // Clean new items and auto-stock-in items are checked by default
      const selected =
        errors.length === 0 &&
        (isAutoStockIn || (!isBarcodeDup && !matchKind));

      return {
        lineNo,
        barcode,
        name,
        category,
        unit,
        priceRaw: priceRaw || '0',
        costRaw: costRaw || '0',
        stockRaw: stockRaw || '0',
        price: cleanPrice,
        costAvg: cleanCost,
        stockQty: cleanStock,
        isDuplicate: isBarcodeDup,
        matchedExistingProduct,
        matchedExistingName,
        matchKind,
        isAutoStockIn,
        selected,
        errors,
      };
    });
  };

  const parseTextAndSetRows = (rawInput: string, collapseBox: boolean) => {
    setParseError(null);
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setParsedRows([]);
      return;
    }

    const rawLines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#') && !l.startsWith('//'));

    if (rawLines.length === 0) {
      setParsedRows([]);
      return;
    }

    const looksLikeCsv =
      rawLines[0].includes(',') &&
      (rawLines[0].includes('บาร์โค้ด') ||
        rawLines[0].toLowerCase().includes('barcode') ||
        rawLines[0].split(',').length >= 5);

    if (looksLikeCsv) {
      const allLines = parseCsvLines(trimmed);
      const firstCell = (allLines[0][0] || '').replace(/^\uFEFF/, '');
      const secondCell = allLines[0][1] || '';
      const hasHeader =
        firstCell.includes('บาร์โค้ด') ||
        firstCell.toLowerCase().includes('barcode') ||
        secondCell.includes('ชื่อสินค้า') ||
        secondCell.toLowerCase().includes('name');
      const dataLines = hasHeader ? allLines.slice(1) : allLines;
      setParsedRows(buildRowsFromMatrix(dataLines, hasHeader ? 2 : 1, false));
      if (collapseBox && dataLines.length > 0) setIsEditingPaste(false);
      return;
    }

    // Pipe-separated ("ชื่อ | หมวด | หน่วย | ราคา") or tab-separated or 1 name per line
    const matrix = rawLines.map((line) =>
      line.includes('|')
        ? line.split('|').map((c) => c.trim())
        : line.includes('\t')
        ? line.split('\t').map((c) => c.trim())
        : [line]
    );
    setParsedRows(buildRowsFromMatrix(matrix, 1, true));
    if (collapseBox && matrix.length > 0) setIsEditingPaste(false);
  };

  const handleParsePastedText = () => {
    if (!pasteText.trim()) {
      setParseError('กรุณาวางรายการสินค้าก่อนกดตรวจเช็ก');
      return;
    }
    parseTextAndSetRows(pasteText, true);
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

      setParsedRows(buildRowsFromMatrix(dataLines, hasHeader ? 2 : 1, false));
    } catch (err) {
      console.error('[POS] CSV read error:', err);
      setParseError('อ่านไฟล์ CSV ไม่สำเร็จ');
      setParsedRows([]);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleRowSelection = (lineNo: number) => {
    setParsedRows((prev) =>
      prev.map((r) =>
        r.lineNo === lineNo && r.errors.length === 0
          ? { ...r, selected: !r.selected }
          : r
      )
    );
  };

  const selectOnlyNewRows = () => {
    setParsedRows((prev) =>
      prev.map((r) => ({
        ...r,
        selected:
          r.errors.length === 0 &&
          (r.isAutoStockIn || (!r.isDuplicate && !r.matchKind)),
      }))
    );
  };

  const selectAllValidRows = (checked: boolean) => {
    setParsedRows((prev) =>
      prev.map((r) => {
        const isHiddenExact =
          !r.isAutoStockIn &&
          !showExactDuplicates &&
          (r.matchKind === 'exact_name' || r.matchKind === 'barcode');
        if (isHiddenExact) return { ...r, selected: false };
        return {
          ...r,
          selected: checked && r.errors.length === 0,
        };
      })
    );
  };

  const handleAiImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!isOnline) {
      setParseError('กำลัง Offline ไม่สามารถใช้ AI อ่านรูปได้');
      return;
    }
    if (!geminiApiKey.trim()) {
      setParseError('ยังไม่ได้ใส่ Gemini API Key — กดปุ่ม "ตั้งค่า AI" ในหน้าเพิ่มสินค้าก่อน หรือใช้ปุ่มคัดลอกคำสั่งไปวางในแอป Gemini ฟรีได้เลย');
      onOpenAiKeySettings?.();
      return;
    }
    setIsReadingAiImage(true);
    setParseError(null);
    try {
      const extractedText = await extractBulkProductsFromImage(file, geminiApiKey);
      setInputMode('paste');
      setPasteText(extractedText);
      parseTextAndSetRows(extractedText, true);
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'AI อ่านรูปไม่สำเร็จ กรุณาลองใหม่'
      );
    } finally {
      setIsReadingAiImage(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!isOnline) {
      setParseError('กำลัง Offline ไม่สามารถนำเข้าสินค้าได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน');
      return;
    }

    const selectedValidRows = parsedRows.filter(
      (r) => r.errors.length === 0 && r.selected
    );
    if (selectedValidRows.length === 0) return;

    const autoStockInRows = selectedValidRows.filter(
      (r) => r.isAutoStockIn && r.matchedExistingProduct && r.stockQty > 0
    );
    const newProductRows: CsvImportProductRow[] = selectedValidRows
      .filter((r) => !(r.isAutoStockIn && r.matchedExistingProduct))
      .map((r) => ({
        barcode: r.barcode || undefined,
        name: r.name,
        category: r.category,
        unit: r.unit,
        price: r.price,
        costAvg: r.costAvg,
        stockQty: r.stockQty,
      }));

    if (
      fundingSource === 'unpaid_capital' &&
      stats.estimatedInventoryDelta > 0 &&
      !lenderName.trim()
    ) {
      setParseError(
        'กรุณาระบุชื่อเจ้าหนี้ทุนสำหรับมูลค่าสต็อกตั้งต้นเพื่อไม่ให้ Net Worth เด้งกำไรทิพย์'
      );
      return;
    }

    setIsImporting(true);
    setParseError(null);
    try {
      let importedCount = 0;
      let overwrittenCount = 0;
      let skippedCount = 0;
      let stockInDoneCount = 0;

      if (newProductRows.length > 0) {
        const res = await importPosProductsBatch(
          newProductRows,
          existingProducts,
          duplicateMode,
          userName,
          {
            paymentSource: fundingSource,
            capitalLenderName:
              fundingSource === 'unpaid_capital' ? lenderName.trim() : undefined,
          }
        );
        importedCount = res.importedCount;
        overwrittenCount = res.overwrittenCount;
        skippedCount = res.skippedCount;
      }

      for (const row of autoStockInRows) {
        const target = row.matchedExistingProduct!;
        await receiveStockIn({
          productId: target.id,
          addedQty: row.stockQty,
          unitCost: row.costAvg,
          paymentSource: fundingSource,
          capitalLenderName:
            fundingSource === 'unpaid_capital' ? lenderName.trim() : undefined,
          note: 'รับเข้า + เฉลี่ยทุนอัตโนมัติจากบิล/ชุดนำเข้า',
          userName,
        });
        stockInDoneCount += 1;
      }

      const parts: string[] = [];
      if (importedCount > 0) parts.push(`ลงสินค้าใหม่ ${importedCount}`);
      if (stockInDoneCount > 0) parts.push(`รับเข้า+เฉลี่ยทุนของเดิม ${stockInDoneCount}`);
      if (overwrittenCount > 0) parts.push(`เขียนทับ ${overwrittenCount}`);
      if (skippedCount > 0) parts.push(`ข้าม ${skippedCount}`);
      onImported(parts.join(' • ') || 'บันทึกเรียบร้อย');
      setFileName('');
      setPasteText('');
      setIsEditingPaste(true);
      setParsedRows([]);
      onClose();
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : 'นำเข้าข้อมูลไม่สำเร็จ'
      );
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-3xl bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-4 sm:p-6 shadow-2xl space-y-3.5 my-auto max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#edf8f0] text-[#1d6f3a] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#1d1d1f]">
                นำเข้าสินค้าแบบติ๊กเลือก (เช็กซ้ำอัตโนมัติ)
              </h3>
              <p className="text-[11px] text-[#6e6e73]">
                วางรายการจากแชทหรืออัปโหลด CSV • เทียบของที่มีอยู่ในร้านและติ๊กเลือกเอาเฉพาะตัวที่ต้องการ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#6e6e73] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isOnline && (
          <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 text-[#9a5b00] px-4 py-3 text-xs flex items-center gap-2 shrink-0">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              ขณะนี้กำลัง <strong>Offline</strong> — กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนนำเข้าสินค้า
            </span>
          </div>
        )}

        {/* Mode Switcher + 1-Tap Copy AI Prompt Button */}
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setInputMode('paste');
                setParseError(null);
              }}
              className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                inputMode === 'paste'
                  ? 'bg-[#1d1d1f] text-white'
                  : 'bg-[#f2f2f7] text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>วางรายการจากแชท</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setInputMode('csv');
                setParseError(null);
              }}
              className={`h-9 px-4 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                inputMode === 'csv'
                  ? 'bg-[#1d1d1f] text-white'
                  : 'bg-[#f2f2f7] text-[#6e6e73] hover:text-[#1d1d1f]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>เลือกไฟล์ CSV</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <input
              ref={aiImageInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleAiImageUpload(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={!isOnline || isReadingAiImage}
              onClick={() => aiImageInputRef.current?.click()}
              className="h-9 px-3.5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs disabled:opacity-50 shrink-0"
              title="อัปโหลดรูปบิลแม็คโครหรือรูปชั้นวางให้ AI ในเว็บนี้อ่านแล้วดึงลงการ์ดให้ทันที"
            >
              {isReadingAiImage ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>AI กำลังอ่านรูป...</span>
                </>
              ) : (
                <>
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>อ่านรูปบิล/ชั้นด้วย AI</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyAiPrompt()}
              className={`h-9 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all shadow-2xs shrink-0 ${
                copiedPrompt
                  ? 'bg-[#16A34A] text-white'
                  : 'bg-[#5856D6] hover:bg-[#4B49B8] text-white'
              }`}
              title="คัดลอกคำสั่งไปวางพร้อมรูปใน Gemini / ChatGPT แล้วก๊อปผลลัพธ์มาวางช่องด้านล่าง"
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>คัดลอกแล้ว!</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <Copy className="w-3 h-3" />
                  <span>คัดลอกคำสั่ง AI</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Paste Mode Input — auto-parses immediately on paste so checklist shows right away */}
        {inputMode === 'paste' && (
          isEditingPaste || parsedRows.length === 0 ? (
            <div className="space-y-2 shrink-0">
              <textarea
                rows={4}
                value={pasteText}
                onChange={(e) => {
                  const next = e.target.value;
                  setPasteText(next);
                  // Auto-preview immediately when pasting multi-line or pipe-formatted text
                  if (next.includes('\n') || next.includes('|')) {
                    parseTextAndSetRows(next, true);
                  }
                }}
                placeholder={
                  'วางรายการที่คัดลอกจากแชทลงช่องนี้ได้เลย ระบบจะแยกเป็นรายการให้ติ๊กเลือกอัตโนมัติทันที...'
                }
                className="w-full rounded-2xl bg-white border-2 border-[#2563EB]/30 focus:border-[#2563EB] px-3.5 py-3 text-sm text-[#1d1d1f] outline-none resize-none"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#6e6e73]">
                  วางข้อความแล้วรายการติ๊กเลือกจะขึ้นทันทีอัตโนมัติ
                </span>
                <button
                  type="button"
                  onClick={handleParsePastedText}
                  className="h-9 px-4 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer shrink-0"
                >
                  ตรวจเช็กและแสดงรายการ
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#EEF5FF] border border-[#93C5FD]/60 px-3.5 py-2 text-xs shrink-0">
              <span className="text-[#1D4ED8] font-medium truncate">
                อ่านรายการจากข้อความแล้ว {parsedRows.length} รายการ — แตะติ๊กเลือกด้านล่างได้เลย
              </span>
              <button
                type="button"
                onClick={() => setIsEditingPaste(true)}
                className="h-7 px-3 rounded-full bg-white text-[#1D4ED8] font-semibold text-[11px] border border-[#93C5FD] cursor-pointer shrink-0"
              >
                วางข้อความใหม่
              </button>
            </div>
          )
        )}

        {/* CSV Upload Mode */}
        {inputMode === 'csv' && (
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
        )}

        {parseError && (
          <div className="rounded-2xl bg-[#fdeff0] text-[#b4232c] px-4 py-2.5 text-xs flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Checklist Stats + Quick Selection Controls */}
        {parsedRows.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium tabular-nums">
                <span className="px-2.5 py-1 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
                  พร้อมลง {stats.selectedCount} รายการ
                </span>
                {stats.selectedStockInCount > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-[#E6FCF5] text-[#099268] font-semibold">
                    รับเข้า+เฉลี่ยทุนของเดิม {stats.selectedStockInCount} ตัว
                  </span>
                )}
                {exactDuplicateCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowExactDuplicates((v) => !v)}
                    className="px-2.5 py-1 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#475467] cursor-pointer"
                  >
                    {showExactDuplicates
                      ? `ซ่อนตัวที่มีแล้ว (${exactDuplicateCount})`
                      : `ข้ามตัวที่มีอยู่แล้ว ${exactDuplicateCount} ตัว (แตะเพื่อดู)`}
                  </button>
                )}
                {stats.invalidCount > 0 && (
                  <span className="px-2.5 py-1 rounded-full bg-[#fdeff0] text-[#b4232c]">
                    ข้อมูลไม่ครบ {stats.invalidCount}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={selectOnlyNewRows}
                  className="h-7 px-2.5 rounded-full bg-[#edf8f0] hover:bg-[#dcf2e2] text-[#1d6f3a] font-semibold cursor-pointer"
                >
                  เฉพาะของใหม่
                </button>
                <button
                  type="button"
                  onClick={() => selectAllValidRows(true)}
                  className="h-7 px-2.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] font-medium cursor-pointer"
                >
                  เลือกทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={() => selectAllValidRows(false)}
                  className="h-7 px-2.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#6e6e73] font-medium cursor-pointer"
                >
                  เอาออกหมด
                </button>
              </div>
            </div>

            {parsedRows.some((r) => r.isDuplicate) && (
              <div className="flex items-center gap-1.5 text-xs shrink-0">
                <span className="text-[#6e6e73]">ถ้าบาร์โค้ดซ้ำ (กรณีติ๊กเลือก):</span>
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
            )}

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

            {/* Clean Card Checklist (exact duplicates hidden by default so you only see new items!) */}
            <div className="flex-1 overflow-y-auto rounded-2xl border border-black/[0.08] bg-white divide-y divide-black/[0.06] tabular-nums">
              {visibleRows.length === 0 ? (
                <div className="p-8 text-center space-y-1.5">
                  <p className="text-sm font-semibold text-[#1d6f3a]">
                    รายการทั้งหมดในชุดนี้มีอยู่ในร้านครบแล้วครับ
                  </p>
                  <p className="text-xs text-[#667085]">
                    ระบบข้ามรายการที่ซ้ำชื่อเดิมให้อัตโนมัติแล้ว (กดปุ่มด้านบนเพื่อดูรายการที่ข้ามได้)
                  </p>
                </div>
              ) : visibleRows.map((r) => {
                const hasErr = r.errors.length > 0;
                const hasWarn = Boolean(r.matchKind);
                return (
                  <div
                    key={r.lineNo}
                    onClick={() => toggleRowSelection(r.lineNo)}
                    className={`px-3.5 py-3 flex items-start gap-3 transition-colors ${
                      hasErr
                        ? 'bg-[#fdeff0]/45'
                        : hasWarn
                        ? r.selected
                          ? 'bg-[#fff6e5]/75 cursor-pointer'
                          : 'bg-[#fff6e5]/30 opacity-75 cursor-pointer'
                        : r.selected
                        ? 'bg-white hover:bg-[#f5f5f7] cursor-pointer'
                        : 'bg-[#f8f9fa] opacity-60 hover:bg-[#f2f2f7] cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={hasErr}
                      checked={r.selected}
                      onChange={() => toggleRowSelection(r.lineNo)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-5 h-5 mt-0.5 accent-[#16A34A] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-[#1d1d1f] leading-snug break-words">
                          {r.name || '-'}
                        </p>
                        <span className="text-sm font-extrabold text-[#1d1d1f] shrink-0">
                          ฿{r.priceRaw || '0'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        {hasErr ? (
                          <span className="font-semibold px-2 py-0.5 rounded-full bg-[#fdeff0] text-[#b4232c]">
                            {r.errors.join(', ')}
                          </span>
                        ) : r.isAutoStockIn && r.matchedExistingProduct ? (
                          <span className="inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-full bg-[#E6F7F4] text-[#0F766E]">
                            <CheckCircle2 className="w-3 h-3" />
                            รับเข้า+เฉลี่ยทุนของเดิม ({r.matchedExistingProduct.stockQty} → {round2((r.matchedExistingProduct.stockQty || 0) + r.stockQty)})
                          </span>
                        ) : hasWarn ? (
                          <span className="font-semibold px-2 py-0.5 rounded-full bg-[#fff6e5] text-[#9a5b00]">
                            {r.matchKind === 'barcode'
                              ? 'บาร์โค้ดซ้ำ'
                              : r.matchKind === 'exact_name'
                              ? 'มีอยู่แล้ว'
                              : 'คล้ายของเดิม'}
                            {r.matchedExistingName ? ` • เดิม: ${r.matchedExistingName}` : ''}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-full bg-[#edf8f0] text-[#1d6f3a]">
                            <CheckCircle2 className="w-3 h-3" />
                            รายการใหม่
                          </span>
                        )}
                        <span className="text-[#667085]">
                          {r.category} • {r.unit}
                        </span>
                        {(r.costAvg > 0 || r.stockQty > 0) && (
                          <span className="font-semibold px-2 py-0.5 rounded-full bg-[#EEF5FF] text-[#1D4ED8]">
                            ทุน ฿{r.costAvg.toFixed(2)} • รับเข้า +{r.stockQty}
                          </span>
                        )}
                        {r.barcode && (
                          <span className="font-mono text-[#86868b]">
                            • {r.barcode}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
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
            disabled={!isOnline || isImporting || stats.selectedCount === 0}
            onClick={() => void handleConfirmImport()}
            className="h-10 px-5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold cursor-pointer disabled:opacity-40 shadow-xs"
          >
            {isImporting
              ? 'กำลังนำเข้าข้อมูล...'
              : `ยืนยันลงเฉพาะที่ติ๊ก (${stats.selectedCount} รายการ)`}
          </button>
        </div>
      </div>
    </div>
  );
};
