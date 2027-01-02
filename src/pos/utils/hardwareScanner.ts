import { useEffect, useRef } from 'react';

/**
 * Thai Kedmanee keyboard top-row (and shifted / Thai numerals) -> ASCII digits map.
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
  // Shifted Thai Kedmanee top number row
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
  // Standard Thai digits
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
 * Aggressive live converter for dedicated barcode-only inputs (barcode / packBarcode).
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

/**
 * Extract the physical hardware digit (0-9) from KeyboardEvent.code or legacy keyCode
 * BEFORE Thai IME runs — this prevents Thai IME WTT validation from swallowing 'ุ' (6) and 'ึ' (7)!
 */
export const extractPhysicalDigit = (
  e: Pick<KeyboardEvent, 'code' | 'keyCode' | 'key'>
): string | null => {
  if (e.code) {
    const match = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
    if (match) return match[1];
  }
  // Legacy keyCode fallback (works on many Android/WebView builds even when e.key === 'Unidentified')
  const kc = e.keyCode;
  if (kc >= 48 && kc <= 57) return String(kc - 48);
  if (kc >= 96 && kc <= 105) return String(kc - 96);
  return null;
};

const extractScannerChar = (e: KeyboardEvent): string | null => {
  // 1. Always prefer physical key code/keyCode FIRST (100% immune to Thai keyboard dropping ุ / ึ!)
  const phys = extractPhysicalDigit(e);
  if (phys !== null) return phys;

  // 2. Fallback to e.key (mapped through Kedmanee table if Thai)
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

/**
 * Attach to dedicated barcode-only <input> onKeyDown so Thai keyboard NEVER swallows 6 (ุ) or 7 (ึ).
 * Returns true if the event was handled and prevented.
 */
export const interceptBarcodeInputKeyDown = (
  e: React.KeyboardEvent<HTMLInputElement>,
  applyValue: (nextVal: string) => void
): boolean => {
  if (e.ctrlKey || e.metaKey || e.altKey) return false;
  const phys = extractPhysicalDigit(e.nativeEvent);
  if (phys !== null && e.key !== phys) {
    e.preventDefault();
    const input = e.currentTarget;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    const next = input.value.slice(0, start) + phys + input.value.slice(end);
    input.value = next;
    try {
      input.setSelectionRange(start + 1, start + 1);
    } catch {
      // Ignore selection errors on unsupported input types
    }
    applyValue(next);
    return true;
  }
  return false;
};

const STEALTH_INPUT_ATTR = 'data-pos-scanner-sink';

const isUserEditableElement = (el: Element | null): boolean => {
  if (!el) return false;
  if (el.getAttribute(STEALTH_INPUT_ATTR) === '1') return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return (el as HTMLElement).isContentEditable === true;
};

let sharedScannerAudioCtx: AudioContext | null = null;

const playQuickScannerBeep = () => {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedScannerAudioCtx || sharedScannerAudioCtx.state === 'closed') {
      sharedScannerAudioCtx = new AudioCtx();
    }
    const ctx = sharedScannerAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1680, now);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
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
 * 1. Mounts an invisible inputMode="none" sink input so Android Chrome ALWAYS delivers
 *    Bluetooth/USB HID events WITHOUT needing to tap any input AND WITHOUT popping up the touch keyboard.
 * 2. Reads physical key codes (Digit0-9 / Numpad0-9 / keyCode 48-57) BEFORE Thai IME runs,
 *    preventing Thai keyboard from dropping combining vowels 'ุ' (6) and 'ึ' (7).
 * 3. Also detects rapid hardware scanner bursts even if the cursor happens to be inside a search box,
 *    while leaving normal Thai human typing 100% untouched.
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
    if (!enabled || typeof document === 'undefined') return;

    // Create stealth inputMode="none" sink so Android Chrome receives Bluetooth HID without soft keyboard
    const sink = document.createElement('input');
    sink.type = 'text';
    sink.setAttribute(STEALTH_INPUT_ATTR, '1');
    sink.setAttribute('aria-hidden', 'true');
    sink.setAttribute('inputmode', 'none');
    sink.setAttribute('autocomplete', 'off');
    sink.setAttribute('autocorrect', 'off');
    sink.setAttribute('autocapitalize', 'off');
    sink.spellcheck = false;
    sink.tabIndex = -1;
    sink.style.position = 'fixed';
    sink.style.top = '0';
    sink.style.left = '-9999px';
    sink.style.width = '1px';
    sink.style.height = '1px';
    sink.style.opacity = '0';
    sink.style.pointerEvents = 'none';
    document.body.appendChild(sink);

    const focusSinkIfIdle = () => {
      if (!isUserEditableElement(document.activeElement)) {
        try {
          sink.focus({ preventScroll: true });
        } catch {
          // Ignore focus errors
        }
      }
    };

    // Focus sink on mount and whenever user taps non-input areas
    const focusTimer = window.setTimeout(focusSinkIfIdle, 80);
    const handlePointerUp = (ev: PointerEvent) => {
      const target = ev.target as Element | null;
      if (target && target.closest('input, textarea, select, [contenteditable="true"]')) {
        return;
      }
      window.setTimeout(focusSinkIfIdle, 60);
    };

    let globalBuf = '';
    let globalLastTime = 0;

    // Separate rapid physical-digit burst tracker for when user happens to have focus inside a search input
    let inInputBurstBuf = '';
    let inInputBurstLastTime = 0;

    const emitCode = (rawCode: string) => {
      const finalCode = normalizeThaiBarcodeInput(rawCode).trim();
      if (finalCode.length >= 4) {
        playQuickScannerBeep();
        onScanRef.current(finalCode);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const now = Date.now();
      const inUserInput = isUserEditableElement(document.activeElement);

      if (inUserInput) {
        // Inside a real user input (like Search box):
        // Do NOT interfere with normal Thai typing! ONLY track ultra-fast physical-digit scanner bursts
        // so if the user shoots a barcode while focused in the search box on Thai keyboard, we still recover ALL digits (incl. 6 & 7)!
        globalBuf = '';
        if (inInputBurstBuf.length > 0 && now - inInputBurstLastTime > 110) {
          inInputBurstBuf = '';
        }

        if (e.key === 'Enter') {
          if (inInputBurstBuf.length >= 6) {
            const recovered = inInputBurstBuf;
            inInputBurstBuf = '';
            // Only hijack if active input looks like search/text (not a price/qty number field)
            const activeEl = document.activeElement as HTMLInputElement | null;
            if (activeEl && activeEl.type !== 'number') {
              e.preventDefault();
              e.stopPropagation();
              activeEl.value = '';
              activeEl.dispatchEvent(new Event('input', { bubbles: true }));
              emitCode(recovered);
            }
          } else {
            inInputBurstBuf = '';
          }
          return;
        }

        const phys = extractPhysicalDigit(e);
        if (phys !== null) {
          inInputBurstBuf += phys;
          inInputBurstLastTime = now;
        } else if (e.key !== 'Shift' && e.key !== 'CapsLock') {
          inInputBurstBuf = '';
        }
        return;
      }

      // OUTSIDE user inputs (or inside our invisible inputMode="none" sink)
      inInputBurstBuf = '';
      if (globalBuf.length > 0 && now - globalLastTime > 380) {
        globalBuf = '';
        sink.value = '';
      }

      if (e.key === 'Enter' || e.key === 'Tab') {
        const candidate =
          globalBuf.length >= 4
            ? globalBuf
            : normalizeThaiBarcodeInput(sink.value);
        globalBuf = '';
        sink.value = '';
        if (candidate.length >= 4) {
          e.preventDefault();
          e.stopPropagation();
          emitCode(candidate);
        }
        return;
      }

      // IMPORTANT: Check physical digit code/keyCode BEFORE ignoring e.key === 'Unidentified' (Android IME!)
      const ch = extractScannerChar(e);
      if (ch) {
        globalBuf += ch;
        globalLastTime = now;
        if (globalBuf.length >= 2 || e.key === '/') {
          e.preventDefault();
        }
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement.tagName === 'BUTTON'
        ) {
          document.activeElement.blur();
          focusSinkIfIdle();
        }
      } else if (e.key === 'Shift' || e.key === 'CapsLock' || e.key === 'Unidentified') {
        // Wait for sink input event fallback if Android IME didn't send keyCode
        return;
      } else {
        globalBuf = '';
      }
    };

    // Fallback for Android Bluetooth scanners that send text via IME directly into sink.value without keydown codes
    let sinkIdleTimer: number | null = null;
    const handleSinkInput = () => {
      const val = sink.value.trim();
      if (!val) return;
      if (sinkIdleTimer !== null) window.clearTimeout(sinkIdleTimer);
      if (val.includes('\n') || val.includes('\r')) {
        const cleaned = normalizeThaiBarcodeInput(val.replace(/[\r\n]+/g, ''));
        sink.value = '';
        globalBuf = '';
        emitCode(cleaned);
        return;
      }
      // If scanner doesn't emit keydown digits (pure Android IME) AND ends without Enter after 140ms
      sinkIdleTimer = window.setTimeout(() => {
        if (globalBuf.length === 0 && sink.value.trim().length >= 6) {
          const cleaned = normalizeThaiBarcodeInput(sink.value);
          sink.value = '';
          if (/^[0-9A-Za-z-]{6,}$/.test(cleaned)) {
            emitCode(cleaned);
          }
        }
      }, 140);
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    sink.addEventListener('input', handleSinkInput);

    return () => {
      window.clearTimeout(focusTimer);
      if (sinkIdleTimer !== null) window.clearTimeout(sinkIdleTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
      sink.removeEventListener('input', handleSinkInput);
      if (sink.parentNode) sink.parentNode.removeChild(sink);
    };
  }, [enabled]);
};
