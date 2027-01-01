import QRCode from 'qrcode';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';

export interface PosPaymentConfig {
  promptPayId: string;
  accountName?: string;
}

const PAYMENT_CONFIG_DOC = () => doc(db, 'pos_settings', 'payment_config');

export const subscribeToPosPaymentConfig = (
  onChange: (cfg: PosPaymentConfig) => void
): (() => void) => {
  return onSnapshot(
    PAYMENT_CONFIG_DOC(),
    (snap) => {
      const data = snap.data() as Partial<PosPaymentConfig> | undefined;
      onChange({
        promptPayId: (data?.promptPayId || '').trim(),
        accountName: (data?.accountName || '').trim() || undefined,
      });
    },
    () => {
      onChange({ promptPayId: '' });
    }
  );
};

export const savePosPaymentConfig = async (
  cfg: PosPaymentConfig,
  updatedBy: string
): Promise<void> => {
  await setDoc(
    PAYMENT_CONFIG_DOC(),
    {
      promptPayId: cfg.promptPayId.trim(),
      accountName: (cfg.accountName || '').trim(),
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || 'owner',
    },
    { merge: true }
  );
};

// --- Official Thailand PromptPay EMVCo QR Payload Generator ---

const formatTlv = (id: string, value: string): string => {
  const len = String(value.length).padStart(2, '0');
  return `${id}${len}${value}`;
};

const crc16CcittFalse = (payload: string): string => {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
};

export const normalizePromptPayId = (raw: string): string =>
  raw.replace(/[^0-9]/g, '');

export const formatPromptPayDisplay = (raw: string): string => {
  const digits = normalizePromptPayId(raw);
  if (digits.length === 10 && digits.startsWith('0')) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 13) {
    return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(
      5,
      10
    )}-${digits.slice(10, 12)}-${digits.slice(12)}`;
  }
  return digits;
};

/**
 * Generates an official EMVCo Thailand PromptPay payload string.
 * Supports:
 * - 10-digit Thai mobile number (e.g. 0923985962 -> 0066923985962, tag 01)
 * - 13-digit National ID / Tax ID (tag 02)
 * - 15-digit e-Wallet ID (tag 03)
 */
export const generatePromptPayPayload = (
  rawId: string,
  amount?: number
): string => {
  const digits = normalizePromptPayId(rawId);
  if (!digits) {
    throw new Error('กรุณาระบุเบอร์พร้อมเพย์หรือเลขประจำตัวผู้เสียภาษี');
  }

  let targetSubTag = '01';
  let formattedTarget = '';

  if (digits.length === 10 && digits.startsWith('0')) {
    targetSubTag = '01';
    formattedTarget = `0066${digits.slice(1)}`;
  } else if (digits.length === 11 && digits.startsWith('66')) {
    targetSubTag = '01';
    formattedTarget = `00${digits}`;
  } else if (digits.length === 13 && digits.startsWith('0066')) {
    targetSubTag = '01';
    formattedTarget = digits;
  } else if (digits.length === 13) {
    targetSubTag = '02';
    formattedTarget = digits;
  } else if (digits.length === 15) {
    targetSubTag = '03';
    formattedTarget = digits;
  } else {
    throw new Error(
      'รูปแบบพร้อมเพย์ไม่ถูกต้อง (ใช้เบอร์มือถือ 10 หลัก, เลขบัตร 13 หลัก หรือ e-Wallet 15 หลัก)'
    );
  }

  const hasAmount = typeof amount === 'number' && !Number.isNaN(amount) && amount > 0;
  const merchantAccountInfo =
    formatTlv('00', 'A000000677010111') + formatTlv(targetSubTag, formattedTarget);

  const chunks = [
    formatTlv('00', '01'), // Payload Format Indicator
    formatTlv('01', hasAmount ? '12' : '11'), // 12 = Dynamic (with amount), 11 = Static
    formatTlv('29', merchantAccountInfo), // PromptPay Merchant Account Info
    formatTlv('53', '764'), // THB Currency Code
    ...(hasAmount ? [formatTlv('54', amount!.toFixed(2))] : []),
    formatTlv('58', 'TH'), // Country Code
  ];

  const payloadWithoutCrc = `${chunks.join('')}6304`;
  const crc = crc16CcittFalse(payloadWithoutCrc);
  return `${payloadWithoutCrc}${crc}`;
};

export const generatePromptPayQrDataUrl = async (
  rawId: string,
  amount?: number
): Promise<string> => {
  const payload = generatePromptPayPayload(rawId, amount);
  return QRCode.toDataURL(payload, {
    width: 320,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#FFFFFF',
    },
  });
};
