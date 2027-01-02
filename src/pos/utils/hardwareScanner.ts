import { useEffect, useRef } from 'react';

/**
 * Thai Kedmanee keyboard top-row (and shifted / Thai numerals) -> ASCII digits map.
 * When a USB/Bluetooth HID barcode scanner fires while the device keyboard is set to Thai,
 * e.g. "8851959132012" becomes "คคถๅตถตๅ-/จๅ/" — this maps it cleanly back to "8851959132012".
 */
const THAI_KEDMANEE_DIGIT_MAP: Record<string, string> = {
  // Unshifted Thai Kedmanee top number row (1..0)
  'ๅ': '1',
  '/': '2',
  '-': '3',
  '_': '3',
  'ภ': '4',
  'ถ': '5',
  'ุ': '6',
  'ึ': '7',
  'ค': '8',
  'ต': '9',
  'จ': '0',
  // Shifted Thai Kedmanee top number row (in case CapsLock/Shift is stuck)
  '+': '1',
  '๑': '2',
  '๒': '3',
  '๓': '4',
  '๔': '5',
  'ู': '6',
  '฿': '7',
  '๕': '8',
  '๖': '9',
  '๗': '0',
  'ช': '0',
  // Standard Thai digits (๐-๙)
  '๐': '0',
  '๘': '8',
  '๙': '9',
};

const isAllThaiBarcodeChars = (text: string): boolean => {
  if (text.length < 4) return false;
  let hasMappedChar = false;
  for (const ch of text) {
    if (ch >= '0' && ch <= '9') continue;
    if (ch in THAI_KEDMANEE_DIGIT_MAP) {
      hasMappedChar = true;
      continue;
    }
    return false;
  }
  return hasMappedChar;
};

/**
 * Convert a Thai-garbled hardware scanner string back to ASCII barcode digits ONLY
 * when every single character belongs to the Kedmanee digit map (length >= 4),
 * so normal Thai product searches like "โค้ก" or "ตะวัน" are never altered.
 */
export const normalizeThaiBarcodeInput = (raw: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!isAllThaiBarcodeChars(trimmed)) return trimmed;
  let out = '';
  for (const ch of trimmed) {
    out += THAI_KEDMANEE_DIGIT_MAP[ch] ?? ch;
  }
  return out;
};

/**
 * Aggressive live converter for dedicated barcode-only inputs (barcode / packBarcode),
 * converting Thai Kedmanee top-row chars to digits immediately as the scanner types.
 */
export const normalizeStrictBarcodeField = (raw: string): string => {
  let out = '';
  for (const ch of raw) {
    if (ch in THAI_KEDMANEE_DIGIT_MAP) {
      out += THAI_KEDMANEE_DIGIT_MAP[ch];
    } else {
      out += ch;
    }
  }
  return out.trim();
};

const extractCharFromKeyboardEvent = (e: KeyboardEvent): string | null => {
  // Prefer physical key code for digits (100% layout-independent on desktop & most Android devices!)
  if (e.code) {
    const digitMatch = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (digitMatch) return digitMatch[1];
  }
  if (e.key && e.key.length === 1) {
    if (e.key in THAI_KEDMANEE_DIGIT_MAP) {
      return THAI_KEDMANEE_DIGIT_MAP[e.key];
    }
    if (/^[0-9A-Za-z-]$/.test(e.key)) {
      return e.key;
    }
  }
  return null;
};

const isEditableElement = (el: Element | null): boolean => {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return (el as HTMLElement).isContentEditable === true;
};

const playQuickScannerBeep = () => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1480;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.075);
    window.setTimeout(() => {
      void ctx.close();
    }, 180);
  } catch {
    // Ignore audio errors
  }
};

interface UseHardwareBarcodeScannerOptions {
  enabled: boolean;
  onScan: (code: string) => void;
}

/**
 * Global USB / Bluetooth HID hardware barcode scanner listener.
 * Works WITHOUT clicking/focusing any input box first, and automatically translates
 * Thai keyboard layout keystrokes back into ASCII digits.
 */
export const useHardwareBarcodeScanner = ({
  enabled,
  onScan,
}: UseHardwareBarcodeScannerOptions) => {
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled) return;

    let buffer = '';
    let lastTime = 0;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Do not hijack normal typing inside form inputs / search boxes
      if (isEditableElement(document.activeElement)) {
        buffer = '';
        return;
      }

      const now = Date.now();
      // Outside inputs, allow up to 320ms between HID chars so slower Bluetooth scanners never drop digits
      if (buffer.length > 0 && now - lastTime > 320) {
        buffer = '';
      }

      if (e.key === 'Enter' || e.key === 'Tab') {
        if (buffer.length >= 4) {
          e.preventDefault();
          e.stopPropagation();
          const finalCode = normalizeThaiBarcodeInput(buffer);
          buffer = '';
          if (finalCode.length >= 4) {
            playQuickScannerBeep();
            onScanRef.current(finalCode);
          }
        } else {
          buffer = '';
        }
        return;
      }

      if (e.key === 'Shift' || e.key === 'CapsLock' || e.key === 'Unidentified') {
        return;
      }

      const ch = extractCharFromKeyboardEvent(e);
      if (ch) {
        buffer += ch;
        lastTime = now;
        if (buffer.length >= 2) {
          e.preventDefault();
          // Blur any focused button so the trailing Enter from the scanner never re-clicks it
          if (
            document.activeElement instanceof HTMLElement &&
            document.activeElement.tagName === 'BUTTON'
          ) {
            document.activeElement.blur();
          }
        } else if (e.key === '/') {
          // Prevent browser Quick Find shortcut when Thai '2' ('/') starts a barcode
          e.preventDefault();
        }
      } else {
        buffer = '';
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [enabled]);
};
