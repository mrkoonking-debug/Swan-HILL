/**
 * Helpers for keeping POS product names clean on 58mm thermal receipts,
 * LINE summaries, and inside the store catalog (no baht prices embedded in names).
 */

const BAHT_TAG_REGEX = /\s*\d+(?:\.\d+)?\s*(?:บ\.|บาท)\b/g;

export const hasPriceInProductName = (name: string): boolean =>
  /\d+(?:\.\d+)?\s*(?:บ\.|บาท)\b/.test(name);

/**
 * Clean a catalog product name by removing embedded baht prices (e.g. "10 บ.", "32 บ.", "45 บาท").
 * If the product had NO explicit size word (e.g. Lay's 20 บ. vs 22 บ. vs 32 บ.),
 * preserves size clarity using natural Thai pack-size labels instead of prices.
 */
export const cleanPriceFromCatalogName = (
  rawName: string,
  category?: string
): string => {
  const match = rawName.match(/(\d+(?:\.\d+)?)\s*(?:บ\.|บาท)\b/);
  if (!match) return rawName.trim();

  const priceToken = match[1];
  const priceNum = Number(priceToken);
  const alreadyHasSize =
    /ขวดเล็ก|ขวดกลาง|ขวดใหญ่|ห่อเล็ก|ห่อกลาง|ห่อใหญ่|ปาร์ตี้แพ็ก|จัมโบ้|มินิ|\d+\s*(?:มล\.?|ml|ก\.?|กรัม|g|ลิตร|l)\b/i.test(
      rawName
    );

  let sizeReplacement = '';
  if (!alreadyHasSize && category === 'ขนม') {
    if (priceNum <= 10) sizeReplacement = ' ห่อเล็ก';
    else if (priceNum <= 20) sizeReplacement = ' ห่อเล็ก';
    else if (priceNum <= 25) sizeReplacement = ' ห่อกลาง';
    else if (priceNum <= 35) sizeReplacement = ' ห่อใหญ่';
    else if (priceNum >= 40) sizeReplacement = ' ปาร์ตี้แพ็ก';
  } else if (!alreadyHasSize && priceNum === 10) {
    sizeReplacement = ' ขวดเล็ก';
  }

  let cleaned = rawName.replace(BAHT_TAG_REGEX, sizeReplacement);
  // Also strip matching trailing price number inside English parentheses e.g. "(Lay's Rock Original 22)"
  const escapedToken = priceToken.replace('.', '\\.');
  cleaned = cleaned.replace(
    new RegExp(`\\(([^)]*?)\\s+${escapedToken}\\s*\\)`, 'g'),
    '($1)'
  );
  return cleaned.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
};

/**
 * Short, crisp Thai-only display name for 58mm thermal receipts & LINE bills:
 * strips English parenthetical "(...)" and any embedded baht price tags.
 */
export const formatReceiptProductName = (rawName: string): string => {
  const cleaned = rawName
    .replace(/\([^)]*\)/g, ' ')
    .replace(BAHT_TAG_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || rawName.trim();
};
