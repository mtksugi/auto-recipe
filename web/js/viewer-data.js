// 食材リストの応答が遅くても、レシピの表示をこれ以上は待たせない。
const INGREDIENT_LIST_TIMEOUT_MS = 3000;

async function ingredientListFrom(response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "食材リストを処理できませんでした");
  return data;
}

export async function fetchIngredientList(fetcher) {
  return ingredientListFrom(await fetcher("api/ingredients", {
    cache: "no-store",
    signal: AbortSignal.timeout(INGREDIENT_LIST_TIMEOUT_MS),
  }));
}

/** 未整理の食材名がなくなるまで、少しずつ整理する。整理が進まなくなったら、残りがあっても終える。 */
export async function organizeIngredients(fetcher, current, onProgress) {
  let list = current;
  while (list.unorganized > 0) {
    const next = await ingredientListFrom(await fetcher("api/ingredients/organize", { method: "POST" }));
    const progressed = next.entries.length > list.entries.length;
    list = next;
    onProgress(list);
    if (!progressed) break;
  }
  return list;
}

export async function fetchRecipeIndex(fetcher) {
  const response = await fetcher("data/recipes.json", { cache: "no-store" });
  if (!response.ok) throw new Error("レシピ一覧を取得できませんでした");
  return response.json();
}
