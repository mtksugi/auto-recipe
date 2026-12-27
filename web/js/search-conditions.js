const STORAGE_KEY = "searchConditions";

export function emptyConditions() {
  return { query: "", category: "", mainIngredients: [], source: "" };
}

function text(value) {
  return typeof value === "string" ? value : "";
}

// 保存領域は、ブラウザの設定によって参照するだけで例外になるため、関数で受け取る。
export function loadConditions(getStorage) {
  try {
    const saved = JSON.parse(getStorage().getItem(STORAGE_KEY));
    const mainIngredients = Array.isArray(saved?.mainIngredients) ? saved.mainIngredients : [];
    return {
      query: text(saved?.query),
      category: text(saved?.category),
      mainIngredients: [...new Set(mainIngredients.map(text).filter(Boolean))],
      source: text(saved?.source),
    };
  } catch {
    return emptyConditions();
  }
}

export function saveConditions(getStorage, { query, category, mainIngredients, source }) {
  try {
    getStorage().setItem(STORAGE_KEY, JSON.stringify({ query, category, mainIngredients, source }));
  } catch { /* 保存できない環境でも、検索と閲覧は続けられる。 */ }
}

// 編集や削除でなくなった選択肢は、画面から外せない条件になるため取り除く。
export function dropMissingOptions(conditions, { categories, mainIngredients, sources }) {
  return {
    ...conditions,
    category: categories.includes(conditions.category) ? conditions.category : "",
    mainIngredients: conditions.mainIngredients.filter((name) => mainIngredients.includes(name)),
    source: sources.includes(conditions.source) ? conditions.source : "",
  };
}
