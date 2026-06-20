import { type PDFFont } from "pdf-lib";

// Shared low-level helpers for server-side PDF rendering with pdf-lib.
//
// StandardFonts use WinAnsi (CP1252) encoding, which covers German diacritics
// and the euro sign but not Turkish-specific letters; sanitizeWinAnsi keeps the
// renderer from throwing on those by transliterating / replacing.

const TURKISH_MAP: Record<string, string> = {
  ş: "s",
  Ş: "S",
  ğ: "g",
  Ğ: "G",
  ı: "i",
  İ: "I",
};

export function sanitizeWinAnsi(text: string): string {
  let out = "";
  for (const ch of text) {
    if (TURKISH_MAP[ch]) {
      out += TURKISH_MAP[ch];
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0xff || ch === "€") out += ch;
    else out += "?";
  }
  return out;
}

export function wrapText(
  value: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of sanitizeWinAnsi(value).split("\n")) {
    const words = paragraph.split(" ");
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) > maxWidth && current) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    lines.push(current);
  }
  return lines;
}

// A4 portrait, in PDF points.
export const A4 = { width: 595.28, height: 841.89, margin: 50 };
