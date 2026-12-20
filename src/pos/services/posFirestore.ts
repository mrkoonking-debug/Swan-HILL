import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { formatLocalDate } from '../../utils/dateUtils';
import type { PosProduct, PosStockMovement } from '../types';

export const POS_COL = {
  products: 'pos_products',
  sales: 'pos_sales',
  stockMovements: 'pos_stock_movements',
  debtors: 'pos_debtors',
  debtPayments: 'pos_debt_payments',
  dailySummaries: 'pos_daily_summaries',
  shifts: 'pos_shifts',
  capitalLoans: 'pos_capital_loans',
  expenses: 'pos_expenses',
  storeWallet: 'pos_store_wallet',
} as const;

export const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

export const sanitizeDocId = (raw: string): string =>
  raw.trim().replace(/[/\s#?[\]]+/g, '_');

export const subscribeToPosProducts = (
  onUpdate: (products: PosProduct[]) => void
) => {
  return onSnapshot(
    collection(db, POS_COL.products),
    (snapshot) => {
      const list: PosProduct[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosProduct);
      });
      list.sort((a, b) => a.name.localeCompare(b.name, 'th'));
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] products listener warning:', err);
    }
  );
};

export interface OpenFoodFactsResult {
  name: string;
  brand?: string;
  quantity?: string;
}

export const lookupOpenFoodFacts = async (
  barcode: string
): Promise<OpenFoodFactsResult | null> => {
  const clean = barcode.trim();
  if (!clean || clean.length < 4) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(
        clean
      )}.json?fields=product_name,product_name_th,brands,quantity`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.status !== 1 || !data?.product) return null;

    const p = data.product;
    const rawName = (p.product_name_th || p.product_name || '').trim();
    const brand = (p.brands || '').trim();
    const quantity = (p.quantity || '').trim();
    if (!rawName && !brand) return null;

    const parts = [rawName || brand, quantity].filter(Boolean);
    return {
      name: parts.join(' ').trim(),
      brand: brand || undefined,
      quantity: quantity || undefined,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

export interface SavePosProductInput {
  existingId?: string;
  barcode?: string;
  name: string;
  category: string;
  price: number;
  unit: string;
  isQuickItem: boolean;
  isActive?: boolean;
}

export const savePosProduct = async (
  input: SavePosProductInput
): Promise<PosProduct> => {
  const now = new Date().toISOString();
  const cleanBarcode = input.barcode?.trim() || undefined;
  const docId = input.existingId
    ? input.existingId
    : cleanBarcode
    ? sanitizeDocId(cleanBarcode)
    : `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const ref = doc(db, POS_COL.products, docId);

  if (input.existingId) {
    const patch: Partial<PosProduct> = {
      name: input.name.trim(),
      category: input.category,
      price: round2(Math.max(0, input.price)),
      unit: input.unit,
      isQuickItem: input.isQuickItem,
      isActive: input.isActive !== false,
      updatedAt: now,
      ...(cleanBarcode !== undefined ? { barcode: cleanBarcode } : {}),
    };
    await setDoc(ref, patch, { merge: true });
    return {
      id: docId,
      barcode: cleanBarcode,
      name: patch.name!,
      category: patch.category!,
      price: patch.price!,
      costAvg: 0,
      stockQty: 0,
      unit: patch.unit!,
      isQuickItem: patch.isQuickItem!,
      isActive: patch.isActive!,
      createdAt: now,
      updatedAt: now,
    };
  }

  const product: PosProduct = {
    id: docId,
    ...(cleanBarcode ? { barcode: cleanBarcode } : {}),
    name: input.name.trim(),
    category: input.category,
    price: round2(Math.max(0, input.price)),
    costAvg: 0,
    stockQty: 0,
    unit: input.unit,
    isQuickItem: input.isQuickItem,
    isActive: input.isActive !== false,
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(ref, product);
  return product;
};

export const updatePosProductFlags = async (
  productId: string,
  patch: Partial<Pick<PosProduct, 'isQuickItem' | 'isActive'>>
): Promise<void> => {
  await updateDoc(doc(db, POS_COL.products, productId), {
    ...patch,
    updatedAt: new Date().toISOString(),
  });
};

export interface ReceiveStockInInput {
  productId: string;
  addedQty: number;
  unitCost: number;
  packNote?: string;
  note?: string;
  userName: string;
}

export const receiveStockIn = async (
  input: ReceiveStockInInput
): Promise<{ newStock: number; newCostAvg: number }> => {
  // Strict Offline Guard: Stock In uses runTransaction for exact moving average cost
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'ขณะนี้กำลัง Offline ไม่สามารถรับของเข้าได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนเพื่อคำนวณต้นทุนเฉลี่ยให้แม่นยำ'
    );
  }

  if (input.addedQty <= 0) {
    throw new Error('จำนวนรับเข้าต้องมากกว่า 0');
  }
  if (input.unitCost < 0) {
    throw new Error('ต้นทุนต่อชิ้นต้องไม่ติดลบ');
  }

  const now = new Date().toISOString();
  const dateKey = formatLocalDate(new Date());
  const productRef = doc(db, POS_COL.products, input.productId);
  const walletRef = doc(db, POS_COL.storeWallet, 'main');
  const moveId = `mv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const moveRef = doc(db, POS_COL.stockMovements, moveId);

  const result = await runTransaction(db, async (tx) => {
    const prodSnap = await tx.get(productRef);
    if (!prodSnap.exists()) {
      throw new Error('ไม่พบสินค้านี้ในระบบ');
    }

    const prod = prodSnap.data() as PosProduct;
    const oldStock = Math.max(0, prod.stockQty || 0);
    const oldCost = Math.max(0, prod.costAvg || 0);
    const newStock = round2(oldStock + input.addedQty);
    const newCostAvg =
      newStock > 0
        ? round2((oldStock * oldCost + input.addedQty * input.unitCost) / newStock)
        : round2(input.unitCost);

    const addedCostValue = round2(input.addedQty * input.unitCost);

    tx.update(productRef, {
      stockQty: newStock,
      costAvg: newCostAvg,
      updatedAt: now,
    });

    const movement: PosStockMovement = {
      id: moveId,
      dateKey,
      productId: prod.id,
      productName: prod.name,
      type: 'stock_in',
      qtyDelta: round2(input.addedQty),
      unitCost: round2(input.unitCost),
      ...(input.packNote ? { packNote: input.packNote } : {}),
      ...(input.note ? { note: input.note } : {}),
      createdBy: input.userName,
      createdAt: now,
    };
    tx.set(moveRef, movement);

    tx.set(
      walletRef,
      {
        totalInventoryCostValue: increment(addedCostValue),
        updatedAt: now,
      },
      { merge: true }
    );

    return { newStock, newCostAvg };
  });

  return result;
};

export interface DeleteOrArchiveResult {
  mode: 'deleted' | 'archived';
  reason: string;
}

export const deleteOrArchivePosProduct = async (
  productId: string
): Promise<DeleteOrArchiveResult> => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนลบสินค้า เพื่อตรวจสอบประวัติการขายให้ครบถ้วน'
    );
  }

  const productRef = doc(db, POS_COL.products, productId);
  const prodSnap = await getDoc(productRef);
  if (!prodSnap.exists()) {
    throw new Error('ไม่พบสินค้านี้ในระบบ');
  }

  const prod = prodSnap.data() as PosProduct;
  const moveSnap = await getDocs(
    query(
      collection(db, POS_COL.stockMovements),
      where('productId', '==', productId),
      limit(1)
    )
  );

  if (!prod.hasSold && (prod.stockQty || 0) === 0 && moveSnap.empty) {
    await deleteDoc(productRef);
    return {
      mode: 'deleted',
      reason: 'ยังไม่เคยมีการขายและสต็อกเป็น 0',
    };
  }

  await updateDoc(productRef, {
    isActive: false,
    isQuickItem: false,
    updatedAt: new Date().toISOString(),
  });

  return {
    mode: 'archived',
    reason:
      (prod.stockQty || 0) !== 0
        ? 'ยังมีสต็อกคงเหลือ'
        : 'มีประวัติการขาย/ความเคลื่อนไหวในระบบ',
  };
};
