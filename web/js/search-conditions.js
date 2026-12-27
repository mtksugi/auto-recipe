const STORAGE_KEY = "searchConditions";

export function emptyConditions() {
  return { query: "", category: "", mainIngredient: "" };
}

function text(value) {
  return typeof value === "string" ? value : "";
}

// 保存領域は、ブラウザの設定によって参照するだけで例外になるため、関数で受け取る。
export function loadConditions(getStorage) {
  try {
    const saved = JSON.parse(getStorage().getItem(STORAGE_KEY));
    // 主要材料は、複数選択に対応したときに保存済みの条件を読めるよう配列で保存する。
    const [mainIngredient] = Array.isArray(saved?.mainIngredients) ? saved.mainIngredients : [];
    return { query: text(saved?.query), category: text(saved?.category), mainIngredient: text(mainIngredient) };
  } catch {
    return emptyConditions();
  }
}

export function saveConditions(getStorage, { query, category, mainIngredient }) {
  try {
    getStorage().setItem(STORAGE_KEY, JSON.stringify({
      query,
      category,
      mainIngredients: mainIngredient ? [mainIngredient] : [],
    }));
  } catch { /* 保存できない環境でも、検索と閲覧は続けられる。 */ }
}

// 編集や削除でなくなった選択肢は、画面から外せない条件になるため取り除く。
export function dropMissingOptions(conditions, { categories, mainIngredients }) {
  return {
    ...conditions,
    category: categories.includes(conditions.category) ? conditions.category : "",
    mainIngredient: mainIngredients.includes(conditions.mainIngredient) ? conditions.mainIngredient : "",
  };
}
