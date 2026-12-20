import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  X,
  Volume2,
  VolumeX,
  Minus,
  Plus,
  ShoppingBag,
  ChevronUp,
  ChevronDown,
  CameraOff,
} from 'lucide-react';
import type { PosProduct } from '../types';

interface CartEntry {
  product: PosProduct;
  qty: number;
}

interface PosCameraScannerProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: 'continuous' | 'single';
  title?: string;
  subtitle?: string;
  onScanSingle?: (code: string) => void;
  onScanBarcode?: (code: string) => { found: boolean; label: string };
  cart?: CartEntry[];
  onUpdateQty?: (productId: string, delta: number) => void;
  onProceedToPay?: () => void;
}

const COOLDOWN_MS = 1500;
const SCANNER_ELEMENT_ID = 'pos-html5-qrcode-reader';

const playScanBeep = (ok: boolean, audioCtxRef: React.MutableRefObject<AudioContext | null>) => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? 'sine' : 'triangle';
    osc.frequency.value = ok ? 1250 : 320;
    gain.gain.value = 0.14;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    osc.start(now);
    osc.stop(now + (ok ? 0.09 : 0.17));
  } catch {
    // Ignore audio errors on restricted devices
  }
};

export const PosCameraScanner: React.FC<PosCameraScannerProps> = (props) => {
  if (!props.isOpen) return null;
  return <PosCameraScannerOverlay {...props} />;
};

const PosCameraScannerOverlay: React.FC<PosCameraScannerProps> = ({
  onClose,
  mode = 'continuous',
  title,
  subtitle,
  onScanSingle,
  onScanBarcode,
  cart = [],
  onUpdateQty,
  onProceedToPay,
}) => {
  const onScanRef = useRef(onScanBarcode);
  const onScanSingleRef = useRef(onScanSingle);
  const onCloseRef = useRef(onClose);
  const hasDecodedSingleRef = useRef(false);
  const soundEnabledRef = useRef(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastScanMapRef = useRef<Map<string, number>>(new Map());
  const feedbackTimerRef = useRef<number | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastFeedback, setLastFeedback] = useState<{
    found: boolean;
    label: string;
  } | null>(null);
  const [cartExpanded, setCartExpanded] = useState(false);

  useEffect(() => {
    onScanRef.current = onScanBarcode;
    onScanSingleRef.current = onScanSingle;
    onCloseRef.current = onClose;
  }, [onScanBarcode, onScanSingle, onClose]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    let cancelled = false;
    const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID, {
      verbose: false,
      formatsToSupport: [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.ITF,
        Html5QrcodeSupportedFormats.QR_CODE,
      ],
    });

    const startCamera = async () => {
      try {
        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: (viewfinderWidth, viewfinderHeight) => {
              const w = Math.min(280, Math.floor(viewfinderWidth * 0.82));
              const h = Math.min(160, Math.floor(viewfinderHeight * 0.48));
              return { width: Math.max(180, w), height: Math.max(100, h) };
            },
            aspectRatio: 1.333,
          },
          (decodedText) => {
            if (cancelled) return;
            const code = decodedText.trim();
            if (!code) return;

            if (mode === 'single') {
              if (hasDecodedSingleRef.current) return;
              hasDecodedSingleRef.current = true;
              if (soundEnabledRef.current) {
                playScanBeep(true, audioCtxRef);
              }
              if (typeof navigator !== 'undefined' && navigator.vibrate) {
                navigator.vibrate(60);
              }
              onScanSingleRef.current?.(code);
              onCloseRef.current();
              return;
            }

            const now = Date.now();
            const prev = lastScanMapRef.current.get(code) ?? 0;
            if (now - prev < COOLDOWN_MS) return;
            lastScanMapRef.current.set(code, now);

            const result = onScanRef.current?.(code) || {
              found: false,
              label: code,
            };
            if (soundEnabledRef.current) {
              playScanBeep(result.found, audioCtxRef);
            }
            if (typeof navigator !== 'undefined' && navigator.vibrate) {
              navigator.vibrate(result.found ? 60 : [40, 40, 40]);
            }

            setLastFeedback(result);
            if (feedbackTimerRef.current !== null) {
              window.clearTimeout(feedbackTimerRef.current);
            }
            feedbackTimerRef.current = window.setTimeout(() => {
              setLastFeedback(null);
            }, 1800);
          },
          () => {
            // Ignore frame decode misses
          }
        );
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof Error
              ? err.message
              : 'ไม่สามารถเปิดกล้องได้ กรุณาอนุญาตสิทธิ์การใช้กล้อง';
          setCameraError(msg);
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      const stopPromise = scanner.isScanning
        ? scanner.stop()
        : Promise.resolve();
      stopPromise
        .catch(() => {})
        .finally(() => {
          try {
            scanner.clear();
          } catch {
            // Ignore cleanup errors
          }
        });
    };
  }, [mode]);

  const totalItems = cart.reduce((sum, e) => sum + e.qty, 0);
  const totalAmount = cart.reduce((sum, e) => sum + e.product.price * e.qty, 0);

  return (
    <div className="fixed inset-0 z-50 bg-black flex flex-col font-['Prompt']">
      {/* Top Overlay Header */}
      <div className="px-4 py-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/80 to-transparent z-10">
        <div className="text-white min-w-0">
          <p className="text-sm font-semibold truncate">
            {title || (mode === 'single' ? 'สแกนบาร์โค้ดด้วยกล้อง' : 'สแกนบาร์โค้ดต่อเนื่อง')}
          </p>
          <p className="text-[11px] text-white/70">
            {subtitle ||
              (mode === 'single'
                ? 'เล็งกล้องไปที่บาร์โค้ดเพื่ออ่านค่าอัตโนมัติ'
                : 'Cooldown 1.5 วิ กันสแกนเบิ้ล')}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            title={soundEnabled ? 'ปิดเสียง' : 'เปิดเสียง'}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            aria-label="ปิดกล้อง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Camera Viewport */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden bg-black">
        <div id={SCANNER_ELEMENT_ID} className="w-full max-w-lg" />

        {cameraError && (
          <div className="absolute inset-0 flex items-center justify-center p-6 bg-black/85">
            <div className="max-w-xs text-center space-y-2.5 text-white">
              <CameraOff className="w-10 h-10 text-white/60 mx-auto" />
              <p className="text-sm font-semibold">เปิดกล้องไม่สำเร็จ</p>
              <p className="text-xs text-white/70 leading-relaxed">
                {cameraError}
              </p>
            </div>
          </div>
        )}

        {/* Live Scan Toast inside camera */}
        {lastFeedback && (
          <div
            className={`absolute top-4 left-1/2 -translate-x-1/2 max-w-[90%] px-4 py-2 rounded-full text-xs font-medium shadow-xl whitespace-nowrap truncate ${
              lastFeedback.found
                ? 'bg-[#30d158] text-black'
                : 'bg-[#ff453a] text-white'
            }`}
          >
            {lastFeedback.found ? '✓ เพิ่มแล้ว: ' : 'ไม่พบสินค้า: '}
            {lastFeedback.label}
          </div>
        )}
      </div>

      {/* Bottom Bar */}
      {mode === 'single' ? (
        <div className="bg-[#fbfbfd] text-[#1d1d1f] rounded-t-[28px] shadow-2xl p-4 flex items-center justify-between gap-3 z-10">
          <p className="text-xs text-[#475467]">
            เมื่อกล้องอ่านบาร์โค้ดสำเร็จจะปิดและเติมข้อมูลให้ทันที
          </p>
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-5 rounded-full bg-[#1d1d1f] text-white text-xs font-semibold shrink-0 cursor-pointer"
          >
            ปิดกล้อง
          </button>
        </div>
      ) : (
        <div className="bg-[#fbfbfd] text-[#1d1d1f] rounded-t-[28px] shadow-2xl p-4 space-y-3 z-10 max-h-[55vh] flex flex-col">
          {cartExpanded && cart.length > 0 && (
            <div className="overflow-y-auto space-y-2 max-h-48 pr-1 border-b border-black/[0.06] pb-3">
              {cart.map(({ product, qty }) => (
                <div
                  key={product.id}
                  className="flex items-center justify-between gap-2 bg-[#f5f5f7] rounded-2xl px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold truncate">{product.name}</p>
                    <p className="text-[11px] text-[#6e6e73] tabular-nums">
                      ฿{product.price.toLocaleString()} / {product.unit}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    <button
                      type="button"
                      onClick={() => onUpdateQty?.(product.id, -1)}
                      className="w-7 h-7 rounded-full bg-white border border-black/[0.08] flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center text-xs font-semibold">
                      {qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdateQty?.(product.id, 1)}
                      className="w-7 h-7 rounded-full bg-[#1d1d1f] text-white flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={cart.length === 0}
              onClick={() => setCartExpanded((v) => !v)}
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer disabled:opacity-50"
            >
              <div className="w-10 h-10 rounded-full bg-[#f2f2f7] flex items-center justify-center relative shrink-0">
                <ShoppingBag className="w-4.5 h-4.5 text-[#1d1d1f]" />
                {totalItems > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-[#1d1d1f] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {totalItems}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] text-[#6e6e73] flex items-center gap-1">
                  <span>ตะกร้าสินค้า</span>
                  {cart.length > 0 &&
                    (cartExpanded ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronUp className="w-3 h-3" />
                    ))}
                </p>
                <p className="text-base font-bold tabular-nums">
                  ฿{totalAmount.toLocaleString('th-TH', { maximumFractionDigits: 2 })}
                </p>
              </div>
            </button>

            <button
              type="button"
              disabled={cart.length === 0}
              onClick={onProceedToPay}
              className="h-11 px-5 rounded-full bg-[#1d1d1f] hover:bg-black text-white text-xs sm:text-sm font-medium shrink-0 cursor-pointer disabled:opacity-40"
            >
              ชำระเงิน
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
