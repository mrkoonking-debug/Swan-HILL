import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  PackagePlus,
  Pencil,
  Sparkles,
  WifiOff,
  Check,
  X,
  Star,
  Box,
  Trash2,
  RotateCcw,
  AlertTriangle,
  Upload,
  Camera,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Eye,
  EyeOff,
  Loader2,
  Copy,
  Download,
  ShoppingBag,
  Globe,
  ClipboardPaste,
  SlidersHorizontal,
} from 'lucide-react';
import { formatLocalDate, formatThaiDate } from '../../utils/dateUtils';
import { PosSegmentedControl } from '../components/PosSegmentedControl';
import { PosSelect } from '../components/PosSelect';
import { PosCsvImportModal } from '../components/PosCsvImportModal';
import { PosCameraScanner } from '../components/PosCameraScanner';
import {
  PosDynamicCapsule,
  type PosCapsuleToast,
} from '../components/PosDynamicCapsule';
import { FRIDGE_LEGACY_TO_BILINGUAL } from '../data/fridgeCatalog78';
import {
  cleanPriceFromCatalogName,
  hasPriceInProductName,
} from '../utils/posNameUtils';
import {
  interceptBarcodeInputKeyDown,
  normalizeStrictBarcodeField,
  normalizeThaiBarcodeInput,
  useHardwareBarcodeScanner,
} from '../utils/hardwareScanner';
import {
  batchRenamePosProducts,
  batchUpdatePosProductCategory,
  batchUpdatePosProductUnit,
  bulkDeleteOrArchivePosProducts,
  bulkSetPosQuickItemFlag,
  deleteOrArchivePosProduct,
  receiveStockIn,
  recordStockAdjustment,
  round2,
  sanitizeDocId,
  savePosProduct,
  subscribeToPosCapitalLoans,
  updatePosProductFlags,
} from '../services/posFirestore';
import {
  compressImageUrlToThumbnail,
  detectDuplicateProductGroupsWithAi,
  identifyProductFromImage,
  lookupBarcodeMultiSource,
  savePosAiApiKey,
  searchProductImagesOnline,
  subscribeToPosAiApiKey,
  type OnlineProductImageCandidate,
} from '../services/posProductLookup';
import {
  POS_CATEGORIES,
  POS_UNITS,
  type PosCapitalLoan,
  type PosProduct,
} from '../types';

interface PosProductsViewProps {
  products: PosProduct[];
  isOnline: boolean;
  userName: string;
}

const NO_BARCODE_NATURAL_REGEX =
  /น้ำแข็ง|ไข่ไก่|ไข่เป็ด|ไข่เค็ม|ไข่เยี่ยวม้า|ถ่าน|หมูกระทะ|ลูกอมแบ่ง|ขนมปี๊บ|ขนมปังปี๊บ|ตักขาย|แบ่งขาย|ชั่งกิโล/i;

const shouldNormallyHaveBarcode = (p: PosProduct): boolean => {
  if (p.category === 'น้ำแข็ง/อื่นๆ') return false;
  if (p.isQuickItem) return false;
  if (NO_BARCODE_NATURAL_REGEX.test(p.name)) return false;
  return true;
};

const productKeepScore = (x: PosProduct): number =>
  (x.barcode ? 16 : 0) +
  (x.imageDataUrl ? 8 : 0) +
  ((x.stockQty || 0) > 0 ? 6 : 0) +
  ((x.price || 0) > 0 ? 4 : 0) +
  ((x.costAvg || 0) > 0 ? 2 : 0) +
  (/\([A-Za-z]/.test(x.name) ? 1 : 0);

const VARIANT_MARKERS: Array<[string, RegExp]> = [
  // Sugar / formula / coffee / alcohol variants
  ['zero_sugar', /0%|ซีโร่|\bzero\b|ไม่มีน้ำตาล|ไม่เติมน้ำตาล|no\s*sugar|sugar\s*free/i],
  ['less_sugar', /น้ำตาลน้อย|หวานน้อย|less\s*sugar|low\s*sugar/i],
  ['max_light', /\bmax\b|แม็กซ์|\blight\b|ไลท์|\bdiet\b/i],
  ['gold_extra', /\bgold\b|โกลด์|เอ็กซ์ตร้า|\bextra\b|พรีเมี่ยม|\bpremium\b|ดับเบิ้ล|\bdouble\b/i],
  ['cool_menthol', /สูตรเย็น|คูล|\bcool\b|เมนทอล|\bmenthol\b|ไอซ์|\bice\b/i],
  ['coffee_type', /เอสเปรสโซ่|espresso|ลาเต้|latte|คาปูชิโน่|cappuccino|อเมริกาโน่|americano|มอคค่า|mocha|แบล็ค|black|3\s*in\s*1|2\s*in\s*1/i],
  // Broth / spice / texture
  ['creamy', /น้ำข้น|\bcreamy\b/i],
  ['clear_soup', /น้ำใส/i],
  ['dry_style', /แห้ง|\bdry\b/i],
  ['spicy', /เผ็ด|แซ่บ|หม่าล่า|\bspicy\b|\bhot\b|\bmala\b/i],
  ['lays_rock', /แผ่นหยัก|ร็อค|\brock\b/i],
  ['lays_classic', /แผ่นเรียบ|คลาสสิค|\bclassic\b/i],
  ['lays_stax', /สแตคส์|\bstax\b/i],
  // Flavors & colors (each distinct)
  ['flv_orange', /ส้ม|\borange\b/i],
  ['flv_lemon', /เลมอน|มะนาว|\blemon\b|\blime\b/i],
  ['flv_pomegranate', /ทับทิม|\bpomegranate\b/i],
  ['flv_grape', /องุ่น|\bgrape\b/i],
  ['flv_strawberry', /สตรอว์?เบอร์รี่?|\bstrawberry\b/i],
  ['flv_lychee', /ลิ้นจี่|\blychee\b/i],
  ['flv_apple', /แอปเปิ้ล|\bapple\b/i],
  ['flv_peach', /พีช|\bpeach\b/i],
  ['flv_melon', /เมลอน|แตงโม|\bmelon\b/i],
  ['flv_honey', /น้ำผึ้ง|\bhoney\b/i],
  ['flv_greentea', /ชาเขียว|มัทฉะ|\bgreen\s*tea\b|\bmatcha\b/i],
  ['flv_choco', /ช็อกโกแลต|โกโก้|\bchoco/i],
  ['flv_sesame', /งาดำ|ข้าวกล้อง|ถั่วเหลือง|จืด|หวาน/i],
  ['flv_noodle', /หมูสับ|ต้มยำ|ต้มโคล้ง|เป็ดพะโล้|เย็นตาโฟ|ผัดขี้เมา|แกงเขียวหวาน|คาโบนาร่า|เกาหลี|กิมจิ|ต้มแซ่บ/i],
  ['flv_snack', /โนริ|สาหร่าย|บาร์บีคิว|bbq|ชีส|cheese|ซาวครีม|sour\s*cream|ปาปริก้า|paprika|ปลาหมึก|กุ้ง|ปู|ลาบ|พริกหยวก|เมี่ยงคำ|คาราเมล|เนย/i],
  ['color_red', /สีแดง|แดง|\bred\b/i],
  ['color_green', /สีเขียว|เขียว|\bgreen\b/i],
  ['color_blue', /สีฟ้า|สีน้ำเงิน|ฟ้า|น้ำเงิน|\bblue\b/i],
  ['color_pink', /สีชมพู|ชมพู|\bpink\b/i],
  ['color_purple', /สีม่วง|ม่วง|\bpurple\b/i],
  ['color_yellow', /สีเหลือง|เหลือง|\byellow\b/i],
  ['color_white', /สีขาว|ขาว|\bwhite\b/i],
  // Size / packaging
  ['size_mini', /ขวดเล็ก|ห่อเล็ก|ซองเล็ก|ถุงเล็ก|\bmini\b|จิ๋ว|มินิ/i],
  ['size_medium', /ขวดกลาง|ห่อกลาง|ซองกลาง|\bmedium\b/i],
  ['size_big', /ขวดใหญ่|ห่อใหญ่|ซองใหญ่|ถุงใหญ่|\bbig\b|\bjumbo\b|จัมโบ้|ยักษ์/i],
  ['pkg_can', /กระป๋อง|\bcan\b/i],
  ['pkg_cup', /คัพ|ถ้วย|\bcup\b/i],
  ['pkg_glass', /ขวดแก้ว|\bglass\b/i],
  ['pkg_box', /กล่อง|\buht\b|\bbox\b/i],
  ['pkg_pack', /ยกแพ็ก|ยกลัง|แพ็ก\s*\d+|แพ็ค\s*\d+|\bpack\b|\bcase\b/i],
];

const extractNameFeatures = (prod: PosProduct) => {
  const lower = prod.name.trim().toLowerCase();
  const barcode = (prod.barcode || '').trim();
  const price = prod.price || 0;
  const unit = (prod.unit || '').trim();
  const category = (prod.category || '').trim();
  const sizeNums = new Set(
    (lower.match(/\d+(?:\.\d+)?/g) || []).filter((n) => n.length <= 4)
  );
  const variants = new Set<string>();
  VARIANT_MARKERS.forEach(([key, regex]) => {
    if (regex.test(lower)) variants.add(key);
  });

  const parenMatches = lower.match(/\(([^)]+)\)/g) || [];
  const engRaw =
    parenMatches
      .map((m) => m.slice(1, -1))
      .join(' ')
      .trim() || (lower.match(/[a-z][a-z0-9'-]*/g) || []).join(' ');
  const engCompact = engRaw
    .replace(/\b(ml|g|l|oz|flavor|flavour)\b/g, ' ')
    .replace(/[^a-z0-9]/g, '');

  const thaiWithoutParen = lower
    .replace(/\([^)]*\)/g, ' ')
    .replace(
      /\d+(?:\.\d+)?\s*(?:มล\.?|ml|ก\.?|กรัม|g|ลิตร|l|ขวด|ซอง|ชิ้น|กระป๋อง|ถ้วย|แพ็ก|แพ็ค|บาท|บ\.|฿)?/g,
      ' '
    )
    .replace(
      /เครื่องดื่มวิตามินซี|เครื่องดื่ม|บะหมี่กึ่งสำเร็จรูป|ชนิดถ้วย|รสชาติ|กลิ่น|สูตร|ขนาด|ตรา|รส/g,
      ' '
    )
    .replace(/[^ก-๙a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const thaiCompact = thaiWithoutParen.replace(/\s+/g, '');
  const tokens = Array.from(
    new Set(
      `${thaiWithoutParen} ${engRaw
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')}`
        .trim()
        .split(/\s+/)
        .filter((t) => t.length >= 2)
    )
  );

  return {
    lower,
    barcode,
    price,
    unit,
    category,
    sizeNums,
    variants,
    thaiCompact,
    engCompact,
    tokens,
  };
};

const areProductsLikelyDuplicate = (
  a: ReturnType<typeof extractNameFeatures>,
  b: ReturnType<typeof extractNameFeatures>
): boolean => {
  // 1. Different real barcodes are NEVER the same product
  if (a.barcode && b.barcode && a.barcode !== b.barcode) return false;

  // 2. Different explicit selling prices (both > 0) or different units or different categories -> NEVER the same product
  if (a.price > 0 && b.price > 0 && a.price !== b.price) return false;
  if (a.unit && b.unit && a.unit !== b.unit) return false;
  if (a.category && b.category && a.category !== b.category) return false;

  if (a.lower === b.lower) return true;

  // 3. Any mismatch in variant/formula/flavor/color/size/packaging markers -> NEVER duplicate
  let variantMismatch = false;
  a.variants.forEach((v) => {
    if (!b.variants.has(v)) variantMismatch = true;
  });
  b.variants.forEach((v) => {
    if (!a.variants.has(v)) variantMismatch = true;
  });
  if (variantMismatch) return false;

  // 4. If BOTH explicitly mention sizes/numbers and share none -> different sizes
  if (a.sizeNums.size > 0 && b.sizeNums.size > 0) {
    let sharedSize = false;
    a.sizeNums.forEach((n) => {
      if (b.sizeNums.has(n)) sharedSize = true;
    });
    if (!sharedSize) return false;
  }

  // 5. Exact Thai core match (catches "รสออริจินอล" vs "ออริจินอล", "รสซาวครีม" vs "ซาวครีม")
  if (a.thaiCompact.length >= 4 && b.thaiCompact.length >= 4) {
    if (a.thaiCompact === b.thaiCompact) return true;
  }

  // 6. Exact English core match (only when both have non-trivial English names >= 6 chars)
  if (a.engCompact.length >= 6 && b.engCompact.length >= 6) {
    if (a.engCompact === b.engCompact) return true;
  }

  // 7. Very high token overlap (Jaccard >= 0.85 with at least 3 shared tokens)
  if (a.tokens.length >= 3 && b.tokens.length >= 3) {
    const bSet = new Set(b.tokens);
    let overlap = 0;
    a.tokens.forEach((t) => {
      if (bSet.has(t)) overlap += 1;
    });
    const union = a.tokens.length + b.tokens.length - overlap;
    if (overlap >= 3 && union > 0 && overlap / union >= 0.85) {
      return true;
    }
  }

  return false;
};

/** Normalize any product photo into a uniform 1:1 square (180x180) white studio thumbnail (~8-10KB JPEG, free on Spark plan & offline-safe) */
const compressProductThumbnail = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('อ่านไฟล์รูปไม่สำเร็จ'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('โหลดรูปไม่สำเร็จ'));
      img.onload = () => {
        const CANVAS_SIZE = 180;
        const PAD = Math.round(CANVAS_SIZE * 0.05);
        const MAX_INNER = CANVAS_SIZE - PAD * 2;
        const scale = Math.min(
          MAX_INNER / Math.max(img.width, 1),
          MAX_INNER / Math.max(img.height, 1)
        );
        const drawW = Math.max(1, Math.round(img.width * scale));
        const drawH = Math.max(1, Math.round(img.height * scale));
        const offsetX = Math.round((CANVAS_SIZE - drawW) / 2);
        const offsetY = Math.round((CANVAS_SIZE - drawH) / 2);
        const canvas = document.createElement('canvas');
        canvas.width = CANVAS_SIZE;
        canvas.height = CANVAS_SIZE;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ไม่สามารถย่อรูปได้'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
        resolve(canvas.toDataURL('image/jpeg', 0.76));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });

export const PosProductsView: React.FC<PosProductsViewProps> = ({
  products,
  isOnline,
  userName,
}) => {
  const [subTab, setSubTab] = useState<'list' | 'stock_in'>('list');
  const [search, setSearch] = useState('');
  const [barcodeFilter, setBarcodeFilter] = useState<
    'all' | 'no_barcode' | 'has_barcode' | 'no_price'
  >('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [isUpdatingBulkQuick, setIsUpdatingBulkQuick] = useState(false);
  const [isMigratingPersonalCat, setIsMigratingPersonalCat] = useState(false);
  const [isMigratingSnackUnit, setIsMigratingSnackUnit] = useState(false);
  const [isCleaningPriceNames, setIsCleaningPriceNames] = useState(false);
  const [toast, setToast] = useState<PosCapsuleToast | null>(null);
  const toastSeqRef = useRef(0);

  // Add/Edit form state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [formKey, setFormKey] = useState(0);
  const [formDefaults, setFormDefaults] = useState({
    barcode: '',
    name: '',
    price: '',
    minStock: '5',
  });
  const [barcodeQuery, setBarcodeQuery] = useState('');
  const hasBarcodeInput = Boolean(barcodeQuery.trim());
  const [showLowStockOnly, setShowLowStockOnly] = useState(false);
  const [category, setCategory] = useState<string>(POS_CATEGORIES[0]);
  const [unit, setUnit] = useState<string>(POS_UNITS[0]);
  const [isQuickItem, setIsQuickItem] = useState(false);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupNotFoundCode, setLookupNotFoundCode] = useState<string | null>(null);
  const [lookupSourceHint, setLookupSourceHint] = useState<string | null>(null);
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [isAnalyzingPhoto, setIsAnalyzingPhoto] = useState(false);
  const [isAiKeyModalOpen, setIsAiKeyModalOpen] = useState(false);
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [showAiKeyText, setShowAiKeyText] = useState(false);
  const [isSavingAiKey, setIsSavingAiKey] = useState(false);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PosProduct | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSelectMode, setIsSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isBulkDeleteConfirmOpen, setIsBulkDeleteConfirmOpen] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [isCsvOpen, setIsCsvOpen] = useState(false);
  const [packBarcodeInput, setPackBarcodeInput] = useState('');
  const [packSizeInput, setPackSizeInput] = useState('');
  const [packPriceInput, setPackPriceInput] = useState('');
  const [inlineStockInput, setInlineStockInput] = useState('');
  const [inlineCostInput, setInlineCostInput] = useState('');
  const [inlineFundingSource, setInlineFundingSource] = useState<
    'unpaid_capital' | 'cash' | 'transfer'
  >('unpaid_capital');
  const [inlineLenderName, setInlineLenderName] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [onlineImageCandidates, setOnlineImageCandidates] = useState<
    OnlineProductImageCandidate[]
  >([]);
  const [isSearchingOnlineImages, setIsSearchingOnlineImages] = useState(false);
  const [isApplyingOnlineImage, setIsApplyingOnlineImage] = useState(false);
  const [isBulkFetchingPhotos, setIsBulkFetchingPhotos] = useState(false);
  const [bulkPhotoProgress, setBulkPhotoProgress] = useState('');
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);
  const [isSimilarDupModalOpen, setIsSimilarDupModalOpen] = useState(false);
  const [similarRemoveIds, setSimilarRemoveIds] = useState<Set<string>>(new Set());
  const [aiDuplicateGroups, setAiDuplicateGroups] = useState<PosProduct[][]>([]);
  const [isRunningAiDupScan, setIsRunningAiDupScan] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const thumbCameraInputRef = useRef<HTMLInputElement>(null);
  const thumbGalleryInputRef = useRef<HTMLInputElement>(null);
  const [scannerContext, setScannerContext] = useState<
    null | 'search' | 'form' | 'pack_form' | 'stock_in'
  >(null);

  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const priceInputRef = useRef<HTMLInputElement>(null);
  const minStockInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Stock In state
  const [stockBarcodeInput, setStockBarcodeInput] = useState('');
  const [selectedProductId, setSelectedProductId] = useState<string>('');
  const [stockMode, setStockMode] = useState<'unit' | 'pack'>('pack');
  const [unitQty, setUnitQty] = useState('');
  const [unitCostInput, setUnitCostInput] = useState('');
  const [packCount, setPackCount] = useState('1');
  const [itemsPerPack, setItemsPerPack] = useState('12');
  const [totalPackCost, setTotalPackCost] = useState('');
  const [stockNote, setStockNote] = useState('');
  const [stockPaymentSource, setStockPaymentSource] = useState<
    'cash' | 'transfer' | 'unpaid_capital'
  >('transfer');
  const [stockCapitalLender, setStockCapitalLender] = useState('');
  const [loans, setLoans] = useState<PosCapitalLoan[]>([]);
  const [isReceiving, setIsReceiving] = useState(false);

  useEffect(() => {
    const unsub = subscribeToPosCapitalLoans(setLoans);
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeToPosAiApiKey(setGeminiApiKey);
    return () => unsub();
  }, []);

  const showToast = (type: 'ok' | 'err', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastSeqRef.current += 1;
    setToast({ type, text, id: toastSeqRef.current });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2800);
  };

  const activeProducts = useMemo(
    () => products.filter((p) => p.isActive !== false),
    [products]
  );

  const archivedProducts = useMemo(
    () => products.filter((p) => p.isActive === false),
    [products]
  );

  const editingProduct = useMemo(
    () => (editingId ? products.find((p) => p.id === editingId) || null : null),
    [editingId, products]
  );

  const lowStockProducts = useMemo(() => {
    return activeProducts
      .filter((p) => {
        const threshold = p.minStock ?? 5;
        return threshold > 0 && p.stockQty <= threshold;
      })
      .sort((a, b) => a.stockQty - b.stockQty);
  }, [activeProducts]);

  const filterCounts = useMemo(() => {
    let noBarcode = 0;
    let hasBarcode = 0;
    let noPrice = 0;
    const byCategory = new Map<string, number>();
    activeProducts.forEach((p) => {
      if (p.barcode && p.barcode.trim()) hasBarcode += 1;
      else noBarcode += 1;
      if ((p.price || 0) <= 0) noPrice += 1;
      byCategory.set(p.category, (byCategory.get(p.category) || 0) + 1);
    });
    return {
      noBarcode,
      hasBarcode,
      noPrice,
      byCategory: Array.from(byCategory.entries()),
    };
  }, [activeProducts]);

  const filteredProducts = useMemo(() => {
    let source = showLowStockOnly
      ? lowStockProducts
      : showArchived
      ? products
      : activeProducts;

    if (barcodeFilter === 'no_barcode') {
      source = source.filter((p) => !(p.barcode && p.barcode.trim()));
    } else if (barcodeFilter === 'has_barcode') {
      source = source.filter((p) => Boolean(p.barcode && p.barcode.trim()));
    } else if (barcodeFilter === 'no_price') {
      source = source.filter((p) => (p.price || 0) <= 0);
    }

    if (categoryFilter !== 'all') {
      source = source.filter((p) => p.category === categoryFilter);
    }

    const term = search.trim().toLowerCase();
    if (!term) return source;
    return source.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        (p.barcode || '').toLowerCase().includes(term) ||
        p.category.toLowerCase().includes(term)
    );
  }, [
    products,
    activeProducts,
    lowStockProducts,
    showLowStockOnly,
    showArchived,
    barcodeFilter,
    categoryFilter,
    search,
  ]);

  const handleCopyShoppingList = async () => {
    if (lowStockProducts.length === 0) {
      showToast('ok', 'ตอนนี้ยังไม่มีสินค้าใกล้หมด');
      return;
    }
    const todayLabel = formatThaiDate(formatLocalDate(new Date()));
    const lines = [
      '🛒 รายการของใกล้หมด Swan HILL มินิมาร์ท',
      `วันที่ ${todayLabel}`,
      '------------------------------',
      ...lowStockProducts.map((p, idx) => {
        const threshold = p.minStock ?? 5;
        return `${idx + 1}. ${p.name} — เหลือ ${p.stockQty} ${p.unit} (จุดเตือน ≤ ${threshold})`;
      }),
      '------------------------------',
      `รวม ${lowStockProducts.length} รายการ`,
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
    showToast('ok', `คัดลอกลิสต์ซื้อของ ${lowStockProducts.length} รายการสำหรับส่ง LINE แล้ว`);
  };

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedProductId) || null,
    [products, selectedProductId]
  );

  const [isRenamingBilingual, setIsRenamingBilingual] = useState(false);
  const [hideBilingualBanner, setHideBilingualBanner] = useState<boolean>(() => {
    try {
      return localStorage.getItem('swanhill_pos_hide_bilingual_banner_v1') === '1';
    } catch {
      return false;
    }
  });
  const [nameDraft, setNameDraft] = useState('');
  const [linkSearch, setLinkSearch] = useState('');
  const [isBindingExisting, setIsBindingExisting] = useState(false);

  const hasAnyUnlinkedExistingProduct = useMemo(
    () => products.some((p) => p.isActive !== false && !p.barcode),
    [products]
  );

  const unlinkedExistingProducts = useMemo(() => {
    const base = products.filter((p) => p.isActive !== false && !p.barcode);
    const term = linkSearch.trim().toLowerCase();
    if (!term) return base.slice(0, 10);
    return base
      .filter((p) => p.name.toLowerCase().includes(term))
      .slice(0, 10);
  }, [products, linkSearch]);

  const duplicateProductsToRemove = useMemo(() => {
    const groups = new Map<string, PosProduct[]>();
    products.forEach((p) => {
      if (p.isActive === false) return;
      const key = p.name.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!key) return;
      const list = groups.get(key) || [];
      list.push(p);
      groups.set(key, list);
    });
    const extras: PosProduct[] = [];
    groups.forEach((list) => {
      if (list.length <= 1) return;
      const ranked = [...list].sort(
        (a, b) => productKeepScore(b) - productKeepScore(a)
      );
      extras.push(...ranked.slice(1));
    });
    return extras;
  }, [products]);

  const similarDuplicateGroups = useMemo(() => {
    const active = products.filter((p) => p.isActive !== false);
    const n = active.length;
    if (n < 2) return [] as PosProduct[][];
    const feats = active.map((p) => extractNameFeatures(p));
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (i: number): number => {
      let r = i;
      while (parent[r] !== r) r = parent[r];
      let cur = i;
      while (parent[cur] !== r) {
        const next = parent[cur];
        parent[cur] = r;
        cur = next;
      }
      return r;
    };
    const unite = (i: number, j: number) => {
      const ri = find(i);
      const rj = find(j);
      if (ri !== rj) parent[ri] = rj;
    };

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (areProductsLikelyDuplicate(feats[i], feats[j])) {
          unite(i, j);
        }
      }
    }

    const clusters = new Map<number, PosProduct[]>();
    for (let i = 0; i < n; i++) {
      const root = find(i);
      const list = clusters.get(root) || [];
      list.push(active[i]);
      clusters.set(root, list);
    }

    const result: PosProduct[][] = [];
    clusters.forEach((list) => {
      if (list.length <= 1) return;
      const ranked = [...list].sort(
        (a, b) => productKeepScore(b) - productKeepScore(a)
      );
      result.push(ranked);
    });
    return result;
  }, [products]);

  const mergedDuplicateGroups = useMemo(() => {
    if (aiDuplicateGroups.length === 0) return similarDuplicateGroups;
    const activeById = new Map(
      products.filter((p) => p.isActive !== false).map((p) => [p.id, p])
    );
    const seenPairs = new Set<string>();
    const out: PosProduct[][] = [];
    const addGroup = (rawList: PosProduct[]) => {
      const live = rawList
        .map((p) => activeById.get(p.id))
        .filter((p): p is PosProduct => Boolean(p));
      if (live.length < 2) return;
      const ranked = [...live].sort(
        (a, b) => productKeepScore(b) - productKeepScore(a)
      );
      const sig = ranked.map((p) => p.id).sort().join('|');
      if (seenPairs.has(sig)) return;
      seenPairs.add(sig);
      out.push(ranked);
    };
    similarDuplicateGroups.forEach(addGroup);
    aiDuplicateGroups.forEach(addGroup);
    return out;
  }, [similarDuplicateGroups, aiDuplicateGroups, products]);

  const openSimilarDuplicateModal = () => {
    // SAFETY: Never auto-tick fuzzy guesses for deletion — only auto-tick exact identical duplicates!
    // For similar-but-not-identical names, leave unchecked ("เก็บไว้") so the owner chooses explicitly.
    const preselected = new Set<string>();
    mergedDuplicateGroups.forEach((group) => {
      const keepName = group[0].name.trim().toLowerCase().replace(/\s+/g, ' ');
      group.slice(1).forEach((p) => {
        const candName = p.name.trim().toLowerCase().replace(/\s+/g, ' ');
        if (candName === keepName) {
          preselected.add(p.id);
        }
      });
    });
    setSimilarRemoveIds(preselected);
    setIsSimilarDupModalOpen(true);
  };

  const handleRunAiDuplicateScan = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถใช้ AI ตรวจซ้ำได้');
      return;
    }
    if (!geminiApiKey.trim()) {
      openAiKeyModal();
      showToast('err', 'กรุณาใส่ Gemini API Key ฟรีก่อนใช้ AI ตรวจสินค้าซ้ำ');
      return;
    }
    const activeList = products.filter((p) => p.isActive !== false);
    if (activeList.length < 2) return;
    setIsRunningAiDupScan(true);
    try {
      const idGroups = await detectDuplicateProductGroupsWithAi(
        activeList.map((p) => ({ id: p.id, name: p.name })),
        geminiApiKey
      );
      const byId = new Map(activeList.map((p) => [p.id, p]));
      const resolvedGroups = idGroups
        .map((ids) =>
          ids
            .map((id) => byId.get(id))
            .filter((p): p is PosProduct => Boolean(p))
            .sort((a, b) => productKeepScore(b) - productKeepScore(a))
        )
        .filter((g) => g.length >= 2);
      setAiDuplicateGroups(resolvedGroups);

      const preselected = new Set(similarRemoveIds);
      resolvedGroups.forEach((g) => g.slice(1).forEach((p) => preselected.add(p.id)));
      setSimilarRemoveIds(preselected);
      setIsSimilarDupModalOpen(true);
      if (resolvedGroups.length > 0) {
        showToast('ok', `AI ตรวจพบสินค้าซ้ำเพิ่มอีก ${resolvedGroups.length} กลุ่ม`);
      } else {
        showToast('ok', 'AI ตรวจทั้งร้านแล้ว ไม่พบสินค้าซ้ำเพิ่มเติมครับ');
      }
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'AI ตรวจสินค้าซ้ำไม่สำเร็จ'
      );
    } finally {
      setIsRunningAiDupScan(false);
    }
  };

  const handleConfirmDeleteSimilarDuplicates = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถลบสินค้าซ้ำได้');
      return;
    }
    const targets = products.filter((p) => similarRemoveIds.has(p.id));
    if (targets.length === 0) {
      setIsSimilarDupModalOpen(false);
      return;
    }
    setIsCleaningDuplicates(true);
    try {
      const res = await bulkDeleteOrArchivePosProducts(targets);
      setIsSimilarDupModalOpen(false);
      setSimilarRemoveIds(new Set());
      showToast(
        'ok',
        `ลบตัวซ้ำที่เลือกเรียบร้อย (ลบขาด ${res.deletedCount} ตัว${
          res.archivedCount > 0 ? `, ซ่อน ${res.archivedCount} ตัว` : ''
        })`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบตัวซ้ำไม่สำเร็จ'
      );
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  const barcodedProductsWithoutPhoto = useMemo(
    () =>
      products.filter(
        (p) =>
          p.isActive !== false &&
          Boolean(p.barcode && p.barcode.trim().length >= 6) &&
          !p.imageDataUrl
      ),
    [products]
  );

  const starredActiveProducts = useMemo(
    () => products.filter((p) => p.isActive !== false && p.isQuickItem),
    [products]
  );

  const starredWithBarcodeProducts = useMemo(
    () => starredActiveProducts.filter((p) => Boolean(p.barcode && p.barcode.trim())),
    [starredActiveProducts]
  );

  const snackSachetUnitIds = useMemo(
    () =>
      products
        .filter((p) => p.isActive !== false && p.unit === 'ซอง')
        .map((p) => p.id),
    [products]
  );

  const priceInNameTargets = useMemo(() => {
    const out: { id: string; name: string }[] = [];
    products.forEach((p) => {
      if (p.isActive === false) return;
      if (!hasPriceInProductName(p.name)) return;
      const cleaned = cleanPriceFromCatalogName(p.name, p.category);
      if (cleaned && cleaned !== p.name) {
        out.push({ id: p.id, name: cleaned });
      }
    });
    return out;
  }, [products]);

  const handleCleanPriceInNames = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถแก้ไขชื่อสินค้าได้');
      return;
    }
    if (priceInNameTargets.length === 0) return;
    setIsCleaningPriceNames(true);
    try {
      const count = await batchRenamePosProducts(priceInNameTargets);
      showToast('ok', `ลบตัวเลขราคาออกจากชื่อสินค้าแล้ว ${count} รายการ`);
    } catch {
      showToast('err', 'แก้ไขชื่อสินค้าไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setIsCleaningPriceNames(false);
    }
  };

  const handleMigrateSnackUnitToPack = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถอัปเดตหน่วยนับได้');
      return;
    }
    if (snackSachetUnitIds.length === 0) return;
    setIsMigratingSnackUnit(true);
    try {
      const count = await batchUpdatePosProductUnit(snackSachetUnitIds, 'ห่อ');
      showToast('ok', `เปลี่ยนหน่วยนับ "ซอง" → "ห่อ" ทั้งหมดแล้ว ${count} รายการ`);
    } catch {
      showToast('err', 'เปลี่ยนหน่วยนับไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setIsMigratingSnackUnit(false);
    }
  };

  const handleBulkClearStars = async (mode: 'barcoded_only' | 'all') => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถอัปเดตดาวได้');
      return;
    }
    const targetIds =
      mode === 'barcoded_only'
        ? starredWithBarcodeProducts.map((p) => p.id)
        : starredActiveProducts.map((p) => p.id);
    if (targetIds.length === 0) return;
    setIsUpdatingBulkQuick(true);
    try {
      await bulkSetPosQuickItemFlag(targetIds, false);
      showToast(
        'ok',
        mode === 'barcoded_only'
          ? `ปิดดาวตัวที่มีบาร์โค้ดแล้ว ${targetIds.length} รายการ`
          : `ปิดดาวปุ่มลัดทั้งหมด ${targetIds.length} รายการแล้ว`
      );
    } catch {
      showToast('err', 'ปิดดาวไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setIsUpdatingBulkQuick(false);
    }
  };

  const applyInlineStockChange = async (
    savedProd: PosProduct,
    prevStock: number
  ): Promise<string> => {
    const trimmedStock = inlineStockInput.trim();
    if (trimmedStock === '') return '';
    const desiredStock = Number(trimmedStock);
    if (Number.isNaN(desiredStock) || desiredStock < 0) return '';
    const delta = round2(desiredStock - prevStock);
    if (delta === 0) return '';

    if (delta > 0) {
      const parsedCost =
        inlineCostInput.trim() !== ''
          ? Math.max(0, Number(inlineCostInput) || 0)
          : Math.max(0, savedProd.costAvg || 0);
      await receiveStockIn({
        productId: savedProd.id,
        addedQty: delta,
        unitCost: parsedCost,
        paymentSource: parsedCost > 0 ? inlineFundingSource : 'unpaid_capital',
        capitalLenderName:
          parsedCost > 0 && inlineFundingSource === 'unpaid_capital'
            ? inlineLenderName.trim() ||
              loans[0]?.lenderName ||
              'ทุนร้านตั้งต้น'
            : undefined,
        note: 'ใส่จำนวนสต็อกพร้อมหน้าข้อมูลสินค้า',
        userName,
      });
      return ` • รับเข้า +${delta} ${savedProd.unit}`;
    }

    await recordStockAdjustment({
      product: savedProd,
      type: 'adjust',
      qtyDelta: delta,
      note: 'ปรับจำนวนสต็อกจากหน้าข้อมูลสินค้า',
      userName,
    });
    return ` • ปรับสต็อก ${delta} ${savedProd.unit}`;
  };

  const handleBindBarcodeToExisting = async (target: PosProduct) => {
    const code = (barcodeInputRef.current?.value ?? barcodeQuery).trim();
    if (!code) return;
    setIsBindingExisting(true);
    try {
      const saved = await savePosProduct({
        existingId: target.id,
        barcode: code,
        packBarcode: target.packBarcode,
        packSize: target.packSize,
        packPrice: target.packPrice,
        imageDataUrl: imageDataUrl || target.imageDataUrl,
        name: target.name,
        category: target.category,
        price: target.price,
        minStock: target.minStock,
        unit: target.unit,
        isQuickItem: false,
        isActive: true,
      });
      const stockSuffix = await applyInlineStockChange(
        { ...saved, stockQty: target.stockQty, costAvg: target.costAvg },
        target.stockQty || 0
      );
      const nextStockVal =
        inlineStockInput.trim() !== '' && !Number.isNaN(Number(inlineStockInput))
          ? Math.max(0, Number(inlineStockInput))
          : target.stockQty;
      setLinkSearch('');
      // Keep the modal OPEN in Edit Mode for this bound product so user can immediately add price, photo & stock!
      openEditForm({
        ...target,
        barcode: code,
        imageDataUrl: imageDataUrl || target.imageDataUrl,
        stockQty: nextStockVal,
        isQuickItem: false,
      });
      showToast(
        'ok',
        `ผูกบาร์โค้ดเข้ากับ "${target.name}" แล้ว${stockSuffix} — ใส่ราคา รูป หรือสต็อกต่อได้เลย`
      );
    } catch {
      showToast('err', 'ผูกบาร์โค้ดไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setIsBindingExisting(false);
    }
  };

  const handleCleanupDuplicateNames = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถลบสินค้าซ้ำได้');
      return;
    }
    if (duplicateProductsToRemove.length === 0) return;
    setIsCleaningDuplicates(true);
    try {
      const res = await bulkDeleteOrArchivePosProducts(duplicateProductsToRemove);
      showToast(
        'ok',
        `ล้างสินค้าชื่อซ้ำเรียบร้อย (ลบออก ${res.deletedCount} ตัว${
          res.archivedCount > 0 ? `, ปิดซ่อน ${res.archivedCount} ตัว` : ''
        })`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบสินค้าซ้ำไม่สำเร็จ'
      );
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  const handleBulkFetchOnlinePhotos = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถดึงรูปจากอินเทอร์เน็ตได้');
      return;
    }
    const targets = barcodedProductsWithoutPhoto;
    if (targets.length === 0) return;
    setIsBulkFetchingPhotos(true);
    let updatedCount = 0;
    try {
      for (let i = 0; i < targets.length; i++) {
        const prod = targets[i];
        setBulkPhotoProgress(`${i + 1}/${targets.length}`);
        try {
          const found = await lookupBarcodeMultiSource(prod.barcode || '');
          if (!found?.imageUrl) continue;
          const thumb = await compressImageUrlToThumbnail(found.imageUrl);
          await savePosProduct({
            existingId: prod.id,
            barcode: prod.barcode,
            packBarcode: prod.packBarcode,
            packSize: prod.packSize,
            packPrice: prod.packPrice,
            imageDataUrl: thumb,
            name: prod.name,
            category: prod.category,
            price: prod.price,
            minStock: prod.minStock,
            unit: prod.unit,
            isQuickItem: prod.isQuickItem,
            isActive: prod.isActive !== false,
          });
          updatedCount += 1;
        } catch {
          // Skip failed item and continue
        }
      }
      if (updatedCount > 0) {
        showToast('ok', `ดึงรูปจากอินเทอร์เน็ตสำเร็จ ${updatedCount} รายการ (ย่อขนาดเล็กให้แล้ว)`);
      } else {
        showToast('err', 'ไม่พบรูปตรงกับบาร์โค้ดในฐานข้อมูลฟรี — กดค้นรูปในหน้าแก้ไขสินค้าทีละตัวได้ครับ');
      }
    } finally {
      setIsBulkFetchingPhotos(false);
      setBulkPhotoProgress('');
    }
  };

  const similarNameMatches = useMemo(() => {
    if (editingId) return [];
    const term = nameDraft.trim().toLowerCase();
    if (term.length < 2) return [];
    return products
      .filter(
        (p) =>
          p.isActive !== false &&
          p.name.toLowerCase().includes(term)
      )
      .slice(0, 3);
  }, [editingId, nameDraft, products]);

  const legacyRenameTargets = useMemo(() => {
    const targets: { id: string; name: string }[] = [];
    products.forEach((p) => {
      const upgraded =
        FRIDGE_LEGACY_TO_BILINGUAL[p.name.trim().toLowerCase()];
      if (upgraded && upgraded !== p.name) {
        targets.push({ id: p.id, name: upgraded });
      }
    });
    return targets;
  }, [products]);

  const handleDismissBilingualBanner = () => {
    setHideBilingualBanner(true);
    try {
      localStorage.setItem('swanhill_pos_hide_bilingual_banner_v1', '1');
    } catch {
      // Ignore storage errors
    }
  };

  const handleUpgradeBilingualNames = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline กรุณาต่อเน็ตก่อนอัปเดตชื่อสินค้า');
      return;
    }
    if (legacyRenameTargets.length === 0) return;
    setIsRenamingBilingual(true);
    try {
      const count = await batchRenamePosProducts(legacyRenameTargets);
      showToast(
        'ok',
        `เพิ่มชื่อภาษาอังกฤษกำกับให้แล้ว ${count} รายการ (บาร์โค้ด/ราคาเดิมยังอยู่ครบ)`
      );
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'อัปเดตชื่อสินค้าไม่สำเร็จ'
      );
    } finally {
      setIsRenamingBilingual(false);
    }
  };

  // Multi-source free barcode lookup (Open Food / Beauty / Products Facts)
  const handleLookupBarcode = async (codeOverride?: string) => {
    const targetCode = (codeOverride ?? barcodeInputRef.current?.value ?? '').trim();
    if (!targetCode) return;
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถค้นหาชื่อสินค้าออนไลน์ได้');
      return;
    }
    setIsLookingUp(true);
    setLookupNotFoundCode(null);
    setLookupSourceHint(null);
    try {
      const result = await lookupBarcodeMultiSource(targetCode);
      const foundName = result?.name?.trim();
      if (result && foundName) {
        if (nameInputRef.current && !nameInputRef.current.value.trim()) {
          nameInputRef.current.value = foundName;
          setNameDraft(foundName);
        }
        if (!editingId && result.suggestedCategory) {
          setCategory(result.suggestedCategory);
        }
        if (!editingId && result.suggestedUnit) {
          setUnit(result.suggestedUnit);
        }
        setLookupNotFoundCode(null);
        setLookupSourceHint(`พบจาก ${result.source}`);
        showToast('ok', `พบสินค้า (${result.source}): ${foundName}`);
      } else {
        setLookupNotFoundCode(targetCode);
        setLookupSourceHint(null);
        showToast('err', 'ไม่พบในฐานข้อมูลฟรี — กดถ่ายรูปหน้าซองให้ AI อ่าน หรือค้นใน Google ได้เลย');
      }
    } finally {
      setIsLookingUp(false);
    }
  };

  const openAiKeyModal = () => {
    setAiKeyInput(geminiApiKey);
    setShowAiKeyText(false);
    setIsAiKeyModalOpen(true);
  };

  const handleSaveAiKey = async (nextKey: string) => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถบันทึก Gemini API Key ได้');
      return;
    }
    setIsSavingAiKey(true);
    try {
      const trimmed = nextKey.trim();
      await savePosAiApiKey(trimmed, userName);
      setIsAiKeyModalOpen(false);
      if (trimmed) {
        showToast('ok', 'บันทึก Gemini API Key แล้ว กดถ่ายรูปหน้าซองได้เลย');
      } else {
        showToast('ok', 'ลบ Gemini API Key ออกจากระบบแล้ว');
      }
    } catch {
      showToast('err', 'บันทึก Gemini API Key ไม่สำเร็จ');
    } finally {
      setIsSavingAiKey(false);
    }
  };

  const handleTriggerAiPhoto = () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถใช้ AI อ่านฉลากได้');
      return;
    }
    if (!geminiApiKey.trim()) {
      openAiKeyModal();
      return;
    }
    photoInputRef.current?.click();
  };

  const handleAiPhotoSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsAnalyzingPhoto(true);
    setLookupSourceHint(null);
    if (!imageDataUrl) {
      compressProductThumbnail(file)
        .then((thumb) => setImageDataUrl(thumb))
        .catch(() => {});
    }
    try {
      const result = await identifyProductFromImage(file, geminiApiKey);
      if (nameInputRef.current) {
        nameInputRef.current.value = result.name;
      }
      if (result.suggestedCategory) {
        setCategory(result.suggestedCategory);
      }
      if (result.suggestedUnit) {
        setUnit(result.suggestedUnit);
      }
      if (
        !editingId &&
        result.detectedBarcode &&
        barcodeInputRef.current &&
        !barcodeInputRef.current.value.trim()
      ) {
        barcodeInputRef.current.value = result.detectedBarcode;
        setBarcodeQuery(result.detectedBarcode);
      }
      setLookupNotFoundCode(null);
      setLookupSourceHint('อ่านฉลากด้วย AI สำเร็จ');
      showToast('ok', `AI อ่านฉลากสำเร็จ: ${result.name}`);
      window.setTimeout(() => priceInputRef.current?.focus(), 80);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'อ่านฉลากสินค้าไม่สำเร็จ กรุณาลองถ่ายใหม่อีกครั้ง';
      showToast('err', msg);
      if (msg.includes('API Key')) {
        openAiKeyModal();
      }
    } finally {
      setIsAnalyzingPhoto(false);
    }
  };

  const handleProductThumbSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressProductThumbnail(file);
      setImageDataUrl(compressed);
      showToast('ok', 'เพิ่มรูปสินค้าแล้ว (ย่อขนาดประหยัดพื้นที่ให้อัตโนมัติ)');
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'เพิ่มรูปสินค้าไม่สำเร็จ'
      );
    }
  };

  const handleSearchOnlineImages = async () => {
    if (!isOnline) {
      showToast('err', 'กำลัง Offline ไม่สามารถค้นรูปจากอินเทอร์เน็ตได้');
      return;
    }
    const queryName = (nameInputRef.current?.value ?? nameDraft).trim();
    const queryCode = (barcodeInputRef.current?.value ?? barcodeQuery).trim();
    if (!queryName && !queryCode) {
      showToast('err', 'กรุณากรอกชื่อสินค้าหรือบาร์โค้ดก่อนค้นรูป');
      return;
    }
    setIsSearchingOnlineImages(true);
    try {
      const results = await searchProductImagesOnline(queryName, queryCode);
      setOnlineImageCandidates(results);
      if (results.length === 0) {
        showToast(
          'err',
          'ไม่พบรูปในฐานข้อมูลฟรี — กด "เปิด Google หารูป" แล้วคัดลอกรูปมากด "วางรูป" ได้เลย'
        );
      }
    } finally {
      setIsSearchingOnlineImages(false);
    }
  };

  const handleSelectOnlineImage = async (imgUrl: string) => {
    setIsApplyingOnlineImage(true);
    try {
      const thumb = await compressImageUrlToThumbnail(imgUrl);
      setImageDataUrl(thumb);
      setOnlineImageCandidates([]);
      showToast('ok', 'ใส่รูปสินค้าแล้ว (ย่อไฟล์เล็กให้เรียบร้อย)');
    } catch {
      showToast('err', 'โหลดรูปนี้ไม่สำเร็จ ลองเลือกรูปอื่นหรือถ่ายรูปเองครับ');
    } finally {
      setIsApplyingOnlineImage(false);
    }
  };

  const handlePasteImageFromClipboard = async () => {
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
        showToast('err', 'เบราว์เซอร์นี้ไม่รองรับปุ่มวางรูป — กด Ctrl+V หรือกด "เลือกรูป" แทนได้ครับ');
        return;
      }
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], 'pasted.jpg', { type: imgType });
          const compressed = await compressProductThumbnail(file);
          setImageDataUrl(compressed);
          showToast('ok', 'วางรูปสินค้าเรียบร้อย (ย่อไฟล์เล็กให้อัตโนมัติ)');
          return;
        }
      }
      showToast('err', 'ยังไม่มีรูปภาพในคลิปบอร์ด — กดค้างที่รูปใน Google แล้วเลือก "คัดลอกรูปภาพ" ก่อน');
    } catch {
      showToast('err', 'อ่านรูปจากคลิปบอร์ดไม่สำเร็จ — ลองกด Ctrl+V หรือเซฟรูปแล้วกด "เลือกรูป" ครับ');
    }
  };

  const handleFormPaste = async (e: React.ClipboardEvent<HTMLFormElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    try {
      const compressed = await compressProductThumbnail(file);
      setImageDataUrl(compressed);
      showToast('ok', 'วางรูปสินค้าเรียบร้อย (ย่อไฟล์เล็กให้อัตโนมัติ)');
    } catch {
      showToast('err', 'ไม่สามารถวางรูปนี้ได้');
    }
  };

  const openNewForm = (prefillBarcode = '') => {
    setEditingId(undefined);
    setFormDefaults({ barcode: prefillBarcode, name: '', price: '', minStock: '5' });
    setBarcodeQuery(prefillBarcode.trim());
    setNameDraft('');
    setLinkSearch('');
    setPackBarcodeInput('');
    setPackSizeInput('');
    setPackPriceInput('');
    setInlineStockInput('');
    setInlineCostInput('');
    setInlineFundingSource('unpaid_capital');
    setInlineLenderName('');
    setImageDataUrl('');
    setOnlineImageCandidates([]);
    setLookupNotFoundCode(null);
    setLookupSourceHint(null);
    setCategory(POS_CATEGORIES[0]);
    setUnit(POS_UNITS[0]);
    setIsQuickItem(!prefillBarcode);
    setFormKey((k) => k + 1);
    setIsFormOpen(true);
    if (prefillBarcode && isOnline) {
      void handleLookupBarcode(prefillBarcode);
    }
  };

  const openEditForm = (product: PosProduct) => {
    setEditingId(product.id);
    setFormDefaults({
      barcode: product.barcode || '',
      name: product.name,
      price: String(product.price),
      minStock: String(product.minStock ?? 5),
    });
    setBarcodeQuery((product.barcode || '').trim());
    setNameDraft(product.name);
    setPackBarcodeInput(product.packBarcode || '');
    setPackSizeInput(product.packSize ? String(product.packSize) : '');
    setPackPriceInput(product.packPrice ? String(product.packPrice) : '');
    setInlineStockInput(String(product.stockQty ?? 0));
    setInlineCostInput(product.costAvg > 0 ? String(product.costAvg) : '');
    setInlineFundingSource('unpaid_capital');
    setInlineLenderName('');
    setImageDataUrl(product.imageDataUrl || '');
    setOnlineImageCandidates([]);
    setLookupNotFoundCode(null);
    setLookupSourceHint(null);
    setCategory(product.category || POS_CATEGORIES[0]);
    setUnit(product.unit || POS_UNITS[0]);
    setIsQuickItem(product.isQuickItem);
    setFormKey((k) => k + 1);
    setIsFormOpen(true);
  };

  const handleCameraBarcodeScanned = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;

    if (scannerContext === 'pack_form') {
      setPackBarcodeInput(code);
      if (!packSizeInput) setPackSizeInput('6');
      showToast('ok', `สแกนบาร์โค้ดแพ็ก: ${code}`);
      return;
    }

    if (scannerContext === 'form') {
      if (barcodeInputRef.current) {
        barcodeInputRef.current.value = code;
      }
      setBarcodeQuery(code);
      showToast('ok', `สแกนบาร์โค้ด: ${code}`);
      if (isOnline) {
        void handleLookupBarcode(code);
      }
      window.setTimeout(() => nameInputRef.current?.focus(), 80);
      return;
    }

    const found = products.find(
      (p) => p.barcode === code || p.packBarcode === code || p.id === code
    );
    if (scannerContext === 'search') {
      // Stay in Product List tab when checking/searching products — do NOT jump to Stock In unexpectedly
      if (found) {
        setSearch(found.barcode || found.name);
        showToast('ok', `พบสินค้า: ${found.name} (คงเหลือ ${found.stockQty} ${found.unit})`);
      } else {
        openNewForm(code);
        showToast('ok', `ไม่พบบาร์โค้ด ${code} • เปิดฟอร์มเพิ่มสินค้าใหม่ให้แล้ว`);
      }
      return;
    }

    if (found) {
      setSelectedProductId(found.id);
      setSubTab('stock_in');
      showToast('ok', `เลือกสินค้าเพื่อรับเข้า: ${found.name}`);
    } else {
      setSubTab('list');
      openNewForm(code);
      showToast('ok', `ไม่พบบาร์โค้ด ${code} • เปิดฟอร์มเพิ่มสินค้าใหม่ให้แล้ว`);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const raw = normalizeThaiBarcodeInput(search);
    if (!raw) return;
    if (raw !== search.trim()) {
      setSearch(raw);
    }
    const found = products.find(
      (p) => p.barcode === raw || p.packBarcode === raw || p.id === raw
    );
    if (found) {
      showToast('ok', `พบสินค้า: ${found.name} (คงเหลือ ${found.stockQty} ${found.unit})`);
    } else {
      openNewForm(raw);
    }
  };

  // Global USB / Bluetooth HID barcode scanner on Products & Stock-In pages
  const isProductsModalOpen = Boolean(
    isFormOpen ||
      isCsvOpen ||
      Boolean(scannerContext) ||
      deleteTarget ||
      isBulkDeleteConfirmOpen ||
      isAiKeyModalOpen ||
      isSimilarDupModalOpen
  );

  useHardwareBarcodeScanner({
    enabled: !isProductsModalOpen,
    onScan: (code) => {
      const found = products.find(
        (p) => p.barcode === code || p.packBarcode === code || p.id === code
      );
      if (subTab === 'stock_in') {
        if (found) {
          setSelectedProductId(found.id);
          setStockBarcodeInput('');
          showToast('ok', `เลือกสินค้าเพื่อรับเข้า: ${found.name}`);
        } else {
          setSubTab('list');
          openNewForm(code);
          showToast('ok', `ไม่พบบาร์โค้ด ${code} • เปิดฟอร์มเพิ่มสินค้าใหม่ให้แล้ว`);
        }
        return;
      }
      if (found) {
        setSearch(found.barcode || found.name);
        showToast(
          'ok',
          `พบสินค้า: ${found.name} (คงเหลือ ${found.stockQty} ${found.unit})`
        );
      } else {
        openNewForm(code);
        showToast('ok', `ไม่พบบาร์โค้ด ${code} • เปิดฟอร์มเพิ่มสินค้าใหม่ให้แล้ว`);
      }
    },
  });

  const handleSaveProduct = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const rawBarcode = (barcodeInputRef.current?.value ?? String(formData.get('barcode') ?? '')).trim();
    const rawName = (nameInputRef.current?.value ?? String(formData.get('name') ?? '')).trim();
    const rawPrice = (priceInputRef.current?.value ?? String(formData.get('price') ?? '')).trim();
    const rawMinStock = (minStockInputRef.current?.value ?? String(formData.get('minStock') ?? '')).trim();
    const minStockNum = rawMinStock === '' ? 5 : Math.max(0, Math.floor(Number(rawMinStock) || 0));

    if (!rawName) {
      showToast('err', 'กรุณากรอกชื่อสินค้า');
      nameInputRef.current?.focus();
      return;
    }
    const priceNum = Number(rawPrice);
    if (rawPrice === '' || Number.isNaN(priceNum) || priceNum < 0) {
      showToast('err', 'กรุณากรอกราคาขายที่ถูกต้อง');
      priceInputRef.current?.focus();
      return;
    }
    if (rawBarcode) {
      const sanitized = sanitizeDocId(rawBarcode);
      const duplicate = products.find(
        (p) =>
          p.id !== editingId &&
          (p.barcode === rawBarcode || p.id === sanitized)
      );
      if (duplicate) {
        showToast(
          'err',
          duplicate.isActive === false
            ? 'บาร์โค้ดนี้ถูกปิดการขายอยู่ สามารถกด "แสดงสินค้าที่ปิดขาย" เพื่อเปิดขายอีกครั้ง'
            : `บาร์โค้ดนี้ถูกใช้กับ "${duplicate.name}" อยู่แล้ว`
        );
        return;
      }
    }
    const cleanPackBarcode = packBarcodeInput.trim();
    if (cleanPackBarcode) {
      const dupPack = products.find(
        (p) =>
          p.id !== editingId &&
          (p.barcode === cleanPackBarcode ||
            p.packBarcode === cleanPackBarcode ||
            p.id === sanitizeDocId(cleanPackBarcode))
      );
      if (dupPack) {
        showToast(
          'err',
          `บาร์โค้ดแพ็กนี้ถูกใช้กับ "${dupPack.name}" อยู่แล้ว`
        );
        return;
      }
    }
    setIsSavingProduct(true);
    try {
      const prevStock = editingProduct?.stockQty ?? 0;
      const autoClearStarOnNewBarcode =
        Boolean(rawBarcode) && (!editingProduct || !editingProduct.barcode);
      const saved = await savePosProduct({
        existingId: editingId,
        barcode: rawBarcode || undefined,
        packBarcode: cleanPackBarcode,
        packSize: cleanPackBarcode ? Math.max(2, Math.floor(Number(packSizeInput) || 6)) : 0,
        packPrice: cleanPackBarcode ? Math.max(0, Number(packPriceInput) || 0) : 0,
        imageDataUrl,
        name: rawName,
        category,
        price: priceNum,
        minStock: minStockNum,
        unit,
        isQuickItem: autoClearStarOnNewBarcode ? false : isQuickItem,
      });
      const stockSuffix = await applyInlineStockChange(
        {
          ...saved,
          stockQty: prevStock,
          costAvg: editingProduct?.costAvg ?? 0,
        },
        prevStock
      );
      setIsFormOpen(false);
      showToast(
        'ok',
        `${editingId ? 'อัปเดตสินค้าเรียบร้อย' : 'เพิ่มสินค้าใหม่เรียบร้อย'}${stockSuffix}`
      );
    } catch (err) {
      console.error('[POS] save product error:', err);
      showToast('err', 'บันทึกสินค้าไม่สำเร็จ');
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      const res = await deleteOrArchivePosProduct(deleteTarget.id);
      setDeleteTarget(null);
      setIsFormOpen(false);
      setEditingId(undefined);
      if (res.mode === 'deleted') {
        showToast('ok', 'ลบสินค้าออกจากฐานข้อมูลเรียบร้อย');
      } else {
        showToast('ok', 'ซ่อน/ปิดการขายสินค้าเรียบร้อย (เก็บประวัติเดิมไว้ครบ)');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ลบสินค้าไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleStockBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = normalizeStrictBarcodeField(stockBarcodeInput);
    if (!code) return;
    const found = products.find(
      (p) => p.barcode === code || p.packBarcode === code || p.id === code
    );
    if (found) {
      setSelectedProductId(found.id);
      setStockBarcodeInput('');
    } else {
      showToast('err', `ไม่พบบาร์โค้ด ${code} กรุณาเพิ่มสินค้าก่อน`);
      setSubTab('list');
      openNewForm(code);
    }
  };

  // Live Moving Average Cost Calculation Preview
  const stockCalc = useMemo(() => {
    const addedQty =
      stockMode === 'pack'
        ? Math.max(0, (Number(packCount) || 0) * (Number(itemsPerPack) || 0))
        : Math.max(0, Number(unitQty) || 0);
    const totalCost =
      stockMode === 'pack'
        ? Math.max(0, Number(totalPackCost) || 0)
        : Math.max(0, addedQty * (Number(unitCostInput) || 0));
    const unitCost = addedQty > 0 ? totalCost / addedQty : 0;

    const oldStock = round2(selectedProduct?.stockQty || 0);
    const positiveOldStock = Math.max(0, oldStock);
    const oldCost = Math.max(0, selectedProduct?.costAvg || 0);
    const newStock = round2(oldStock + addedQty);
    const costBaseQty = round2(positiveOldStock + addedQty);
    const newCostAvg =
      costBaseQty > 0
        ? round2((positiveOldStock * oldCost + addedQty * unitCost) / costBaseQty)
        : round2(unitCost);

    return {
      addedQty: round2(addedQty),
      unitCost: round2(unitCost),
      totalCost: round2(totalCost),
      oldStock,
      oldCost,
      newStock,
      newCostAvg,
    };
  }, [stockMode, packCount, itemsPerPack, totalPackCost, unitQty, unitCostInput, selectedProduct]);

  const handleReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      showToast(
        'err',
        'กำลัง Offline ไม่สามารถรับของเข้าได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน'
      );
      return;
    }
    if (!selectedProduct) {
      showToast('err', 'กรุณาเลือกสินค้า');
      return;
    }
    if (stockCalc.addedQty <= 0) {
      showToast('err', 'กรุณากรอกจำนวนรับเข้ามากกว่า 0');
      return;
    }
    if (
      stockPaymentSource === 'unpaid_capital' &&
      stockCalc.totalCost > 0 &&
      !stockCapitalLender.trim()
    ) {
      showToast('err', 'กรุณาระบุชื่อเจ้าหนี้ทุนก่อนบันทึกรับของเข้า');
      return;
    }

    setIsReceiving(true);
    try {
      const packNote =
        stockMode === 'pack'
          ? `${packCount} แพ็ก x ${itemsPerPack} ${selectedProduct.unit} (รวม ฿${stockCalc.totalCost.toLocaleString()})`
          : undefined;

      const res = await receiveStockIn({
        productId: selectedProduct.id,
        addedQty: stockCalc.addedQty,
        unitCost: stockCalc.unitCost,
        paymentSource: stockPaymentSource,
        capitalLenderName:
          stockPaymentSource === 'unpaid_capital'
            ? stockCapitalLender.trim()
            : undefined,
        packNote,
        note: stockNote.trim() || undefined,
        userName,
      });

      setUnitQty('');
      setUnitCostInput('');
      setTotalPackCost('');
      setStockNote('');
      showToast(
        'ok',
        `รับเข้าเรียบร้อย • คงเหลือ ${res.newStock} ${selectedProduct.unit} • ทุนเฉลี่ย ฿${res.newCostAvg.toFixed(2)}`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'รับของเข้าไม่สำเร็จ';
      showToast('err', msg);
    } finally {
      setIsReceiving(false);
    }
  };

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const personalCareLegacyIds = useMemo(
    () =>
      products
        .filter((p) => p.category === 'ของใช้ส่วนตัว')
        .map((p) => p.id),
    [products]
  );

  const handleMigratePersonalCategory = async () => {
    if (!isOnline || personalCareLegacyIds.length === 0) return;
    setIsMigratingPersonalCat(true);
    try {
      const count = await batchUpdatePosProductCategory(
        personalCareLegacyIds,
        'ของใช้'
      );
      if (categoryFilter === 'ของใช้ส่วนตัว') setCategoryFilter('ของใช้');
      showToast('ok', `เปลี่ยนหมวด "ของใช้ส่วนตัว" → "ของใช้" แล้ว ${count} รายการ`);
    } catch {
      showToast('err', 'เปลี่ยนหมวดหมู่ไม่สำเร็จ');
    } finally {
      setIsMigratingPersonalCat(false);
    }
  };

  const handleBulkQuickToggle = async (isQuick: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setIsUpdatingBulkQuick(true);
    try {
      const count = await bulkSetPosQuickItemFlag(ids, isQuick);
      setSelectedIds(new Set());
      setIsSelectMode(false);
      showToast(
        'ok',
        isQuick
          ? `ปักหมุดเป็นปุ่มลัดหน้าขายแล้ว ${count} รายการ`
          : `เอาออกจากปุ่มลัดหน้าขายแล้ว ${count} รายการ`
      );
    } catch {
      showToast('err', 'อัปเดตสถานะปุ่มลัดไม่สำเร็จ');
    } finally {
      setIsUpdatingBulkQuick(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    const targets = products.filter((p) => selectedIds.has(p.id));
    if (targets.length === 0) return;
    setIsBulkDeleting(true);
    try {
      const res = await bulkDeleteOrArchivePosProducts(targets);
      setIsBulkDeleteConfirmOpen(false);
      setSelectedIds(new Set());
      setIsSelectMode(false);
      const parts: string[] = [];
      if (res.deletedCount > 0) parts.push(`ลบจริง ${res.deletedCount}`);
      if (res.archivedCount > 0) parts.push(`ปิดการขาย ${res.archivedCount}`);
      showToast('ok', `จัดการเรียบร้อย (${parts.join(' • ')})`);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'ลบสินค้าหลายรายการไม่สำเร็จ'
      );
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const handleExportProductsCsv = () => {
    const headers = [
      'บาร์โค้ด',
      'ชื่อสินค้า',
      'หมวดหมู่',
      'หน่วยนับ',
      'ราคาขาย',
      'ต้นทุนเฉลี่ย',
      'สต็อกตั้งต้น',
      'บาร์โค้ดแพ็ก',
      'ชิ้นต่อแพ็ก',
      'ราคาแพ็ก',
    ];
    const rows = [
      headers,
      ...activeProducts.map((p) => [
        p.barcode || '',
        p.name,
        p.category,
        p.unit,
        String(p.price),
        String(p.costAvg),
        String(p.stockQty),
        p.packBarcode || '',
        p.packSize ? String(p.packSize) : '',
        p.packPrice ? String(p.packPrice) : '',
      ]),
    ];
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
    link.download = `swanhill-products-backup-${formatLocalDate(new Date())}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('ok', `ส่งออกสำรองสินค้า ${activeProducts.length} รายการเป็น CSV แล้ว`);
  };

  return (
    <div className="space-y-4 font-['Prompt'] pb-24 md:pb-10">
      {/* Top Sub-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <PosSegmentedControl<'list' | 'stock_in'>
          options={[
            { value: 'list', label: `รายการสินค้า (${activeProducts.length})`, icon: <Box className="w-4 h-4" /> },
            { value: 'stock_in', label: 'รับของเข้า / คำนวณทุนเฉลี่ย', icon: <PackagePlus className="w-4 h-4" /> },
          ]}
          value={subTab}
          onChange={setSubTab}
          size="md"
        />

        {subTab === 'list' && (
          <div className="flex flex-wrap items-center gap-2 relative">
            <button
              type="button"
              onClick={() => openNewForm('')}
              className="h-11 px-5 rounded-full bg-[#D97706] hover:bg-[#B45309] active:scale-[0.98] text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-xs shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มสินค้าใหม่</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCsvOpen(true)}
              className="h-11 px-4 rounded-full bg-white hover:bg-[#F2F4F7] text-[#334155] border border-black/[0.08] text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
            >
              <Upload className="w-4 h-4" />
              <span>นำเข้า / วางรายการ</span>
            </button>
            {isSelectMode && (
              <button
                type="button"
                onClick={() => {
                  setIsSelectMode(false);
                  setSelectedIds(new Set());
                }}
                className="h-11 px-4 rounded-full bg-[#b4232c] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
                <span>ยกเลิกเลือก</span>
              </button>
            )}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsToolsMenuOpen((v) => !v)}
                className={`h-11 px-3.5 rounded-full border text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors ${
                  isToolsMenuOpen
                    ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]'
                    : 'bg-white hover:bg-[#F2F4F7] text-[#334155] border-black/[0.08]'
                }`}
                title="เครื่องมือจัดการสินค้า (ลบหลายตัว, ปิดดาว, ตรวจซ้ำ, สำรองข้อมูล)"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>จัดการ</span>
              </button>

              {isToolsMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsToolsMenuOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-64 rounded-2xl bg-white border border-black/[0.08] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.22)] py-1.5 z-50 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setIsSelectMode((prev) => {
                          if (prev) setSelectedIds(new Set());
                          return !prev;
                        });
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#1d1d1f] font-medium cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4 text-[#b4232c] shrink-0" />
                      <span>
                        {isSelectMode ? 'ยกเลิกโหมดเลือกลบ' : 'เลือกหลายรายการเพื่อลบ'}
                      </span>
                    </button>

                    {activeProducts.length >= 2 && (
                      <button
                        type="button"
                        disabled={!isOnline || isRunningAiDupScan}
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          void handleRunAiDuplicateScan();
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#1d1d1f] font-medium cursor-pointer disabled:opacity-45"
                      >
                        {isRunningAiDupScan ? (
                          <Loader2 className="w-4 h-4 text-[#6D28D9] animate-spin shrink-0" />
                        ) : (
                          <Sparkles className="w-4 h-4 text-[#6D28D9] shrink-0" />
                        )}
                        <span>
                          {isRunningAiDupScan
                            ? 'AI กำลังตรวจซ้ำ...'
                            : 'ให้ AI ตรวจสินค้าชื่อซ้ำทั้งร้าน'}
                        </span>
                      </button>
                    )}

                    {snackSachetUnitIds.length > 0 && (
                      <button
                        type="button"
                        disabled={!isOnline || isMigratingSnackUnit}
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          void handleMigrateSnackUnitToPack();
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#1d1d1f] font-medium cursor-pointer disabled:opacity-45"
                      >
                        <Box className="w-4 h-4 text-[#EA580C] shrink-0" />
                        <span>
                          {isMigratingSnackUnit
                            ? 'กำลังเปลี่ยนหน่วย...'
                            : `เปลี่ยนหน่วย "ซอง" → "ห่อ" ทั้งหมด (${snackSachetUnitIds.length})`}
                        </span>
                      </button>
                    )}

                    {starredWithBarcodeProducts.length > 0 && (
                      <button
                        type="button"
                        disabled={!isOnline || isUpdatingBulkQuick}
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          void handleBulkClearStars('barcoded_only');
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#1d1d1f] font-medium cursor-pointer disabled:opacity-45"
                      >
                        <Star className="w-4 h-4 text-[#D97706] shrink-0" />
                        <span>
                          ปิดดาวตัวที่มีบาร์โค้ดแล้ว ({starredWithBarcodeProducts.length})
                        </span>
                      </button>
                    )}

                    {starredActiveProducts.length > 0 && (
                      <button
                        type="button"
                        disabled={!isOnline || isUpdatingBulkQuick}
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          void handleBulkClearStars('all');
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#475467] font-medium cursor-pointer disabled:opacity-45"
                      >
                        <Star className="w-4 h-4 text-[#94A3B8] shrink-0" />
                        <span>
                          ปิดดาวปุ่มลัดทั้งหมด ({starredActiveProducts.length})
                        </span>
                      </button>
                    )}

                    {barcodedProductsWithoutPhoto.length > 0 && (
                      <button
                        type="button"
                        disabled={!isOnline || isBulkFetchingPhotos}
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          void handleBulkFetchOnlinePhotos();
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#1d1d1f] font-medium cursor-pointer disabled:opacity-45"
                      >
                        {isBulkFetchingPhotos ? (
                          <Loader2 className="w-4 h-4 text-[#2563EB] animate-spin shrink-0" />
                        ) : (
                          <Globe className="w-4 h-4 text-[#2563EB] shrink-0" />
                        )}
                        <span>
                          {isBulkFetchingPhotos
                            ? `กำลังดึงรูป ${bulkPhotoProgress}...`
                            : `ดึงรูปฟรีจากบาร์โค้ด (${barcodedProductsWithoutPhoto.length})`}
                        </span>
                      </button>
                    )}

                    <div className="my-1 border-t border-black/[0.06]" />

                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        handleExportProductsCsv();
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#1d1d1f] font-medium cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#16A34A] shrink-0" />
                      <span>สำรองรายการสินค้า (CSV)</span>
                    </button>

                    {archivedProducts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsToolsMenuOpen(false);
                          setShowArchived((prev) => !prev);
                          setShowLowStockOnly(false);
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#F2F4F7] flex items-center gap-2.5 text-[#475467] font-medium cursor-pointer"
                      >
                        <RotateCcw className="w-4 h-4 text-[#64748B] shrink-0" />
                        <span>
                          {showArchived
                            ? `ซ่อนสินค้าที่ปิดขาย (${archivedProducts.length})`
                            : `ดูสินค้าที่ปิดขาย (${archivedProducts.length})`}
                        </span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* LIST SUB-TAB */}
      {subTab === 'list' && (
        <div className="space-y-4">
          {/* 1-Tap Upgrade Legacy Thai-Only Names to Bilingual Thai + English */}
          {!hideBilingualBanner && legacyRenameTargets.length > 0 && (
            <div className="rounded-2xl bg-gradient-to-r from-[#EFF6FF] to-[#DBEAFE] border border-[#93C5FD] p-4 shadow-[0_2px_12px_-4px_rgba(37,99,235,0.18)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#1E3A8A] inline-flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 shrink-0 text-[#2563EB]" />
                  <span>เพิ่มชื่อภาษาอังกฤษกำกับให้สินค้าเดิม ({legacyRenameTargets.length} รายการ)</span>
                </p>
                <p className="text-xs text-[#1E3A8A]/80 mt-0.5">
                  เช่น Coca-Cola, LEO, Chang, Schweppes, SPY, Oishi — ค้นหาได้ทั้งไทยและอังกฤษ (ไม่ทับบาร์โค้ด/ราคาที่ลงไว้แล้ว)
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={!isOnline || isRenamingBilingual}
                  onClick={() => void handleUpgradeBilingualNames()}
                  className="h-10 px-4 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] active:scale-[0.98] text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-45 shadow-sm inline-flex items-center justify-center gap-1.5"
                >
                  {isRenamingBilingual ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>กำลังอัปเดต...</span>
                    </>
                  ) : (
                    <span>เพิ่มชื่ออังกฤษ ({legacyRenameTargets.length})</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDismissBilingualBanner}
                  title="ซ่อนกล่องนี้"
                  className="w-9 h-9 rounded-full bg-white/80 hover:bg-white text-[#1E3A8A] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {/* Search / Barcode Scan Bar */}
          <div className="bg-white rounded-2xl border border-black/[0.04] p-3.5 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.08)] flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#667085] absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(normalizeThaiBarcodeInput(e.target.value))}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="ค้นหาชื่อ หรือบาร์โค้ด..."
                  className="w-full h-11 pl-10 pr-4 rounded-full bg-[#F2F4F7] focus:bg-white border border-transparent focus:border-[#2563EB]/40 text-sm text-[#1d1d1f] placeholder-[#667085] outline-none transition-all"
                />
              </div>
              <button
                type="button"
                onClick={() => setScannerContext('search')}
                className="h-11 px-4 rounded-full bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                title="สแกนบาร์โค้ดเพื่อเช็กสินค้าหรือเพิ่มสินค้าใหม่"
              >
                <Camera className="w-4 h-4" />
                <span>สแกนเช็กของ</span>
              </button>
            </div>

            {archivedProducts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowArchived((prev) => !prev);
                  setShowLowStockOnly(false);
                }}
                className={`h-11 px-4 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer transition-colors shrink-0 ${
                  showArchived
                    ? 'bg-[#1d1d1f] text-[#fbfbfd]'
                    : 'bg-[#f2f2f7] text-[#6e6e73] hover:text-[#1d1d1f]'
                }`}
              >
                {showArchived
                  ? `ซ่อนสินค้าที่ปิดขาย (${archivedProducts.length})`
                  : `แสดงสินค้าที่ปิดขาย (${archivedProducts.length})`}
              </button>
            )}
          </div>

          {/* 1-Tap Quick Cleanup Bar (Visible ONLY when ซอง units or embedded XX บ. prices exist) */}
          {(snackSachetUnitIds.length > 0 || priceInNameTargets.length > 0) && (
            <div className="rounded-2xl bg-[#FFF7ED] border border-[#FDBA74]/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs font-semibold text-[#9A3412]">
                จัดระเบียบข้อมูลเดิมให้ตรงมาตรฐาน:
                {snackSachetUnitIds.length > 0 && ` หน่วย "ซอง" ${snackSachetUnitIds.length} ตัว`}
                {snackSachetUnitIds.length > 0 && priceInNameTargets.length > 0 && ' • '}
                {priceInNameTargets.length > 0 && ` มีเลขราคาติดในชื่อ ${priceInNameTargets.length} ตัว`}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {snackSachetUnitIds.length > 0 && (
                  <button
                    type="button"
                    disabled={!isOnline || isMigratingSnackUnit}
                    onClick={() => void handleMigrateSnackUnitToPack()}
                    className="h-8 px-3.5 rounded-full bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                  >
                    {isMigratingSnackUnit
                      ? 'กำลังเปลี่ยนหน่วย...'
                      : `เปลี่ยน "ซอง" → "ห่อ" ทั้งหมด (${snackSachetUnitIds.length})`}
                  </button>
                )}
                {priceInNameTargets.length > 0 && (
                  <button
                    type="button"
                    disabled={!isOnline || isCleaningPriceNames}
                    onClick={() => void handleCleanPriceInNames()}
                    className="h-8 px-3.5 rounded-full bg-white hover:bg-[#FFEDD5] text-[#9A3412] border border-[#FDBA74] text-xs font-bold cursor-pointer disabled:opacity-45"
                  >
                    {isCleaningPriceNames
                      ? 'กำลังล้างชื่อ...'
                      : `ลบราคาออกจากชื่อ (${priceInNameTargets.length})`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 1-Tap Merge Legacy "ของใช้ส่วนตัว" -> "ของใช้" */}
          {personalCareLegacyIds.length > 0 && (
            <div className="rounded-2xl bg-[#F3ECFF] border border-[#C4B5FD] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs font-semibold text-[#5B21B6]">
                พบสินค้าหมวดเดิม "ของใช้ส่วนตัว" {personalCareLegacyIds.length} รายการ — กดปุ่มเดียวรวมเป็นหมวด "ของใช้" ได้เลย
              </p>
              <button
                type="button"
                disabled={!isOnline || isMigratingPersonalCat}
                onClick={() => void handleMigratePersonalCategory()}
                className="h-8 px-3.5 rounded-full bg-[#6D28D9] hover:bg-[#5B21B6] text-white text-xs font-bold cursor-pointer disabled:opacity-45 shrink-0"
              >
                {isMigratingPersonalCat
                  ? 'กำลังเปลี่ยน...'
                  : `เปลี่ยนเป็น "ของใช้" (${personalCareLegacyIds.length})`}
              </button>
            </div>
          )}

          {/* One-Tap Duplicate Name Cleanup Banner (Exact + Similar Names) */}
          {(duplicateProductsToRemove.length > 0 ||
            similarDuplicateGroups.length > 0) && (
            <div className="rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <p className="text-xs text-[#991B1B] font-medium">
                {similarDuplicateGroups.length > 0 ? (
                  <>
                    พบสินค้าชื่อซ้ำ / สะกดคล้ายกัน{' '}
                    <strong className="font-bold">
                      {similarDuplicateGroups.length} กลุ่ม
                    </strong>{' '}
                    (เช่น สะกดไทย-อังกฤษต่างกันนิดหน่อย) — กดดูแล้วเลือกเก็บเฉพาะตัวจริงได้เลย
                  </>
                ) : (
                  <>
                    พบสินค้าชื่อซ้ำกันเป๊ะในร้าน{' '}
                    <strong className="font-bold">
                      {duplicateProductsToRemove.length} ตัว
                    </strong>
                  </>
                )}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {similarDuplicateGroups.length > 0 && (
                  <button
                    type="button"
                    disabled={!isOnline || isCleaningDuplicates}
                    onClick={openSimilarDuplicateModal}
                    className="h-8 px-3.5 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      ตรวจและลบตัวซ้ำ ({similarDuplicateGroups.length} กลุ่ม)
                    </span>
                  </button>
                )}
                {duplicateProductsToRemove.length > 0 && (
                  <button
                    type="button"
                    disabled={!isOnline || isCleaningDuplicates}
                    onClick={() => void handleCleanupDuplicateNames()}
                    className="h-8 px-3 rounded-full bg-white hover:bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] text-xs font-semibold cursor-pointer disabled:opacity-45"
                  >
                    ลบเฉพาะตัวซ้ำเป๊ะ ({duplicateProductsToRemove.length})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Barcode & Category Filter Bar */}
          <div className="bg-white rounded-2xl border border-black/[0.04] p-3 shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)] space-y-2 tabular-nums">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setBarcodeFilter('all')}
                className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  barcodeFilter === 'all'
                    ? 'bg-[#1d1d1f] text-white'
                    : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]'
                }`}
              >
                ทั้งหมด ({activeProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setBarcodeFilter('no_barcode')}
                className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  barcodeFilter === 'no_barcode'
                    ? 'bg-[#DC2626] text-white shadow-2xs'
                    : 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] hover:bg-[#FEE2E2]'
                }`}
              >
                ยังไม่มีบาร์โค้ด ({filterCounts.noBarcode})
              </button>
              <button
                type="button"
                onClick={() => setBarcodeFilter('has_barcode')}
                className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  barcodeFilter === 'has_barcode'
                    ? 'bg-[#16A34A] text-white shadow-2xs'
                    : 'bg-[#edf8f0] text-[#1d6f3a] border border-[#248a3d]/20 hover:bg-[#dff2e5]'
                }`}
              >
                มีบาร์โค้ดแล้ว ({filterCounts.hasBarcode})
              </button>
              {filterCounts.noPrice > 0 && (
                <button
                  type="button"
                  onClick={() => setBarcodeFilter('no_price')}
                  className={`h-8 px-3 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    barcodeFilter === 'no_price'
                      ? 'bg-[#b4232c] text-white shadow-2xs'
                      : 'bg-[#fdeff0] text-[#b4232c] border border-[#d70015]/20 hover:bg-[#fbdcdf]'
                  }`}
                >
                  ยังไม่ตั้งราคา ฿0 ({filterCounts.noPrice})
                </button>
              )}
            </div>

            {filterCounts.byCategory.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-black/[0.05]">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  className={`h-7 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                    categoryFilter === 'all'
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]'
                  }`}
                >
                  ทุกหมวดหมู่
                </button>
                {filterCounts.byCategory.map(([catName, cnt]) => (
                  <button
                    key={catName}
                    type="button"
                    onClick={() => setCategoryFilter(catName)}
                    className={`h-7 px-2.5 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                      categoryFilter === catName
                        ? 'bg-[#2563EB] text-white'
                        : 'bg-[#F2F4F7] text-[#475467] hover:bg-[#E4E7EC]'
                    }`}
                  >
                    {catName} ({cnt})
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Low Stock Alert & LINE Shopping List Bar */}
          {lowStockProducts.length > 0 && (
            <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-[#9a5b00]">
                <ShoppingBag className="w-4 h-4 shrink-0" />
                <span>
                  มีสินค้าใกล้หมด / หมดแล้ว{' '}
                  <strong className="font-bold">{lowStockProducts.length} รายการ</strong>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowLowStockOnly((prev) => !prev);
                    setShowArchived(false);
                  }}
                  className={`h-8 px-3 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                    showLowStockOnly
                      ? 'bg-[#9a5b00] text-white'
                      : 'bg-white text-[#9a5b00] border border-[#d97706]/30 hover:bg-[#fefaf0]'
                  }`}
                >
                  {showLowStockOnly ? 'แสดงสินค้าทั้งหมด' : 'ดูเฉพาะของใกล้หมด'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyShoppingList()}
                  className="h-8 px-3 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกลิสต์ซื้อของส่ง LINE</span>
                </button>
              </div>
            </div>
          )}

          {/* Add / Edit Product Popup Modal */}
          {isFormOpen && (
            <div
              className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={() => {
                if (!isSavingProduct) setIsFormOpen(false);
              }}
            >
              <form
                key={formKey}
                onSubmit={handleSaveProduct}
                onPaste={(e) => void handleFormPaste(e)}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-2xl bg-[#fbfbfd] rounded-t-[28px] sm:rounded-[28px] border border-black/[0.08] p-5 pb-7 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto"
              >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#1d1d1f]">
                  {editingId ? 'แก้ไขข้อมูลสินค้า' : 'เพิ่มสินค้าใหม่'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#6e6e73] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 1-Tap Bind Scanned Barcode to an Existing No-Barcode Product (zero re-typing!) */}
              {!editingId && hasBarcodeInput && hasAnyUnlinkedExistingProduct && (
                <div className="rounded-2xl bg-[#EEF5FF] border border-[#93C5FD] p-3.5 space-y-2">
                  <p className="text-xs font-bold text-[#1E3A8A]">
                    ผูกบาร์โค้ดนี้เข้ากับสินค้าเดิมที่ยังไม่มีบาร์โค้ด (ไม่ต้องพิมพ์ชื่อใหม่)
                  </p>
                  <div className="relative">
                    <input
                      type="text"
                      value={linkSearch}
                      onChange={(e) => setLinkSearch(e.target.value)}
                      placeholder="พิมพ์หาชื่อเดิม เช่น เลย์, lay, ปูไทย, โค้ก, leo..."
                      className="w-full h-9 pl-3.5 pr-8 rounded-full bg-white border border-[#93C5FD] text-xs text-[#1d1d1f] outline-none"
                    />
                    {linkSearch && (
                      <button
                        type="button"
                        onClick={() => setLinkSearch('')}
                        className="w-6 h-6 rounded-full hover:bg-black/5 flex items-center justify-center text-[#6e6e73] absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                        aria-label="ล้างคำค้นหา"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#93C5FD]/30 bg-white rounded-xl border border-[#93C5FD]/40">
                    {unlinkedExistingProducts.length === 0 ? (
                      <p className="py-3 text-center text-[11px] text-[#667085]">
                        ไม่พบ "{linkSearch.trim()}" ในรายการที่ยังไม่มีบาร์โค้ด
                      </p>
                    ) : (
                      unlinkedExistingProducts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          disabled={isBindingExisting}
                          onClick={() => void handleBindBarcodeToExisting(p)}
                          className="w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 hover:bg-[#EEF5FF] cursor-pointer disabled:opacity-50"
                        >
                          <span className="font-medium text-[#1d1d1f] truncate">
                            {p.name}
                            {p.price > 0 ? ` (฿${p.price})` : ''}
                          </span>
                          <span className="px-2.5 py-0.5 rounded-full bg-[#2563EB] text-white text-[11px] font-bold shrink-0">
                            ผูกทันที
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    บาร์โค้ด (เว้นว่างได้สำหรับสินค้าไม่มีบาร์โค้ด)
                  </label>
                  <div className="flex gap-2">
                    <input
                      ref={barcodeInputRef}
                      name="barcode"
                      type="text"
                      defaultValue={formDefaults.barcode}
                      onInput={(e) => {
                        const fixed = normalizeStrictBarcodeField(e.currentTarget.value);
                        if (fixed !== e.currentTarget.value) {
                          e.currentTarget.value = fixed;
                        }
                        setBarcodeQuery(fixed);
                        if (lookupNotFoundCode) setLookupNotFoundCode(null);
                      }}
                      onKeyDown={(e) => {
                        if (
                          interceptBarcodeInputKeyDown(e, (nextVal) => {
                            setBarcodeQuery(nextVal.trim());
                            if (lookupNotFoundCode) setLookupNotFoundCode(null);
                          })
                        ) {
                          return;
                        }
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (isOnline && e.currentTarget.value.trim()) {
                            void handleLookupBarcode();
                          }
                          nameInputRef.current?.focus();
                        }
                      }}
                      placeholder="เช่น 8851959132012"
                      className="flex-1 min-w-0 h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-black/15 text-sm font-mono text-[#1d1d1f] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setScannerContext('form')}
                      className="h-10 px-3.5 rounded-full bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                      title="สแกนบาร์โค้ดด้วยกล้อง"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">สแกน</span>
                    </button>
                    <button
                      type="button"
                      disabled={isLookingUp || !hasBarcodeInput}
                      onClick={() => void handleLookupBarcode()}
                      className="h-10 px-4 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#6e6e73]" />
                      <span>{isLookingUp ? 'กำลังค้น...' : 'ดึงชื่ออัตโนมัติ'}</span>
                    </button>
                  </div>

                  {/* AI Photo Reader + Google Search Helper Bar */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isAnalyzingPhoto}
                      onClick={handleTriggerAiPhoto}
                      className="h-10 px-4 rounded-full bg-[#5856D6] hover:bg-[#4B49B8] active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-xs transition-all"
                      title="ถ่ายรูปหน้าซองหรือขวดสินค้าให้ AI อ่านชื่อและปริมาณอัตโนมัติ"
                    >
                      {isAnalyzingPhoto ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>AI กำลังอ่านฉลาก...</span>
                        </>
                      ) : (
                        <>
                          <ImagePlus className="w-4 h-4" />
                          <span>ถ่ายรูปหน้าซองให้ AI อ่านชื่อ</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={openAiKeyModal}
                      className={`h-10 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        geminiApiKey
                          ? 'bg-[#edf8f0] hover:bg-[#dff2e5] text-[#1d6f3a]'
                          : 'bg-[#fff6e5] hover:bg-[#fdeccb] text-[#9a5b00]'
                      }`}
                      title="ตั้งค่า Gemini API Key ส่วนตัวของร้าน"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{geminiApiKey ? 'ตั้งค่า AI' : 'ยังไม่ใส่ Key'}</span>
                    </button>

                    {hasBarcodeInput && !lookupNotFoundCode && (
                      <a
                        href={`https://www.google.com/search?q=${encodeURIComponent(
                          barcodeQuery.trim()
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-10 px-3.5 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] text-[#1d1d1f] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-[#6e6e73]" />
                        <span>ค้นใน Google</span>
                      </a>
                    )}

                    {lookupSourceHint && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#edf8f0] text-[#1d6f3a] text-[11px] font-medium">
                        <Check className="w-3 h-3" />
                        <span>{lookupSourceHint}</span>
                      </span>
                    )}
                  </div>

                  {lookupNotFoundCode && (
                    <div className="mt-2.5 rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9a5b00]">
                      <span>
                        ไม่พบบาร์โค้ด <strong className="font-mono">{lookupNotFoundCode}</strong> ใน 3 ฐานฟรี (Food/Beauty/Products)
                      </span>
                      <a
                        href={`https://www.google.com/search?q=${encodeURIComponent(lookupNotFoundCode)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3 rounded-full bg-white hover:bg-[#fefaf0] text-[#9a5b00] border border-[#d97706]/30 font-semibold inline-flex items-center gap-1.5 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>ค้นใน Google</span>
                      </a>
                    </div>
                  )}

                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handleAiPhotoSelected(e)}
                    className="hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    ชื่อสินค้า *
                  </label>
                  <input
                    ref={nameInputRef}
                    name="name"
                    type="text"
                    required
                    defaultValue={formDefaults.name}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="เช่น โค้ก 325 มล. (Coca-Cola)"
                    className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-black/15 text-sm text-[#1d1d1f] outline-none"
                  />
                  {similarNameMatches.length > 0 && (
                    <div className="mt-2 rounded-2xl bg-[#FFF7ED] border border-[#FDBA74] px-3 py-2 space-y-1.5">
                      <p className="text-[11px] font-semibold text-[#9A3412]">
                        พบสินค้าชื่อคล้ายกันในร้านแล้ว (แตะเพื่อแก้ไขแทนการสร้างซ้ำ):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {similarNameMatches.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => openEditForm(m)}
                            className="px-2.5 py-1 rounded-full bg-white hover:bg-[#FFEDD5] border border-[#FDBA74] text-[11px] font-medium text-[#9A3412] cursor-pointer text-left"
                          >
                            {m.name} {m.price > 0 ? `(฿${m.price})` : ''}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    ราคาขาย (บาท) *
                  </label>
                  <input
                    ref={priceInputRef}
                    name="price"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    defaultValue={formDefaults.price}
                    placeholder="0"
                    className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-black/15 text-sm font-medium text-[#1d1d1f] outline-none tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">หมวดหมู่</label>
                  <PosSelect
                    value={category}
                    onChange={setCategory}
                    options={POS_CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">หน่วยนับ</label>
                  <PosSelect
                    value={unit}
                    onChange={setUnit}
                    options={POS_UNITS.map((u) => ({ value: u, label: u }))}
                  />
                </div>

                {/* Product Photo Thumbnail Picker (compressed ~8KB JPEG, free on Spark plan & offline-safe) */}
                <div className="sm:col-span-2 rounded-2xl bg-[#F8FAFC] border border-black/[0.07] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="w-16 h-16 rounded-2xl bg-white border border-black/[0.08] overflow-hidden flex items-center justify-center shrink-0 shadow-2xs">
                      {imageDataUrl ? (
                        <img
                          src={imageDataUrl}
                          alt="รูปสินค้า"
                          className="w-full h-full object-contain bg-white"
                        />
                      ) : (
                        <ImagePlus className="w-6 h-6 text-[#94A3B8]" />
                      )}
                    </div>
                    <div className="flex-1 min-w-[200px] space-y-1.5">
                      <p className="text-xs font-semibold text-[#1d1d1f]">
                        รูปสินค้า (ย่อไฟล์เล็ก ~8KB อัตโนมัติ แค่พอเห็นชัดไม่หยิบผิดตัว)
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={`https://www.google.com/search?tbm=isch&q=${encodeURIComponent(
                            `${(nameDraft || barcodeQuery || 'สินค้าไทย').trim()} makro OR 7-eleven OR png`
                          )}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-3 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>หารูปออฟฟิเชียล (Google)</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handlePasteImageFromClipboard()}
                          className="h-8 px-3 rounded-full bg-[#EEF5FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border border-[#93C5FD] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          title="กดค้างคัดลอกรูปสวยจาก Google แล้วกดปุ่มนี้วางได้เลย"
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          <span>วางรูป</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => thumbCameraInputRef.current?.click()}
                          className="h-8 px-3 rounded-full bg-white hover:bg-[#F2F4F7] text-[#1d1d1f] border border-black/[0.1] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>ถ่ายรูป</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => thumbGalleryInputRef.current?.click()}
                          className="h-8 px-3 rounded-full bg-white hover:bg-[#F2F4F7] text-[#1d1d1f] border border-black/[0.1] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>เลือกรูป</span>
                        </button>
                        <button
                          type="button"
                          disabled={!isOnline || isSearchingOnlineImages}
                          onClick={() => void handleSearchOnlineImages()}
                          className="h-8 px-3 rounded-full bg-[#F2F4F7] hover:bg-[#E4E7EC] text-[#475467] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                          title="ค้นรูปจากฐานข้อมูลสาธารณะฟรี Open Food Facts"
                        >
                          {isSearchingOnlineImages ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Globe className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {isSearchingOnlineImages ? 'กำลังหา...' : 'ค้นรูปฟรี'}
                          </span>
                        </button>
                        {imageDataUrl && (
                          <button
                            type="button"
                            onClick={() => setImageDataUrl('')}
                            className="h-8 px-3 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] text-xs font-semibold cursor-pointer"
                          >
                            ลบรูป
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {onlineImageCandidates.length > 0 && (
                    <div className="pt-2 border-t border-black/[0.06] space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[#475467]">
                        <span className="font-semibold">
                          แตะเลือกรูปที่ตรงกับสินค้า (ย่อไฟล์เล็กให้อัตโนมัติ):
                        </span>
                        <button
                          type="button"
                          onClick={() => setOnlineImageCandidates([])}
                          className="text-[#667085] hover:text-[#1d1d1f] cursor-pointer"
                        >
                          ปิด
                        </button>
                      </div>
                      <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                        {onlineImageCandidates.map((cand) => (
                          <button
                            key={cand.imageUrl}
                            type="button"
                            disabled={isApplyingOnlineImage}
                            onClick={() => void handleSelectOnlineImage(cand.imageUrl)}
                            className="group rounded-xl bg-white border border-black/[0.08] hover:border-[#0D9488] p-1.5 flex flex-col items-center gap-1 cursor-pointer transition-all disabled:opacity-50"
                            title={cand.title}
                          >
                            <img
                              src={cand.imageUrl}
                              alt={cand.title}
                              className="w-12 h-12 object-contain rounded-lg"
                            />
                            <span className="text-[10px] text-[#475467] line-clamp-1 w-full text-center">
                              {cand.title}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <input
                    ref={thumbCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handleProductThumbSelected(e)}
                    className="hidden"
                  />
                  <input
                    ref={thumbGalleryInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleProductThumbSelected(e)}
                    className="hidden"
                  />
                </div>

                {/* Inline Stock Count + Cost Right Here (Zero Screen Switching!) */}
                <div className="sm:col-span-2 rounded-2xl bg-[#ECFDF3] border border-[#BBF7D0] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#166534]">
                      จำนวนสต็อกในร้านตอนนี้ (ใส่ตรงนี้ได้เลย ไม่ต้องสลับหน้า)
                    </p>
                    {editingProduct && (
                      <span className="text-[11px] font-semibold text-[#15803D] bg-white px-2.5 py-0.5 rounded-full border border-[#BBF7D0] tabular-nums">
                        สต็อกเดิม: {editingProduct.stockQty} {editingProduct.unit}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-[#166534] mb-0.5">
                        จำนวนที่มีจริง ({unit})
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        value={inlineStockInput}
                        onChange={(e) => setInlineStockInput(e.target.value)}
                        placeholder={editingProduct ? String(editingProduct.stockQty) : 'เช่น 12'}
                        className="w-full h-10 px-3.5 rounded-full bg-white border border-[#86EFAC] focus:border-[#16A34A] text-sm font-bold text-[#1d1d1f] outline-none tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#166534] mb-0.5">
                        ต้นทุนต่อชิ้น (บาท — ไม่รู้เว้นว่างได้)
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={inlineCostInput}
                        onChange={(e) => setInlineCostInput(e.target.value)}
                        placeholder={
                          editingProduct && editingProduct.costAvg > 0
                            ? String(editingProduct.costAvg)
                            : '0'
                        }
                        className="w-full h-10 px-3.5 rounded-full bg-white border border-[#86EFAC] focus:border-[#16A34A] text-sm font-semibold text-[#1d1d1f] outline-none tabular-nums"
                      />
                    </div>
                  </div>
                  {inlineStockInput.trim() !== '' &&
                    Number(inlineStockInput) > (editingProduct?.stockQty ?? 0) &&
                    (Number(inlineCostInput) > 0 ||
                      (inlineCostInput.trim() === '' &&
                        (editingProduct?.costAvg ?? 0) > 0)) && (
                      <div className="pt-2 border-t border-[#BBF7D0] space-y-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-semibold text-[#166534]">แหล่งเงินที่ซื้อล็อตนี้:</span>
                          {(
                            [
                              ['unpaid_capital', 'ยังไม่หักเงิน (ทุนลงเพิ่ม)'],
                              ['cash', 'เงินสดในเก๊ะ'],
                              ['transfer', 'บัญชีร้าน'],
                            ] as const
                          ).map(([val, lbl]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setInlineFundingSource(val)}
                              className={`h-7 px-2.5 rounded-full font-semibold cursor-pointer ${
                                inlineFundingSource === val
                                  ? 'bg-[#166534] text-white'
                                  : 'bg-white text-[#166534] border border-[#86EFAC]'
                              }`}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                        {inlineFundingSource === 'unpaid_capital' && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="text"
                              value={inlineLenderName}
                              onChange={(e) => setInlineLenderName(e.target.value)}
                              placeholder={`ชื่อเจ้าหนี้ทุน (เว้นว่าง = "${
                                loans[0]?.lenderName || 'ทุนร้านตั้งต้น'
                              }")`}
                              className="flex-1 min-w-[180px] h-8 px-3 rounded-full bg-white border border-[#86EFAC] text-xs text-[#1d1d1f] outline-none"
                            />
                            {loans.slice(0, 3).map((l) => (
                              <button
                                key={l.id}
                                type="button"
                                onClick={() => setInlineLenderName(l.lenderName)}
                                className={`h-7 px-2.5 rounded-full text-[11px] font-semibold cursor-pointer ${
                                  inlineLenderName === l.lenderName
                                    ? 'bg-[#166534] text-white'
                                    : 'bg-white text-[#166534] border border-[#86EFAC]'
                                }`}
                              >
                                {l.lenderName}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                </div>

                {/* Optional Pack / Case Barcode (cuts single-unit stock automatically when scanned) */}
                <div className="sm:col-span-2 rounded-2xl bg-[#F8FAFC] border border-black/[0.07] p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-[#1d1d1f]">
                    บาร์โค้ดแพ็ก / ยกลัง (ไม่บังคับ — ยิงแล้วตัดสต็อกขวดเดี่ยวอัตโนมัติ)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="sm:col-span-3 flex gap-2">
                      <input
                        type="text"
                        value={packBarcodeInput}
                        onKeyDown={(e) => {
                          interceptBarcodeInputKeyDown(e, setPackBarcodeInput);
                        }}
                        onChange={(e) =>
                          setPackBarcodeInput(normalizeStrictBarcodeField(e.target.value))
                        }
                        placeholder="บาร์โค้ดหน้าแพ็ก/ลัง (เช่น แพ็ก 6 ขวด)"
                        className="flex-1 min-w-0 h-10 px-4 rounded-full bg-white border border-black/[0.08] text-sm font-mono text-[#1d1d1f] outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setScannerContext('pack_form')}
                        className="h-10 px-3.5 rounded-full bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Camera className="w-3.5 h-3.5" />
                        <span>สแกนแพ็ก</span>
                      </button>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#6e6e73] mb-0.5">
                        จำนวนชิ้นต่อแพ็ก
                      </label>
                      <input
                        type="number"
                        inputMode="numeric"
                        min="2"
                        value={packSizeInput}
                        onChange={(e) => setPackSizeInput(e.target.value)}
                        placeholder="เช่น 6 หรือ 12"
                        className="w-full h-9 px-3.5 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#1d1d1f] outline-none tabular-nums"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[#6e6e73] mb-0.5">
                        ราคาขายยกแพ็ก (บาท — เว้นว่างจะคิดราคาชิ้น × จำนวน)
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.5"
                        value={packPriceInput}
                        onChange={(e) => setPackPriceInput(e.target.value)}
                        placeholder="เช่น 55"
                        className="w-full h-9 px-3.5 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#1d1d1f] outline-none tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                    จุดเตือนของใกล้หมด (ใส่ 0 = ไม่ต้องเตือน)
                  </label>
                  <input
                    ref={minStockInputRef}
                    name="minStock"
                    type="number"
                    min="0"
                    step="1"
                    defaultValue={formDefaults.minStock}
                    placeholder="5"
                    className="w-full sm:w-44 h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-black/15 text-sm font-medium text-[#1d1d1f] outline-none tabular-nums"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  role="switch"
                  aria-checked={isQuickItem}
                  onClick={() => setIsQuickItem(!isQuickItem)}
                  className="inline-flex items-center gap-2.5 text-xs font-medium text-[#1d1d1f] cursor-pointer"
                >
                  <span
                    className={`w-9 h-5 rounded-full p-0.5 transition-colors inline-flex items-center ${
                      isQuickItem ? 'bg-[#1d1d1f] justify-end' : 'bg-black/15 justify-start'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                  </span>
                  <span>แสดงเป็นปุ่มลัดหน้าขาย (ของไม่มีบาร์โค้ด)</span>
                </button>

                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  {editingId && editingProduct && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(editingProduct)}
                      className="h-9 px-4 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] border border-[#d70015]/15 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>ลบสินค้า</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="h-9 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProduct}
                    className="h-10 px-5 rounded-full bg-[#28A745] hover:bg-[#218838] text-white text-sm font-bold cursor-pointer disabled:opacity-50 shadow-xs"
                  >
                    {isSavingProduct ? 'กำลังบันทึก...' : 'บันทึกสินค้า'}
                  </button>
                </div>
              </div>
              </form>
            </div>
          )}

          {/* Bulk Select & Delete Toolbar */}
          {isSelectMode && (
            <div className="rounded-2xl bg-[#fdeff0] border border-[#d70015]/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-bold text-[#b4232c]">
                  เลือกแล้ว {selectedIds.size} รายการ
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      new Set(
                        filteredProducts
                          .filter((p) => p.price === 0)
                          .map((p) => p.id)
                      )
                    )
                  }
                  className="h-7 px-2.5 rounded-full bg-white hover:bg-[#fff5f5] text-[#b4232c] border border-[#d70015]/20 text-[11px] font-semibold cursor-pointer"
                >
                  เลือกเฉพาะราคา ฿0
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(new Set(filteredProducts.map((p) => p.id)))
                  }
                  className="h-7 px-2.5 rounded-full bg-white hover:bg-[#fff5f5] text-[#1d1d1f] border border-black/[0.08] text-[11px] font-medium cursor-pointer"
                >
                  เลือกทั้งหมด ({filteredProducts.length})
                </button>
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="h-7 px-2.5 rounded-full bg-white text-[#6e6e73] text-[11px] font-medium cursor-pointer"
                  >
                    ล้างที่เลือก
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={selectedIds.size === 0 || !isOnline || isUpdatingBulkQuick}
                  onClick={() => void handleBulkQuickToggle(false)}
                  className="h-9 px-3.5 rounded-full bg-white hover:bg-[#fff6e5] text-[#9a5b00] border border-[#d97706]/30 text-xs font-bold cursor-pointer disabled:opacity-45 shrink-0"
                >
                  เอาออกจากปุ่มลัด
                </button>
                <button
                  type="button"
                  disabled={selectedIds.size === 0 || !isOnline}
                  onClick={() => setIsBulkDeleteConfirmOpen(true)}
                  className="h-9 px-4 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 shrink-0 shadow-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>ลบที่เลือก ({selectedIds.size})</span>
                </button>
              </div>
            </div>
          )}

          {/* Product List */}
          <div className="bg-white rounded-[26px] border border-[#D5D9E0] overflow-hidden shadow-[0_4px_20px_-8px_rgba(15,23,42,0.10)]">
            {filteredProducts.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Box className="w-8 h-8 text-[#86868b] mx-auto" />
                <p className="text-sm font-medium text-[#1d1d1f]">ยังไม่มีสินค้าในระบบ</p>
                <p className="text-xs text-[#86868b]">
                  กดปุ่ม "เพิ่มสินค้าใหม่" หรือยิงบาร์โค้ดในช่องค้นหาเพื่อเริ่มต้น
                </p>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {filteredProducts.map((p) => {
                  const profit = round2(p.price - p.costAvg);
                  const isArchived = p.isActive === false;
                  const isChecked = selectedIds.has(p.id);
                  const needsBarcodeAlert =
                    !isArchived &&
                    !(p.barcode && p.barcode.trim()) &&
                    shouldNormallyHaveBarcode(p);
                  return (
                    <div
                      key={p.id}
                      onClick={() => {
                        if (isSelectMode) toggleSelectId(p.id);
                      }}
                      className={`p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                        isSelectMode ? 'cursor-pointer' : ''
                      } ${
                        isChecked
                          ? 'bg-[#fdeff0]/60'
                          : isArchived
                          ? 'bg-[#f5f5f7]/50 opacity-80'
                          : needsBarcodeAlert
                          ? 'bg-[#FFF5F5]/80 hover:bg-[#FEE2E2]/55 border-l-4 border-l-[#EF4444]'
                          : 'hover:bg-[#f5f5f7]/60'
                      }`}
                    >
                      <div className="min-w-0 flex items-start gap-3">
                        {isSelectMode && (
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleSelectId(p.id)}
                            onClick={(e) => e.stopPropagation()}
                            className="w-5 h-5 mt-0.5 accent-[#b4232c] cursor-pointer shrink-0"
                          />
                        )}
                        {p.imageDataUrl ? (
                          <img
                            src={p.imageDataUrl}
                            alt={p.name}
                            className="w-12 h-12 rounded-xl object-contain p-0.5 border border-black/[0.08] bg-white shrink-0 shadow-2xs"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-[#F2F4F7] border border-black/[0.05] flex items-center justify-center text-[#98A2B3] shrink-0">
                            <Box className="w-5 h-5" />
                          </div>
                        )}
                        <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-sm font-semibold truncate ${isArchived ? 'text-[#6e6e73]' : 'text-[#1d1d1f]'}`}>
                            {p.name}
                          </span>
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#f2f2f7] text-[#6e6e73]">
                            {p.category}
                          </span>
                          {p.packBarcode && p.packSize && p.packSize >= 2 && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#EEF5FF] text-[#1D4ED8]">
                              แพ็ก x{p.packSize}
                              {p.packPrice ? ` • ฿${p.packPrice}` : ''}
                            </span>
                          )}
                          {isArchived && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-black/[0.08] text-[#6e6e73]">
                              ปิดการขาย
                            </span>
                          )}
                          {!isArchived && p.isQuickItem && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#fff6e5] text-[#9a5b00]">
                              ปุ่มลัด
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#86868b] tabular-nums">
                          {p.barcode ? (
                            <span className="font-mono">{p.barcode}</span>
                          ) : needsBarcodeAlert ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FEE2E2] text-[#DC2626] border border-[#FECACA] text-[11px] font-bold">
                              ยังไม่มีบาร์โค้ด
                            </span>
                          ) : (
                            <span className="font-mono">ไม่มีบาร์โค้ด</span>
                          )}
                          <span>
                            คงเหลือ{' '}
                            <strong
                              className={
                                p.stockQty <= 0
                                  ? 'text-[#b4232c]'
                                  : p.stockQty <= 5
                                  ? 'text-[#9a5b00]'
                                  : 'text-[#1d1d1f]'
                              }
                            >
                              {p.stockQty} {p.unit}
                            </strong>
                          </span>
                          <span>ทุนเฉลี่ย ฿{p.costAvg.toFixed(2)}</span>
                          <span className="text-[#1d6f3a]">กำไร/หน่วย ฿{profit.toFixed(2)}</span>
                        </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 tabular-nums" onClick={(e) => { if (isSelectMode) e.stopPropagation(); }}>
                        <span className="text-sm font-semibold text-[#1d1d1f] mr-1">
                          ฿{p.price.toLocaleString()}
                        </span>

                        {isArchived ? (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await updatePosProductFlags(p.id, { isActive: true });
                                showToast('ok', 'เปิดการขายสินค้าอีกครั้งแล้ว');
                              } catch {
                                showToast('err', 'เปิดการขายไม่สำเร็จ');
                              }
                            }}
                            className="h-8 px-3 rounded-full bg-[#edf8f0] hover:bg-[#dff2e5] text-[#1d6f3a] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>เปิดขายอีกครั้ง</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => void updatePosProductFlags(p.id, { isQuickItem: !p.isQuickItem })}
                              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                                p.isQuickItem
                                  ? 'bg-[#fff6e5] text-[#9a5b00]'
                                  : 'bg-[#f2f2f7] text-[#86868b] hover:text-[#1d1d1f]'
                              }`}
                              title="สลับปุ่มลัดหน้าขาย"
                            >
                              <Star className={`w-3.5 h-3.5 ${p.isQuickItem ? 'fill-current' : ''}`} />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setSelectedProductId(p.id);
                                setSubTab('stock_in');
                              }}
                              className="h-8 px-3 rounded-full bg-[#edf8f0] hover:bg-[#dff2e5] text-[#1d6f3a] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            >
                              <PackagePlus className="w-3.5 h-3.5" />
                              <span>รับเข้า</span>
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => openEditForm(p)}
                          className="w-9 h-9 rounded-full bg-[#eef5ff] hover:bg-[#dbeafe] text-[#1d4ed8] flex items-center justify-center cursor-pointer"
                          title="แก้ไขสินค้า"
                          aria-label="แก้ไขสินค้า"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
                          className="w-9 h-9 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] flex items-center justify-center cursor-pointer"
                          title="ลบหรือปิดการขายสินค้า"
                          aria-label="ลบสินค้า"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* STOCK IN SUB-TAB */}
      {subTab === 'stock_in' && (
        <form
          onSubmit={handleReceiveStock}
          className="bg-[#fbfbfd] rounded-[28px] border border-black/[0.06] p-5 shadow-[0_8px_30px_-16px_rgba(0,0,0,0.08)] space-y-4 max-w-2xl"
        >
          {!isOnline && (
            <div className="rounded-2xl bg-[#fff6e5] border border-[#d97706]/25 text-[#9a5b00] px-4 py-3 text-xs flex items-center gap-2.5">
              <WifiOff className="w-4 h-4 shrink-0" />
              <span>
                ขณะนี้กำลัง <strong>Offline</strong> — ระบบล็อกการรับของเข้าชั่วคราว กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนเพื่อคำนวณต้นทุนเฉลี่ยให้แม่นยำ
              </span>
            </div>
          )}

          {/* Barcode Quick Select */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                ยิงบาร์โค้ดเพื่อเลือกสินค้า (Enter)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={stockBarcodeInput}
                  onKeyDown={(e) => {
                    if (interceptBarcodeInputKeyDown(e, setStockBarcodeInput)) return;
                    handleStockBarcodeEnter(e);
                  }}
                  onChange={(e) =>
                    setStockBarcodeInput(normalizeStrictBarcodeField(e.target.value))
                  }
                  placeholder="ยิงบาร์โค้ดที่นี่..."
                  className="flex-1 min-w-0 h-11 px-4 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-black/15 text-sm font-mono outline-none"
                />
                <button
                  type="button"
                  onClick={() => setScannerContext('stock_in')}
                  className="h-11 px-4 rounded-full bg-[#D97706] hover:bg-[#B45309] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 shadow-xs"
                  title="สแกนบาร์โค้ดเพื่อรับของเข้า"
                >
                  <Camera className="w-4 h-4" />
                  <span className="hidden sm:inline">สแกนรับเข้า</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                หรือเลือกสินค้าจากรายการ *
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

          {/* Mode Toggle: Pack vs Unit */}
          <PosSegmentedControl<'pack' | 'unit'>
            options={[
              { value: 'pack', label: 'แตกแพ็ก / ยกลัง' },
              { value: 'unit', label: 'รับเป็นชิ้น' },
            ]}
            value={stockMode}
            onChange={setStockMode}
            size="md"
            fullWidth
          />

          {stockMode === 'pack' ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 tabular-nums">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จำนวนแพ็ก / ลัง
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={packCount}
                  onChange={(e) => setPackCount(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-medium outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  ชิ้นต่อแพ็ก / ลัง
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={itemsPerPack}
                  onChange={(e) => setItemsPerPack(e.target.value)}
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-medium outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  ราคาต้นทุนรวม (บาท)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={totalPackCost}
                  onChange={(e) => setTotalPackCost(e.target.value)}
                  placeholder="เช่น 120"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-medium outline-none"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 tabular-nums">
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  จำนวนชิ้นที่รับเข้า
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={unitQty}
                  onChange={(e) => setUnitQty(e.target.value)}
                  placeholder="เช่น 24"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-medium outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6e6e73] mb-1">
                  ต้นทุนต่อชิ้น (บาท)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={unitCostInput}
                  onChange={(e) => setUnitCostInput(e.target.value)}
                  placeholder="เช่น 10.50"
                  className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm font-medium outline-none"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#6e6e73]">
              แหล่งเงินที่จ่ายค่าสินค้า
            </label>
            <PosSegmentedControl<'cash' | 'transfer' | 'unpaid_capital'>
              options={[
                { value: 'cash', label: 'เงินสดในเก๊ะ' },
                { value: 'transfer', label: 'บัญชีร้าน' },
                { value: 'unpaid_capital', label: 'ยังไม่หักเงิน/ทุนลงเพิ่ม' },
              ]}
              value={stockPaymentSource}
              onChange={setStockPaymentSource}
              size="sm"
              fullWidth
            />
            <p className="text-[11px] text-[#86868b] px-1">
              {stockPaymentSource === 'cash'
                ? 'หักเงินสดออกจากเก๊ะ + หักจากเงินสดใน Wallet และสูตรปิดกะวันนี้'
                : stockPaymentSource === 'transfer'
                ? 'หักเงินจากบัญชีธนาคารร้านใน Wallet ให้สมดุลกับมูลค่าสต็อกที่เพิ่ม'
                : 'เพิ่มยอดเงินยืมลงทุนคู่กับมูลค่าสต็อกในธุรกรรมเดียวกัน (Net Worth คงเดิม 0.00 ไม่เด้งกำไรทิพย์)'}
            </p>

            {stockPaymentSource === 'unpaid_capital' && (
              <div className="rounded-2xl bg-[#f5f5f7] border border-black/[0.06] p-3 space-y-2">
                <label className="block text-xs font-medium text-[#1d1d1f]">
                  ชื่อเจ้าหนี้ทุน * (เลือกชื่อเดิมหรือพิมพ์ใหม่)
                </label>
                <input
                  type="text"
                  list="pos-stockin-lenders"
                  required={stockCalc.totalCost > 0}
                  value={stockCapitalLender}
                  onChange={(e) => setStockCapitalLender(e.target.value)}
                  placeholder="เช่น คิง, แม่, พ่อ"
                  className="w-full h-10 px-4 rounded-full bg-white border border-black/[0.08] text-sm text-[#1d1d1f] outline-none"
                />
                <datalist id="pos-stockin-lenders">
                  {loans.map((l) => (
                    <option key={l.id} value={l.lenderName} />
                  ))}
                </datalist>
                {loans.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {loans.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => setStockCapitalLender(l.lenderName)}
                        className={`h-7 px-3 rounded-full text-[11px] font-medium cursor-pointer transition-colors ${
                          stockCapitalLender.trim() === l.lenderName
                            ? 'bg-[#1d1d1f] text-white'
                            : 'bg-white text-[#6e6e73] border border-black/[0.08] hover:text-[#1d1d1f]'
                        }`}
                      >
                        {l.lenderName}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6e6e73] mb-1">
              หมายเหตุ (ถ้ามี)
            </label>
            <input
              type="text"
              value={stockNote}
              onChange={(e) => setStockNote(e.target.value)}
              placeholder="เช่น ซื้อจากแม็คโคร"
              className="w-full h-10 px-4 rounded-full bg-[#f2f2f7] focus:bg-white text-sm outline-none"
            />
          </div>

          {/* Moving Average Cost Live Preview */}
          {selectedProduct && (
            <div className="space-y-2">
              <div className="rounded-[22px] bg-[#f5f5f7] border border-black/[0.05] p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-center tabular-nums">
                <div>
                  <span className="text-[11px] text-[#86868b] block">รับเข้าเพิ่ม</span>
                  <span className="text-sm font-semibold text-[#1d6f3a]">
                    +{stockCalc.addedQty} {selectedProduct.unit}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#86868b] block">ทุนล็อตนี้/ชิ้น</span>
                  <span className="text-sm font-semibold text-[#1d1d1f]">
                    ฿{stockCalc.unitCost.toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#86868b] block">สต็อกเดิม → ใหม่</span>
                  <span className="text-sm font-semibold text-[#1d1d1f]">
                    {stockCalc.oldStock} → {stockCalc.newStock}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-[#86868b] block">ทุนเฉลี่ยเดิม → ใหม่</span>
                  <span className="text-sm font-semibold text-[#1d1d1f]">
                    ฿{stockCalc.oldCost.toFixed(2)} → ฿{stockCalc.newCostAvg.toFixed(2)}
                  </span>
                </div>
              </div>
              {selectedProduct.price > 0 && stockCalc.newCostAvg > selectedProduct.price && (
                <div className="rounded-2xl bg-[#fdeff0] border border-[#d70015]/20 px-4 py-2.5 text-xs text-[#b4232c] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>คำเตือน:</strong> ทุนเฉลี่ยใหม่ (฿{stockCalc.newCostAvg.toFixed(2)}) สูงกว่าราคาขายปัจจุบัน (฿{selectedProduct.price.toFixed(2)}) — อย่าลืมปรับราคาขายที่หน้าสินค้า
                  </span>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={!isOnline || isReceiving || !selectedProduct || stockCalc.addedQty <= 0}
            className="w-full h-13 rounded-full bg-[#28A745] hover:bg-[#218838] active:scale-[0.985] text-white text-base font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all shadow-sm"
          >
            {isReceiving ? 'กำลังบันทึกรับของเข้า...' : 'ยืนยันรับของเข้าและอัปเดตทุนเฉลี่ย'}
          </button>
        </form>
      )}

      {/* Delete / Archive Confirmation Modal */}
      {deleteTarget && (() => {
        const willArchiveHint =
          (deleteTarget.stockQty || 0) !== 0 || Boolean(deleteTarget.hasSold);
        return (
          <div
            className="fixed inset-0 z-[70] bg-black/35 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => {
              if (!isDeleting) setDeleteTarget(null);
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
                    {willArchiveHint ? 'ซ่อน / ปิดการขายสินค้า?' : 'ยืนยันการลบสินค้า?'}
                  </h3>
                  <p className="text-sm font-medium text-[#1d1d1f] break-words">
                    {deleteTarget.name}
                  </p>
                  <p className="text-xs text-[#6e6e73] tabular-nums">
                    {deleteTarget.barcode ? `บาร์โค้ด ${deleteTarget.barcode} • ` : ''}
                    คงเหลือ {deleteTarget.stockQty} {deleteTarget.unit}
                  </p>
                </div>
              </div>

              <div
                className={`rounded-2xl px-4 py-3 text-xs leading-relaxed ${
                  willArchiveHint
                    ? 'bg-[#fff6e5] text-[#9a5b00]'
                    : 'bg-[#f2f2f7] text-[#6e6e73]'
                }`}
              >
                {willArchiveHint
                  ? 'สินค้ารายการนี้ยังมีสต็อกคงเหลือหรือเคยมีการขายแล้ว ระบบจะซ่อน/ปิดการขายแทนการลบจริง เพื่อไม่ให้ประวัติบิลเก่าเสียหาย (สามารถกดเปิดขายอีกครั้งได้ภายหลัง)'
                  : 'ถ้ายังไม่เคยมีการขาย/ความเคลื่อนไหวสต็อก ระบบจะลบออกจากฐานข้อมูลจริง (หากพบประวัติย้อนหลัง ระบบจะซ่อน/ปิดการขายให้อัตโนมัติ)'}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setDeleteTarget(null)}
                  className="h-10 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => void handleConfirmDelete()}
                  className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  {isDeleting
                    ? 'กำลังดำเนินการ...'
                    : willArchiveHint
                    ? 'ยืนยันปิดการขาย'
                    : 'ยืนยันลบสินค้า'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Gemini API Key Setup Modal */}
      {isAiKeyModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isSavingAiKey) setIsAiKeyModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md bg-[#fbfbfd] rounded-[28px] border border-black/[0.08] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[#f2f0ff] text-[#5856D6] flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[#1d1d1f]">
                    ตั้งค่า AI อ่านฉลากสินค้า (Gemini)
                  </h3>
                  <p className="text-xs text-[#6e6e73]">
                    ใช้ถ่ายรูปหน้าซอง/ขวดไทยให้อ่านชื่ออัตโนมัติ
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSavingAiKey}
                onClick={() => setIsAiKeyModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#f2f2f7] hover:bg-black/[0.08] flex items-center justify-center text-[#6e6e73] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#f5f5f7] p-4 space-y-2 text-xs text-[#1d1d1f] leading-relaxed">
              <p className="font-semibold">วิธีรับ Gemini API Key ฟรี (ทำครั้งเดียว ~1 นาที):</p>
              <ol className="list-decimal list-inside space-y-1 text-[#6e6e73]">
                <li>
                  เปิด{' '}
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#5856D6] font-semibold underline inline-flex items-center gap-0.5"
                  >
                    Google AI Studio
                    <ExternalLink className="w-3 h-3" />
                  </a>{' '}
                  แล้วล็อกอินบัญชี Google
                </li>
                <li>กดปุ่ม Create API key และคัดลอกรหัสที่ขึ้นต้นด้วย AIza...</li>
                <li>นำมาวางในช่องด้านล่างแล้วกดบันทึก</li>
              </ol>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#6e6e73]">
                Gemini API Key
              </label>
              <div className="relative">
                <input
                  type={showAiKeyText ? 'text' : 'password'}
                  value={aiKeyInput}
                  onChange={(e) => setAiKeyInput(e.target.value)}
                  placeholder="AIza..."
                  autoComplete="off"
                  className="w-full h-11 pl-4 pr-11 rounded-full bg-[#f2f2f7] focus:bg-white border border-transparent focus:border-[#5856D6]/50 text-sm font-mono text-[#1d1d1f] outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowAiKeyText((prev) => !prev)}
                  className="w-9 h-9 rounded-full hover:bg-black/[0.06] flex items-center justify-center text-[#6e6e73] absolute right-1 top-1 cursor-pointer"
                  aria-label={showAiKeyText ? 'ซ่อน Key' : 'แสดง Key'}
                >
                  {showAiKeyText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-[11px] text-[#86868b] px-1">
                เก็บปลอดภัยในบัญชีร้าน Swan Hill ของคุณเท่านั้น ตั้งครั้งเดียวใช้ได้ครบทุกเครื่อง (คอม/iPad/มือถือ)
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {geminiApiKey ? (
                <button
                  type="button"
                  disabled={isSavingAiKey}
                  onClick={() => void handleSaveAiKey('')}
                  className="h-10 px-4 rounded-full bg-[#fdeff0] hover:bg-[#fbdcdf] text-[#b4232c] text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  ลบ Key
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSavingAiKey}
                  onClick={() => setIsAiKeyModalOpen(false)}
                  className="h-10 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isSavingAiKey || !aiKeyInput.trim()}
                  onClick={() => void handleSaveAiKey(aiKeyInput)}
                  className="h-10 px-5 rounded-full bg-[#5856D6] hover:bg-[#4B49B8] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {isSavingAiKey ? 'กำลังบันทึก...' : 'บันทึก Key'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {isBulkDeleteConfirmOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/40 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            if (!isBulkDeleting) setIsBulkDeleteConfirmOpen(false);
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
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[#1d1d1f]">
                  ลบสินค้าที่เลือก {selectedIds.size} รายการ?
                </h3>
                <p className="text-xs text-[#667085] leading-relaxed">
                  รายการที่ยังไม่เคยขายและสต็อกเป็น 0 จะถูกลบออกจากฐานข้อมูลทันที ส่วนรายการที่เคยขายแล้วระบบจะปิดการขายแทนเพื่อรักษาประวัติบิลเก่า
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() => setIsBulkDeleteConfirmOpen(false)}
                className="h-10 px-4 rounded-full bg-[#f2f2f7] text-[#1d1d1f] text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isBulkDeleting}
                onClick={() => void handleConfirmBulkDelete()}
                className="h-10 px-5 rounded-full bg-[#b4232c] hover:bg-[#991b22] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isBulkDeleting
                  ? 'กำลังลบ...'
                  : `ยืนยันลบ (${selectedIds.size} รายการ)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      <PosCsvImportModal
        isOpen={isCsvOpen}
        onClose={() => setIsCsvOpen(false)}
        existingProducts={products}
        loans={loans}
        isOnline={isOnline}
        userName={userName}
        geminiApiKey={geminiApiKey}
        onOpenAiKeySettings={openAiKeyModal}
        onImported={(summaryText) => showToast('ok', summaryText)}
      />

      {/* Camera Scanner (Single Mode) */}
      <PosCameraScanner
        isOpen={scannerContext !== null}
        mode="single"
        modeBadge={{
          label:
            scannerContext === 'stock_in'
              ? 'โหมดรับของเข้า'
              : 'โหมดสินค้า & เช็กของ',
          className: 'bg-[#D97706] text-white',
        }}
        title={
          scannerContext === 'pack_form'
            ? 'สแกนบาร์โค้ดหน้าแพ็ก/ลัง'
            : scannerContext === 'form'
            ? 'สแกนบาร์โค้ดเพื่อกรอกสินค้า'
            : scannerContext === 'stock_in'
            ? 'สแกนบาร์โค้ดเพื่อรับของเข้า'
            : 'สแกนเช็กสินค้า / เพิ่มสินค้าใหม่'
        }
        onClose={() => setScannerContext(null)}
        onScanSingle={handleCameraBarcodeScanned}
      />

      {/* Similar-Name Duplicate Review & Cleanup Modal */}
      {isSimilarDupModalOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => {
            if (!isCleaningDuplicates) setIsSimilarDupModalOpen(false);
          }}
        >
          <div
            className="w-full sm:max-w-2xl bg-white rounded-t-[28px] sm:rounded-[28px] border border-black/[0.08] p-5 shadow-2xl flex flex-col max-h-[90dvh] space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2 shrink-0">
              <div>
                <h3 className="text-base font-bold text-[#1d1d1f]">
                  ตรวจรายการสินค้าชื่อคล้ายกัน ({mergedDuplicateGroups.length} กลุ่ม)
                </h3>
                <p className="text-xs text-[#667085] mt-0.5">
                  เพื่อความปลอดภัย ระบบจะติ๊กลบอัตโนมัติเฉพาะตัวที่ชื่อซ้ำเป๊ะเท่านั้น — ตัวที่ชื่อคล้ายกันจะตั้งไว้เป็น "เก็บไว้" ให้แตะเลือกเองครับ
                </p>
              </div>
              <button
                type="button"
                disabled={isCleaningDuplicates}
                onClick={() => setIsSimilarDupModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#F2F4F7] flex items-center justify-center text-[#475467] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-0.5">
              {mergedDuplicateGroups.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#667085]">
                  ไม่พบสินค้าชื่อซ้ำหรือคล้ายกันในร้านแล้วครับ
                </div>
              ) : (
                mergedDuplicateGroups.map((group, gIdx) => (
                <div
                  key={group.map((p) => p.id).join('-')}
                  className="rounded-2xl bg-[#F8FAFC] border border-black/[0.07] p-3 space-y-2"
                >
                  <p className="text-[11px] font-bold text-[#475467]">
                    กลุ่มที่ {gIdx + 1} ({group.length} รายการคล้ายกัน)
                  </p>
                  <div className="space-y-1.5">
                    {group.map((p, idx) => {
                      const markedRemove = similarRemoveIds.has(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSimilarRemoveIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(p.id)) next.delete(p.id);
                              else next.add(p.id);
                              return next;
                            });
                          }}
                          className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2.5 cursor-pointer ${
                            markedRemove
                              ? 'bg-[#FEF2F2] border-[#FECACA]'
                              : 'bg-white border-[#BBF7D0]'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-xs font-bold ${
                                  markedRemove
                                    ? 'text-[#991B1B] line-through'
                                    : 'text-[#1d1d1f]'
                                }`}
                              >
                                {p.name}
                              </span>
                              {idx === 0 && !markedRemove && (
                                <span className="px-2 py-0.5 rounded-full bg-[#ECFDF3] text-[#15803D] text-[10px] font-bold">
                                  แนะนำเก็บตัวนี้
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#667085] tabular-nums">
                              {p.barcode ? `บาร์โค้ด ${p.barcode}` : 'ไม่มีบาร์โค้ด'} •
                              ขาย ฿{p.price} • สต็อก {p.stockQty} {p.unit}
                              {p.costAvg > 0 ? ` • ทุน ฿${p.costAvg}` : ''}
                            </p>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                              markedRemove
                                ? 'bg-[#DC2626] text-white'
                                : 'bg-[#ECFDF3] text-[#15803D]'
                            }`}
                          >
                            {markedRemove ? 'จะลบทิ้ง' : 'เก็บไว้'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/[0.06] shrink-0">
              <span className="text-xs font-semibold text-[#475467] tabular-nums">
                เลือกจะลบ{' '}
                <strong className="text-[#DC2626]">{similarRemoveIds.size}</strong>{' '}
                รายการ
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isCleaningDuplicates}
                  onClick={() => setIsSimilarDupModalOpen(false)}
                  className="h-10 px-4 rounded-full bg-[#F2F4F7] text-xs font-semibold text-[#1d1d1f] cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isCleaningDuplicates || similarRemoveIds.size === 0}
                  onClick={() => void handleConfirmDeleteSimilarDuplicates()}
                  className="h-10 px-5 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                >
                  {isCleaningDuplicates
                    ? 'กำลังลบ...'
                    : `ยืนยันลบตัวซ้ำ (${similarRemoveIds.size})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Apple Minimal Capsule Notification */}
      <PosDynamicCapsule toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
};
