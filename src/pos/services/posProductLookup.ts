import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { POS_CATEGORIES, POS_UNITS } from '../types';

export type LookupSource =
  | 'Open Food Facts'
  | 'Open Beauty Facts'
  | 'Open Products Facts'
  | 'AI อ่านฉลาก';

export interface BarcodeLookupResult {
  name: string;
  brand?: string;
  quantity?: string;
  source: LookupSource;
  suggestedCategory?: string;
  suggestedUnit?: string;
  detectedBarcode?: string;
  imageUrl?: string;
}

export interface OnlineProductImageCandidate {
  title: string;
  imageUrl: string;
  barcode?: string;
}

interface OpenFactsProductPayload {
  status?: number;
  product?: {
    product_name?: string;
    product_name_th?: string;
    brands?: string;
    quantity?: string;
    categories_tags?: string[];
    image_front_small_url?: string;
    image_small_url?: string;
    image_url?: string;
  };
}

interface OpenFactsCandidate extends BarcodeLookupResult {
  hasThaiName: boolean;
  priority: number;
}

const OPEN_FACTS_ENDPOINTS: Array<{
  source: Exclude<LookupSource, 'AI อ่านฉลาก'>;
  baseUrl: string;
  priority: number;
}> = [
  {
    source: 'Open Food Facts',
    baseUrl: 'https://world.openfoodfacts.org/api/v2/product',
    priority: 0,
  },
  {
    source: 'Open Beauty Facts',
    baseUrl: 'https://world.openbeautyfacts.org/api/v2/product',
    priority: 1,
  },
  {
    source: 'Open Products Facts',
    baseUrl: 'https://world.openproductsfacts.org/api/v2/product',
    priority: 2,
  },
];

const inferCategoryAndUnit = (
  source: Exclude<LookupSource, 'AI อ่านฉลาก'>,
  name: string,
  quantity: string,
  tags: string[]
): { suggestedCategory?: string; suggestedUnit?: string } => {
  const haystack = `${name} ${quantity} ${tags.join(' ')}`.toLowerCase();

  if (source === 'Open Beauty Facts' || source === 'Open Products Facts') {
    const suggestedUnit =
      /กระป๋อง|สเปรย์|spray/.test(haystack)
        ? 'กระป๋อง'
        : /ซอง|sachet|pouch|ถุง/.test(haystack)
        ? 'ซอง'
        : /แพ็ก|แพ็ค|pack/.test(haystack)
        ? 'แพ็ก'
        : /ml|มล\.?|ลิตร|\bl\b|ขวด|bottle|shampoo|แชมพู|โลชั่น|น้ำยา/.test(haystack)
        ? 'ขวด'
        : 'ชิ้น';
    return { suggestedCategory: 'ของใช้', suggestedUnit };
  }

  // Food database inference
  if (/บะหมี่|มาม่า|ไวไว|ยำยำ|โจ๊ก|ข้าวต้ม|ปลากระป๋อง|noodle|instant|ramen|soup|canned|rice|pasta/.test(haystack)) {
    const suggestedUnit = /กระป๋อง|can|tin/.test(haystack)
      ? 'กระป๋อง'
      : /แพ็ก|แพ็ค|pack/.test(haystack)
      ? 'แพ็ก'
      : /ถ้วย|cup|bowl|ชิ้น/.test(haystack)
      ? 'ชิ้น'
      : 'ซอง';
    return { suggestedCategory: 'อาหารสำเร็จรูป', suggestedUnit };
  }

  if (/น้ำ|ชา|กาแฟ|นม|โค้ก|เป๊ปซี่|สไปรท์|แฟนต้า|โซดา|เบียร์|สุรา|เหล้า|เครื่องดื่ม|beverage|drink|soda|cola|tea|coffee|milk|juice|water|\d+\s*(ml|มล\.?|cl|l|ลิตร)\b/.test(haystack)) {
    const suggestedUnit = /กระป๋อง|\bcan\b|tin/.test(haystack)
      ? 'กระป๋อง'
      : /กล่อง|carton|box|uht/.test(haystack)
      ? 'กล่อง'
      : /แพ็ก|แพ็ค|pack/.test(haystack)
      ? 'แพ็ก'
      : 'ขวด';
    return { suggestedCategory: 'เครื่องดื่ม', suggestedUnit };
  }

  if (/ขนม|มันฝรั่ง|เลย์|บิสกิต|คุกกี้|เวเฟอร์|ช็อกโกแลต|ลูกอม|ถั่ว|สาหร่าย|snack|chip|crisp|cookie|biscuit|candy|chocolate|cracker|wafer/.test(haystack)) {
    const suggestedUnit = /กล่อง|box|pocky|ป๊อกกี้/.test(haystack)
      ? 'กล่อง'
      : /แพ็ก|แพ็ค|pack/.test(haystack)
      ? 'แพ็ก'
      : /ซองเล็ก|sachet/.test(haystack)
      ? 'ซอง'
      : 'ห่อ';
    return { suggestedCategory: 'ขนม', suggestedUnit };
  }

  if (/น้ำแข็ง|ice/.test(haystack)) {
    return { suggestedCategory: 'น้ำแข็ง/อื่นๆ', suggestedUnit: 'ถุง' };
  }

  return { suggestedCategory: undefined, suggestedUnit: undefined };
};

const fetchOpenFactsSingle = async (
  barcode: string,
  endpoint: (typeof OPEN_FACTS_ENDPOINTS)[number]
): Promise<OpenFactsCandidate | null> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const res = await fetch(
      `${endpoint.baseUrl}/${encodeURIComponent(
        barcode
      )}.json?fields=product_name,product_name_th,brands,quantity,categories_tags,image_front_small_url,image_small_url,image_url`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as OpenFactsProductPayload;
    if (data?.status !== 1 || !data?.product) return null;

    const p = data.product;
    const thaiName = (p.product_name_th || '').trim();
    const fallbackName = (p.product_name || '').trim();
    const rawName = thaiName || fallbackName;
    const brand = (p.brands || '').trim();
    const quantity = (p.quantity || '').trim();
    const imageUrl = (
      p.image_front_small_url ||
      p.image_small_url ||
      p.image_url ||
      ''
    ).trim();
    if (!rawName && !brand) return null;

    const baseName = rawName || brand;
    const normalizedBase = baseName.toLowerCase().replace(/\s+/g, '');
    const normalizedQty = quantity.toLowerCase().replace(/\s+/g, '');
    const shouldAppendQty =
      Boolean(quantity) && !normalizedBase.includes(normalizedQty);
    const combinedName = shouldAppendQty
      ? `${baseName} ${quantity}`.trim()
      : baseName;

    const { suggestedCategory, suggestedUnit } = inferCategoryAndUnit(
      endpoint.source,
      combinedName,
      quantity,
      Array.isArray(p.categories_tags) ? p.categories_tags : []
    );

    return {
      name: combinedName,
      brand: brand || undefined,
      quantity: quantity || undefined,
      source: endpoint.source,
      suggestedCategory,
      suggestedUnit,
      imageUrl: imageUrl || undefined,
      hasThaiName: Boolean(thaiName),
      priority: endpoint.priority,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

export const lookupBarcodeMultiSource = async (
  barcode: string
): Promise<BarcodeLookupResult | null> => {
  const clean = barcode.trim();
  if (!clean || clean.length < 4) return null;

  const settled = await Promise.allSettled(
    OPEN_FACTS_ENDPOINTS.map((endpoint) => fetchOpenFactsSingle(clean, endpoint))
  );

  const candidates = settled
    .filter(
      (item): item is PromiseFulfilledResult<OpenFactsCandidate | null> =>
        item.status === 'fulfilled'
    )
    .map((item) => item.value)
    .filter((item): item is OpenFactsCandidate => item !== null);

  if (candidates.length === 0) return null;

  // Prefer Thai product name first, then source priority (Food -> Beauty -> Products)
  candidates.sort((a, b) => {
    if (a.hasThaiName !== b.hasThaiName) return a.hasThaiName ? -1 : 1;
    return a.priority - b.priority;
  });

  const best = candidates[0];
  const fallbackImage = candidates.find((c) => c.imageUrl)?.imageUrl;
  return {
    name: best.name,
    brand: best.brand,
    quantity: best.quantity,
    source: best.source,
    suggestedCategory: best.suggestedCategory,
    suggestedUnit: best.suggestedUnit,
    imageUrl: best.imageUrl || fallbackImage,
  };
};

/**
 * Download a CORS-enabled image URL and normalize it into a uniform 1:1 square (180x180)
 * pure-white studio thumbnail (~8KB JPEG) so every product image looks consistent & never crops.
 */
export const compressImageUrlToThumbnail = async (
  imageUrl: string,
  canvasSize = 180,
  quality = 0.76
): Promise<string> => {
  const cleanUrl = imageUrl.trim();
  if (!cleanUrl) throw new Error('ไม่มีลิงก์รูปภาพ');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(cleanUrl, {
      mode: 'cors',
      signal: controller.signal,
    });
    if (!res.ok) throw new Error('โหลดรูปไม่สำเร็จ');
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('เปิดไฟล์รูปไม่ได้'));
        el.src = objectUrl;
      });
      const pad = Math.round(canvasSize * 0.05);
      const maxInner = canvasSize - pad * 2;
      const scale = Math.min(
        maxInner / Math.max(img.width, 1),
        maxInner / Math.max(img.height, 1)
      );
      const drawW = Math.max(1, Math.round(img.width * scale));
      const drawH = Math.max(1, Math.round(img.height * scale));
      const offsetX = Math.round((canvasSize - drawW) / 2);
      const offsetY = Math.round((canvasSize - drawH) / 2);

      const canvas = document.createElement('canvas');
      canvas.width = canvasSize;
      canvas.height = canvasSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('สร้างภาพย่อไม่ได้');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvasSize, canvasSize);
      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      return canvas.toDataURL('image/jpeg', quality);
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } finally {
    clearTimeout(timeout);
  }
};

interface SearchaliciousHit {
  code?: string;
  product_name?: string;
  product_name_th?: string;
  brands?: string | string[];
  image_front_small_url?: string;
  image_small_url?: string;
  image_url?: string;
}

const querySearchalicious = async (
  q: string,
  pageSize = 6
): Promise<OnlineProductImageCandidate[]> => {
  const cleanQ = q.trim();
  if (!cleanQ) return [];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://search.openfoodfacts.org/search?q=${encodeURIComponent(
        cleanQ
      )}&page_size=${pageSize}&fields=code,product_name,product_name_th,brands,image_front_small_url,image_small_url,image_url`,
      { signal: controller.signal }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { hits?: SearchaliciousHit[] };
    const hits = Array.isArray(data.hits) ? data.hits : [];
    const out: OnlineProductImageCandidate[] = [];
    hits.forEach((h) => {
      const img = (
        h.image_front_small_url ||
        h.image_small_url ||
        h.image_url ||
        ''
      ).trim();
      if (!img) return;
      const title =
        (h.product_name_th || h.product_name || '').trim() ||
        (Array.isArray(h.brands) ? h.brands.join(' ') : h.brands || '').trim() ||
        h.code ||
        'สินค้า';
      out.push({ title, imageUrl: img, barcode: h.code });
    });
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * Search free CORS-friendly product thumbnails online by exact barcode + Thai/English product name.
 */
export const searchProductImagesOnline = async (
  productName: string,
  barcode?: string
): Promise<OnlineProductImageCandidate[]> => {
  const seen = new Set<string>();
  const results: OnlineProductImageCandidate[] = [];
  const pushUnique = (item: OnlineProductImageCandidate) => {
    if (!item.imageUrl || seen.has(item.imageUrl)) return;
    seen.add(item.imageUrl);
    results.push(item);
  };

  const tasks: Array<Promise<OnlineProductImageCandidate[]>> = [];

  const cleanCode = (barcode || '').trim();
  if (cleanCode.length >= 6) {
    tasks.push(
      lookupBarcodeMultiSource(cleanCode)
        .then((res) =>
          res?.imageUrl
            ? [{ title: res.name, imageUrl: res.imageUrl, barcode: cleanCode }]
            : []
        )
        .catch(() => [])
    );
  }

  const rawName = productName.trim();
  if (rawName) {
    const engMatch = rawName.match(/\(([^)]+)\)/);
    const engPart = engMatch ? engMatch[1].trim() : '';
    const thaiPart = rawName
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\d+(?:\.\d+)?\s*(?:มล\.?|ml|ก\.?|g|ลิตร|l|ขวด|ซอง|ชิ้น|กระป๋อง)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (engPart.length >= 2) {
      tasks.push(querySearchalicious(`countries:"en:thailand" ${engPart}`, 5));
      tasks.push(querySearchalicious(engPart, 4));
    }
    if (thaiPart.length >= 2) {
      tasks.push(querySearchalicious(`countries:"en:thailand" ${thaiPart}`, 5));
      tasks.push(querySearchalicious(thaiPart, 4));
    }
  }

  const settled = await Promise.all(tasks);
  settled.forEach((list) => list.forEach(pushUnique));
  return results.slice(0, 8);
};

// --- Shop-owned Gemini API Key (stored privately in Firestore pos_settings/ai_config) ---

const AI_CONFIG_DOC = () => doc(db, 'pos_settings', 'ai_config');

export const subscribeToPosAiApiKey = (
  onChange: (apiKey: string) => void
): (() => void) => {
  return onSnapshot(
    AI_CONFIG_DOC(),
    (snap) => {
      const data = snap.data() as { geminiApiKey?: string } | undefined;
      onChange((data?.geminiApiKey || '').trim());
    },
    () => {
      onChange('');
    }
  );
};

export const savePosAiApiKey = async (
  apiKey: string,
  updatedBy: string
): Promise<void> => {
  await setDoc(
    AI_CONFIG_DOC(),
    {
      geminiApiKey: apiKey.trim(),
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || 'owner',
    },
    { merge: true }
  );
};

// --- Image Resize & Gemini Vision Label Reader ---

export const compressImageToBase64 = async (
  file: File,
  maxDimension = 1024,
  quality = 0.82
): Promise<{ base64: string; mimeType: string }> => {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ไม่สามารถเปิดไฟล์รูปภาพได้'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('เบราว์เซอร์ไม่รองรับการประมวลผลรูปภาพ');
    }
    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) {
      throw new Error('ไม่สามารถแปลงรูปภาพได้');
    }
    return {
      base64: dataUrl.slice(commaIdx + 1),
      mimeType: 'image/jpeg',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

interface GeminiLabelJson {
  name?: string;
  category?: string;
  unit?: string;
  barcode?: string;
}

const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'] as const;

export const identifyProductFromImage = async (
  file: File,
  apiKey: string
): Promise<BarcodeLookupResult> => {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('กรุณาตั้งค่า Gemini API Key ก่อนใช้งาน AI อ่านฉลาก');
  }

  const { base64, mimeType } = await compressImageToBase64(file);

  const prompt = [
    'คุณคือผู้ช่วยอ่านฉลากสินค้ามินิมาร์ทไทย',
    'จงอ่านรูปภาพสินค้านี้ แล้วตอบกลับเป็น JSON เท่านั้น ตามโครงสร้างนี้:',
    '{',
    '  "name": "ชื่อสินค้าภาษาไทยพร้อมยี่ห้อ รสชาติ และปริมาณสุทธิ (ถ้าเห็นชัด) เช่น เลย์ รสโนริสาหร่าย 42 ก. หรือ โค้ก 325 มล.",',
    `  "category": "เลือกได้เพียง 1 ค่า จาก: ${POS_CATEGORIES.join(', ')}",`,
    `  "unit": "เลือกได้เพียง 1 ค่า จาก: ${POS_UNITS.join(', ')} (ขนมถุงใช้ ห่อ, ซองเล็กๆ เช่น แชมพู/กาแฟซอง ใช้ ซอง, นม/สบู่กล่องใช้ กล่อง)",`,
    '  "barcode": "ตัวเลขบาร์โค้ดถ้าเห็นชัดเจนในรูป หรือเว้นเป็นค่าว่าง"',
    '}',
    'หากอ่านฉลากไม่ออกหรือไม่ใช่สินค้า ให้ส่ง "name": ""',
  ].join('\n');

  const body = JSON.stringify({
    contents: [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: base64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  });

  let lastError: Error | null = null;

  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const model = GEMINI_MODELS[i];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          cleanKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        }
      );

      if (!res.ok) {
        if (res.status === 404 && i < GEMINI_MODELS.length - 1) {
          continue;
        }
        if (res.status === 400 || res.status === 403) {
          throw new Error('Gemini API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน กรุณาตรวจสอบ Key ในปุ่มตั้งค่า AI');
        }
        if (res.status === 429) {
          throw new Error('ใช้งาน AI เกินโควตาฟรีชั่วคราว กรุณารอสักครู่แล้วลองใหม่');
        }
        throw new Error(`เรียกใช้งาน AI ไม่สำเร็จ (รหัส ${res.status})`);
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string }>;
          };
        }>;
      };

      const rawText = (
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('') || ''
      ).trim();

      if (!rawText) {
        throw new Error('อ่านฉลากไม่ชัด กรุณาถ่ายใกล้ขึ้นและให้แสงเพียงพอ');
      }

      const cleanedJson = rawText
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      let parsed: GeminiLabelJson;
      try {
        parsed = JSON.parse(cleanedJson) as GeminiLabelJson;
      } catch {
        throw new Error('ไม่สามารถแปลผลจาก AI ได้ กรุณาถ่ายรูปใหม่อีกครั้ง');
      }

      const detectedName = (parsed.name || '').trim();
      if (!detectedName) {
        throw new Error('อ่านฉลากไม่ชัด กรุณาถ่ายหน้าซอง/ขวดให้เห็นชื่อสินค้าชัดเจน');
      }

      const validCategory = POS_CATEGORIES.find(
        (c) => c === (parsed.category || '').trim()
      );
      const validUnit = POS_UNITS.find((u) => u === (parsed.unit || '').trim());
      const detectedBarcode = (parsed.barcode || '').replace(/[^0-9]/g, '').trim();

      return {
        name: detectedName,
        source: 'AI อ่านฉลาก',
        suggestedCategory: validCategory,
        suggestedUnit: validUnit,
        detectedBarcode: detectedBarcode.length >= 6 ? detectedBarcode : undefined,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = new Error('AI ใช้เวลาตอบนานเกินไป กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่');
        break;
      }
      if (err instanceof Error) {
        lastError = err;
        if (err.message.includes('API Key') || err.message.includes('โควตา') || err.message.includes('ฉลาก')) {
          break;
        }
      } else {
        lastError = new Error('เชื่อมต่อ AI ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  throw lastError || new Error('เชื่อมต่อ AI ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
};

/**
 * Use Gemini (free store API key) to inspect the store's product list and detect
 * duplicates spelled differently (e.g. Thai vs English, brand aliases, short vs full names).
 */
export const detectDuplicateProductGroupsWithAi = async (
  items: Array<{ id: string; name: string }>,
  apiKey: string
): Promise<string[][]> => {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('ยังไม่ได้ตั้งค่า Gemini API Key (กดปุ่มตั้งค่า AI เพื่อใส่ Key ฟรี)');
  }
  if (items.length < 2) return [];

  const listText = items.map((it, idx) => `${idx}: ${it.name}`).join('\n');
  const prompt = [
    'คุณคือผู้เชี่ยวชาญสินค้ามินิมาร์ทไทย ตรวจสอบรายชื่อสินค้าต่อไปนี้แล้วหาว่าตัวไหนคือ "สินค้าตัวเดียวกันที่ลงซ้ำ" แม้จะสะกดต่างกัน เช่น ภาษาไทย vs อังกฤษ (โค้ก vs Coca-Cola), ชื่อสั้น vs ชื่อเต็ม, หรือคำผิดเล็กน้อย',
    'กติกาสำคัญ (ห้ามจับคู่ผิดเด็ดขาด):',
    '- ห้ามรวมสินค้าที่ต่างสูตร (เช่น ออริจินัล vs 0%/ไม่มีน้ำตาล/น้ำตาลน้อย/แม็กซ์/งาดำ)',
    '- ห้ามรวมสินค้าที่ต่างรส/ต่างแบบ (เช่น ต้มยำกุ้ง vs ต้มยำกุ้งน้ำข้น, แผ่นเรียบ vs แผ่นหยัก)',
    '- ห้ามรวมสินค้าที่ต่างขนาด/บรรจุภัณฑ์ (เช่น ขวดเล็ก vs ขวดกลาง vs ขวดใหญ่, ขวดแก้ว vs กล่อง vs กระป๋อง, 20 บ. vs 22 บ. vs 32 บ.)',
    '- จับคู่เฉพาะตัวที่เป็นสินค้าเดียวกัน 100% แต่พิมพ์ชื่อต่างกันเล็กน้อย (เช่น มีคำว่า "รส" กับไม่มีคำว่า "รส", หรือพิมพ์ไทยล้วน vs ไทย+อังกฤษ)',
    '- ตอบกลับเป็น JSON เท่านั้น ในรูปแบบ {"groups": [[0, 5], [12, 18]]} โดยใช้เลข index ข้างหน้า ถ้าไม่มีตัวซ้ำให้ตอบ {"groups": []}',
    '',
    listText,
  ].join('\n');

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  });

  let lastError: Error | null = null;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const model = GEMINI_MODELS[i];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          cleanKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        if (res.status === 404 && i < GEMINI_MODELS.length - 1) continue;
        if (res.status === 400 || res.status === 403) {
          throw new Error('Gemini API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน');
        }
        if (res.status === 429) {
          throw new Error('ใช้งาน AI เกินโควตาฟรีชั่วคราว กรุณารอสักครู่');
        }
        throw new Error(`เรียกใช้งาน AI ไม่สำเร็จ (${res.status})`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = (
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('') || ''
      )
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(rawText) as { groups?: unknown };
      if (!Array.isArray(parsed.groups)) return [];
      const idGroups: string[][] = [];
      parsed.groups.forEach((grp) => {
        if (!Array.isArray(grp) || grp.length < 2) return;
        const ids = grp
          .map((idx) => (typeof idx === 'number' ? items[idx]?.id : undefined))
          .filter((id): id is string => Boolean(id));
        const unique = Array.from(new Set(ids));
        if (unique.length >= 2) idGroups.push(unique);
      });
      return idGroups;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = new Error('AI ใช้เวลาตรวจนานเกินไป กรุณาลองใหม่');
        break;
      }
      lastError = err instanceof Error ? err : new Error('ตรวจซ้ำด้วย AI ไม่สำเร็จ');
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError || new Error('ตรวจซ้ำด้วย AI ไม่สำเร็จ');
};

/**
 * Extract multiple products (with cost & qty if from a Makro/wholesaler receipt)
 * from a single photo directly inside the web app using Gemini Vision.
 */
export const extractBulkProductsFromImage = async (
  file: File,
  apiKey: string
): Promise<string> => {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('ยังไม่ได้ตั้งค่า Gemini API Key (กดปุ่มตั้งค่า AI เพื่อใส่ Key ฟรี)');
  }

  const { base64, mimeType } = await compressImageToBase64(file, 1600, 0.85);

  const prompt = [
    'อ่านรายการสินค้าทั้งหมดจากรูปภาพนี้ (รองรับทั้งรูปชั้นวางสินค้า และรูปใบเสร็จ/คำสั่งซื้อแม็คโครหรือร้านส่ง)',
    'ตอบกลับเป็นข้อความล้วน บรรทัดละ 1 สินค้า คั่นด้วยเครื่องหมาย | ทั้งหมด 6 ช่อง ห้ามมีคำเกริ่น ห้ามมีเลขลำดับ ห้ามใส่ markdown:',
    'ชื่อสินค้าภาษาไทย รส/ขนาด (Brand English Name) | หมวดหมู่ | หน่วยนับ | ราคาขาย | ต้นทุนต่อชิ้น | จำนวนสต็อก',
    `หมวดหมู่เลือกได้เฉพาะ: ${POS_CATEGORIES.join(' / ')}`,
    `หน่วยนับเลือกได้เฉพาะ: ${POS_UNITS.join(' / ')} (ขนมถุงใช้ ห่อ, ของซองเล็กใช้ ซอง, นม/สบู่กล่องใช้ กล่อง)`,
    'กติกา:',
    '- สะกดชื่อแบรนด์ไทยให้ถูกต้องตามจริง ห้ามใส่ราคาเงินบาท (เช่น 20 บ./32 บ.) ในชื่อสินค้า ให้ใช้ขนาดจริงแทน (เช่น ห่อเล็ก/ห่อใหญ่/140 มล.) และใส่ชื่ออังกฤษในวงเล็บต่อท้าย',
    '- กรณีรูปบิล/คำสั่งซื้อแม็คโคร: รวมแถวสินค้าตัวเดียวกันเข้าด้วยกัน, คูณจำนวนชิ้นรวมให้เสร็จ (เช่น 2 แพ็ก x 6 = 12), หารต้นทุนต่อชิ้นทศนิยม 2 ตำแหน่ง (เช่น 400 ÷ 30 = 13.33), ราคาขายใส่ 0',
    '- กรณีรูปชั้นวางสินค้า: อ่านราคาขายจากป้ายบนซอง (ไม่เห็นใส่ 0), ต้นทุนใส่ 0, สต็อกใส่ 0',
  ].join('\n');

  const body = JSON.stringify({
    contents: [
      {
        parts: [
          { text: prompt },
          { inlineData: { mimeType, data: base64 } },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
    },
  });

  let lastError: Error | null = null;
  for (let i = 0; i < GEMINI_MODELS.length; i++) {
    const model = GEMINI_MODELS[i];
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 28000);
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
          cleanKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        if (res.status === 404 && i < GEMINI_MODELS.length - 1) continue;
        if (res.status === 400 || res.status === 403) {
          throw new Error('Gemini API Key ไม่ถูกต้อง กรุณาตรวจสอบที่ปุ่มตั้งค่า AI');
        }
        if (res.status === 429) {
          throw new Error('ใช้งาน AI เกินโควตาฟรีชั่วคราว กรุณารอสักครู่แล้วลองใหม่');
        }
        throw new Error(`เรียกใช้งาน AI ไม่สำเร็จ (รหัส ${res.status})`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = (
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('') || ''
      )
        .replace(/^```(?:text|csv)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      if (!rawText) {
        throw new Error('AI อ่านรายการจากรูปไม่สำเร็จ กรุณาลองรูปที่ชัดขึ้น');
      }
      return rawText;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        lastError = new Error('AI ใช้เวลาตอบนานเกินไป กรุณาลองใหม่');
        break;
      }
      if (err instanceof Error) {
        lastError = err;
        if (err.message.includes('API Key') || err.message.includes('โควตา')) break;
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  throw lastError || new Error('เชื่อมต่อ AI ไม่สำเร็จ');
};
