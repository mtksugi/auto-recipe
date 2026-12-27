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
  return {
    ...original,
    number,
    text,
    ingredient_refs: original?.ingredient_refs ?? [],
    time_minutes: original?.time_minutes ?? null,
  };
}


export function editRecipeId(location) {
  return new URL(location.href).searchParams.get("recipe")?.trim() || "";
}
