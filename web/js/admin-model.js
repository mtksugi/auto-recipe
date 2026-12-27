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

export function updateStep(original, { text, amountsOff }, number) {
  const step = {
    ...original,
    number,
    text,
    ingredient_refs: original?.ingredient_refs ?? [],
    time_minutes: original?.time_minutes ?? null,
  };
  delete step.amounts_off;
  return amountsOff ? { ...step, amounts_off: true } : step;
}

function withoutAmounts(step) {
  const next = { ...step };
  delete next.amounts;
  return next;
}

/** 分量の印はレシピ全体で決まるため、材料か手順が変わったら、変えていない手順の印も捨てて付け直す。 */
export function dropStaleAmounts(original, recipe) {
  // 画面は材料の前後の空白を除き、空欄をnullにするため、同じ形にそろえて比べる。
  const plain = (text) => text?.trim() || null;
  const basis = (value) => JSON.stringify([
    (value?.ingredients ?? []).map(({ id, name, amount, unit }) => [id, plain(name), plain(amount), plain(unit)]),
    (value?.steps ?? []).map(({ text }) => text),
  ]);
  if (basis(original) === basis(recipe)) return recipe;
  return { ...recipe, steps: recipe.steps.map(withoutAmounts) };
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
