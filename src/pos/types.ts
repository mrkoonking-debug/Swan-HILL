export type PosTab = 'checkout' | 'products' | 'stock' | 'debtors' | 'shift' | 'finance';

export type PosPaymentMethod = 'cash' | 'transfer' | 'credit';

export type PosStockMovementType =
  | 'stock_in'
  | 'sale'
  | 'void_return'
  | 'expired'
  | 'damaged'
  | 'internal_use'
  | 'adjust';

export interface PosProduct {
  id: string;
  barcode?: string;
  /** Optional outer pack/case barcode that deducts `packSize` single units when scanned */
  packBarcode?: string;
  packSize?: number;
  packPrice?: number;
  /** Compact compressed JPEG thumbnail (base64 data URL, ~10KB) — works offline & free on Spark plan */
  imageDataUrl?: string;
  name: string;
  category: string;
  price: number;
  costAvg: number;
  stockQty: number;
  minStock?: number;
  unit: string;
  isQuickItem: boolean;
  isActive: boolean;
  hasSold?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PosSaleItem {
  productId: string;
  barcode?: string;
  name: string;
  qty: number;
  price: number;
  costAvgAtSale: number;
  subtotal: number;
}

export interface PosSale {
  id: string;
  receiptNo: string;
  dateKey: string; // YYYY-MM-DD
  createdAt: string;
  cashierName: string;
  items: PosSaleItem[];
  totalItems: number;
  discountAmount?: number;
  totalAmount: number;
  totalCost: number;
  paymentMethod: PosPaymentMethod;
  cashReceived?: number;
  cashChange?: number;
  debtorId?: string;
  debtorName?: string;
  debtorBalanceAfter?: number;
  status: 'completed' | 'voided';
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
  editedAt?: string;
  editedBy?: string;
  editReason?: string;
}

export interface PosStockMovement {
  id: string;
  dateKey: string;
  productId: string;
  productName: string;
  type: PosStockMovementType;
  qtyDelta: number;
  unitCost?: number;
  paymentSource?: 'cash' | 'transfer' | 'unpaid_capital';
  capitalLoanId?: string;
  capitalLoanTxId?: string;
  packNote?: string;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface PosDebtor {
  id: string;
  name: string;
  phone?: string;
  group: 'resort_guest' | 'general';
  linkedBookingId?: string;
  linkedRoomNumber?: string;
  balance: number;
  creditLimit?: number; // 0 or omitted = unlimited
  totalCharged: number;
  totalPaid: number;
  updatedAt: string;
}

export interface PosDebtPayment {
  id: string;
  dateKey: string;
  debtorId: string;
  debtorName: string;
  amount: number;
  method: 'cash' | 'transfer' | 'wage_deduction';
  wageBearer?: 'minimart' | 'resort';
  offsetLoanId?: string;
  offsetLoanLenderName?: string;
  pendingResortReimbursement?: boolean;
  reimbursedAt?: string;
  reimbursedMethod?: 'cash' | 'transfer';
  reimbursedBy?: string;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface PosDailySummary {
  dateKey: string;
  salesCount: number;
  totalSales: number;
  totalCogs: number;
  cashSales: number;
  transferSales: number;
  creditSales: number;
  debtRepaidCash: number;
  debtRepaidTransfer: number;
  debtRepaidWage?: number;
  cashExpenses?: number;
  cashStockIn?: number;
  cashCapitalIn?: number;
  cashCapitalOut?: number;
  cashReimbursed?: number;
  cashTransferIn?: number;
  cashTransferOut?: number;
  totalExpenses: number;
  totalWriteOffCost?: number;
}

export interface PosShift {
  id: string;
  dateKey: string;
  openedAt: string;
  closedAt?: string;
  openingFloat: number;
  expectedCash: number;
  countedCash?: number;
  cashDiff?: number;
  summarySnapshot?: Partial<PosDailySummary>;
  status: 'open' | 'closed';
  closedBy?: string;
}

export interface PosCapitalLoanTransaction {
  id: string;
  type: 'borrow' | 'repay';
  amount: number;
  method: 'cash' | 'transfer' | 'wage_deduction' | 'stock_in';
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface PosCapitalLoan {
  id: string;
  lenderName: string;
  borrowedAmount: number;
  repaidAmount: number;
  remainingAmount: number;
  note?: string;
  transactions: PosCapitalLoanTransaction[];
  updatedAt: string;
}

export interface PosExpense {
  id: string;
  dateKey: string;
  category: string;
  title: string;
  amount: number;
  paymentMethod: 'cash' | 'transfer' | 'wage_deduction';
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface PosStoreWallet {
  cashBalance: number;
  bankBalance: number;
  totalInventoryCostValue: number;
  totalReceivables: number;
  totalLoanOutstanding: number;
  updatedAt?: string;
}

export interface PosCashTransfer {
  id: string;
  dateKey: string;
  direction: 'cash_to_bank' | 'bank_to_cash';
  amount: number;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export const POS_CATEGORIES = [
  'เครื่องดื่ม',
  'เบียร์ / แอลกอฮอล์',
  'ขนม',
  'อาหารสำเร็จรูป',
  'ของสด / ไข่ / เครื่องปรุง',
  'ของใช้',
  'ซักผ้า / ทำความสะอาด',
  'อาหารสัตว์',
  'น้ำแข็ง/อื่นๆ',
] as const;

export const POS_UNITS = ['ชิ้น', 'ขวด', 'กระป๋อง', 'ห่อ', 'ซอง', 'กล่อง', 'ถุง', 'แพ็ก'] as const;

export const POS_EXPENSE_CATEGORIES = [
  'ค่าน้ำ/ค่าไฟ',
  'ค่าแรง',
  'ถุง/บรรจุภัณฑ์',
  'ค่าขนส่ง/น้ำมัน',
  'ซ่อมแซม/อุปกรณ์',
  'อื่นๆ',
] as const;
