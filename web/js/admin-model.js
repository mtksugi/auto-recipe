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
  const basis = (value) => JSON.stringify([
    (value?.ingredients ?? []).map(({ id, name, amount, unit }) => [id, name, amount, unit]),
    (value?.steps ?? []).map(({ text }) => text),
  ]);
  if (basis(original) === basis(recipe)) return recipe;
  return { ...recipe, steps: recipe.steps.map(withoutAmounts) };
}

export function editRecipeId(location) {
  return new URL(location.href).searchParams.get("recipe")?.trim() || "";
}
