import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getDocsFromServer,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { formatLocalDate } from '../../utils/dateUtils';
import type {
  PosCapitalLoan,
  PosCapitalLoanTransaction,
  PosCashTransfer,
  PosDailySummary,
  PosDebtor,
  PosDebtPayment,
  PosExpense,
  PosPaymentMethod,
  PosProduct,
  PosSale,
  PosSaleItem,
  PosShift,
  PosStockMovement,
  PosStockMovementType,
  PosStoreWallet,
} from '../types';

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
  cashTransfers: 'pos_cash_transfers',
  storeWallet: 'pos_store_wallet',
} as const;

export const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

export const sanitizeDocId = (raw: string): string =>
  raw.trim().replace(/[/\s#?[\]]+/g, '_');

export interface PosSyncMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
  error?: string;
}

export const subscribeToPosProducts = (
  onUpdate: (products: PosProduct[], meta?: PosSyncMeta) => void,
  onError?: (errMessage: string) => void
) => {
  return onSnapshot(
    collection(db, POS_COL.products),
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: PosProduct[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosProduct);
      });
      list.sort((a, b) => a.name.localeCompare(b.name, 'th'));
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('[POS] products listener warning:', err);
      onError?.(err instanceof Error ? err.message : String(err));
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
  packBarcode?: string;
  packSize?: number;
  packPrice?: number;
  imageDataUrl?: string;
  name: string;
  category: string;
  price: number;
  minStock?: number;
  unit: string;
  isQuickItem: boolean;
  isActive?: boolean;
}

export const savePosProduct = async (
  input: SavePosProductInput
): Promise<PosProduct> => {
  const now = new Date().toISOString();
  const cleanBarcode = input.barcode?.trim() || undefined;
  const cleanPackBarcode = input.packBarcode?.trim() || '';
  const cleanPackSize =
    cleanPackBarcode && input.packSize && input.packSize >= 2
      ? Math.floor(input.packSize)
      : 0;
  const cleanPackPrice =
    cleanPackBarcode && input.packPrice && input.packPrice > 0
      ? round2(input.packPrice)
      : 0;
  const cleanMinStock =
    input.minStock !== undefined && !Number.isNaN(input.minStock)
      ? Math.max(0, Math.floor(input.minStock))
      : undefined;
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
      ...(input.packBarcode !== undefined
        ? {
            packBarcode: cleanPackBarcode,
            packSize: cleanPackSize,
            packPrice: cleanPackPrice,
          }
        : {}),
      ...(input.imageDataUrl !== undefined
        ? { imageDataUrl: input.imageDataUrl }
        : {}),
      ...(cleanMinStock !== undefined ? { minStock: cleanMinStock } : {}),
    };
    await setDoc(ref, patch, { merge: true });
    return {
      id: docId,
      barcode: cleanBarcode,
      ...(cleanPackBarcode
        ? {
            packBarcode: cleanPackBarcode,
            packSize: cleanPackSize,
            packPrice: cleanPackPrice,
          }
        : {}),
      name: patch.name!,
      category: patch.category!,
      price: patch.price!,
      costAvg: 0,
      stockQty: 0,
      ...(cleanMinStock !== undefined ? { minStock: cleanMinStock } : {}),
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
    ...(cleanPackBarcode
      ? {
          packBarcode: cleanPackBarcode,
          packSize: cleanPackSize,
          packPrice: cleanPackPrice,
        }
      : {}),
    ...(input.imageDataUrl ? { imageDataUrl: input.imageDataUrl } : {}),
    name: input.name.trim(),
    category: input.category,
    price: round2(Math.max(0, input.price)),
    costAvg: 0,
    stockQty: 0,
    ...(cleanMinStock !== undefined ? { minStock: cleanMinStock } : {}),
    unit: input.unit,
    isQuickItem: input.isQuickItem,
    isActive: input.isActive !== false,
    createdAt: now,
    updatedAt: now,
  };
  await setDoc(ref, product);
  return product;
};

/** Batch-rename product display names only (preserves barcodes, prices, stock, cost). */
export const batchRenamePosProducts = async (
  updates: { id: string; name: string }[]
): Promise<number> => {
  if (updates.length === 0) return 0;
  const now = new Date().toISOString();
  const CHUNK_SIZE = 400;
  let updated = 0;

  for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
    const chunk = updates.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((u) => {
      const ref = doc(db, POS_COL.products, u.id);
      batch.set(ref, { name: u.name.trim(), updatedAt: now }, { merge: true });
      updated += 1;
    });
    await batch.commit();
  }
  return updated;
};

export const batchUpdatePosProductCategory = async (
  productIds: string[],
  nextCategory: string
): Promise<number> => {
  if (productIds.length === 0) return 0;
  const now = new Date().toISOString();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < productIds.length; i += CHUNK_SIZE) {
    const chunk = productIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      batch.set(
        doc(db, POS_COL.products, id),
        { category: nextCategory, updatedAt: now },
        { merge: true }
      );
    });
    await batch.commit();
  }
  return productIds.length;
};

export const batchUpdatePosProductUnit = async (
  productIds: string[],
  nextUnit: string
): Promise<number> => {
  if (productIds.length === 0) return 0;
  const now = new Date().toISOString();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < productIds.length; i += CHUNK_SIZE) {
    const chunk = productIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      batch.set(
        doc(db, POS_COL.products, id),
        { unit: nextUnit, updatedAt: now },
        { merge: true }
      );
    });
    await batch.commit();
  }
  return productIds.length;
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

export const bulkSetPosQuickItemFlag = async (
  productIds: string[],
  isQuickItem: boolean
): Promise<number> => {
  if (productIds.length === 0) return 0;
  const now = new Date().toISOString();
  const CHUNK_SIZE = 400;
  for (let i = 0; i < productIds.length; i += CHUNK_SIZE) {
    const chunk = productIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((id) => {
      batch.set(
        doc(db, POS_COL.products, id),
        { isQuickItem, updatedAt: now },
        { merge: true }
      );
    });
    await batch.commit();
  }
  return productIds.length;
};

export interface ReceiveStockInInput {
  productId: string;
  addedQty: number;
  unitCost: number;
  paymentSource?: 'cash' | 'transfer' | 'unpaid_capital';
  capitalLenderName?: string;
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

  const paymentSource = input.paymentSource || 'transfer';
  const cleanLender = (input.capitalLenderName || '').trim();
  const estAddedCost = round2(input.addedQty * input.unitCost);
  if (paymentSource === 'unpaid_capital' && estAddedCost > 0 && !cleanLender) {
    throw new Error('กรุณาระบุชื่อเจ้าหนี้ทุนสำหรับการรับของเข้าแบบยังไม่หักเงิน');
  }

  const now = new Date().toISOString();
  const dateKey = formatLocalDate(new Date());
  const productRef = doc(db, POS_COL.products, input.productId);
  const walletRef = doc(db, POS_COL.storeWallet, 'main');
  const summaryRef = doc(db, POS_COL.dailySummaries, dateKey);
  const moveId = `mv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const moveRef = doc(db, POS_COL.stockMovements, moveId);
  const loanDocId = cleanLender ? `loan-${sanitizeDocId(cleanLender)}` : '';
  const loanRef = loanDocId ? doc(db, POS_COL.capitalLoans, loanDocId) : null;

  const result = await runTransaction(db, async (tx) => {
    const prodSnap = await tx.get(productRef);
    if (!prodSnap.exists()) {
      throw new Error('ไม่พบสินค้านี้ในระบบ');
    }

    const loanSnap =
      paymentSource === 'unpaid_capital' && loanRef
        ? await tx.get(loanRef)
        : null;

    const prod = prodSnap.data() as PosProduct;
    const actualOldStock = round2(prod.stockQty || 0);
    const positiveOldStock = Math.max(0, actualOldStock);
    const oldCost = Math.max(0, prod.costAvg || 0);
    const newStock = round2(actualOldStock + input.addedQty);
    const costBaseQty = round2(positiveOldStock + input.addedQty);
    const newCostAvg =
      costBaseQty > 0
        ? round2(
            (positiveOldStock * oldCost + input.addedQty * input.unitCost) /
              costBaseQty
          )
        : round2(input.unitCost);

    const addedCostValue = round2(input.addedQty * input.unitCost);
    // If product had negative stock (sold before stock-in), only the remaining positive shelf qty adds to inventory value
    // so Wallet matches Recalculate Wallet accurately without phantom inventory.
    const walletInventoryDelta =
      actualOldStock < 0
        ? round2(Math.max(0, newStock) * newCostAvg)
        : addedCostValue;
    const loanTxId =
      paymentSource === 'unpaid_capital' && addedCostValue > 0 && loanRef
        ? `ltx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        : undefined;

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
      paymentSource,
      ...(loanTxId && loanDocId
        ? { capitalLoanId: loanDocId, capitalLoanTxId: loanTxId }
        : {}),
      ...(input.packNote ? { packNote: input.packNote } : {}),
      ...(input.note
        ? { note: input.note }
        : paymentSource === 'unpaid_capital' && cleanLender
        ? { note: `เจ้าหนี้ทุน: ${cleanLender}` }
        : {}),
      createdBy: input.userName,
      createdAt: now,
    };
    tx.set(moveRef, movement);

    // If unpaid_capital: record matching capital loan liability atomically so Net Worth stays balanced (+Inventory - Loan = 0)
    if (paymentSource === 'unpaid_capital' && addedCostValue > 0 && loanRef && loanTxId) {
      const existingLoan = loanSnap?.exists()
        ? (loanSnap.data() as PosCapitalLoan)
        : null;
      const noteText = `รับของเข้า: ${prod.name} (+${round2(input.addedQty)} ${
        prod.unit
      })${input.note ? ` • ${input.note}` : ''}`;
      const txItem: PosCapitalLoanTransaction = {
        id: loanTxId,
        type: 'borrow',
        amount: addedCostValue,
        method: 'stock_in',
        note: noteText,
        createdBy: input.userName,
        createdAt: now,
      };
      tx.set(
        loanRef,
        {
          id: loanDocId,
          lenderName: existingLoan?.lenderName || cleanLender,
          borrowedAmount: increment(addedCostValue),
          repaidAmount: increment(0),
          remainingAmount: increment(addedCostValue),
          transactions: arrayUnion(txItem),
          updatedAt: now,
        },
        { merge: true }
      );
    }

    tx.set(
      walletRef,
      {
        totalInventoryCostValue: increment(walletInventoryDelta),
        ...(paymentSource === 'cash' && addedCostValue > 0
          ? { cashBalance: increment(-addedCostValue) }
          : {}),
        ...(paymentSource === 'transfer' && addedCostValue > 0
          ? { bankBalance: increment(-addedCostValue) }
          : {}),
        ...(paymentSource === 'unpaid_capital' && addedCostValue > 0
          ? { totalLoanOutstanding: increment(addedCostValue) }
          : {}),
        updatedAt: now,
      },
      { merge: true }
    );

    if (paymentSource === 'cash' && addedCostValue > 0) {
      tx.set(
        summaryRef,
        {
          dateKey,
          cashStockIn: increment(addedCostValue),
        },
        { merge: true }
      );
    }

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

/**
 * Bulk-delete or safely archive multiple products at once.
 * Hard-deletes items with no sales history and 0 stock; archives items with sales/stock history.
 */
export const bulkDeleteOrArchivePosProducts = async (
  productsList: PosProduct[]
): Promise<{ deletedCount: number; archivedCount: number }> => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'กรุณาเชื่อมต่ออินเทอร์เน็ตก่อนลบสินค้าหลายรายการ'
    );
  }
  if (productsList.length === 0) {
    return { deletedCount: 0, archivedCount: 0 };
  }

  const now = new Date().toISOString();
  const decisions: { id: string; hardDelete: boolean }[] = [];

  for (const prod of productsList) {
    if (prod.hasSold || (prod.stockQty || 0) !== 0) {
      decisions.push({ id: prod.id, hardDelete: false });
      continue;
    }
    const moveSnap = await getDocs(
      query(
        collection(db, POS_COL.stockMovements),
        where('productId', '==', prod.id),
        limit(1)
      )
    );
    decisions.push({ id: prod.id, hardDelete: moveSnap.empty });
  }

  let deletedCount = 0;
  let archivedCount = 0;
  const CHUNK_SIZE = 400;

  for (let i = 0; i < decisions.length; i += CHUNK_SIZE) {
    const chunk = decisions.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    chunk.forEach((d) => {
      const ref = doc(db, POS_COL.products, d.id);
      if (d.hardDelete) {
        batch.delete(ref);
        deletedCount += 1;
      } else {
        batch.set(
          ref,
          { isActive: false, isQuickItem: false, updatedAt: now },
          { merge: true }
        );
        archivedCount += 1;
      }
    });
    await batch.commit();
  }

  return { deletedCount, archivedCount };
};

// ===== Phase 2: Checkout, Receipts, Void Sale, Debtors & CSV Import =====

const isOnlineNow = (): boolean =>
  typeof navigator === 'undefined' ? true : navigator.onLine;

const commitBatchOfflineSafe = async (batch: WriteBatch): Promise<void> => {
  if (!isOnlineNow()) {
    // Do not await server ACK when offline; Firestore local cache updates immediately
    batch.commit().catch((err) => {
      console.warn('[POS] deferred offline batch warning:', err);
    });
    return;
  }
  await batch.commit();
};

const generateReceiptNo = (nowDate: Date): string => {
  const yy = String(nowDate.getFullYear()).slice(-2);
  const mm = String(nowDate.getMonth() + 1).padStart(2, '0');
  const dd = String(nowDate.getDate()).padStart(2, '0');
  const hh = String(nowDate.getHours()).padStart(2, '0');
  const mi = String(nowDate.getMinutes()).padStart(2, '0');
  const ss = String(nowDate.getSeconds()).padStart(2, '0');
  const rnd = String(Math.floor(Math.random() * 90) + 10);
  return `SH-${yy}${mm}${dd}-${hh}${mi}${ss}${rnd}`;
};

export const subscribeToTodayPosSales = (
  dateKey: string,
  onUpdate: (sales: PosSale[], meta?: PosSyncMeta) => void,
  onError?: (errMessage: string) => void
) => {
  const q = query(
    collection(db, POS_COL.sales),
    where('dateKey', '==', dateKey)
  );
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: PosSale[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosSale);
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('[POS] today sales listener warning:', err);
      onError?.(err instanceof Error ? err.message : String(err));
    }
  );
};

export const subscribeToRecentPosSales = (
  maxCount: number,
  onUpdate: (sales: PosSale[]) => void,
  onError?: (errMessage: string) => void
) => {
  const q = query(
    collection(db, POS_COL.sales),
    orderBy('createdAt', 'desc'),
    limit(Math.max(1, maxCount))
  );
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: PosSale[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosSale);
      });
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] recent sales listener warning:', err);
      onError?.(err instanceof Error ? err.message : String(err));
    }
  );
};

/**
 * Force-pull fresh products, debtors, and today's sales directly from Cloud Firestore server
 * (bypasses any stale Safari/iPadOS IndexedDB cache and automatically refreshes local cache).
 */
export const forcePullPosFromServer = async (
  dateKey: string
): Promise<{
  products: PosProduct[];
  debtors: PosDebtor[];
  todaySales: PosSale[];
}> => {
  const [prodSnap, debtSnap, salesSnap] = await Promise.all([
    getDocsFromServer(collection(db, POS_COL.products)),
    getDocsFromServer(collection(db, POS_COL.debtors)),
    getDocsFromServer(
      query(collection(db, POS_COL.sales), where('dateKey', '==', dateKey))
    ),
  ]);

  const products: PosProduct[] = [];
  prodSnap.forEach((d) => products.push(d.data() as PosProduct));
  products.sort((a, b) => a.name.localeCompare(b.name, 'th'));

  const debtors: PosDebtor[] = [];
  debtSnap.forEach((d) => debtors.push(d.data() as PosDebtor));
  debtors.sort((a, b) => {
    const diff = (b.balance || 0) - (a.balance || 0);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, 'th');
  });

  const todaySales: PosSale[] = [];
  salesSnap.forEach((d) => todaySales.push(d.data() as PosSale));
  todaySales.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { products, debtors, todaySales };
};

export const subscribeToPosDebtors = (
  onUpdate: (debtors: PosDebtor[], meta?: PosSyncMeta) => void,
  onError?: (errMessage: string) => void
) => {
  return onSnapshot(
    collection(db, POS_COL.debtors),
    { includeMetadataChanges: true },
    (snapshot) => {
      const list: PosDebtor[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosDebtor);
      });
      list.sort((a, b) => {
        const diff = (b.balance || 0) - (a.balance || 0);
        if (diff !== 0) return diff;
        return a.name.localeCompare(b.name, 'th');
      });
      onUpdate(list, {
        fromCache: snapshot.metadata.fromCache,
        hasPendingWrites: snapshot.metadata.hasPendingWrites,
      });
    },
    (err) => {
      console.warn('[POS] debtors listener warning:', err);
      onError?.(err instanceof Error ? err.message : String(err));
    }
  );
};

export interface CreateQuickDebtorInput {
  name: string;
  phone?: string;
  group: 'resort_guest' | 'general';
  linkedRoomNumber?: string;
  linkedBookingId?: string;
  creditLimit?: number;
}

export const createQuickPosDebtor = async (
  input: CreateQuickDebtorInput
): Promise<PosDebtor> => {
  const cleanName = input.name.trim();
  if (!cleanName) {
    throw new Error('กรุณากรอกชื่อลูกหนี้');
  }
  const now = new Date().toISOString();
  const id = `debt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cleanPhone = input.phone?.trim();
  const cleanRoom = input.linkedRoomNumber?.trim();
  const cleanBookingId = input.linkedBookingId?.trim();
  const cleanLimit =
    input.creditLimit !== undefined && !Number.isNaN(input.creditLimit) && input.creditLimit > 0
      ? round2(input.creditLimit)
      : undefined;

  const debtor: PosDebtor = {
    id,
    name: cleanName,
    group: input.group,
    balance: 0,
    totalCharged: 0,
    totalPaid: 0,
    updatedAt: now,
    ...(cleanLimit !== undefined ? { creditLimit: cleanLimit } : {}),
    ...(cleanPhone ? { phone: cleanPhone } : {}),
    ...(cleanRoom ? { linkedRoomNumber: cleanRoom } : {}),
    ...(cleanBookingId ? { linkedBookingId: cleanBookingId } : {}),
  };

  const ref = doc(db, POS_COL.debtors, id);
  if (!isOnlineNow()) {
    setDoc(ref, debtor).catch((err) => {
      console.warn('[POS] deferred offline debtor warning:', err);
    });
    return debtor;
  }
  await setDoc(ref, debtor);
  return debtor;
};

export interface UpdatePosDebtorPatch {
  name?: string;
  phone?: string;
  group?: 'resort_guest' | 'general';
  linkedRoomNumber?: string;
  creditLimit?: number;
}

export const updatePosDebtor = async (
  debtorId: string,
  patch: UpdatePosDebtorPatch
): Promise<void> => {
  const data: Record<string, unknown> = {
    updatedAt: new Date().toISOString(),
  };
  if (patch.name !== undefined && patch.name.trim()) {
    data.name = patch.name.trim();
  }
  if (patch.group !== undefined) {
    data.group = patch.group;
  }
  if (patch.phone !== undefined) {
    data.phone = patch.phone.trim();
  }
  if (patch.linkedRoomNumber !== undefined) {
    data.linkedRoomNumber = patch.linkedRoomNumber.trim();
  }
  if (patch.creditLimit !== undefined) {
    data.creditLimit = Math.max(0, round2(patch.creditLimit || 0));
  }

  const ref = doc(db, POS_COL.debtors, debtorId);
  if (!isOnlineNow()) {
    setDoc(ref, data, { merge: true }).catch((err) => {
      console.warn('[POS] deferred offline update debtor warning:', err);
    });
    return;
  }
  await setDoc(ref, data, { merge: true });
};

export interface CompletePosSaleInput {
  items: { product: PosProduct; qty: number }[];
  discountAmount?: number;
  paymentMethod: PosPaymentMethod;
  cashReceived?: number;
  debtor?: PosDebtor;
  cashierName: string;
}

export const completePosSale = async (
  input: CompletePosSaleInput
): Promise<PosSale> => {
  if (!input.items.length) {
    throw new Error('ยังไม่มีสินค้าในตะกร้า');
  }
  if (input.paymentMethod === 'credit' && !input.debtor) {
    throw new Error('กรุณาเลือกลูกหนี้ก่อนกดลงบิล');
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = formatLocalDate(nowDate);
  const saleId = `sale-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const receiptNo = generateReceiptNo(nowDate);

  const saleItems: PosSaleItem[] = input.items.map(({ product, qty }) => {
    const cleanQty = round2(Math.max(0, qty));
    const unitPrice = round2(Math.max(0, product.price));
    const costAvgAtSale = round2(Math.max(0, product.costAvg || 0));
    return {
      productId: product.id,
      ...(product.barcode ? { barcode: product.barcode } : {}),
      name: product.name,
      qty: cleanQty,
      price: unitPrice,
      costAvgAtSale,
      subtotal: round2(unitPrice * cleanQty),
    };
  });

  const totalItems = round2(saleItems.reduce((sum, i) => sum + i.qty, 0));
  const rawSubtotal = round2(saleItems.reduce((sum, i) => sum + i.subtotal, 0));
  const discountAmount = round2(
    Math.min(rawSubtotal, Math.max(0, input.discountAmount || 0))
  );
  const totalAmount = round2(rawSubtotal - discountAmount);
  const totalCost = round2(
    saleItems.reduce((sum, i) => sum + i.qty * i.costAvgAtSale, 0)
  );

  const isCash = input.paymentMethod === 'cash';
  const isTransfer = input.paymentMethod === 'transfer';
  const isCredit = input.paymentMethod === 'credit';

  const cashReceived = isCash
    ? round2(Math.max(0, input.cashReceived ?? totalAmount))
    : undefined;
  if (isCash && cashReceived! < totalAmount) {
    throw new Error('ยอดรับเงินสดน้อยกว่ายอดสุทธิ');
  }
  const cashChange = isCash ? round2(cashReceived! - totalAmount) : undefined;
  const debtorBalanceAfter =
    isCredit && input.debtor
      ? round2((input.debtor.balance || 0) + totalAmount)
      : undefined;

  const saleDoc: PosSale = {
    id: saleId,
    receiptNo,
    dateKey,
    createdAt: now,
    cashierName: input.cashierName,
    items: saleItems,
    totalItems,
    ...(discountAmount > 0 ? { discountAmount } : {}),
    totalAmount,
    totalCost,
    paymentMethod: input.paymentMethod,
    status: 'completed',
    ...(isCash ? { cashReceived, cashChange } : {}),
    ...(isCredit && input.debtor
      ? {
          debtorId: input.debtor.id,
          debtorName: input.debtor.name,
          debtorBalanceAfter,
        }
      : {}),
  };

  // Offline-first strictly uses writeBatch + increment() only (never runTransaction)
  const batch = writeBatch(db);
  batch.set(doc(db, POS_COL.sales, saleId), saleDoc);

  saleItems.forEach((item, idx) => {
    batch.set(
      doc(db, POS_COL.products, item.productId),
      {
        stockQty: increment(-item.qty),
        hasSold: true,
        updatedAt: now,
      },
      { merge: true }
    );

    const moveId = `mv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    const moveDoc: PosStockMovement = {
      id: moveId,
      dateKey,
      productId: item.productId,
      productName: item.name,
      type: 'sale',
      qtyDelta: -item.qty,
      unitCost: item.costAvgAtSale,
      note: `ขาย ${receiptNo}`,
      createdBy: input.cashierName,
      createdAt: now,
    };
    batch.set(doc(db, POS_COL.stockMovements, moveId), moveDoc);
  });

  batch.set(
    doc(db, POS_COL.dailySummaries, dateKey),
    {
      dateKey,
      salesCount: increment(1),
      totalSales: increment(totalAmount),
      totalCogs: increment(totalCost),
      cashSales: increment(isCash ? totalAmount : 0),
      transferSales: increment(isTransfer ? totalAmount : 0),
      creditSales: increment(isCredit ? totalAmount : 0),
    },
    { merge: true }
  );

  if (isCredit && input.debtor) {
    batch.set(
      doc(db, POS_COL.debtors, input.debtor.id),
      {
        balance: increment(totalAmount),
        totalCharged: increment(totalAmount),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      totalInventoryCostValue: increment(-totalCost),
      ...(isCash ? { cashBalance: increment(totalAmount) } : {}),
      ...(isTransfer ? { bankBalance: increment(totalAmount) } : {}),
      ...(isCredit ? { totalReceivables: increment(totalAmount) } : {}),
      updatedAt: now,
    },
    { merge: true }
  );

  await commitBatchOfflineSafe(batch);
  return saleDoc;
};

export const voidPosSale = async (
  sale: PosSale,
  voidedBy: string,
  voidReason?: string
): Promise<void> => {
  if (sale.status === 'voided') {
    throw new Error('บิลนี้ถูกยกเลิกไปแล้ว');
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const todayKey = formatLocalDate(nowDate);
  const cleanReason = voidReason?.trim();

  const isCash = sale.paymentMethod === 'cash';
  const isTransfer = sale.paymentMethod === 'transfer';
  const isCredit = sale.paymentMethod === 'credit';

  const batch = writeBatch(db);

  batch.update(doc(db, POS_COL.sales, sale.id), {
    status: 'voided',
    voidedAt: now,
    voidedBy,
    ...(cleanReason ? { voidReason: cleanReason } : {}),
  });

  sale.items.forEach((item, idx) => {
    batch.set(
      doc(db, POS_COL.products, item.productId),
      {
        stockQty: increment(item.qty),
        updatedAt: now,
      },
      { merge: true }
    );

    const moveId = `mv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
    const moveDoc: PosStockMovement = {
      id: moveId,
      dateKey: todayKey,
      productId: item.productId,
      productName: item.name,
      type: 'void_return',
      qtyDelta: item.qty,
      unitCost: item.costAvgAtSale,
      note: `ยกเลิกบิล ${sale.receiptNo}${cleanReason ? ` (${cleanReason})` : ''}`,
      createdBy: voidedBy,
      createdAt: now,
    };
    batch.set(doc(db, POS_COL.stockMovements, moveId), moveDoc);
  });

  batch.set(
    doc(db, POS_COL.dailySummaries, sale.dateKey),
    {
      dateKey: sale.dateKey,
      salesCount: increment(-1),
      totalSales: increment(-sale.totalAmount),
      totalCogs: increment(-sale.totalCost),
      cashSales: increment(isCash ? -sale.totalAmount : 0),
      transferSales: increment(isTransfer ? -sale.totalAmount : 0),
      creditSales: increment(isCredit ? -sale.totalAmount : 0),
    },
    { merge: true }
  );

  if (isCredit && sale.debtorId) {
    batch.set(
      doc(db, POS_COL.debtors, sale.debtorId),
      {
        balance: increment(-sale.totalAmount),
        totalCharged: increment(-sale.totalAmount),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      totalInventoryCostValue: increment(sale.totalCost),
      ...(isCash ? { cashBalance: increment(-sale.totalAmount) } : {}),
      ...(isTransfer ? { bankBalance: increment(-sale.totalAmount) } : {}),
      ...(isCredit ? { totalReceivables: increment(-sale.totalAmount) } : {}),
      updatedAt: now,
    },
    { merge: true }
  );

  await commitBatchOfflineSafe(batch);
};

export interface UpdatePosSaleItemInput {
  productId: string;
  barcode?: string;
  name: string;
  qty: number;
  price: number;
  costAvgAtSale: number;
}

export interface UpdatePosSaleInput {
  oldSale: PosSale;
  items: UpdatePosSaleItemInput[];
  discountAmount?: number;
  paymentMethod: PosPaymentMethod;
  cashReceived?: number;
  debtor?: PosDebtor;
  editedBy: string;
  editReason?: string;
}

export const updatePosSale = async (
  input: UpdatePosSaleInput
): Promise<PosSale> => {
  const { oldSale } = input;
  if (oldSale.status === 'voided') {
    throw new Error('บิลนี้ถูกยกเลิกไปแล้ว ไม่สามารถแก้ไขได้');
  }
  if (!input.items.length) {
    throw new Error(
      'กรุณามีสินค้าอย่างน้อย 1 รายการ (หากต้องการยกเลิกทั้งบิลให้ใช้ปุ่มยกเลิกบิล)'
    );
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const todayKey = formatLocalDate(nowDate);
  const cleanReason = input.editReason?.trim();

  // Merge duplicate product rows if any, preserving original costAvgAtSale
  const newSaleItems: PosSaleItem[] = input.items
    .map((item) => {
      const cleanQty = round2(Math.max(0, item.qty));
      const cleanPrice = round2(Math.max(0, item.price));
      const cleanCost = round2(Math.max(0, item.costAvgAtSale));
      return {
        productId: item.productId,
        ...(item.barcode ? { barcode: item.barcode } : {}),
        name: item.name,
        qty: cleanQty,
        price: cleanPrice,
        costAvgAtSale: cleanCost,
        subtotal: round2(cleanPrice * cleanQty),
      };
    })
    .filter((item) => item.qty > 0);

  if (!newSaleItems.length) {
    throw new Error('กรุณาระบุจำนวนสินค้ามากกว่า 0');
  }

  const newTotalItems = round2(
    newSaleItems.reduce((sum, item) => sum + item.qty, 0)
  );
  const rawNewSubtotal = round2(
    newSaleItems.reduce((sum, item) => sum + item.subtotal, 0)
  );
  const newDiscountAmount = round2(
    Math.min(rawNewSubtotal, Math.max(0, input.discountAmount || 0))
  );
  const newTotalAmount = round2(rawNewSubtotal - newDiscountAmount);
  const newTotalCost = round2(
    newSaleItems.reduce((sum, item) => sum + item.qty * item.costAvgAtSale, 0)
  );

  const isCash = input.paymentMethod === 'cash';
  const isTransfer = input.paymentMethod === 'transfer';
  const isCredit = input.paymentMethod === 'credit';

  if (isCredit && !input.debtor) {
    throw new Error('กรุณาเลือกลูกหนี้สำหรับการลงบิล');
  }

  const cashReceived = isCash
    ? round2(Math.max(0, input.cashReceived ?? newTotalAmount))
    : undefined;
  if (isCash && cashReceived! < newTotalAmount) {
    throw new Error('ยอดรับเงินสดน้อยกว่ายอดสุทธิใหม่');
  }
  const cashChange = isCash ? round2(cashReceived! - newTotalAmount) : undefined;

  let debtorBalanceAfter: number | undefined;
  if (isCredit && input.debtor) {
    const oldSameDebtorCharge =
      oldSale.paymentMethod === 'credit' && oldSale.debtorId === input.debtor.id
        ? oldSale.totalAmount
        : 0;
    debtorBalanceAfter = round2(
      (input.debtor.balance || 0) - oldSameDebtorCharge + newTotalAmount
    );
  }

  const updatedSaleDoc: PosSale = {
    id: oldSale.id,
    receiptNo: oldSale.receiptNo,
    dateKey: oldSale.dateKey,
    createdAt: oldSale.createdAt,
    cashierName: oldSale.cashierName,
    items: newSaleItems,
    totalItems: newTotalItems,
    ...(newDiscountAmount > 0 ? { discountAmount: newDiscountAmount } : {}),
    totalAmount: newTotalAmount,
    totalCost: newTotalCost,
    paymentMethod: input.paymentMethod,
    status: 'completed',
    ...(isCash ? { cashReceived, cashChange } : {}),
    ...(isCredit && input.debtor
      ? {
          debtorId: input.debtor.id,
          debtorName: input.debtor.name,
          debtorBalanceAfter,
        }
      : {}),
    editedAt: now,
    editedBy: input.editedBy,
    ...(cleanReason ? { editReason: cleanReason } : {}),
  };

  // Compute net stock delta per productId (positive = return to stock, negative = deduct more)
  const oldQtyMap = new Map<string, { qty: number; name: string; cost: number }>();
  oldSale.items.forEach((item) => {
    const prev = oldQtyMap.get(item.productId);
    oldQtyMap.set(item.productId, {
      qty: round2((prev?.qty || 0) + item.qty),
      name: item.name,
      cost: item.costAvgAtSale,
    });
  });

  const newQtyMap = new Map<string, { qty: number; name: string; cost: number }>();
  newSaleItems.forEach((item) => {
    const prev = newQtyMap.get(item.productId);
    newQtyMap.set(item.productId, {
      qty: round2((prev?.qty || 0) + item.qty),
      name: item.name,
      cost: item.costAvgAtSale,
    });
  });

  const allProductIds = new Set<string>([
    ...oldQtyMap.keys(),
    ...newQtyMap.keys(),
  ]);

  const batch = writeBatch(db);
  batch.set(doc(db, POS_COL.sales, oldSale.id), updatedSaleDoc);

  let mvIdx = 0;
  allProductIds.forEach((pid) => {
    const oldEntry = oldQtyMap.get(pid);
    const newEntry = newQtyMap.get(pid);
    const stockDelta = round2((oldEntry?.qty || 0) - (newEntry?.qty || 0));
    if (stockDelta === 0) return;

    batch.set(
      doc(db, POS_COL.products, pid),
      {
        stockQty: increment(stockDelta),
        hasSold: true,
        updatedAt: now,
      },
      { merge: true }
    );

    const moveId = `mv-${Date.now()}-${mvIdx++}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const moveDoc: PosStockMovement = {
      id: moveId,
      dateKey: todayKey,
      productId: pid,
      productName: newEntry?.name || oldEntry?.name || pid,
      type: 'adjust',
      qtyDelta: stockDelta,
      unitCost: newEntry?.cost ?? oldEntry?.cost ?? 0,
      note: `แก้ไขบิล ${oldSale.receiptNo}${cleanReason ? ` (${cleanReason})` : ''}`,
      createdBy: input.editedBy,
      createdAt: now,
    };
    batch.set(doc(db, POS_COL.stockMovements, moveId), moveDoc);
  });

  // Financial deltas strictly applied to oldSale.dateKey & store wallet
  const amountDelta = round2(newTotalAmount - oldSale.totalAmount);
  const costDelta = round2(newTotalCost - oldSale.totalCost);

  const oldCash = oldSale.paymentMethod === 'cash' ? oldSale.totalAmount : 0;
  const oldTransfer = oldSale.paymentMethod === 'transfer' ? oldSale.totalAmount : 0;
  const oldCredit = oldSale.paymentMethod === 'credit' ? oldSale.totalAmount : 0;

  const newCash = isCash ? newTotalAmount : 0;
  const newTransfer = isTransfer ? newTotalAmount : 0;
  const newCredit = isCredit ? newTotalAmount : 0;

  const cashDelta = round2(newCash - oldCash);
  const transferDelta = round2(newTransfer - oldTransfer);
  const creditDelta = round2(newCredit - oldCredit);

  if (
    amountDelta !== 0 ||
    costDelta !== 0 ||
    cashDelta !== 0 ||
    transferDelta !== 0 ||
    creditDelta !== 0
  ) {
    batch.set(
      doc(db, POS_COL.dailySummaries, oldSale.dateKey),
      {
        dateKey: oldSale.dateKey,
        ...(amountDelta !== 0 ? { totalSales: increment(amountDelta) } : {}),
        ...(costDelta !== 0 ? { totalCogs: increment(costDelta) } : {}),
        ...(cashDelta !== 0 ? { cashSales: increment(cashDelta) } : {}),
        ...(transferDelta !== 0 ? { transferSales: increment(transferDelta) } : {}),
        ...(creditDelta !== 0 ? { creditSales: increment(creditDelta) } : {}),
      },
      { merge: true }
    );
  }

  // Debtor balance reconciliation (combine into single write if same debtor)
  const oldDebtorId =
    oldSale.paymentMethod === 'credit' ? oldSale.debtorId : undefined;
  const newDebtorId = isCredit ? input.debtor?.id : undefined;

  if (oldDebtorId && newDebtorId && oldDebtorId === newDebtorId) {
    const debtorDelta = round2(newTotalAmount - oldSale.totalAmount);
    if (debtorDelta !== 0) {
      batch.set(
        doc(db, POS_COL.debtors, oldDebtorId),
        {
          balance: increment(debtorDelta),
          totalCharged: increment(debtorDelta),
          updatedAt: now,
        },
        { merge: true }
      );
    }
  } else {
    if (oldDebtorId) {
      batch.set(
        doc(db, POS_COL.debtors, oldDebtorId),
        {
          balance: increment(-oldSale.totalAmount),
          totalCharged: increment(-oldSale.totalAmount),
          updatedAt: now,
        },
        { merge: true }
      );
    }
    if (newDebtorId) {
      batch.set(
        doc(db, POS_COL.debtors, newDebtorId),
        {
          balance: increment(newTotalAmount),
          totalCharged: increment(newTotalAmount),
          updatedAt: now,
        },
        { merge: true }
      );
    }
  }

  // Store wallet reconciliation
  if (
    costDelta !== 0 ||
    cashDelta !== 0 ||
    transferDelta !== 0 ||
    creditDelta !== 0
  ) {
    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        ...(costDelta !== 0
          ? { totalInventoryCostValue: increment(-costDelta) }
          : {}),
        ...(cashDelta !== 0 ? { cashBalance: increment(cashDelta) } : {}),
        ...(transferDelta !== 0 ? { bankBalance: increment(transferDelta) } : {}),
        ...(creditDelta !== 0 ? { totalReceivables: increment(creditDelta) } : {}),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
  return updatedSaleDoc;
};

export interface CsvImportProductRow {
  barcode?: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  costAvg: number;
  stockQty: number;
}

export interface CsvImportResult {
  importedCount: number;
  overwrittenCount: number;
  skippedCount: number;
  inventoryValueDelta: number;
}

export interface CsvImportFundingOptions {
  paymentSource: 'cash' | 'transfer' | 'unpaid_capital';
  capitalLenderName?: string;
}

export const importPosProductsBatch = async (
  rows: CsvImportProductRow[],
  existingProducts: PosProduct[],
  duplicateMode: 'skip' | 'overwrite',
  userName: string,
  fundingOptions?: CsvImportFundingOptions
): Promise<CsvImportResult> => {
  if (!isOnlineNow()) {
    throw new Error(
      'ขณะนี้กำลัง Offline ไม่สามารถนำเข้าไฟล์ CSV ได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน'
    );
  }

  const paymentSource = fundingOptions?.paymentSource || 'unpaid_capital';
  const cleanLender = (fundingOptions?.capitalLenderName || '').trim();

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = formatLocalDate(nowDate);

  const byBarcode = new Map<string, PosProduct>();
  const byId = new Map<string, PosProduct>();
  existingProducts.forEach((p) => {
    byId.set(p.id, p);
    if (p.barcode) {
      byBarcode.set(p.barcode.trim(), p);
    }
  });

  let batch = writeBatch(db);
  let opCount = 0;

  const flushIfNeeded = async (force = false) => {
    if (opCount === 0) return;
    if (!force && opCount < 380) return;
    await batch.commit();
    batch = writeBatch(db);
    opCount = 0;
  };

  let importedCount = 0;
  let overwrittenCount = 0;
  let skippedCount = 0;
  let inventoryValueDelta = 0;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const cleanBarcode = row.barcode?.trim() || undefined;
    const docId = cleanBarcode
      ? sanitizeDocId(cleanBarcode)
      : `prod-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;

    const existing = cleanBarcode
      ? byBarcode.get(cleanBarcode) || byId.get(docId)
      : undefined;

    if (existing) {
      if (duplicateMode === 'skip') {
        skippedCount += 1;
        continue;
      }

      const oldVal = round2(
        Math.max(0, existing.stockQty || 0) * Math.max(0, existing.costAvg || 0)
      );
      const newVal = round2(
        Math.max(0, row.stockQty) * Math.max(0, row.costAvg)
      );
      inventoryValueDelta = round2(inventoryValueDelta + (newVal - oldVal));

      batch.set(
        doc(db, POS_COL.products, existing.id),
        {
          name: row.name.trim(),
          category: row.category,
          unit: row.unit,
          price: round2(Math.max(0, row.price)),
          costAvg: round2(Math.max(0, row.costAvg)),
          stockQty: round2(Math.max(0, row.stockQty)),
          isActive: true,
          updatedAt: now,
          ...(cleanBarcode ? { barcode: cleanBarcode } : {}),
        },
        { merge: true }
      );
      opCount += 1;
      overwrittenCount += 1;
      await flushIfNeeded(false);
      continue;
    }

    const cleanStock = round2(Math.max(0, row.stockQty));
    const cleanCost = round2(Math.max(0, row.costAvg));
    const newProduct: PosProduct = {
      id: docId,
      ...(cleanBarcode ? { barcode: cleanBarcode } : {}),
      name: row.name.trim(),
      category: row.category,
      price: round2(Math.max(0, row.price)),
      costAvg: cleanCost,
      stockQty: cleanStock,
      unit: row.unit,
      isQuickItem: !cleanBarcode,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    batch.set(doc(db, POS_COL.products, docId), newProduct);
    opCount += 1;
    importedCount += 1;

    byId.set(docId, newProduct);
    if (cleanBarcode) byBarcode.set(cleanBarcode, newProduct);

    if (cleanStock > 0) {
      inventoryValueDelta = round2(
        inventoryValueDelta + cleanStock * cleanCost
      );
      const moveId = `mv-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`;
      const moveDoc: PosStockMovement = {
        id: moveId,
        dateKey,
        productId: docId,
        productName: newProduct.name,
        type: 'stock_in',
        qtyDelta: cleanStock,
        unitCost: cleanCost,
        note: 'นำเข้า CSV ตั้งต้น',
        createdBy: userName,
        createdAt: now,
      };
      batch.set(doc(db, POS_COL.stockMovements, moveId), moveDoc);
      opCount += 1;
    }

    await flushIfNeeded(false);
  }

  if (inventoryValueDelta !== 0) {
    if (
      paymentSource === 'unpaid_capital' &&
      inventoryValueDelta > 0 &&
      !cleanLender
    ) {
      throw new Error(
        'กรุณาระบุชื่อเจ้าหนี้ทุนสำหรับมูลค่าสต็อกตั้งต้นในไฟล์ CSV'
      );
    }

    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        totalInventoryCostValue: increment(inventoryValueDelta),
        ...(paymentSource === 'cash'
          ? { cashBalance: increment(-inventoryValueDelta) }
          : {}),
        ...(paymentSource === 'transfer'
          ? { bankBalance: increment(-inventoryValueDelta) }
          : {}),
        ...(paymentSource === 'unpaid_capital'
          ? { totalLoanOutstanding: increment(inventoryValueDelta) }
          : {}),
        updatedAt: now,
      },
      { merge: true }
    );
    opCount += 1;

    if (paymentSource === 'cash' && inventoryValueDelta > 0) {
      batch.set(
        doc(db, POS_COL.dailySummaries, dateKey),
        {
          dateKey,
          cashStockIn: increment(inventoryValueDelta),
        },
        { merge: true }
      );
      opCount += 1;
    }

    if (paymentSource === 'unpaid_capital' && cleanLender && inventoryValueDelta > 0) {
      const loanDocId = `loan-${sanitizeDocId(cleanLender)}`;
      const txItem: PosCapitalLoanTransaction = {
        id: `ltx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'borrow',
        amount: inventoryValueDelta,
        method: 'stock_in',
        note: `นำเข้าสินค้า CSV (ใหม่ ${importedCount} / เขียนทับ ${overwrittenCount})`,
        createdBy: userName,
        createdAt: now,
      };
      batch.set(
        doc(db, POS_COL.capitalLoans, loanDocId),
        {
          id: loanDocId,
          lenderName: cleanLender,
          borrowedAmount: increment(inventoryValueDelta),
          repaidAmount: increment(0),
          remainingAmount: increment(inventoryValueDelta),
          transactions: arrayUnion(txItem),
          updatedAt: now,
        },
        { merge: true }
      );
      opCount += 1;
    }
  }

  await flushIfNeeded(true);

  return {
    importedCount,
    overwrittenCount,
    skippedCount,
    inventoryValueDelta,
  };
};

// ===== Phase 3: Stock Movements, Write-offs, Debtors Repayment & Shifts =====

export const subscribeToPosStockMovements = (
  onUpdate: (movements: PosStockMovement[]) => void,
  maxItems = 150
) => {
  const q = query(
    collection(db, POS_COL.stockMovements),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PosStockMovement[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosStockMovement);
      });
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] stock movements listener warning:', err);
    }
  );
};

export interface RecordStockAdjustmentInput {
  product: PosProduct;
  type: Extract<PosStockMovementType, 'expired' | 'damaged' | 'internal_use' | 'adjust'>;
  qtyDelta: number;
  note?: string;
  userName: string;
}

export const recordStockAdjustment = async (
  input: RecordStockAdjustmentInput
): Promise<void> => {
  const cleanDelta = round2(input.qtyDelta);
  if (cleanDelta === 0) {
    throw new Error('จำนวนที่ตัด/ปรับต้องไม่เท่ากับ 0');
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = formatLocalDate(nowDate);
  const unitCost = round2(Math.max(0, input.product.costAvg || 0));
  const costValueDelta = round2(cleanDelta * unitCost);
  const cleanNote = input.note?.trim();
  const moveId = `mv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const batch = writeBatch(db);

  batch.set(
    doc(db, POS_COL.products, input.product.id),
    {
      stockQty: increment(cleanDelta),
      updatedAt: now,
    },
    { merge: true }
  );

  const moveDoc: PosStockMovement = {
    id: moveId,
    dateKey,
    productId: input.product.id,
    productName: input.product.name,
    type: input.type,
    qtyDelta: cleanDelta,
    unitCost,
    ...(cleanNote ? { note: cleanNote } : {}),
    createdBy: input.userName,
    createdAt: now,
  };
  batch.set(doc(db, POS_COL.stockMovements, moveId), moveDoc);

  if (costValueDelta !== 0) {
    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        totalInventoryCostValue: increment(costValueDelta),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  // Track non-sale write-off cost (expired / damaged / internal_use) in daily summary for honest Net Profit
  if (input.type !== 'adjust' && costValueDelta < 0) {
    batch.set(
      doc(db, POS_COL.dailySummaries, dateKey),
      {
        dateKey,
        totalWriteOffCost: increment(round2(Math.abs(costValueDelta))),
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
};

export interface StockTakeEntryInput {
  product: PosProduct;
  countedQty: number;
}

/**
 * Atomic Stock Take (Cycle Count) adjustment for multiple products at once.
 * Only adjusts items whose countedQty differs from current stockQty.
 */
export const applyStockTakeBatch = async (
  entries: StockTakeEntryInput[],
  note: string,
  userName: string
): Promise<{ adjustedCount: number; netCostDelta: number }> => {
  const diffs = entries
    .map((e) => {
      const targetQty = round2(e.countedQty);
      const currentQty = round2(e.product.stockQty || 0);
      const qtyDelta = round2(targetQty - currentQty);
      return { product: e.product, targetQty, currentQty, qtyDelta };
    })
    .filter((d) => !Number.isNaN(d.targetQty) && d.qtyDelta !== 0);

  if (diffs.length === 0) {
    return { adjustedCount: 0, netCostDelta: 0 };
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = formatLocalDate(nowDate);
  const cleanNote = note.trim() || 'ตรวจนับสต็อกจริง';
  const CHUNK_SIZE = 150;
  let totalCostDeltaAll = 0;

  for (let i = 0; i < diffs.length; i += CHUNK_SIZE) {
    const chunk = diffs.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    let chunkCostDelta = 0;

    chunk.forEach((item, idx) => {
      const unitCost = round2(Math.max(0, item.product.costAvg || 0));
      const costDelta = round2(item.qtyDelta * unitCost);
      chunkCostDelta = round2(chunkCostDelta + costDelta);

      batch.set(
        doc(db, POS_COL.products, item.product.id),
        {
          stockQty: increment(item.qtyDelta),
          updatedAt: now,
        },
        { merge: true }
      );

      const moveId = `mv-st-${Date.now()}-${i + idx}-${Math.random()
        .toString(36)
        .slice(2, 5)}`;
      const moveDoc: PosStockMovement = {
        id: moveId,
        dateKey,
        productId: item.product.id,
        productName: item.product.name,
        type: 'adjust',
        qtyDelta: item.qtyDelta,
        unitCost,
        note: `${cleanNote} (ระบบ ${item.currentQty} → นับจริง ${item.targetQty})`,
        createdBy: userName,
        createdAt: now,
      };
      batch.set(doc(db, POS_COL.stockMovements, moveId), moveDoc);
    });

    if (chunkCostDelta !== 0) {
      batch.set(
        doc(db, POS_COL.storeWallet, 'main'),
        {
          totalInventoryCostValue: increment(chunkCostDelta),
          updatedAt: now,
        },
        { merge: true }
      );
      totalCostDeltaAll = round2(totalCostDeltaAll + chunkCostDelta);
    }

    await commitBatchOfflineSafe(batch);
  }

  return { adjustedCount: diffs.length, netCostDelta: totalCostDeltaAll };
};

export interface UpdateStockAdjustmentInput {
  oldMovement: PosStockMovement;
  type: Extract<PosStockMovementType, 'expired' | 'damaged' | 'internal_use' | 'adjust'>;
  qtyDelta: number;
  note?: string;
}

export const updateStockAdjustment = async (
  input: UpdateStockAdjustmentInput
): Promise<void> => {
  const { oldMovement } = input;
  if (
    oldMovement.type === 'sale' ||
    oldMovement.type === 'void_return' ||
    oldMovement.type === 'stock_in'
  ) {
    throw new Error('ไม่สามารถแก้ไขรายการประเภทนี้จากหน้าสต็อกได้');
  }
  const newDelta = round2(input.qtyDelta);
  if (newDelta === 0) {
    throw new Error('จำนวนที่ตัด/ปรับต้องไม่เท่ากับ 0');
  }

  const now = new Date().toISOString();
  const unitCost = round2(Math.max(0, oldMovement.unitCost ?? 0));
  const oldDelta = round2(oldMovement.qtyDelta);
  const diffQty = round2(newDelta - oldDelta);

  const oldCostDelta = round2(oldDelta * unitCost);
  const newCostDelta = round2(newDelta * unitCost);
  const diffCostValue = round2(newCostDelta - oldCostDelta);

  const oldWriteOff =
    oldMovement.type !== 'adjust' && oldCostDelta < 0
      ? round2(Math.abs(oldCostDelta))
      : 0;
  const newWriteOff =
    input.type !== 'adjust' && newCostDelta < 0
      ? round2(Math.abs(newCostDelta))
      : 0;
  const diffWriteOff = round2(newWriteOff - oldWriteOff);

  const cleanNote = input.note?.trim();
  const updatedDoc: PosStockMovement = {
    ...oldMovement,
    type: input.type,
    qtyDelta: newDelta,
    ...(cleanNote ? { note: cleanNote } : { note: '' }),
  };
  if (!cleanNote) delete updatedDoc.note;

  const batch = writeBatch(db);
  batch.set(doc(db, POS_COL.stockMovements, oldMovement.id), updatedDoc);

  if (diffQty !== 0) {
    batch.set(
      doc(db, POS_COL.products, oldMovement.productId),
      {
        stockQty: increment(diffQty),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  if (diffCostValue !== 0) {
    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        totalInventoryCostValue: increment(diffCostValue),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  if (diffWriteOff !== 0) {
    batch.set(
      doc(db, POS_COL.dailySummaries, oldMovement.dateKey),
      {
        dateKey: oldMovement.dateKey,
        totalWriteOffCost: increment(diffWriteOff),
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
};

export const deleteStockAdjustment = async (
  movement: PosStockMovement
): Promise<void> => {
  if (
    movement.type === 'sale' ||
    movement.type === 'void_return' ||
    movement.type === 'stock_in'
  ) {
    throw new Error('ไม่สามารถลบรายการประเภทนี้จากหน้าสต็อกได้');
  }

  const now = new Date().toISOString();
  const unitCost = round2(Math.max(0, movement.unitCost ?? 0));
  const oldDelta = round2(movement.qtyDelta);
  const oldCostDelta = round2(oldDelta * unitCost);
  const oldWriteOff =
    movement.type !== 'adjust' && oldCostDelta < 0
      ? round2(Math.abs(oldCostDelta))
      : 0;

  const batch = writeBatch(db);
  batch.delete(doc(db, POS_COL.stockMovements, movement.id));

  if (oldDelta !== 0) {
    batch.set(
      doc(db, POS_COL.products, movement.productId),
      {
        stockQty: increment(-oldDelta),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  if (oldCostDelta !== 0) {
    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        totalInventoryCostValue: increment(-oldCostDelta),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  if (oldWriteOff !== 0) {
    batch.set(
      doc(db, POS_COL.dailySummaries, movement.dateKey),
      {
        dateKey: movement.dateKey,
        totalWriteOffCost: increment(-oldWriteOff),
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
};

export interface ResortBookingLinkOption {
  id: string;
  bookingCode: string;
  guestName: string;
  guestPhone: string;
  roomNumber: string;
  checkInDate: string;
  checkOutDate: string;
  status: string;
}

// Strictly read-only fetch from Resort PMS `bookings` collection (never writes)
export const fetchActiveResortBookingsReadOnly = async (): Promise<
  ResortBookingLinkOption[]
> => {
  const snap = await getDocs(
    query(
      collection(db, 'bookings'),
      where('status', 'in', ['checked_in', 'confirmed'])
    )
  );
  const list: ResortBookingLinkOption[] = [];
  snap.forEach((docSnap) => {
    const data = docSnap.data() as Record<string, unknown>;
    if (data.deletedAt) return;
    list.push({
      id: String(data.id || docSnap.id),
      bookingCode: String(data.bookingCode || ''),
      guestName: String(data.guestName || 'ไม่ระบุชื่อ'),
      guestPhone: String(data.guestPhone || ''),
      roomNumber: String(data.roomNumber || '-'),
      checkInDate: String(data.checkInDate || ''),
      checkOutDate: String(data.checkOutDate || ''),
      status: String(data.status || 'confirmed'),
    });
  });

  list.sort((a, b) => {
    if (a.status === 'checked_in' && b.status !== 'checked_in') return -1;
    if (b.status === 'checked_in' && a.status !== 'checked_in') return 1;
    return a.checkInDate.localeCompare(b.checkInDate);
  });

  return list;
};

export const fetchDebtorHistory = async (
  debtorId: string
): Promise<{ creditSales: PosSale[]; payments: PosDebtPayment[] }> => {
  const [salesSnap, paymentsSnap] = await Promise.all([
    getDocs(
      query(collection(db, POS_COL.sales), where('debtorId', '==', debtorId))
    ),
    getDocs(
      query(
        collection(db, POS_COL.debtPayments),
        where('debtorId', '==', debtorId)
      )
    ),
  ]);

  const creditSales: PosSale[] = [];
  salesSnap.forEach((d) => creditSales.push(d.data() as PosSale));
  creditSales.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const payments: PosDebtPayment[] = [];
  paymentsSnap.forEach((d) => payments.push(d.data() as PosDebtPayment));
  payments.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return { creditSales, payments };
};

export interface ReceiveDebtPaymentInput {
  debtor: PosDebtor;
  amount: number;
  method: 'cash' | 'transfer' | 'wage_deduction';
  wageBearer?: 'minimart' | 'resort';
  offsetLoan?: PosCapitalLoan;
  note?: string;
  userName: string;
}

export const receiveDebtPayment = async (
  input: ReceiveDebtPaymentInput
): Promise<PosDebtPayment> => {
  const cleanAmount = round2(input.amount);
  if (Number.isNaN(cleanAmount) || cleanAmount <= 0) {
    throw new Error('กรุณากรอกยอดรับชำระมากกว่า 0 บาท');
  }
  const currentBalance = round2(input.debtor.balance || 0);
  if (cleanAmount > round2(currentBalance + 0.01)) {
    throw new Error('ยอดรับชำระมากกว่ายอดหนี้คงค้าง');
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = formatLocalDate(nowDate);
  const payId = `dpay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cleanNote = input.note?.trim();

  const isWage = input.method === 'wage_deduction';
  const isCash = input.method === 'cash';
  const bearer: 'minimart' | 'resort' = input.wageBearer || 'minimart';
  const offsetLoan = isWage && bearer === 'resort' ? input.offsetLoan : undefined;

  if (offsetLoan) {
    const remaining = round2(offsetLoan.remainingAmount || 0);
    if (cleanAmount > round2(remaining + 0.01)) {
      throw new Error(
        `ยอดหักกลบมากกว่ายอดเงินยืมคงค้างของ "${offsetLoan.lenderName}"`
      );
    }
  }

  const pendingResortReimbursement = Boolean(
    isWage && bearer === 'resort' && !offsetLoan
  );

  const paymentDoc: PosDebtPayment = {
    id: payId,
    dateKey,
    debtorId: input.debtor.id,
    debtorName: input.debtor.name,
    amount: cleanAmount,
    method: input.method,
    ...(isWage ? { wageBearer: bearer } : {}),
    ...(offsetLoan
      ? {
          offsetLoanId: offsetLoan.id,
          offsetLoanLenderName: offsetLoan.lenderName,
        }
      : {}),
    ...(pendingResortReimbursement ? { pendingResortReimbursement: true } : {}),
    ...(cleanNote ? { note: cleanNote } : {}),
    createdBy: input.userName,
    createdAt: now,
  };

  // STRICT ACCOUNTING RULE:
  // - Never add to totalSales/salesCount!
  // - If wage_deduction: Cash/Bank = 0 (do NOT touch cashBalance, bankBalance, debtRepaidCash, debtRepaidTransfer)
  const batch = writeBatch(db);
  batch.set(doc(db, POS_COL.debtPayments, payId), paymentDoc);

  batch.set(
    doc(db, POS_COL.debtors, input.debtor.id),
    {
      balance: increment(-cleanAmount),
      totalPaid: increment(cleanAmount),
      updatedAt: now,
    },
    { merge: true }
  );

  if (isWage) {
    batch.set(
      doc(db, POS_COL.dailySummaries, dateKey),
      {
        dateKey,
        debtRepaidWage: increment(cleanAmount),
        ...(bearer === 'minimart' ? { totalExpenses: increment(cleanAmount) } : {}),
      },
      { merge: true }
    );

    if (bearer === 'minimart') {
      const expId = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const expenseDoc: PosExpense = {
        id: expId,
        dateKey,
        category: 'ค่าแรง',
        title: `หักค่าแรงชำระหนี้: ${input.debtor.name}`,
        amount: cleanAmount,
        paymentMethod: 'wage_deduction',
        ...(cleanNote ? { note: cleanNote } : {}),
        createdBy: input.userName,
        createdAt: now,
      };
      batch.set(doc(db, POS_COL.expenses, expId), expenseDoc);

      batch.set(
        doc(db, POS_COL.storeWallet, 'main'),
        {
          totalReceivables: increment(-cleanAmount),
          updatedAt: now,
        },
        { merge: true }
      );
    } else if (offsetLoan) {
      const txItem: PosCapitalLoanTransaction = {
        id: `ltx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'repay',
        amount: cleanAmount,
        method: 'wage_deduction',
        note: `หักค่าแรงลูกหนี้ ${input.debtor.name}${cleanNote ? ` (${cleanNote})` : ''}`,
        createdBy: input.userName,
        createdAt: now,
      };
      batch.set(
        doc(db, POS_COL.capitalLoans, offsetLoan.id),
        {
          repaidAmount: increment(cleanAmount),
          remainingAmount: increment(-cleanAmount),
          transactions: arrayUnion(txItem),
          updatedAt: now,
        },
        { merge: true }
      );

      batch.set(
        doc(db, POS_COL.storeWallet, 'main'),
        {
          totalReceivables: increment(-cleanAmount),
          totalLoanOutstanding: increment(-cleanAmount),
          updatedAt: now,
        },
        { merge: true }
      );
    } else {
      batch.set(
        doc(db, POS_COL.storeWallet, 'main'),
        {
          totalReceivables: increment(-cleanAmount),
          updatedAt: now,
        },
        { merge: true }
      );
    }
  } else {
    batch.set(
      doc(db, POS_COL.dailySummaries, dateKey),
      {
        dateKey,
        ...(isCash
          ? { debtRepaidCash: increment(cleanAmount) }
          : { debtRepaidTransfer: increment(cleanAmount) }),
      },
      { merge: true }
    );

    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        totalReceivables: increment(-cleanAmount),
        ...(isCash
          ? { cashBalance: increment(cleanAmount) }
          : { bankBalance: increment(cleanAmount) }),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
  return paymentDoc;
};

export const updateDebtPayment = async (
  oldPayment: PosDebtPayment,
  next: { amount: number; method: 'cash' | 'transfer'; note?: string }
): Promise<PosDebtPayment> => {
  if (oldPayment.method === 'wage_deduction') {
    throw new Error('รายการหักค่าแรงไม่สามารถเปลี่ยนเป็นเงินสด/โอนได้ กรุณาลบแล้วลงใหม่');
  }
  const newAmount = round2(next.amount);
  if (Number.isNaN(newAmount) || newAmount <= 0) {
    throw new Error('กรุณากรอกจำนวนเงินมากกว่า 0 บาท');
  }

  const now = new Date().toISOString();
  const cleanNote = next.note?.trim();
  const oldAmount = round2(oldPayment.amount);
  const amountDelta = round2(newAmount - oldAmount);

  const oldCash = oldPayment.method === 'cash' ? oldAmount : 0;
  const oldTransfer = oldPayment.method === 'transfer' ? oldAmount : 0;
  const newCash = next.method === 'cash' ? newAmount : 0;
  const newTransfer = next.method === 'transfer' ? newAmount : 0;

  const cashDelta = round2(newCash - oldCash);
  const transferDelta = round2(newTransfer - oldTransfer);

  const updatedDoc: PosDebtPayment = {
    ...oldPayment,
    amount: newAmount,
    method: next.method,
    ...(cleanNote ? { note: cleanNote } : {}),
  };
  if (!cleanNote) delete updatedDoc.note;

  const batch = writeBatch(db);
  batch.set(doc(db, POS_COL.debtPayments, oldPayment.id), updatedDoc);

  if (amountDelta !== 0) {
    batch.set(
      doc(db, POS_COL.debtors, oldPayment.debtorId),
      {
        balance: increment(-amountDelta),
        totalPaid: increment(amountDelta),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  if (cashDelta !== 0 || transferDelta !== 0) {
    batch.set(
      doc(db, POS_COL.dailySummaries, oldPayment.dateKey),
      {
        dateKey: oldPayment.dateKey,
        ...(cashDelta !== 0 ? { debtRepaidCash: increment(cashDelta) } : {}),
        ...(transferDelta !== 0
          ? { debtRepaidTransfer: increment(transferDelta) }
          : {}),
      },
      { merge: true }
    );
  }

  if (amountDelta !== 0 || cashDelta !== 0 || transferDelta !== 0) {
    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        ...(amountDelta !== 0
          ? { totalReceivables: increment(-amountDelta) }
          : {}),
        ...(cashDelta !== 0 ? { cashBalance: increment(cashDelta) } : {}),
        ...(transferDelta !== 0
          ? { bankBalance: increment(transferDelta) }
          : {}),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
  return updatedDoc;
};

export const deleteDebtPayment = async (
  payment: PosDebtPayment
): Promise<void> => {
  if (payment.method === 'wage_deduction') {
    if (
      payment.wageBearer === 'minimart' ||
      payment.offsetLoanId ||
      payment.reimbursedAt
    ) {
      throw new Error(
        'รายการหักค่าแรงนี้ผูกกับค่าใช้จ่ายร้าน/เงินยืมทุน/การชดเชยแล้ว ไม่สามารถลบตรงๆ ได้'
      );
    }
  }

  const now = new Date().toISOString();
  const amt = round2(payment.amount);
  const isCash = payment.method === 'cash';
  const isTransfer = payment.method === 'transfer';
  const isWage = payment.method === 'wage_deduction';

  const batch = writeBatch(db);
  batch.delete(doc(db, POS_COL.debtPayments, payment.id));

  batch.set(
    doc(db, POS_COL.debtors, payment.debtorId),
    {
      balance: increment(amt),
      totalPaid: increment(-amt),
      updatedAt: now,
    },
    { merge: true }
  );

  batch.set(
    doc(db, POS_COL.dailySummaries, payment.dateKey),
    {
      dateKey: payment.dateKey,
      ...(isCash ? { debtRepaidCash: increment(-amt) } : {}),
      ...(isTransfer ? { debtRepaidTransfer: increment(-amt) } : {}),
      ...(isWage ? { debtRepaidWage: increment(-amt) } : {}),
    },
    { merge: true }
  );

  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      totalReceivables: increment(amt),
      ...(isCash ? { cashBalance: increment(-amt) } : {}),
      ...(isTransfer ? { bankBalance: increment(-amt) } : {}),
      updatedAt: now,
    },
    { merge: true }
  );

  await commitBatchOfflineSafe(batch);
};

export const subscribeToPosDailySummary = (
  dateKey: string,
  onUpdate: (summary: PosDailySummary | null) => void
) => {
  return onSnapshot(
    doc(db, POS_COL.dailySummaries, dateKey),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as PosDailySummary) : null);
    },
    (err) => {
      console.warn('[POS] daily summary listener warning:', err);
    }
  );
};

export const subscribeToPosShifts = (
  onUpdate: (shifts: PosShift[]) => void,
  maxItems = 30
) => {
  const q = query(
    collection(db, POS_COL.shifts),
    orderBy('openedAt', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PosShift[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosShift);
      });
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] shifts listener warning:', err);
    }
  );
};

export const openPosShift = async (input: {
  openingFloat: number;
  userName: string;
}): Promise<PosShift> => {
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = formatLocalDate(nowDate);
  const floatVal = round2(Math.max(0, input.openingFloat));
  const id = `shift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const shift: PosShift = {
    id,
    dateKey,
    openedAt: now,
    openingFloat: floatVal,
    expectedCash: floatVal,
    status: 'open',
  };

  const ref = doc(db, POS_COL.shifts, id);
  if (!isOnlineNow()) {
    setDoc(ref, shift).catch((err) => {
      console.warn('[POS] deferred offline open shift warning:', err);
    });
    return shift;
  }
  await setDoc(ref, shift);
  return shift;
};

export const closePosShift = async (input: {
  shift: PosShift;
  expectedCash: number;
  countedCash: number;
  summarySnapshot: Partial<PosDailySummary>;
  closedBy: string;
}): Promise<void> => {
  const now = new Date().toISOString();
  const expected = round2(input.expectedCash);
  const counted = round2(Math.max(0, input.countedCash));
  const cashDiff = round2(counted - expected);

  const patch = {
    closedAt: now,
    expectedCash: expected,
    countedCash: counted,
    cashDiff,
    summarySnapshot: input.summarySnapshot,
    status: 'closed' as const,
    closedBy: input.closedBy,
  };

  const ref = doc(db, POS_COL.shifts, input.shift.id);
  if (!isOnlineNow()) {
    updateDoc(ref, patch).catch((err) => {
      console.warn('[POS] deferred offline close shift warning:', err);
    });
    return;
  }
  await updateDoc(ref, patch);
};

export const updatePosShift = async (
  shift: PosShift,
  patchInput: { openingFloat?: number; countedCash?: number }
): Promise<void> => {
  const nextOpeningFloat =
    patchInput.openingFloat !== undefined
      ? round2(Math.max(0, patchInput.openingFloat))
      : round2(shift.openingFloat);

  const ref = doc(db, POS_COL.shifts, shift.id);

  if (shift.status === 'open') {
    const patch = {
      openingFloat: nextOpeningFloat,
      expectedCash: nextOpeningFloat,
    };
    if (!isOnlineNow()) {
      updateDoc(ref, patch).catch(() => {});
      return;
    }
    await updateDoc(ref, patch);
    return;
  }

  const floatDiff = round2(nextOpeningFloat - shift.openingFloat);
  const nextExpectedCash = round2(shift.expectedCash + floatDiff);
  const nextCountedCash =
    patchInput.countedCash !== undefined
      ? round2(Math.max(0, patchInput.countedCash))
      : round2(shift.countedCash ?? nextExpectedCash);
  const nextCashDiff = round2(nextCountedCash - nextExpectedCash);

  const patch = {
    openingFloat: nextOpeningFloat,
    expectedCash: nextExpectedCash,
    countedCash: nextCountedCash,
    cashDiff: nextCashDiff,
  };
  if (!isOnlineNow()) {
    updateDoc(ref, patch).catch(() => {});
    return;
  }
  await updateDoc(ref, patch);
};

export const deletePosShift = async (shiftId: string): Promise<void> => {
  const ref = doc(db, POS_COL.shifts, shiftId);
  if (!isOnlineNow()) {
    deleteDoc(ref).catch(() => {});
    return;
  }
  await deleteDoc(ref);
};

// ===== Phase 4: Capital Loans, Expenses, Profit Dashboard & Recalculate Wallet =====

export const subscribeToPosStoreWallet = (
  onUpdate: (wallet: PosStoreWallet) => void
) => {
  return onSnapshot(
    doc(db, POS_COL.storeWallet, 'main'),
    (snap) => {
      const data = snap.exists() ? (snap.data() as Partial<PosStoreWallet>) : {};
      onUpdate({
        cashBalance: round2(data.cashBalance ?? 0),
        bankBalance: round2(data.bankBalance ?? 0),
        totalInventoryCostValue: round2(data.totalInventoryCostValue ?? 0),
        totalReceivables: round2(data.totalReceivables ?? 0),
        totalLoanOutstanding: round2(data.totalLoanOutstanding ?? 0),
        updatedAt: data.updatedAt,
      });
    },
    (err) => {
      console.warn('[POS] wallet listener warning:', err);
    }
  );
};

export interface RecalculateWalletResult {
  totalInventoryCostValue: number;
  totalReceivables: number;
  totalLoanOutstanding: number;
}

export const recalculatePosStoreWallet = async (): Promise<RecalculateWalletResult> => {
  if (!isOnlineNow()) {
    throw new Error(
      'กำลัง Offline ไม่สามารถคำนวณยอด Wallet ใหม่ได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน'
    );
  }

  const [productsSnap, debtorsSnap, loansSnap] = await Promise.all([
    getDocs(collection(db, POS_COL.products)),
    getDocs(collection(db, POS_COL.debtors)),
    getDocs(collection(db, POS_COL.capitalLoans)),
  ]);

  let totalInventoryCostValue = 0;
  productsSnap.forEach((docSnap) => {
    const p = docSnap.data() as PosProduct;
    totalInventoryCostValue +=
      Math.max(0, p.stockQty || 0) * Math.max(0, p.costAvg || 0);
  });

  let totalReceivables = 0;
  debtorsSnap.forEach((docSnap) => {
    const d = docSnap.data() as PosDebtor;
    totalReceivables += Math.max(0, d.balance || 0);
  });

  let totalLoanOutstanding = 0;
  loansSnap.forEach((docSnap) => {
    const l = docSnap.data() as PosCapitalLoan;
    totalLoanOutstanding += Math.max(0, l.remainingAmount || 0);
  });

  const result: RecalculateWalletResult = {
    totalInventoryCostValue: round2(totalInventoryCostValue),
    totalReceivables: round2(totalReceivables),
    totalLoanOutstanding: round2(totalLoanOutstanding),
  };

  await setDoc(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      ...result,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  return result;
};

export const subscribeToMonthDailySummaries = (
  monthPrefix: string,
  onUpdate: (summaries: PosDailySummary[]) => void
) => {
  const q = query(
    collection(db, POS_COL.dailySummaries),
    where('dateKey', '>=', `${monthPrefix}-01`),
    where('dateKey', '<=', `${monthPrefix}-31`)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PosDailySummary[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosDailySummary);
      });
      list.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] month summaries listener warning:', err);
    }
  );
};

export const subscribeToPosCapitalLoans = (
  onUpdate: (loans: PosCapitalLoan[]) => void
) => {
  return onSnapshot(
    collection(db, POS_COL.capitalLoans),
    (snapshot) => {
      const list: PosCapitalLoan[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosCapitalLoan);
      });
      list.sort((a, b) => {
        const diff = (b.remainingAmount || 0) - (a.remainingAmount || 0);
        if (diff !== 0) return diff;
        return a.lenderName.localeCompare(b.lenderName, 'th');
      });
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] capital loans listener warning:', err);
    }
  );
};

export interface RecordCapitalLoanTxInput {
  existingLoan?: PosCapitalLoan;
  lenderName: string;
  type: 'borrow' | 'repay';
  amount: number;
  method: 'cash' | 'transfer';
  note?: string;
  userName: string;
}

export const recordCapitalLoanTransaction = async (
  input: RecordCapitalLoanTxInput
): Promise<void> => {
  const cleanName = input.lenderName.trim();
  if (!cleanName) {
    throw new Error('กรุณาระบุชื่อผู้ให้ยืมลงทุน');
  }
  const cleanAmount = round2(input.amount);
  if (Number.isNaN(cleanAmount) || cleanAmount <= 0) {
    throw new Error('กรุณากรอกจำนวนเงินมากกว่า 0 บาท');
  }

  if (input.type === 'repay') {
    if (!input.existingLoan) {
      throw new Error('ไม่พบรายการเงินยืมที่จะคืน');
    }
    const remaining = round2(input.existingLoan.remainingAmount || 0);
    if (cleanAmount > round2(remaining + 0.01)) {
      throw new Error('ยอดคืนทุนมากกว่ายอดเงินยืมคงค้าง');
    }
  }

  const now = new Date().toISOString();
  const cleanNote = input.note?.trim();
  const isCash = input.method === 'cash';
  const isBorrow = input.type === 'borrow';

  const txItem: PosCapitalLoanTransaction = {
    id: `ltx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type: input.type,
    amount: cleanAmount,
    method: input.method,
    ...(cleanNote ? { note: cleanNote } : {}),
    createdBy: input.userName,
    createdAt: now,
  };

  const docId = input.existingLoan
    ? input.existingLoan.id
    : `loan-${sanitizeDocId(cleanName)}`;
  const loanRef = doc(db, POS_COL.capitalLoans, docId);
  const walletRef = doc(db, POS_COL.storeWallet, 'main');

  const batch = writeBatch(db);

  if (isBorrow) {
    batch.set(
      loanRef,
      {
        id: docId,
        lenderName: input.existingLoan?.lenderName || cleanName,
        borrowedAmount: increment(cleanAmount),
        repaidAmount: increment(0),
        remainingAmount: increment(cleanAmount),
        transactions: arrayUnion(txItem),
        updatedAt: now,
        ...(cleanNote && !input.existingLoan ? { note: cleanNote } : {}),
      },
      { merge: true }
    );
  } else {
    batch.set(
      loanRef,
      {
        repaidAmount: increment(cleanAmount),
        remainingAmount: increment(-cleanAmount),
        transactions: arrayUnion(txItem),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  const signedCashDelta = isBorrow ? cleanAmount : -cleanAmount;
  batch.set(
    walletRef,
    {
      totalLoanOutstanding: increment(signedCashDelta),
      ...(isCash
        ? { cashBalance: increment(signedCashDelta) }
        : { bankBalance: increment(signedCashDelta) }),
      updatedAt: now,
    },
    { merge: true }
  );

  if (isCash) {
    const todayDateKey = formatLocalDate(new Date());
    batch.set(
      doc(db, POS_COL.dailySummaries, todayDateKey),
      {
        dateKey: todayDateKey,
        ...(isBorrow
          ? { cashCapitalIn: increment(cleanAmount) }
          : { cashCapitalOut: increment(cleanAmount) }),
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
};

export const deleteCapitalLoanTransaction = async (
  loan: PosCapitalLoan,
  tx: PosCapitalLoanTransaction
): Promise<void> => {
  if (tx.method !== 'cash' && tx.method !== 'transfer') {
    throw new Error(
      'รายการนี้เชื่อมกับสต็อกรับเข้าหรือหักค่าแรงลูกหนี้ ไม่สามารถลบแยกต่างหากได้'
    );
  }

  const now = new Date().toISOString();
  const cleanAmount = round2(tx.amount);
  const isCash = tx.method === 'cash';
  const isBorrow = tx.type === 'borrow';
  const remainingTx = (loan.transactions || []).filter((item) => item.id !== tx.id);

  let nextBorrowed = 0;
  let nextRepaid = 0;
  remainingTx.forEach((item) => {
    if (item.type === 'borrow') nextBorrowed += item.amount || 0;
    else nextRepaid += item.amount || 0;
  });
  nextBorrowed = round2(nextBorrowed);
  nextRepaid = round2(nextRepaid);
  const nextRemaining = round2(nextBorrowed - nextRepaid);

  const batch = writeBatch(db);
  const loanRef = doc(db, POS_COL.capitalLoans, loan.id);

  if (remainingTx.length === 0 && nextBorrowed === 0 && nextRepaid === 0) {
    batch.delete(loanRef);
  } else {
    batch.set(
      loanRef,
      {
        borrowedAmount: nextBorrowed,
        repaidAmount: nextRepaid,
        remainingAmount: nextRemaining,
        transactions: remainingTx,
        updatedAt: now,
      },
      { merge: true }
    );
  }

  // Reverse wallet impact (opposite of recordCapitalLoanTransaction)
  const reverseWalletDelta = isBorrow ? -cleanAmount : cleanAmount;
  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      totalLoanOutstanding: increment(reverseWalletDelta),
      ...(isCash
        ? { cashBalance: increment(reverseWalletDelta) }
        : { bankBalance: increment(reverseWalletDelta) }),
      updatedAt: now,
    },
    { merge: true }
  );

  if (isCash) {
    const txDate = new Date(tx.createdAt);
    const txDateKey = Number.isNaN(txDate.getTime())
      ? formatLocalDate(new Date())
      : formatLocalDate(txDate);
    batch.set(
      doc(db, POS_COL.dailySummaries, txDateKey),
      {
        dateKey: txDateKey,
        ...(isBorrow
          ? { cashCapitalIn: increment(-cleanAmount) }
          : { cashCapitalOut: increment(-cleanAmount) }),
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
};

export const subscribeToPosExpenses = (
  onUpdate: (expenses: PosExpense[]) => void,
  maxItems = 100
) => {
  const q = query(
    collection(db, POS_COL.expenses),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PosExpense[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosExpense);
      });
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] expenses listener warning:', err);
    }
  );
};

export interface AddPosExpenseInput {
  category: string;
  title: string;
  amount: number;
  paymentMethod: 'cash' | 'transfer';
  dateKey?: string;
  note?: string;
  userName: string;
}

export const addPosExpense = async (
  input: AddPosExpenseInput
): Promise<PosExpense> => {
  const cleanTitle = input.title.trim();
  if (!cleanTitle) {
    throw new Error('กรุณากรอกชื่อรายการค่าใช้จ่าย');
  }
  const cleanAmount = round2(input.amount);
  if (Number.isNaN(cleanAmount) || cleanAmount <= 0) {
    throw new Error('กรุณากรอกจำนวนเงินมากกว่า 0 บาท');
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = input.dateKey || formatLocalDate(nowDate);
  const id = `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cleanNote = input.note?.trim();
  const isCash = input.paymentMethod === 'cash';

  const expenseDoc: PosExpense = {
    id,
    dateKey,
    category: input.category,
    title: cleanTitle,
    amount: cleanAmount,
    paymentMethod: input.paymentMethod,
    ...(cleanNote ? { note: cleanNote } : {}),
    createdBy: input.userName,
    createdAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, POS_COL.expenses, id), expenseDoc);

  batch.set(
    doc(db, POS_COL.dailySummaries, dateKey),
    {
      dateKey,
      totalExpenses: increment(cleanAmount),
      ...(isCash ? { cashExpenses: increment(cleanAmount) } : {}),
    },
    { merge: true }
  );

  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      ...(isCash
        ? { cashBalance: increment(-cleanAmount) }
        : { bankBalance: increment(-cleanAmount) }),
      updatedAt: now,
    },
    { merge: true }
  );

  await commitBatchOfflineSafe(batch);
  return expenseDoc;
};

export interface UpdatePosExpensePatch {
  category: string;
  title: string;
  amount: number;
  paymentMethod: 'cash' | 'transfer' | 'wage_deduction';
  note?: string;
}

export const updatePosExpense = async (
  oldExpense: PosExpense,
  patch: UpdatePosExpensePatch
): Promise<void> => {
  if (oldExpense.paymentMethod === 'wage_deduction') {
    throw new Error(
      'ไม่สามารถแก้ไขค่าใช้จ่ายที่เกิดจากการหักค่าแรงได้ เพื่อป้องกันยอดหนี้ลูกหนี้เพี้ยน'
    );
  }
  const cleanTitle = patch.title.trim();
  if (!cleanTitle) {
    throw new Error('กรุณากรอกชื่อรายการค่าใช้จ่าย');
  }
  const newAmount = round2(patch.amount);
  if (Number.isNaN(newAmount) || newAmount <= 0) {
    throw new Error('กรุณากรอกจำนวนเงินมากกว่า 0 บาท');
  }

  const now = new Date().toISOString();
  const cleanNote = patch.note?.trim();
  const oldAmount = round2(oldExpense.amount);
  const amountDiff = round2(newAmount - oldAmount);

  const cashExpDelta =
    oldExpense.paymentMethod === 'cash' && patch.paymentMethod === 'cash'
      ? amountDiff
      : oldExpense.paymentMethod === 'cash' && patch.paymentMethod !== 'cash'
      ? -oldAmount
      : oldExpense.paymentMethod !== 'cash' && patch.paymentMethod === 'cash'
      ? newAmount
      : 0;

  const batch = writeBatch(db);
  batch.set(
    doc(db, POS_COL.expenses, oldExpense.id),
    {
      category: patch.category,
      title: cleanTitle,
      amount: newAmount,
      paymentMethod: patch.paymentMethod,
      ...(cleanNote ? { note: cleanNote } : { note: '' }),
    },
    { merge: true }
  );

  if (amountDiff !== 0 || cashExpDelta !== 0) {
    batch.set(
      doc(db, POS_COL.dailySummaries, oldExpense.dateKey),
      {
        dateKey: oldExpense.dateKey,
        ...(amountDiff !== 0 ? { totalExpenses: increment(amountDiff) } : {}),
        ...(cashExpDelta !== 0 ? { cashExpenses: increment(cashExpDelta) } : {}),
      },
      { merge: true }
    );
  }

  const walletDelta: Record<string, unknown> = {};
  if (oldExpense.paymentMethod === 'cash') {
    walletDelta.cashBalance = increment(oldAmount);
  } else if (oldExpense.paymentMethod === 'transfer') {
    walletDelta.bankBalance = increment(oldAmount);
  }
  if (patch.paymentMethod === 'cash') {
    walletDelta.cashBalance =
      oldExpense.paymentMethod === 'cash'
        ? increment(-amountDiff)
        : increment(-newAmount);
  } else if (patch.paymentMethod === 'transfer') {
    walletDelta.bankBalance =
      oldExpense.paymentMethod === 'transfer'
        ? increment(-amountDiff)
        : increment(-newAmount);
  }

  if (Object.keys(walletDelta).length > 0) {
    if (
      oldExpense.paymentMethod === patch.paymentMethod &&
      amountDiff === 0
    ) {
      // No wallet change needed
    } else {
      batch.set(
        doc(db, POS_COL.storeWallet, 'main'),
        { ...walletDelta, updatedAt: now },
        { merge: true }
      );
    }
  }

  await commitBatchOfflineSafe(batch);
};

export const deletePosExpense = async (expense: PosExpense): Promise<void> => {
  if (expense.paymentMethod === 'wage_deduction') {
    throw new Error(
      'ไม่สามารถลบค่าใช้จ่ายที่เกิดจากการหักค่าแรงได้ เพื่อป้องกันยอดหนี้ลูกหนี้เพี้ยน'
    );
  }
  const now = new Date().toISOString();
  const cleanAmount = round2(expense.amount);
  const isCash = expense.paymentMethod === 'cash';

  const batch = writeBatch(db);
  batch.delete(doc(db, POS_COL.expenses, expense.id));

  batch.set(
    doc(db, POS_COL.dailySummaries, expense.dateKey),
    {
      dateKey: expense.dateKey,
      totalExpenses: increment(-cleanAmount),
      ...(isCash ? { cashExpenses: increment(-cleanAmount) } : {}),
    },
    { merge: true }
  );

  // Only refund Cash/Bank when the expense originally came from Cash/Bank (never wage_deduction)
  if (expense.paymentMethod === 'cash' || expense.paymentMethod === 'transfer') {
    batch.set(
      doc(db, POS_COL.storeWallet, 'main'),
      {
        ...(isCash
          ? { cashBalance: increment(cleanAmount) }
          : { bankBalance: increment(cleanAmount) }),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);
};

export const reimburseResortWagePayment = async (
  payment: PosDebtPayment,
  method: 'cash' | 'transfer',
  userName: string
): Promise<PosDebtPayment> => {
  if (!payment.pendingResortReimbursement) {
    throw new Error('รายการนี้ได้รับการโอนชดเชยไปแล้ว');
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const todayKey = formatLocalDate(nowDate);
  const cleanAmount = round2(payment.amount);
  const isCash = method === 'cash';

  const batch = writeBatch(db);
  batch.update(doc(db, POS_COL.debtPayments, payment.id), {
    pendingResortReimbursement: false,
    reimbursedAt: now,
    reimbursedMethod: method,
    reimbursedBy: userName,
  });

  // Never add to totalSales — only adds reimbursed cash/bank back to store wallet
  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      ...(isCash
        ? { cashBalance: increment(cleanAmount) }
        : { bankBalance: increment(cleanAmount) }),
      updatedAt: now,
    },
    { merge: true }
  );

  if (isCash) {
    batch.set(
      doc(db, POS_COL.dailySummaries, todayKey),
      {
        dateKey: todayKey,
        cashReimbursed: increment(cleanAmount),
      },
      { merge: true }
    );
  }

  await commitBatchOfflineSafe(batch);

  return {
    ...payment,
    pendingResortReimbursement: false,
    reimbursedAt: now,
    reimbursedMethod: method,
    reimbursedBy: userName,
  };
};

// ===== Cash Drawer <-> Store Bank Transfers =====

export const subscribeToPosCashTransfers = (
  onUpdate: (transfers: PosCashTransfer[]) => void,
  maxItems = 100
) => {
  const q = query(
    collection(db, POS_COL.cashTransfers),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PosCashTransfer[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PosCashTransfer);
      });
      onUpdate(list);
    },
    (err) => {
      console.warn('[POS] cash transfers listener warning:', err);
    }
  );
};

export interface AddPosCashTransferInput {
  direction: 'cash_to_bank' | 'bank_to_cash';
  amount: number;
  note?: string;
  userName: string;
}

export const addPosCashTransfer = async (
  input: AddPosCashTransferInput
): Promise<PosCashTransfer> => {
  const cleanAmount = round2(input.amount);
  if (Number.isNaN(cleanAmount) || cleanAmount <= 0) {
    throw new Error('กรุณากรอกจำนวนเงินมากกว่า 0 บาท');
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const dateKey = formatLocalDate(nowDate);
  const id = `ctr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cleanNote = input.note?.trim();
  const isCashToBank = input.direction === 'cash_to_bank';

  const transferDoc: PosCashTransfer = {
    id,
    dateKey,
    direction: input.direction,
    amount: cleanAmount,
    ...(cleanNote ? { note: cleanNote } : {}),
    createdBy: input.userName,
    createdAt: now,
  };

  // Net Worth stays identical: cashBalance and bankBalance move opposite by exact same amount
  const batch = writeBatch(db);
  batch.set(doc(db, POS_COL.cashTransfers, id), transferDoc);

  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      cashBalance: increment(isCashToBank ? -cleanAmount : cleanAmount),
      bankBalance: increment(isCashToBank ? cleanAmount : -cleanAmount),
      updatedAt: now,
    },
    { merge: true }
  );

  batch.set(
    doc(db, POS_COL.dailySummaries, dateKey),
    {
      dateKey,
      ...(isCashToBank
        ? { cashTransferOut: increment(cleanAmount) }
        : { cashTransferIn: increment(cleanAmount) }),
    },
    { merge: true }
  );

  await commitBatchOfflineSafe(batch);
  return transferDoc;
};

export const deletePosCashTransfer = async (
  transfer: PosCashTransfer
): Promise<void> => {
  const now = new Date().toISOString();
  const cleanAmount = round2(transfer.amount);
  const isCashToBank = transfer.direction === 'cash_to_bank';

  const batch = writeBatch(db);
  batch.delete(doc(db, POS_COL.cashTransfers, transfer.id));

  batch.set(
    doc(db, POS_COL.storeWallet, 'main'),
    {
      cashBalance: increment(isCashToBank ? cleanAmount : -cleanAmount),
      bankBalance: increment(isCashToBank ? -cleanAmount : cleanAmount),
      updatedAt: now,
    },
    { merge: true }
  );

  batch.set(
    doc(db, POS_COL.dailySummaries, transfer.dateKey),
    {
      dateKey: transfer.dateKey,
      ...(isCashToBank
        ? { cashTransferOut: increment(-cleanAmount) }
        : { cashTransferIn: increment(-cleanAmount) }),
    },
    { merge: true }
  );

  await commitBatchOfflineSafe(batch);
};

export const reverseStockInMovement = async (
  movement: PosStockMovement
): Promise<void> => {
  if (movement.type !== 'stock_in') {
    throw new Error('รายการนี้ไม่ใช่รายการรับของเข้า');
  }
  if (!isOnlineNow()) {
    throw new Error(
      'ขณะนี้กำลัง Offline ไม่สามารถยกเลิกรับของเข้าได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน'
    );
  }

  const now = new Date().toISOString();
  const addedQty = round2(Math.max(0, movement.qtyDelta || 0));
  const unitCost = round2(Math.max(0, movement.unitCost || 0));
  const addedCostValue = round2(addedQty * unitCost);
  const paymentSource = movement.paymentSource || 'transfer';

  const productRef = doc(db, POS_COL.products, movement.productId);
  const moveRef = doc(db, POS_COL.stockMovements, movement.id);
  const walletRef = doc(db, POS_COL.storeWallet, 'main');
  const summaryRef = doc(db, POS_COL.dailySummaries, movement.dateKey);
  const loanRef = movement.capitalLoanId
    ? doc(db, POS_COL.capitalLoans, movement.capitalLoanId)
    : null;

  await runTransaction(db, async (tx) => {
    const prodSnap = await tx.get(productRef);
    const loanSnap = loanRef ? await tx.get(loanRef) : null;

    if (prodSnap.exists()) {
      const prod = prodSnap.data() as PosProduct;
      const currStock = round2(prod.stockQty || 0);
      const currCost = round2(Math.max(0, prod.costAvg || 0));
      const newStock = round2(currStock - addedQty);

      let newCostAvg = currCost;
      if (newStock <= 0) {
        newCostAvg = 0;
      } else if (currStock > 0) {
        const remainingValue = round2(currStock * currCost - addedCostValue);
        newCostAvg = remainingValue > 0 ? round2(remainingValue / newStock) : 0;
      }

      tx.update(productRef, {
        stockQty: newStock,
        costAvg: newCostAvg,
        updatedAt: now,
      });
    }

    tx.delete(moveRef);

    if (addedCostValue > 0) {
      tx.set(
        walletRef,
        {
          totalInventoryCostValue: increment(-addedCostValue),
          ...(paymentSource === 'cash'
            ? { cashBalance: increment(addedCostValue) }
            : {}),
          ...(paymentSource === 'transfer'
            ? { bankBalance: increment(addedCostValue) }
            : {}),
          ...(paymentSource === 'unpaid_capital'
            ? { totalLoanOutstanding: increment(-addedCostValue) }
            : {}),
          updatedAt: now,
        },
        { merge: true }
      );

      if (paymentSource === 'cash') {
        tx.set(
          summaryRef,
          {
            dateKey: movement.dateKey,
            cashStockIn: increment(-addedCostValue),
          },
          { merge: true }
        );
      }

      if (
        paymentSource === 'unpaid_capital' &&
        loanRef &&
        loanSnap?.exists()
      ) {
        const loan = loanSnap.data() as PosCapitalLoan;
        const txs = loan.transactions || [];
        const filteredTx = movement.capitalLoanTxId
          ? txs.filter((item) => item.id !== movement.capitalLoanTxId)
          : txs.filter(
              (item) =>
                !(
                  item.method === 'stock_in' &&
                  item.amount === addedCostValue &&
                  item.createdAt === movement.createdAt
                )
            );

        let nextBorrowed = 0;
        let nextRepaid = 0;
        filteredTx.forEach((item) => {
          if (item.type === 'borrow') nextBorrowed += item.amount || 0;
          else nextRepaid += item.amount || 0;
        });
        nextBorrowed = round2(nextBorrowed);
        nextRepaid = round2(nextRepaid);
        const nextRemaining = round2(nextBorrowed - nextRepaid);

        if (filteredTx.length === 0 && nextBorrowed === 0 && nextRepaid === 0) {
          tx.delete(loanRef);
        } else {
          tx.set(
            loanRef,
            {
              borrowedAmount: nextBorrowed,
              repaidAmount: nextRepaid,
              remainingAmount: nextRemaining,
              transactions: filteredTx,
              updatedAt: now,
            },
            { merge: true }
          );
        }
      }
    }
  });
};

export interface PosTopSellerItem {
  productId: string;
  name: string;
  totalQty: number;
  totalRevenue: number;
  totalProfit: number;
  billCount: number;
}

export const fetchMonthTopSellers = async (
  monthPrefix: string
): Promise<PosTopSellerItem[]> => {
  if (!isOnlineNow()) {
    throw new Error('กำลัง Offline ไม่สามารถโหลดอันดับสินค้าขายดีได้');
  }
  const q = query(
    collection(db, POS_COL.sales),
    where('dateKey', '>=', `${monthPrefix}-01`),
    where('dateKey', '<=', `${monthPrefix}-31`)
  );
  const snap = await getDocs(q);
  const map = new Map<string, PosTopSellerItem>();

  snap.forEach((docSnap) => {
    const sale = docSnap.data() as PosSale;
    if (sale.status !== 'completed') return;
    const seenInBill = new Set<string>();
    (sale.items || []).forEach((item) => {
      const prev = map.get(item.productId) || {
        productId: item.productId,
        name: item.name,
        totalQty: 0,
        totalRevenue: 0,
        totalProfit: 0,
        billCount: 0,
      };
      const itemProfit = round2(
        item.subtotal - item.qty * Math.max(0, item.costAvgAtSale || 0)
      );
      prev.totalQty = round2(prev.totalQty + item.qty);
      prev.totalRevenue = round2(prev.totalRevenue + item.subtotal);
      prev.totalProfit = round2(prev.totalProfit + itemProfit);
      if (!seenInBill.has(item.productId)) {
        prev.billCount += 1;
        seenInBill.add(item.productId);
      }
      map.set(item.productId, prev);
    });
  });

  return Array.from(map.values());
};

export const resetPosTestData = async (options: {
  keepProducts: boolean;
}): Promise<{ clearedDocs: number; resetProducts: number }> => {
  if (!isOnlineNow()) {
    throw new Error('กำลัง Offline ไม่สามารถล้างข้อมูลทดสอบได้ กรุณาเชื่อมต่ออินเทอร์เน็ตก่อน');
  }

  const now = new Date().toISOString();
  const collectionsToDelete = [
    POS_COL.sales,
    POS_COL.stockMovements,
    POS_COL.debtors,
    POS_COL.debtPayments,
    POS_COL.dailySummaries,
    POS_COL.shifts,
    POS_COL.capitalLoans,
    POS_COL.expenses,
    POS_COL.cashTransfers,
  ];

  let batch = writeBatch(db);
  let opCount = 0;
  let clearedDocs = 0;
  let resetProducts = 0;

  const flush = async (force: boolean) => {
    if (opCount === 0) return;
    if (!force && opCount < 380) return;
    await batch.commit();
    batch = writeBatch(db);
    opCount = 0;
  };

  for (const colName of collectionsToDelete) {
    const snap = await getDocs(collection(db, colName));
    for (const docSnap of snap.docs) {
      batch.delete(docSnap.ref);
      opCount += 1;
      clearedDocs += 1;
      await flush(false);
    }
  }

  const prodSnap = await getDocs(collection(db, POS_COL.products));
  for (const docSnap of prodSnap.docs) {
    const prodData = docSnap.data() as Partial<PosProduct>;
    if (options.keepProducts && prodData.isActive !== false) {
      batch.set(
        docSnap.ref,
        {
          stockQty: 0,
          costAvg: 0,
          hasSold: false,
          updatedAt: now,
        },
        { merge: true }
      );
      resetProducts += 1;
    } else {
      batch.delete(docSnap.ref);
      clearedDocs += 1;
    }
    opCount += 1;
    await flush(false);
  }

  batch.set(doc(db, POS_COL.storeWallet, 'main'), {
    cashBalance: 0,
    bankBalance: 0,
    totalInventoryCostValue: 0,
    totalReceivables: 0,
    totalLoanOutstanding: 0,
    updatedAt: now,
  });
  opCount += 1;

  await flush(true);

  return { clearedDocs, resetProducts };
};

export interface PosSecurityPinConfig {
  enabled: boolean;
  pinHash: string;
}

export const hashPosPin = async (pin: string): Promise<string> => {
  const clean = pin.trim();
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(`swanhill-pos-pin:${clean}`);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `fb:${clean}`;
};

export const subscribeToPosSecurityPin = (
  cb: (cfg: PosSecurityPinConfig) => void
) => {
  const ref = doc(db, 'pos_settings', 'security');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        cb({ enabled: false, pinHash: '' });
        return;
      }
      const d = snap.data() as Partial<PosSecurityPinConfig>;
      cb({
        enabled: Boolean(d.enabled && d.pinHash),
        pinHash: d.pinHash || '',
      });
    },
    () => cb({ enabled: false, pinHash: '' })
  );
};

export const savePosSecurityPin = async (
  enabled: boolean,
  pinPlain: string | null,
  userName: string
): Promise<void> => {
  const ref = doc(db, 'pos_settings', 'security');
  const now = new Date().toISOString();
  if (!enabled) {
    await setDoc(
      ref,
      { enabled: false, pinHash: '', updatedBy: userName, updatedAt: now },
      { merge: true }
    );
    return;
  }
  const clean = (pinPlain || '').trim();
  if (!/^\d{4}$/.test(clean)) {
    throw new Error('กรุณาตั้งรหัส PIN เป็นตัวเลข 4 หลัก');
  }
  const pinHash = await hashPosPin(clean);
  await setDoc(
    ref,
    { enabled: true, pinHash, updatedBy: userName, updatedAt: now },
    { merge: true }
  );
};
