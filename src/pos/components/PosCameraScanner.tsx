import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  SwitchCamera,
  Flashlight,
  FlashlightOff,
  ZoomIn,
} from 'lucide-react';
import type { PosProduct } from '../types';

interface CartEntry {
  product: PosProduct;
  qty: number;
}

type LensTier = 'ultrawide' | 'main' | 'tele' | 'other' | 'front';

interface CameraOption {
  id: string;
  label: string;
  shortLabel: string;
  tier: LensTier;
}

interface ExtendedTrackCapabilities extends MediaTrackCapabilities {
  zoom?: { min: number; max: number; step?: number };
  torch?: boolean;
  focusMode?: string[];
}

interface PosCameraScannerProps {
  isOpen: boolean;
  onClose: () => void;
  mode?: 'continuous' | 'single';
  title?: string;
  subtitle?: string;
  modeBadge?: { label: string; className: string };
  onScanSingle?: (code: string) => void;
  onScanBarcode?: (code: string) => { found: boolean; label: string };
  cart?: CartEntry[];
  onUpdateQty?: (productId: string, delta: number) => void;
  onProceedToPay?: () => void;
}

const COOLDOWN_MS = 1500;
const SCANNER_ELEMENT_ID = 'pos-html5-qrcode-reader';
const PREFERRED_CAMERA_KEY = 'swanhill_pos_preferred_camera_v3';

const isAppleTouchDevice = (): boolean => {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
};

const playScanBeep = (
  ok: boolean,
  audioCtxRef: React.MutableRefObject<AudioContext | null>
) => {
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

const isFrontCameraLabel = (label: string): boolean =>
  /front|user|selfie|facetime|truedepth|ด้านหน้า|กล้องหน้า|มุมมองโต๊ะ|desk\s*view/i.test(
    label
  );

const isSensorOnlyLabel = (label: string): boolean =>
  /truedepth|depth|tof|infrared|\bir\b|lidar|ไลดาร์|desk\s*view|มุมมองโต๊ะ|continuity|ต่อเนื่อง/i.test(
    label
  );

const isVirtualCompositeLens = (label: string): boolean =>
  /dual\s*(wide)?\s*camera|triple\s*camera|กล้องคู่|กล้องไวด์คู่|กล้องสามตัว/i.test(
    label
  );

const classifyRearLens = (
  label: string,
  idx: number,
  totalRear: number
): { tier: LensTier; shortLabel: string; opticalOrder: number } => {
  const lower = label.toLowerCase();

  if (/ultra[\s-]?wide|0\.5|0\.6|อัลตร้าไวด์|มุมกว้างพิเศษ/.test(lower)) {
    return { tier: 'ultrawide', shortLabel: '0.5x กว้าง', opticalOrder: 0 };
  }
  if (/telephoto|tele|zoom|3x|5x|2x|เทเล|ซูม/.test(lower)) {
    const match = lower.match(/(2x|3x|5x)/);
    return {
      tier: 'tele',
      shortLabel: match ? `${match[1]} ซูม` : 'ซูม/เทเล',
      opticalOrder: 2,
    };
  }
  if (/macro|มาโคร/.test(lower)) {
    return { tier: 'other', shortLabel: 'มาโคร', opticalOrder: 3 };
  }
  if (
    /main|camera2\s+0|กล้องด้านหลัง$|กล้องไวด์ด้านหลัง/.test(lower) ||
    (/(^|\s)(back\s+)?wide(\s+angle)?(\s+camera)?/.test(lower) &&
      !/ultra|dual|triple/.test(lower)) ||
    /^back\s+camera$/i.test(lower.trim())
  ) {
    return { tier: 'main', shortLabel: '1x หลัก', opticalOrder: 1 };
  }

  // Generic Android Camera2 labels (e.g. "camera2 0, facing back" vs "camera2 2, facing back")
  if (idx === 0) {
    return { tier: 'main', shortLabel: '1x หลัก', opticalOrder: 1 };
  }
  if (totalRear === 2 && idx === 1) {
    return { tier: 'ultrawide', shortLabel: 'เลนส์ 2 (กว้าง)', opticalOrder: 0 };
  }
  if (totalRear === 3 && idx === 1) {
    return { tier: 'ultrawide', shortLabel: 'เลนส์ 2 (กว้าง)', opticalOrder: 0 };
  }
  if (totalRear === 3 && idx === 2) {
    return { tier: 'tele', shortLabel: 'เลนส์ 3 (ซูม)', opticalOrder: 2 };
  }
  return {
    tier: 'other',
    shortLabel: `เลนส์ ${idx + 1}`,
    opticalOrder: 3 + idx,
  };
};

const buildCleanCameraLists = (
  rawList: Array<{ id: string; label?: string }>
): { rearCameras: CameraOption[]; frontCamera: CameraOption | null } => {
  // If browser hasn't revealed labels yet (e.g. iOS/iPadOS before permission), don't misclassify front as rear
  const hasAnyLabel = rawList.some((c) => Boolean(c.label && c.label.trim()));
  if (!hasAnyLabel) {
    return { rearCameras: [], frontCamera: null };
  }

  const usable = rawList.filter((cam) => !isSensorOnlyLabel(cam.label || ''));
  const source = usable.length > 0 ? usable : rawList;

  const frontRaw = source.filter((cam) => isFrontCameraLabel(cam.label || ''));
  const allRearRaw = source.filter((cam) => !isFrontCameraLabel(cam.label || ''));

  // Remove Apple virtual/composite rear lenses (Back Dual Wide / กล้องคู่ด้านหลัง / Back Triple)
  // when real physical rear lenses are already present, so an iPad with 2 rear lenses shows 2 — not 4-5!
  const physicalRear = allRearRaw.filter(
    (cam) => !isVirtualCompositeLens(cam.label || '')
  );
  const rearRaw = physicalRear.length > 0 ? physicalRear : allRearRaw;

  const usedLabels = new Map<string, number>();
  const makeUniqueLabel = (base: string): string => {
    const count = (usedLabels.get(base) || 0) + 1;
    usedLabels.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  };

  const classified = rearRaw.map((cam, idx) => {
    const label = cam.label || `Back Camera ${idx + 1}`;
    const info = classifyRearLens(label, idx, rearRaw.length);
    return {
      id: cam.id,
      label,
      shortLabel: makeUniqueLabel(info.shortLabel),
      tier: info.tier,
      opticalOrder: info.opticalOrder,
    };
  });

  // Sort left-to-right like native camera: 0.5x -> 1x (main) -> 2x/3x -> other
  classified.sort((a, b) => a.opticalOrder - b.opticalOrder);

  const rearCameras: CameraOption[] = classified.map(
    ({ id, label, shortLabel, tier }) => ({
      id,
      label,
      shortLabel,
      tier,
    })
  );

  const frontCamera: CameraOption | null =
    frontRaw.length > 0
      ? {
          id: frontRaw[0].id,
          label: frontRaw[0].label || 'Front Camera',
          shortLabel: 'กล้องหน้า',
          tier: 'front',
        }
      : null;

  return { rearCameras, frontCamera };
};

const pickDefaultRearCameraId = (
  rearCameras: CameraOption[],
  frontCamera: CameraOption | null,
  savedId: string | null
): string | null => {
  if (savedId && rearCameras.some((c) => c.id === savedId)) {
    return savedId;
  }
  // Always prefer main 1x rear lens first — never default to 0.5x/0.6x ultrawide or 3x tele
  const main = rearCameras.find((c) => c.tier === 'main');
  if (main) return main.id;
  const nonUltra = rearCameras.find((c) => c.tier !== 'ultrawide');
  if (nonUltra) return nonUltra.id;
  return rearCameras[0]?.id || frontCamera?.id || null;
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
  modeBadge,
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
  const activeTrackRef = useRef<MediaStreamTrack | null>(null);
  const lastRearIdRef = useRef<string | null>(null);
  const stopChainRef = useRef<Promise<void>>(Promise.resolve());

  const [rearCameras, setRearCameras] = useState<CameraOption[]>([]);
  const [frontCamera, setFrontCamera] = useState<CameraOption | null>(null);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [activeCameraDeviceId, setActiveCameraDeviceId] = useState<string | null>(null);
  const [isSwitchingCamera, setIsSwitchingCamera] = useState(false);

  // Zoom & Torch capabilities
  const [zoomRange, setZoomRange] = useState<{
    min: number;
    max: number;
    step: number;
  } | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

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

  const isUsingFront =
    selectedCameraId === '__user__' ||
    Boolean(frontCamera && selectedCameraId === frontCamera.id);

  const applyZoom = useCallback(async (nextZoom: number) => {
    const track = activeTrackRef.current;
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet],
      });
      setZoomValue(nextZoom);
    } catch {
      // Ignore unsupported zoom constraint errors
    }
  }, []);

  const toggleTorch = useCallback(async () => {
    const track = activeTrackRef.current;
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore unsupported torch errors
    }
  }, [torchOn, torchSupported]);

  // Discover cameras on mount (on iPadOS/iOS always start with facingMode: 'environment' first so permission + real labels load cleanly)
  useEffect(() => {
    let cancelled = false;

    const loadCameras = async () => {
      if (isAppleTouchDevice()) {
        setSelectedCameraId('__env__');
        return;
      }
      try {
        const list = await Html5Qrcode.getCameras();
        if (cancelled) return;
        const { rearCameras: rear, frontCamera: front } =
          buildCleanCameraLists(list);
        setRearCameras(rear);
        setFrontCamera(front);

        let savedId: string | null = null;
        try {
          savedId = localStorage.getItem(PREFERRED_CAMERA_KEY);
        } catch {
          savedId = null;
        }
        const bestId = pickDefaultRearCameraId(rear, front, savedId);
        if (bestId && rear.some((c) => c.id === bestId)) {
          lastRearIdRef.current = bestId;
        }
        setSelectedCameraId(bestId || '__env__');
      } catch {
        if (!cancelled) {
          setSelectedCameraId('__env__');
        }
      }
    };

    void loadCameras();
    return () => {
      cancelled = true;
    };
  }, []);

  // Start / restart scanner whenever selectedCameraId changes
  useEffect(() => {
    if (!selectedCameraId) return;

    let cancelled = false;
    activeTrackRef.current = null;

    const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID, {
      verbose: false,
      experimentalFeatures: {
        useBarCodeDetectorIfSupported: true,
      },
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
      // Wait for previous camera stream to fully stop before opening the next lens (prevents iPadOS camera lock!)
      await stopChainRef.current.catch(() => {});
      if (cancelled) return;

      const cameraConfig: string | MediaTrackConstraints =
        selectedCameraId === '__env__'
          ? { facingMode: 'environment' }
          : selectedCameraId === '__user__'
          ? { facingMode: 'user' }
          : selectedCameraId;

      try {
        await scanner.start(
          cameraConfig,
          {
            fps: 15,
            // Large balanced square scan box so portrait & landscape barcodes scan effortlessly without tilting the phone
            qrbox: (viewfinderWidth, viewfinderHeight) => {
              const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
              const boxSize = Math.max(
                210,
                Math.min(310, Math.floor(minEdge * 0.78))
              );
              return { width: boxSize, height: boxSize };
            },
            videoConstraints: {
              ...(selectedCameraId === '__env__'
                ? { facingMode: { ideal: 'environment' } }
                : selectedCameraId === '__user__'
                ? { facingMode: { ideal: 'user' } }
                : { deviceId: { exact: selectedCameraId } }),
            },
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

        if (cancelled) return;
        setIsSwitchingCamera(false);

        // Inspect active video track for hardware zoom, torch, and continuous autofocus
        window.setTimeout(async () => {
          if (cancelled) return;
          const container = document.getElementById(SCANNER_ELEMENT_ID);
          const video = container?.querySelector('video');
          const stream = video?.srcObject as MediaStream | null;
          const track = stream?.getVideoTracks()?.[0] || null;
          activeTrackRef.current = track;

          // Refresh camera labels once permission is active (iOS/iPadOS hides labels until granted)
          try {
            const list = await Html5Qrcode.getCameras();
            if (!cancelled && list.length > 0) {
              const { rearCameras: rear, frontCamera: front } =
                buildCleanCameraLists(list);
              setRearCameras(rear);
              setFrontCamera(front);
              const activeDeviceId = track?.getSettings?.().deviceId || null;
              setActiveCameraDeviceId(activeDeviceId);
              if (activeDeviceId && rear.some((c) => c.id === activeDeviceId)) {
                lastRearIdRef.current = activeDeviceId;
              }
            }
          } catch {
            // Ignore re-enumeration failures
          }

          if (!track || typeof track.getCapabilities !== 'function') return;
          const caps = track.getCapabilities() as ExtendedTrackCapabilities;

          // Request continuous autofocus when supported
          if (
            Array.isArray(caps.focusMode) &&
            caps.focusMode.includes('continuous')
          ) {
            try {
              await track.applyConstraints({
                advanced: [
                  { focusMode: 'continuous' } as MediaTrackConstraintSet,
                ],
              });
            } catch {
              // Ignore
            }
          }

          if (caps.torch) {
            setTorchSupported(true);
          }

          if (caps.zoom && caps.zoom.max > caps.zoom.min) {
            const minZ = Math.max(0.5, Number(caps.zoom.min) || 1);
            const maxZ = Math.min(6, Number(caps.zoom.max) || 1);
            const stepZ = Number(caps.zoom.step) || 0.1;
            setZoomRange({ min: minZ, max: maxZ, step: stepZ });

            const settings = track.getSettings() as MediaTrackSettings & {
              zoom?: number;
            };
            const currentZ = settings.zoom ?? minZ;
            // Always start at 1x instead of ultra-wide 0.5x/0.6x
            if (currentZ < 1 && maxZ >= 1) {
              await applyZoom(1);
            } else {
              setZoomValue(currentZ);
            }
          }
        }, 250);
      } catch (err) {
        if (!cancelled) {
          setIsSwitchingCamera(false);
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
      activeTrackRef.current = null;
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
      const stopPromise = (
        scanner.isScanning ? scanner.stop() : Promise.resolve()
      )
        .catch(() => {})
        .finally(() => {
          try {
            scanner.clear();
          } catch {
            // Ignore cleanup errors
          }
        });
      stopChainRef.current = stopPromise;
    };
  }, [mode, selectedCameraId, applyZoom]);

  const handleSelectCamera = (cameraId: string, persistRear = true) => {
    if (cameraId === selectedCameraId) return;
    if (persistRear && rearCameras.some((c) => c.id === cameraId)) {
      lastRearIdRef.current = cameraId;
      try {
        localStorage.setItem(PREFERRED_CAMERA_KEY, cameraId);
      } catch {
        // Ignore storage errors
      }
    }
    setCameraError(null);
    setZoomRange(null);
    setTorchSupported(false);
    setTorchOn(false);
    setIsSwitchingCamera(true);
    setSelectedCameraId(cameraId);
  };

  const handleToggleFrontRear = () => {
    if (isUsingFront) {
      const targetRear =
        lastRearIdRef.current ||
        pickDefaultRearCameraId(rearCameras, null, null) ||
        '__env__';
      handleSelectCamera(targetRear, false);
    } else {
      handleSelectCamera(frontCamera?.id || '__user__', false);
    }
  };

  // Match native iPhone/Android camera zoom presets (0.5x | 1x | 2x | 3x)
  const zoomPresets = zoomRange
    ? [0.5, 1, 2, 3].filter(
        (z) => z >= zoomRange.min - 0.05 && z <= zoomRange.max + 0.05
      )
    : [];

  const totalItems = cart.reduce((sum, e) => sum + e.qty, 0);
  const totalAmount = cart.reduce((sum, e) => sum + e.product.price * e.qty, 0);

  return (
    <div className="fixed inset-0 z-[80] bg-black flex flex-col font-['Prompt']">
      {/* Top Overlay Header */}
      <div className="px-4 py-3 flex items-center justify-between gap-2 bg-gradient-to-b from-black/85 to-transparent z-10">
        <div className="text-white min-w-0 space-y-0.5">
          {modeBadge && (
            <span
              className={`inline-block text-[10px] font-bold px-2.5 py-0.5 rounded-full ${modeBadge.className}`}
            >
              {modeBadge.label}
            </span>
          )}
          <p className="text-sm font-semibold truncate">
            {title ||
              (mode === 'single'
                ? 'สแกนบาร์โค้ดด้วยกล้อง'
                : 'สแกนบาร์โค้ดต่อเนื่อง')}
          </p>
          <p className="text-[11px] text-white/70 truncate">
            {subtitle ||
              'ถือแนวตั้งสแกนได้เลย (อ่านได้ทั้งแนวตั้งและแนวนอน)'}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {torchSupported && !isUsingFront && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                torchOn
                  ? 'bg-[#facc15] text-black'
                  : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              title={torchOn ? 'ปิดไฟฉาย' : 'เปิดไฟฉาย'}
            >
              {torchOn ? (
                <Flashlight className="w-4 h-4" />
              ) : (
                <FlashlightOff className="w-4 h-4" />
              )}
            </button>
          )}
          {(frontCamera || rearCameras.length > 0 || selectedCameraId) && (
            <button
              type="button"
              onClick={handleToggleFrontRear}
              className={`h-9 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                isUsingFront
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              title={isUsingFront ? 'กลับไปใช้กล้องหลัง' : 'สลับไปกล้องหน้า'}
            >
              <SwitchCamera className="w-4 h-4" />
              <span>{isUsingFront ? 'กล้องหลัง' : 'กล้องหน้า'}</span>
            </button>
          )}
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

      {/* Camera Viewport — natural portrait framing so html5-qrcode scan box aligns accurately */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden bg-black">
        <div
          id={SCANNER_ELEMENT_ID}
          className="w-full max-w-md mx-auto"
        />

        {isSwitchingCamera && !cameraError && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 pointer-events-none">
            <span className="px-4 py-2 rounded-full bg-black/75 text-white text-xs font-medium">
              กำลังเปิดเลนส์กล้อง...
            </span>
          </div>
        )}

        {cameraError && (
          <div className="absolute inset-0 flex items-center justify-center p-6 bg-black/85">
            <div className="max-w-xs text-center space-y-2.5 text-white">
              <CameraOff className="w-10 h-10 text-white/60 mx-auto" />
              <p className="text-sm font-semibold">เปิดกล้องไม่สำเร็จ</p>
              <p className="text-xs text-white/70 leading-relaxed">
                {cameraError}
              </p>
              {rearCameras.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const idx = rearCameras.findIndex(
                      (c) => c.id === selectedCameraId
                    );
                    const next = rearCameras[(idx + 1) % rearCameras.length];
                    if (next) handleSelectCamera(next.id);
                  }}
                  className="mt-2 h-9 px-4 rounded-full bg-white text-black text-xs font-semibold cursor-pointer"
                >
                  ลองสลับไปเลนส์อื่น
                </button>
              )}
            </div>
          </div>
        )}

        {/* Live Scan Apple Minimal Capsule inside camera */}
        {lastFeedback && (
          <div className="absolute top-3 inset-x-0 z-20 px-4 flex justify-center pointer-events-none">
            <style>{`
              @keyframes posCamCapsule {
                0% { opacity: 0; transform: translateY(-10px) scale(0.92); }
                100% { opacity: 1; transform: translateY(0) scale(1); }
              }
            `}</style>
            <div
              className="max-w-full flex items-center gap-2 pl-2.5 pr-4 py-2 rounded-full bg-[#111318]/92 text-white backdrop-blur-xl border border-white/15 shadow-[0_14px_34px_-8px_rgba(0,0,0,0.65)]"
              style={{
                animation: 'posCamCapsule 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[11px] font-bold ${
                  lastFeedback.found
                    ? 'bg-[#30D158]/25 text-[#30D158] ring-1 ring-[#30D158]/50'
                    : 'bg-[#FF453A]/25 text-[#FF6961] ring-1 ring-[#FF453A]/50'
                }`}
              >
                {lastFeedback.found ? '✓' : '!'}
              </span>
              <span className="text-xs font-semibold truncate">
                {lastFeedback.found ? 'สแกนแล้ว • ' : 'ไม่พบ • '}
                {lastFeedback.label}
              </span>
            </div>
          </div>
        )}

        {/* Bottom Camera Controls Overlay (Rear lenses & zoom ONLY — no duplicate front camera button) */}
        {!cameraError && !isUsingFront && (rearCameras.length > 1 || zoomRange) && (
          <div className="absolute bottom-3 inset-x-3 z-10 flex flex-col items-center gap-2">
            {/* Hardware Zoom Controls */}
            {zoomRange && (
              <div className="flex items-center gap-2 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/15 max-w-full">
                <ZoomIn className="w-3.5 h-3.5 text-white/80 shrink-0" />
                {zoomPresets.length > 0 && (
                  <div className="flex items-center gap-1">
                    {zoomPresets.map((preset) => {
                      const active = Math.abs(zoomValue - preset) < 0.15;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => void applyZoom(preset)}
                          className={`h-7 px-2.5 rounded-full text-[11px] font-semibold tabular-nums cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#facc15] text-black'
                              : 'bg-white/15 text-white hover:bg-white/25'
                          }`}
                        >
                          {preset}x
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  type="range"
                  min={zoomRange.min}
                  max={zoomRange.max}
                  step={zoomRange.step}
                  value={zoomValue}
                  onChange={(e) => void applyZoom(Number(e.target.value))}
                  className="w-20 sm:w-28 accent-[#facc15] cursor-pointer"
                  aria-label="ปรับระยะซูมกล้อง"
                />
                <span className="text-[11px] text-white font-semibold tabular-nums min-w-[2.2rem] text-right">
                  {zoomValue.toFixed(1)}x
                </span>
              </div>
            )}

            {/* Rear Multi-Lens Picker Pills (ordered 0.5x -> 1x -> 2x/3x like phone camera) */}
            {rearCameras.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full bg-black/70 backdrop-blur-md p-1 rounded-full border border-white/15">
                {rearCameras.map((cam) => {
                  const active =
                    cam.id === selectedCameraId ||
                    (selectedCameraId === '__env__' &&
                      (cam.id === activeCameraDeviceId ||
                        (!activeCameraDeviceId && cam.tier === 'main')));
                  return (
                    <button
                      key={cam.id}
                      type="button"
                      onClick={() => handleSelectCamera(cam.id)}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors shrink-0 ${
                        active
                          ? 'bg-white text-black'
                          : 'text-white/85 hover:bg-white/15'
                      }`}
                    >
                      {cam.shortLabel}
                    </button>
                  );
                })}
              </div>
            )}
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
