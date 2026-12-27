import { recipeSource } from "./sources.js";

// 画面で編集しない項目は、画面が知らない項目も含めてそのまま残す。
export function updateIngredient(original, edits, fallbackId) {
  return {
    ...original,
    id: original?.id || fallbackId,
    name: edits.name,
    reading: original?.reading ?? "",
    aliases: original?.aliases ?? [],
    amount: edits.amount || null,
    unit: edits.unit || null,
    scalable: edits.scalable,
    section: original?.section ?? null,
  };
}

export function updateStep(original, text, number) {
  const { amounts, ...rest } = original ?? {};
  return {
    ...rest,
    // 分量の印は文中の位置を指すため、文を変えたら捨てる。
    ...(amounts && text === original.text ? { amounts } : {}),
    number,
    text,
    ingredient_refs: original?.ingredient_refs ?? [],
    time_minutes: original?.time_minutes ?? null,
  };
}

// URLを変えないときは、取り込み方法(type)も含めて元の記録を残す。
export function updateSource(original, edits) {
  const url = edits.url || null;
  const source = { type: "unknown", filename: null, ...original, url, site: edits.site || null };
  if (url === (original?.url ?? null)) return source;
  // 一括移行で名前の欄に入ったドメインは、URLを変えると別のサイトを指してしまう。
  if (source.site === original?.site && original?.url && !recipeSource({ source: original }).named) source.site = null;
  if (url) return { ...source, type: "url" };
  if (source.type !== "url") return source;
  return { ...source, type: source.filename ? "file" : "unknown" };
}

export function editRecipeId(location) {
  return new URL(location.href).searchParams.get("recipe")?.trim() || "";
}
