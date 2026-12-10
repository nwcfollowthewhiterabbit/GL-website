// ERP descriptions can contain markup and encoded punctuation. Return text
// for React text nodes only. Never interpret decoded customer-facing text as HTML.
const named = new Map(Object.entries({
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ",
  ndash: "–", mdash: "—", times: "×", deg: "°", reg: "®", trade: "™",
  copy: "©", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", bull: "•"
}));

function decode(match, key) {
  if (key[0] !== "#") return named.get(key.toLowerCase()) ?? match;
  const hex = key[1].toLowerCase() === "x";
  const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
  if (code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return match;
  return String.fromCodePoint(code);
}

export function productDescription(text, fallback, limit) {
  const value = String(text || "")
    .replace(/<\/?(?:br|p|li|div|tr|td)\b[^>]*>/gi, " ")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, decode)
    .replace(/\s+/g, " ").trim();
  return (value || fallback).slice(0, limit);
}
