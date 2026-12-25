import { type PDFFont } from "pdf-lib";

// Shared low-level helpers for server-side PDF rendering with pdf-lib.
//
// StandardFonts use WinAnsi (CP1252) encoding: Latin-1 plus the 27 characters
// below (euro sign, dashes, typographic quotes, Š/Ž/Œ …). Guests from the
// neighbouring countries carry letters outside of it (Dvořák, Łukasz, Szűcs,
// Đorđević, Yıldız); those keep their base letter instead of turning into "?".

const CP1252_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");

const LETTER_MAP: Record<string, string> = {
  ı: "i",
  İ: "I",
  ł: "l",
  Ł: "L",
  đ: "d",
  Đ: "D",
  ħ: "h",
  Ħ: "H",
  ŧ: "t",
  Ŧ: "T",
  ŋ: "n",
  Ŋ: "N",
  ẞ: "SS",
  "\u2212": "-", // minus sign
  "\u2011": "-", // non-breaking hyphen
  "\u202f": " ", // narrow no-break space (Intl money output)
  "\u2009": " ",
  "→": "->",
  "≤": "<=",
  "≥": ">=",
};

const isWinAnsi = (ch: string) => {
  const code = ch.codePointAt(0) ?? 0;
  return (code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || ch === "\n" || CP1252_EXTRA.has(ch);
};

export function sanitizeWinAnsi(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFC")) {
    if (isWinAnsi(ch)) {
      out += ch;
      continue;
    }
    const mapped = LETTER_MAP[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    // ř → r + combining caron → r
    const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    out += base && [...base].every(isWinAnsi) ? base : ch === "\t" || ch === "\r" ? " " : "?";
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
