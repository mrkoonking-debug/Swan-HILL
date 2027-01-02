import { formatThaiDate } from '../../utils/dateUtils';
import type { PosSale } from '../types';
import { formatReceiptProductName } from './posNameUtils';

// Minimal TypeScript declarations for Web Bluetooth & WebUSB (supported in Chrome Android/Desktop)
interface BleCharacteristicLike {
  properties?: {
    write?: boolean;
    writeWithoutResponse?: boolean;
  };
  writeValueWithoutResponse?: (value: Uint8Array) => Promise<void>;
  writeValue?: (value: Uint8Array) => Promise<void>;
}

interface BleServiceLike {
  getCharacteristics: () => Promise<BleCharacteristicLike[]>;
}

interface BleGattServerLike {
  connected: boolean;
  connect: () => Promise<BleGattServerLike>;
  disconnect: () => void;
  getPrimaryServices: () => Promise<BleServiceLike[]>;
}

interface BleDeviceLike {
  id: string;
  name?: string;
  gatt?: BleGattServerLike;
}

interface WebBluetoothLike {
  requestDevice: (options: {
    acceptAllDevices?: boolean;
    optionalServices?: Array<string | number>;
  }) => Promise<BleDeviceLike>;
  getDevices?: () => Promise<BleDeviceLike[]>;
}

interface UsbEndpointLike {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
}

interface UsbAlternateLike {
  interfaceClass: number;
  endpoints: UsbEndpointLike[];
}

interface UsbInterfaceLike {
  interfaceNumber: number;
  alternate?: UsbAlternateLike;
  alternates?: UsbAlternateLike[];
}

interface UsbConfigurationLike {
  configurationValue: number;
  interfaces: UsbInterfaceLike[];
}

interface UsbDeviceLike {
  productName?: string;
  manufacturerName?: string;
  opened: boolean;
  configuration?: UsbConfigurationLike | null;
  configurations?: UsbConfigurationLike[];
  open: () => Promise<void>;
  close: () => Promise<void>;
  selectConfiguration: (configurationValue: number) => Promise<void>;
  claimInterface: (interfaceNumber: number) => Promise<void>;
  transferOut: (endpointNumber: number, data: Uint8Array) => Promise<unknown>;
}

interface WebUsbLike {
  requestDevice: (options: {
    filters: Array<{ classCode?: number }>;
  }) => Promise<UsbDeviceLike>;
  getDevices: () => Promise<UsbDeviceLike[]>;
}

// Common GATT service UUIDs used by 58mm/80mm BLE thermal printers (Xprinter, Gprinter, PeriPage, Pos, PT-210, RPP02N, etc.)
const THERMAL_BLE_SERVICES: Array<string | number> = [
  0x18f0,
  0xff00,
  0xffe0,
  0xfff0,
  0xae30,
  0xaf30,
  0xfee7,
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
];

const PRINTER_PREF_KEY = 'swanhill_pos_direct_printer_v1';

interface SavedPrinterPref {
  type: 'bluetooth' | 'usb';
  id?: string;
  name?: string;
}

const loadPrinterPref = (): SavedPrinterPref | null => {
  try {
    const raw = localStorage.getItem(PRINTER_PREF_KEY);
    return raw ? (JSON.parse(raw) as SavedPrinterPref) : null;
  } catch {
    return null;
  }
};

const savePrinterPref = (pref: SavedPrinterPref | null) => {
  try {
    if (!pref) localStorage.removeItem(PRINTER_PREF_KEY);
    else localStorage.setItem(PRINTER_PREF_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage errors
  }
};

let cachedBleDevice: BleDeviceLike | null = null;
let cachedBleChar: BleCharacteristicLike | null = null;
let cachedUsbDevice: UsbDeviceLike | null = null;
let cachedUsbEndpoint: number | null = null;

const getNavigatorBluetooth = (): WebBluetoothLike | null => {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as { bluetooth?: WebBluetoothLike };
  return nav.bluetooth ?? null;
};

const getNavigatorUsb = (): WebUsbLike | null => {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as unknown as { usb?: WebUsbLike };
  return nav.usb ?? null;
};

export const isWebBluetoothSupported = (): boolean =>
  Boolean(getNavigatorBluetooth());

export const isWebUsbSupported = (): boolean => Boolean(getNavigatorUsb());

export const getConnectedDirectPrinter = (): {
  type: 'bluetooth' | 'usb' | null;
  name: string;
} => {
  if (cachedBleDevice?.gatt?.connected && cachedBleChar) {
    return {
      type: 'bluetooth',
      name: cachedBleDevice.name || 'เครื่องพิมพ์ Bluetooth',
    };
  }
  if (cachedUsbDevice?.opened && cachedUsbEndpoint !== null) {
    return {
      type: 'usb',
      name:
        cachedUsbDevice.productName ||
        cachedUsbDevice.manufacturerName ||
        'เครื่องพิมพ์ USB',
    };
  }
  return { type: null, name: '' };
};

export const getSavedPrinterPref = (): SavedPrinterPref | null =>
  loadPrinterPref();

export const disconnectDirectPrinter = async (): Promise<void> => {
  savePrinterPref(null);
  try {
    if (cachedBleDevice?.gatt?.connected) {
      cachedBleDevice.gatt.disconnect();
    }
  } catch {
    // Ignore disconnect errors
  }
  cachedBleDevice = null;
  cachedBleChar = null;

  try {
    if (cachedUsbDevice?.opened) {
      await cachedUsbDevice.close();
    }
  } catch {
    // Ignore USB close errors
  }
  cachedUsbDevice = null;
  cachedUsbEndpoint = null;
};

const formatMoney = (val: number): string =>
  val.toLocaleString('th-TH', {
    minimumFractionDigits: val % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });

const formatThaiDateTime = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const datePart = formatThaiDate(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart} ${hh}:${mm}`;
};

const wrapCanvasText = (
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] => {
  const clean = text.trim();
  if (!clean) return [''];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];

  const lines: string[] = [];
  let current = '';
  for (const ch of Array.from(clean)) {
    const candidate = current + ch;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current.trimEnd());
      current = ch === ' ' ? '' : ch;
    } else {
      current = candidate;
    }
  }
  if (current.trim()) lines.push(current.trimEnd());
  return lines.length > 0 ? lines : [clean];
};

/**
 * Render a 58mm (384 dots @ 203 DPI) crisp monochrome Thai receipt onto canvas
 * and encode into universal ESC/POS raster commands (GS v 0) with ZERO watermark.
 */
export const renderSaleReceiptToEscPos = async (
  sale: PosSale
): Promise<Uint8Array> => {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    try {
      await document.fonts.ready;
    } catch {
      // Proceed even if font promise fails
    }
  }

  const WIDTH = 384; // Standard 58mm thermal printer printable width (203 DPI)
  const PAD_X = 6;
  const INNER_W = WIDTH - PAD_X * 2;
  const FONT = "'Prompt', 'Noto Sans Thai', 'Sarabun', sans-serif";

  // Measure height on a scratch canvas first
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = WIDTH;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('เบราว์เซอร์ไม่รองรับการสร้างภาพใบเสร็จ');

  type DrawOp = (ctx: CanvasRenderingContext2D) => void;
  const ops: DrawOp[] = [];
  let y = 8;

  const pushCenter = (
    text: string,
    size: number,
    weight: '600' | '700' | '800',
    gapAfter = 4
  ) => {
    const curY = y;
    ops.push((ctx) => {
      ctx.font = `${weight} ${size}px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#000000';
      ctx.fillText(text, WIDTH / 2, curY);
    });
    y += size + gapAfter;
  };

  const pushRow = (
    left: string,
    right: string,
    size: number,
    weight: '600' | '700' | '800' = '600',
    gapAfter = 4
  ) => {
    const curY = y;
    ops.push((ctx) => {
      ctx.font = `${weight} ${size}px ${FONT}`;
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#000000';
      ctx.textAlign = 'left';
      ctx.fillText(left, PAD_X, curY);
      ctx.textAlign = 'right';
      ctx.fillText(right, WIDTH - PAD_X, curY);
    });
    y += size + gapAfter;
  };

  const pushLeftWrapped = (
    text: string,
    size: number,
    weight: '600' | '700' | '800' = '700',
    gapAfter = 3
  ) => {
    mctx.font = `${weight} ${size}px ${FONT}`;
    const wrapped = wrapCanvasText(mctx, text, INNER_W);
    wrapped.forEach((line, idx) => {
      const curY = y;
      ops.push((ctx) => {
        ctx.font = `${weight} ${size}px ${FONT}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = '#000000';
        ctx.fillText(line, PAD_X, curY);
      });
      y += size + (idx === wrapped.length - 1 ? gapAfter : 3);
    });
  };

  const pushDivider = () => {
    y += 3;
    const curY = y;
    ops.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(PAD_X, curY);
      ctx.lineTo(WIDTH - PAD_X, curY);
      ctx.stroke();
      ctx.restore();
    });
    y += 9;
  };

  // Header (bold crisp strokes so zero dots break on 203-DPI thermal heads)
  pushCenter('SWAN HILL MINIMART', 26, '800', 4);
  pushCenter('บ้านพัก Swan HILL • สระบุรี', 19, '600', 2);
  pushCenter('ใบเสร็จรับเงิน / อย่างย่อ', 18, '600', 4);
  pushDivider();

  // Meta (clean store receipt — no cashier name needed for shared family counter)
  pushRow('เลขที่บิล', sale.receiptNo, 18, '600', 4);
  pushRow('วัน/เวลา', formatThaiDateTime(sale.createdAt), 18, '600', 4);

  if (sale.status === 'voided') {
    y += 2;
    pushCenter('*** ยกเลิกบิลแล้ว (VOIDED) ***', 19, '800', 3);
    if (sale.voidReason) {
      pushCenter(`เหตุผล: ${sale.voidReason}`, 17, '600', 3);
    }
  }

  pushDivider();

  // Items
  sale.items.forEach((item) => {
    pushLeftWrapped(formatReceiptProductName(item.name), 21, '700', 2);
    pushRow(
      `  ${item.qty} x ฿${formatMoney(item.price)}`,
      `฿${formatMoney(item.subtotal)}`,
      20,
      '600',
      6
    );
  });

  pushDivider();

  // Totals
  pushRow('จำนวนชิ้นรวม', `${sale.totalItems} ชิ้น`, 19, '600', 4);
  if ((sale.discountAmount || 0) > 0) {
    pushRow(
      'รวมก่อนลด',
      `฿${formatMoney(sale.totalAmount + (sale.discountAmount || 0))}`,
      19,
      '600',
      4
    );
    pushRow('ส่วนลด', `-฿${formatMoney(sale.discountAmount || 0)}`, 19, '700', 4);
  }
  pushRow('ยอดสุทธิ', `฿${formatMoney(sale.totalAmount)}`, 26, '800', 6);

  pushDivider();

  const pushPaymentBanner = (label: string) => {
    const boxY = y;
    const boxH = 38;
    ops.push((ctx) => {
      ctx.save();
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(PAD_X, boxY, INNER_W, boxH);
      ctx.font = `800 21px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#000000';
      ctx.fillText(label, WIDTH / 2, boxY + boxH / 2 + 1);
      ctx.restore();
    });
    y += boxH + 8;
  };

  // Payment (framed bold banner so cash / transfer / credit stands out instantly)
  if (sale.paymentMethod === 'cash') {
    pushPaymentBanner('ชำระด้วย: เงินสด');
    pushRow(
      'รับเงินสด',
      `฿${formatMoney(sale.cashReceived ?? sale.totalAmount)}`,
      19,
      '600',
      4
    );
    pushRow('เงินทอน', `฿${formatMoney(sale.cashChange ?? 0)}`, 21, '800', 4);
  } else if (sale.paymentMethod === 'transfer') {
    pushPaymentBanner('ชำระด้วย: เงินโอน');
    pushRow('ยอดโอนชำระ', `฿${formatMoney(sale.totalAmount)}`, 20, '700', 4);
  } else {
    pushPaymentBanner('ชำระด้วย: ติดบิล / ค้างชำระ');
    pushRow('ผู้ติดบิล', sale.debtorName || '-', 20, '700', 4);
    if (sale.debtorBalanceAfter !== undefined) {
      pushRow(
        'ยอดค้างสะสม',
        `฿${formatMoney(sale.debtorBalanceAfter)}`,
        21,
        '800',
        4
      );
    }
  }

  pushDivider();

  // Footer (100% clean — NO watermark!)
  pushCenter('ขอบคุณที่ใช้บริการครับ', 20, '700', 3);
  pushCenter('โปรดเก็บใบเสร็จไว้เป็นหลักฐาน', 17, '600', 10);

  const totalHeight = Math.max(64, Math.ceil(y));
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('สร้างภาพใบเสร็จไม่สำเร็จ');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, WIDTH, totalHeight);
  ops.forEach((op) => op(ctx));

  const imgData = ctx.getImageData(0, 0, WIDTH, totalHeight).data;
  const bytesPerRow = WIDTH / 8; // 48 bytes per raster row
  const STRIP_HEIGHT = 250; // Fewer raster headers = faster BLE transfer
  const chunks: Uint8Array[] = [];

  // ESC @ (Initialize printer)
  chunks.push(new Uint8Array([0x1b, 0x40]));

  for (let startY = 0; startY < totalHeight; startY += STRIP_HEIGHT) {
    const stripH = Math.min(STRIP_HEIGHT, totalHeight - startY);
    const header = new Uint8Array([
      0x1d,
      0x76,
      0x30,
      0x00, // GS v 0 m=0 (normal)
      bytesPerRow & 0xff,
      (bytesPerRow >> 8) & 0xff,
      stripH & 0xff,
      (stripH >> 8) & 0xff,
    ]);
    const raster = new Uint8Array(bytesPerRow * stripH);

    for (let row = 0; row < stripH; row++) {
      const py = startY + row;
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const px = bx * 8 + bit;
          const idx = (py * WIDTH + px) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          // Higher threshold (220) captures thin anti-aliased Thai vowels & marks solidly with zero gaps!
          if (lum < 220) {
            byte |= 1 << (7 - bit);
          }
        }
        raster[row * bytesPerRow + bx] = byte;
      }
    }

    chunks.push(header, raster);
  }

  // Feed 4 lines cleanly past tear bar + standard partial cut (safely ignored if no cutter)
  chunks.push(new Uint8Array([0x1b, 0x64, 0x04, 0x1d, 0x56, 0x42, 0x00]));

  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  chunks.forEach((c) => {
    out.set(c, offset);
    offset += c.length;
  });
  return out;
};

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });

const findWritableBleCharacteristic = async (
  server: BleGattServerLike
): Promise<BleCharacteristicLike> => {
  const services = await server.getPrimaryServices();
  let fallbackWrite: BleCharacteristicLike | null = null;

  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      for (const ch of chars) {
        if (ch.properties?.writeWithoutResponse && ch.writeValueWithoutResponse) {
          return ch;
        }
        if (ch.properties?.write && ch.writeValue && !fallbackWrite) {
          fallbackWrite = ch;
        }
      }
    } catch {
      // Skip restricted service
    }
  }

  if (fallbackWrite) return fallbackWrite;
  throw new Error(
    'เชื่อมต่อเครื่องพิมพ์ได้ แต่ไม่พบช่องส่งข้อมูลพิมพ์ (เครื่องนี้อาจเป็น Bluetooth รุ่นเก่าที่ไม่รองรับ BLE — แนะนำใช้สาย USB หรือพิมพ์ผ่านคอม)'
  );
};

export const connectBluetoothThermalPrinter = async (): Promise<string> => {
  const bt = getNavigatorBluetooth();
  if (!bt) {
    throw new Error(
      'เบราว์เซอร์นี้ไม่รองรับ Bluetooth ตรง (แนะนำเปิดผ่าน Chrome บน Android หรือคอมพิวเตอร์)'
    );
  }

  const device = await bt.requestDevice({
    acceptAllDevices: true,
    optionalServices: THERMAL_BLE_SERVICES,
  });

  if (!device.gatt) {
    throw new Error('อุปกรณ์นี้ไม่รองรับการเชื่อมต่อ GATT (BLE)');
  }

  const server = await device.gatt.connect();
  const char = await findWritableBleCharacteristic(server);
  cachedBleDevice = device;
  cachedBleChar = char;
  const displayName = device.name || 'เครื่องพิมพ์ Bluetooth';
  savePrinterPref({ type: 'bluetooth', id: device.id, name: displayName });
  return displayName;
};

/**
 * Silently auto-reconnect to a previously authorized USB or BLE printer without any popup.
 */
export const trySilentReconnectDirectPrinter = async (): Promise<{
  type: 'bluetooth' | 'usb' | null;
  name: string;
}> => {
  const existing = getConnectedDirectPrinter();
  if (existing.type) return existing;

  const pref = loadPrinterPref();

  // 1. Try previously granted USB printer (Chrome remembers USB permissions across reloads!)
  const usb = getNavigatorUsb();
  if (usb && (!pref || pref.type === 'usb')) {
    try {
      const devices = await usb.getDevices();
      const target =
        devices.find(
          (d) =>
            !pref?.name ||
            d.productName === pref.name ||
            d.manufacturerName === pref.name
        ) || devices[0];
      if (target) {
        const ep = await claimUsbPrinterEndpoint(target);
        cachedUsbDevice = target;
        cachedUsbEndpoint = ep;
        const name =
          target.productName || target.manufacturerName || 'เครื่องพิมพ์ USB';
        savePrinterPref({ type: 'usb', name });
        return { type: 'usb', name };
      }
    } catch {
      // Fall through to BLE check
    }
  }

  // 2. Try previously granted BLE printer (when Chrome supports bluetooth.getDevices())
  const bt = getNavigatorBluetooth();
  if (bt?.getDevices && (!pref || pref.type === 'bluetooth')) {
    try {
      const devices = await bt.getDevices();
      const target =
        devices.find(
          (d) =>
            (pref?.id && d.id === pref.id) ||
            (pref?.name && d.name === pref.name)
        ) || devices[0];
      if (target?.gatt) {
        const server = await target.gatt.connect();
        const char = await findWritableBleCharacteristic(server);
        cachedBleDevice = target;
        cachedBleChar = char;
        const name = target.name || 'เครื่องพิมพ์ Bluetooth';
        savePrinterPref({ type: 'bluetooth', id: target.id, name });
        return { type: 'bluetooth', name };
      }
    } catch {
      // Silent reconnect unavailable — user can tap once to connect
    }
  }

  return { type: null, name: '' };
};

export const printEscPosViaBluetooth = async (
  bytes: Uint8Array,
  forceReconnectPicker = false
): Promise<string> => {
  if (forceReconnectPicker || !cachedBleDevice || !cachedBleChar) {
    await connectBluetoothThermalPrinter();
  }

  if (!cachedBleDevice?.gatt || !cachedBleChar) {
    throw new Error('ยังไม่ได้เชื่อมต่อเครื่องพิมพ์ Bluetooth');
  }

  if (!cachedBleDevice.gatt.connected) {
    const server = await cachedBleDevice.gatt.connect();
    cachedBleChar = await findWritableBleCharacteristic(server);
  }

  const ch = cachedBleChar;
  const useNoResp = Boolean(
    ch.properties?.writeWithoutResponse && ch.writeValueWithoutResponse
  );
  const writeChunk = async (slice: Uint8Array) => {
    if (useNoResp && ch.writeValueWithoutResponse) {
      await ch.writeValueWithoutResponse(slice);
    } else if (ch.writeValue) {
      await ch.writeValue(slice);
    } else {
      throw new Error('เครื่องพิมพ์ไม่รองรับการส่งข้อมูล');
    }
  };

  // Adaptive high-speed BLE MTU sizing: starts at 240 bytes -> steps down cleanly only if printer MTU rejects
  const CHUNK_LADDER = [240, 180, 120, 64, 20];
  let ladderIdx = 0;
  let offset = 0;
  let packetsSinceYield = 0;

  while (offset < bytes.length) {
    const chunkSize = CHUNK_LADDER[ladderIdx];
    const end = Math.min(offset + chunkSize, bytes.length);
    const slice = bytes.slice(offset, end);
    try {
      await writeChunk(slice);
      offset = end;
      packetsSinceYield += 1;
      // Only pause briefly on writeWithoutResponse (writeValue already waits for BLE ACK)
      if (useNoResp) {
        if (chunkSize >= 120) {
          await sleep(5);
        } else if (packetsSinceYield >= 4) {
          packetsSinceYield = 0;
          await sleep(4);
        }
      }
    } catch (err) {
      if (ladderIdx < CHUNK_LADDER.length - 1) {
        ladderIdx += 1;
        continue;
      }
      throw err;
    }
  }

  return cachedBleDevice.name || 'เครื่องพิมพ์ Bluetooth';
};

const claimUsbPrinterEndpoint = async (
  device: UsbDeviceLike
): Promise<number> => {
  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration && device.configurations?.[0]) {
    await device.selectConfiguration(device.configurations[0].configurationValue);
  }
  const interfaces = device.configuration?.interfaces || [];
  for (const iface of interfaces) {
    const alts = iface.alternates || (iface.alternate ? [iface.alternate] : []);
    for (const alt of alts) {
      const outEp = alt.endpoints.find(
        (ep) => ep.direction === 'out' && ep.type === 'bulk'
      );
      if (outEp) {
        await device.claimInterface(iface.interfaceNumber);
        return outEp.endpointNumber;
      }
    }
  }
  throw new Error('ไม่พบช่องส่งข้อมูลพิมพ์บนอุปกรณ์ USB นี้');
};

export const connectUsbThermalPrinter = async (): Promise<string> => {
  const usb = getNavigatorUsb();
  if (!usb) {
    throw new Error(
      'เบราว์เซอร์นี้ไม่รองรับ USB ตรง (แนะนำเปิดผ่าน Chrome บน Android OTG หรือคอมพิวเตอร์)'
    );
  }

  let device: UsbDeviceLike;
  try {
    device = await usb.requestDevice({ filters: [{ classCode: 7 }] });
  } catch (err) {
    // If user didn't cancel but printer uses vendor-specific USB class, retry with empty filter
    if (err instanceof DOMException && err.name === 'NotFoundError') {
      throw new Error('ยกเลิกการเลือกเครื่องพิมพ์ USB');
    }
    device = await usb.requestDevice({ filters: [] });
  }

  const ep = await claimUsbPrinterEndpoint(device);
  cachedUsbDevice = device;
  cachedUsbEndpoint = ep;
  const displayName =
    device.productName || device.manufacturerName || 'เครื่องพิมพ์ USB';
  savePrinterPref({ type: 'usb', name: displayName });
  return displayName;
};

export const printEscPosViaUsb = async (
  bytes: Uint8Array,
  forceReconnectPicker = false
): Promise<string> => {
  if (forceReconnectPicker || !cachedUsbDevice || cachedUsbEndpoint === null) {
    await connectUsbThermalPrinter();
  }
  if (!cachedUsbDevice || cachedUsbEndpoint === null) {
    throw new Error('ยังไม่ได้เชื่อมต่อเครื่องพิมพ์ USB');
  }
  if (!cachedUsbDevice.opened) {
    cachedUsbEndpoint = await claimUsbPrinterEndpoint(cachedUsbDevice);
  }

  const CHUNK = 4096;
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    const slice = bytes.slice(offset, Math.min(offset + CHUNK, bytes.length));
    await cachedUsbDevice.transferOut(cachedUsbEndpoint, slice);
  }

  return (
    cachedUsbDevice.productName ||
    cachedUsbDevice.manufacturerName ||
    'เครื่องพิมพ์ USB'
  );
};
