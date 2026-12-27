// 全角と半角、ひらがなとカタカナ、空白の違いをなくす。漢字や別の呼び方の違いは、食材リストで扱う。
export function normalize(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[ァ-ン]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60))
    .replace(/\s/g, "");
}
