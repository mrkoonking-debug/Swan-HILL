import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Printer,
  Download,
  Copy,
  Check,
  X,
  Bluetooth,
  Usb,
  Loader2,
  Unplug,
  Share2,
} from 'lucide-react';
import { formatThaiDate } from '../../utils/dateUtils';
import { formatReceiptProductName } from '../utils/posNameUtils';
import {
  disconnectDirectPrinter,
  getConnectedDirectPrinter,
  getSavedPrinterPref,
  isWebBluetoothSupported,
  isWebUsbSupported,
  printEscPosViaBluetooth,
  printEscPosViaUsb,
  renderSaleReceiptToEscPos,
  trySilentReconnectDirectPrinter,
} from '../utils/directThermalPrinter';
import type { PosSale } from '../types';

interface PosReceiptModalProps {
  sale: PosSale | null;
  onClose: () => void;
  autoPrint?: boolean;
  autoPrintEnabled?: boolean;
  onToggleAutoPrint?: () => void;
}

const formatThaiDateTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = formatThaiDate(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart} ${hh}:${mm}`;
};

const formatMoney = (val: number): string =>
  val.toLocaleString('th-TH', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

const buildReceiptText = (sale: PosSale): string => {
  const lines: string[] = [
    'SWAN HILL MINIMART',
    'บ้านพัก Swan HILL • สระบุรี',
    '--------------------------------',
    `เลขที่บิล: ${sale.receiptNo}`,
    `วันที่: ${formatThaiDateTime(sale.createdAt)}`,
  ];

  if (sale.status === 'voided') {
    lines.push('*** ยกเลิกบิลแล้ว (VOIDED) ***');
  }

  lines.push('--------------------------------');
  sale.items.forEach((item) => {
    lines.push(`${formatReceiptProductName(item.name)}`);
    lines.push(
      `  ${item.qty} x ฿${formatMoney(item.price)} = ฿${formatMoney(item.subtotal)}`
    );
  });
  lines.push('--------------------------------');
  lines.push(`จำนวนชิ้นรวม: ${sale.totalItems} ชิ้น`);
  if ((sale.discountAmount || 0) > 0) {
    lines.push(
      `รวมก่อนลด: ฿${formatMoney(sale.totalAmount + (sale.discountAmount || 0))}`
    );
    lines.push(`ส่วนลด: -฿${formatMoney(sale.discountAmount || 0)}`);
  }
  lines.push(`ยอดสุทธิ: ฿${formatMoney(sale.totalAmount)}`);

  if (sale.paymentMethod === 'cash') {
    lines.push('ชำระด้วย: เงินสด');
    lines.push(`รับเงิน: ฿${formatMoney(sale.cashReceived ?? sale.totalAmount)}`);
    lines.push(`เงินทอน: ฿${formatMoney(sale.cashChange ?? 0)}`);
  } else if (sale.paymentMethod === 'transfer') {
    lines.push('ชำระด้วย: เงินโอน');
  } else {
    lines.push('ชำระด้วย: ติดบิล / ค้างชำระ');
    lines.push(`ผู้ติดบิล: ${sale.debtorName || '-'}`);
    if (sale.debtorBalanceAfter !== undefined) {
      lines.push(`ยอดค้างสะสม: ฿${formatMoney(sale.debtorBalanceAfter)}`);
    }
  }

  lines.push('--------------------------------');
  lines.push('ขอบคุณที่ใช้บริการครับ');
  return lines.join('\n');
};

export const PosReceiptModal: React.FC<PosReceiptModalProps> = ({
  sale,
  onClose,
  autoPrint = false,
  autoPrintEnabled = false,
  onToggleAutoPrint,
}) => {
  const receiptRef = useRef<HTMLDivElement>(null);
  const autoPrintedSaleIdRef = useRef<string | null>(null);
  const [copiedSaleId, setCopiedSaleId] = useState<string | null>(null);
  const [isSavingImg, setIsSavingImg] = useState(false);
  const [isSharingImg, setIsSharingImg] = useState(false);
  const [isDirectPrinting, setIsDirectPrinting] = useState(false);
  const [directStatus, setDirectStatus] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [connectedPrinter, setConnectedPrinter] = useState<{
    type: 'bluetooth' | 'usb' | null;
    name: string;
  }>(() => getConnectedDirectPrinter());

  // Silently auto-reconnect to any previously authorized USB / BLE printer on open
  useEffect(() => {
    if (!sale) return;
    let active = true;
    void trySilentReconnectDirectPrinter().then((res) => {
      if (active && res.type) {
        setConnectedPrinter(res);
      }
    });
    return () => {
      active = false;
    };
  }, [sale]);

  const copied = sale ? copiedSaleId === sale.id : false;
  const btSupported = isWebBluetoothSupported();
  const usbSupported = isWebUsbSupported();
  const preferredTransport: 'bluetooth' | 'usb' =
    connectedPrinter.type ||
    getSavedPrinterPref()?.type ||
    (btSupported ? 'bluetooth' : 'usb');

  const handleDirectPrint = useCallback(
    async (
      transport: 'bluetooth' | 'usb',
      forcePickNew = false
    ) => {
      if (!sale) return;
      setIsDirectPrinting(true);
      setDirectStatus(null);
      try {
        if (!forcePickNew && !getConnectedDirectPrinter().type) {
          const auto = await trySilentReconnectDirectPrinter();
          if (auto.type) {
            setConnectedPrinter(auto);
            transport = auto.type;
          }
        }
        const escPosBytes = await renderSaleReceiptToEscPos(sale);
        const name =
          transport === 'bluetooth'
            ? await printEscPosViaBluetooth(escPosBytes, forcePickNew)
            : await printEscPosViaUsb(escPosBytes, forcePickNew);
        setConnectedPrinter(getConnectedDirectPrinter());
        setDirectStatus({
          type: 'ok',
          text: `พิมพ์ใบเสร็จออก "${name}" เรียบร้อย (ไร้ลายน้ำ)`,
        });
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'เชื่อมต่อเครื่องพิมพ์ไม่สำเร็จ';
        // User simply cancelled the browser picker -> keep quiet
        if (/cancel|aborted|NotFoundError|User cancelled/i.test(msg)) {
          setDirectStatus(null);
        } else {
          setDirectStatus({ type: 'err', text: msg });
        }
      } finally {
        setIsDirectPrinting(false);
      }
    },
    [sale]
  );

  const handleDisconnectPrinter = async () => {
    await disconnectDirectPrinter();
    setConnectedPrinter({ type: null, name: '' });
    setDirectStatus({ type: 'ok', text: 'ตัดการเชื่อมต่อเครื่องพิมพ์แล้ว' });
  };

  const cleanupPrintPortal = useCallback(() => {
    if (typeof document === 'undefined') return;
    document.body.classList.remove('pos-printing-receipt');
    const existing = document.getElementById('pos-print-portal');
    if (existing) existing.remove();
  }, []);

  useEffect(() => {
    return () => {
      cleanupPrintPortal();
    };
  }, [cleanupPrintPortal]);

  // Synchronous, WebKit/iPadOS-safe system print (clones receipt directly onto body outside modal blur)
  const triggerThermalPrint = useCallback(() => {
    if (typeof document === 'undefined') return;
    cleanupPrintPortal();

    const receiptNode = receiptRef.current;
    if (receiptNode) {
      const portal = document.createElement('div');
      portal.id = 'pos-print-portal';
      portal.appendChild(receiptNode.cloneNode(true));
      document.body.appendChild(portal);
    }

    document.body.classList.add('pos-printing-receipt');

    const handleAfterPrint = () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      cleanupPrintPortal();
    };
    window.addEventListener('afterprint', handleAfterPrint);

    // Call window.print() SYNCHRONOUSLY inside user gesture so Chrome/Safari on iPadOS NEVER blocks it
    window.print();
  }, [cleanupPrintPortal]);

  useEffect(() => {
    if (!sale || !autoPrint) return;
    if (autoPrintedSaleIdRef.current === sale.id) return;
    autoPrintedSaleIdRef.current = sale.id;
    const t = window.setTimeout(() => {
      void (async () => {
        const current = await trySilentReconnectDirectPrinter();
        if (current.type) {
          setConnectedPrinter(current);
          await handleDirectPrint(current.type, false);
        } else {
          triggerThermalPrint();
        }
      })();
    }, 260);
    return () => window.clearTimeout(t);
  }, [sale, autoPrint, handleDirectPrint, triggerThermalPrint]);

  if (!sale) return null;

  const handleSaveImage = async () => {
    if (!receiptRef.current) return;
    setIsSavingImg(true);
    try {
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(receiptRef.current, {
        scale: 2.5,
        backgroundColor: '#ffffff',
        useCORS: true,
      });
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `receipt-${sale.receiptNo}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error('[POS] save receipt image error:', err);
    } finally {
      setIsSavingImg(false);
    }
  };

  // Native iPadOS / iOS / Android Share Sheet with receipt PNG (send straight to AirPrint, printer apps, or LINE)
  const handleShareReceiptImage = async () => {
    if (!receiptRef.current) return;
    setIsSharingImg(true);
    try {
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(receiptRef.current, {
        scale: 2.5,
        backgroundColor: '#ffffff',
        useCORS: true,
      });
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );
      if (blob && typeof navigator !== 'undefined' && 'share' in navigator) {
        const file = new File([blob], `receipt-${sale.receiptNo}.png`, {
          type: 'image/png',
        });
        const navShare = navigator as Navigator & {
          canShare?: (data?: ShareData) => boolean;
        };
        if (!navShare.canShare || navShare.canShare({ files: [file] })) {
          await navigator.share({
            title: `ใบเสร็จ ${sale.receiptNo}`,
            files: [file],
          });
          return;
        }
      }
      // Fallback: download PNG if Web Share file sharing isn't available
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `receipt-${sale.receiptNo}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/abort|cancel/i.test(msg)) {
        console.error('[POS] share receipt image error:', err);
      }
    } finally {
      setIsSharingImg(false);
    }
  };

  const handleCopyText = async () => {
    const text = buildReceiptText(sale);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedSaleId(sale.id);
    window.setTimeout(() => {
      setCopiedSaleId((prev) => (prev === sale.id ? null : prev));
    }, 2000);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-[#f5f5f7] rounded-[28px] border border-black/[0.08] p-4 shadow-2xl space-y-3 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm font-semibold text-[#1d1d1f] truncate">
              ใบเสร็จ {sale.receiptNo}
            </span>
            <span
              className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full shrink-0 ${
                sale.paymentMethod === 'cash'
                  ? 'bg-[#DCFCE7] text-[#15803D]'
                  : sale.paymentMethod === 'transfer'
                  ? 'bg-[#DBEAFE] text-[#1D4ED8]'
                  : 'bg-[#FEF3C7] text-[#B45309]'
              }`}
            >
              {sale.paymentMethod === 'cash'
                ? 'เงินสด'
                : sale.paymentMethod === 'transfer'
                ? 'เงินโอน'
                : 'ติดบิล'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white hover:bg-black/[0.06] flex items-center justify-center text-[#6e6e73] cursor-pointer shrink-0"
            aria-label="ปิด"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Printable 58mm Thermal Receipt Card */}
        <div className="flex justify-center">
          <div
            id="pos-thermal-receipt"
            ref={receiptRef}
            className="w-full max-w-[280px] bg-white text-black px-4 py-5 rounded-xl border border-black/[0.08] shadow-xs text-[12px] leading-snug tabular-nums"
          >
            {/* Header */}
            <div className="text-center space-y-0.5 pb-2.5">
              <p className="text-[14px] font-bold tracking-wide">
                SWAN HILL MINIMART
              </p>
              <p className="text-[10.5px] text-black/70">
                บ้านพัก Swan HILL • สระบุรี
              </p>
              <p className="text-[10.5px] text-black/70 pt-1">
                ใบเสร็จรับเงิน / อย่างย่อ
              </p>
            </div>

            <div className="border-t border-dashed border-black/60 my-2" />

            <div className="space-y-0.5 text-[10.5px]">
              <div className="flex justify-between gap-2">
                <span className="text-black/70">เลขที่บิล</span>
                <span className="font-mono font-medium">{sale.receiptNo}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-black/70">วัน/เวลา</span>
                <span>{formatThaiDateTime(sale.createdAt)}</span>
              </div>
            </div>

            {sale.status === 'voided' && (
              <div className="my-2 py-1 px-2 border border-black text-center font-bold text-[11px]">
                *** ยกเลิกบิลแล้ว (VOIDED) ***
                {sale.voidReason && (
                  <p className="font-normal text-[10px] mt-0.5">
                    เหตุผล: {sale.voidReason}
                  </p>
                )}
              </div>
            )}

            <div className="border-t border-dashed border-black/60 my-2" />

            {/* Items */}
            <div className="space-y-1.5">
              {sale.items.map((item, idx) => (
                <div key={`${item.productId}-${idx}`} className="space-y-0.5">
                  <div className="font-medium leading-tight break-words">
                    {formatReceiptProductName(item.name)}
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-black/75">
                      {item.qty} x ฿{formatMoney(item.price)}
                    </span>
                    <span className="font-medium">
                      ฿{formatMoney(item.subtotal)}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-dashed border-black/60 my-2.5" />

            {/* Totals */}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span>จำนวนชิ้นรวม</span>
                <span className="font-medium">{sale.totalItems} ชิ้น</span>
              </div>
              {(sale.discountAmount || 0) > 0 && (
                <>
                  <div className="flex justify-between text-[11px]">
                    <span>รวมก่อนลด</span>
                    <span>
                      ฿{formatMoney(sale.totalAmount + (sale.discountAmount || 0))}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span>ส่วนลด</span>
                    <span>-฿{formatMoney(sale.discountAmount || 0)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between items-baseline pt-0.5">
                <span className="text-[13px] font-bold">ยอดสุทธิ</span>
                <span className="text-[18px] font-bold">
                  ฿{formatMoney(sale.totalAmount)}
                </span>
              </div>
            </div>

            <div className="border-t border-dashed border-black/60 my-2" />

            {/* Payment details — prominent boxed badge so payment method is unmistakable */}
            <div className="space-y-1 text-[11px]">
              <div className="border-[1.5px] border-black rounded-md px-2 py-1 text-center font-bold text-[12px]">
                {sale.paymentMethod === 'cash'
                  ? 'ชำระด้วย: เงินสด'
                  : sale.paymentMethod === 'transfer'
                  ? 'ชำระด้วย: เงินโอน'
                  : 'ชำระด้วย: ติดบิล / ค้างชำระ'}
              </div>

              {sale.paymentMethod === 'cash' && (
                <>
                  <div className="flex justify-between pt-0.5">
                    <span>รับเงินสด</span>
                    <span className="font-semibold">
                      ฿{formatMoney(sale.cashReceived ?? sale.totalAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-[12px]">
                    <span>เงินทอน</span>
                    <span>฿{formatMoney(sale.cashChange ?? 0)}</span>
                  </div>
                </>
              )}

              {sale.paymentMethod === 'transfer' && (
                <div className="flex justify-between pt-0.5">
                  <span>ยอดโอนชำระ</span>
                  <span className="font-bold">
                    ฿{formatMoney(sale.totalAmount)}
                  </span>
                </div>
              )}

              {sale.paymentMethod === 'credit' && (
                <>
                  <div className="flex justify-between gap-2 pt-0.5">
                    <span>ผู้ติดบิล</span>
                    <span className="font-bold text-right break-words">
                      {sale.debtorName || '-'}
                    </span>
                  </div>
                  {sale.debtorBalanceAfter !== undefined && (
                    <div className="flex justify-between font-bold text-[12px]">
                      <span>ยอดค้างสะสม</span>
                      <span>฿{formatMoney(sale.debtorBalanceAfter)}</span>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="border-t border-dashed border-black/60 my-2.5" />

            <div className="text-center text-[10.5px] space-y-0.5 text-black/80">
              <p className="font-medium">ขอบคุณที่ใช้บริการครับ</p>
              <p className="text-[10px] text-black/60">
                โปรดเก็บใบเสร็จไว้เป็นหลักฐาน
              </p>
            </div>
          </div>
        </div>

        {/* Primary Print Card — Direct BLE/USB on Android/PC, Native System Print + Share on iPad/iOS */}
        <div className="rounded-2xl bg-white border border-black/[0.08] p-3 space-y-2">
          {btSupported || usbSupported ? (
            <>
              <button
                type="button"
                disabled={isDirectPrinting}
                onClick={() => void handleDirectPrint(preferredTransport, false)}
                className="w-full h-11 px-4 rounded-full bg-[#16A34A] hover:bg-[#15803D] active:scale-[0.985] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 shadow-xs transition-all"
              >
                {isDirectPrinting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>
                  {isDirectPrinting
                    ? 'กำลังพิมพ์ใบเสร็จ...'
                    : 'พิมพ์ใบเสร็จทันที (ไร้ลายน้ำ)'}
                </span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                {connectedPrinter.type ? (
                  <span className="inline-flex items-center gap-1.5 text-[#15803D] font-semibold truncate">
                    <span className="w-2 h-2 rounded-full bg-[#16A34A] shrink-0" />
                    <span className="truncate">{connectedPrinter.name}</span>
                  </span>
                ) : (
                  <span className="text-[#667085]">
                    กดพิมพ์ได้เลย (จำเครื่องพิมพ์อัตโนมัติ)
                  </span>
                )}
                <div className="flex items-center gap-1.5 shrink-0">
                  {btSupported && (
                    <button
                      type="button"
                      disabled={isDirectPrinting}
                      onClick={() => void handleDirectPrint('bluetooth', true)}
                      className="h-6 px-2 rounded-full bg-[#EEF5FF] hover:bg-[#DBEAFE] text-[#1D4ED8] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      title="เลือก/เปลี่ยนเครื่องพิมพ์ Bluetooth"
                    >
                      <Bluetooth className="w-3 h-3" />
                      <span>BT</span>
                    </button>
                  )}
                  {usbSupported && (
                    <button
                      type="button"
                      disabled={isDirectPrinting}
                      onClick={() => void handleDirectPrint('usb', true)}
                      className="h-6 px-2 rounded-full bg-[#E6FCF5] hover:bg-[#C3FAE8] text-[#0F766E] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      title="เลือก/เปลี่ยนเครื่องพิมพ์สาย USB"
                    >
                      <Usb className="w-3 h-3" />
                      <span>USB</span>
                    </button>
                  )}
                  {connectedPrinter.type && (
                    <button
                      type="button"
                      onClick={() => void handleDisconnectPrinter()}
                      className="h-6 px-2 rounded-full bg-[#F2F4F7] hover:bg-[#FEE2E2] text-[#667085] hover:text-[#B91C1C] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                      title="ตัดการเชื่อมต่อเครื่องพิมพ์"
                    >
                      <Unplug className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={triggerThermalPrint}
                className="w-full h-11 px-4 rounded-full bg-[#16A34A] hover:bg-[#15803D] active:scale-[0.985] text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-xs transition-all"
              >
                <Printer className="w-4 h-4" />
                <span>พิมพ์ใบเสร็จ (AirPrint / ระบบเครื่อง)</span>
              </button>
              <button
                type="button"
                disabled={isSharingImg}
                onClick={() => void handleShareReceiptImage()}
                className="w-full h-10 px-4 rounded-full bg-[#EEF5FF] hover:bg-[#DBEAFE] active:scale-[0.985] text-[#1D4ED8] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-all"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>
                  {isSharingImg
                    ? 'กำลังเตรียมใบเสร็จ...'
                    : 'แชร์ / ส่งไปแอปเครื่องปริ้น (หรือ LINE)'}
                </span>
              </button>
              <p className="text-[10.5px] text-[#667085] leading-snug px-0.5">
                เครื่องปริ้น Wi-Fi/AirPrint กดปุ่มเขียวได้เลย • ถ้าเป็นเครื่องปริ้น Bluetooth 58 มม. บน iPad เปิดเว็บในแอปฟรี <strong>Bluefy</strong> จะยิงตรงได้เหมือน Android
              </p>
            </>
          )}

          {directStatus && (
            <p
              className={`text-[11px] leading-snug font-medium px-2.5 py-1.5 rounded-xl ${
                directStatus.type === 'ok'
                  ? 'bg-[#ECFDF3] text-[#15803D]'
                  : 'bg-[#FEF2F2] text-[#B91C1C]'
              }`}
            >
              {directStatus.text}
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <button
            type="button"
            onClick={triggerThermalPrint}
            className="h-10 px-3 rounded-full bg-white hover:bg-black/[0.05] text-[#1d1d1f] border border-black/[0.08] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>พิมพ์ผ่านระบบ</span>
          </button>

          <button
            type="button"
            disabled={isSavingImg}
            onClick={() => void handleSaveImage()}
            className="h-10 px-3 rounded-full bg-white hover:bg-black/[0.05] text-[#1d1d1f] border border-black/[0.08] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isSavingImg ? 'กำลังสร้าง...' : 'บันทึกรูปภาพ'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyText()}
            className="h-10 px-3 rounded-full bg-white hover:bg-black/[0.05] text-[#1d1d1f] border border-black/[0.08] text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#1d6f3a]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'คัดลอกแล้ว' : 'คัดลอกข้อความ'}</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="h-10 px-3 rounded-full bg-[#e8e8ed] hover:bg-[#dcdce2] text-[#1d1d1f] text-xs font-medium cursor-pointer"
          >
            ปิดหน้าต่าง
          </button>
        </div>

        {onToggleAutoPrint && (
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl bg-white border border-black/[0.06]">
            <span className="text-[11.5px] font-medium text-[#344054]">
              พิมพ์ใบเสร็จอัตโนมัติหลังขาย
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={autoPrintEnabled}
              onClick={onToggleAutoPrint}
              className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer inline-flex items-center ${
                autoPrintEnabled ? 'bg-[#16A34A] justify-end' : 'bg-black/15 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-xs" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
