import { normalize } from "./normalize.js";

const OTHER_GROUP = "その他";
const UNORGANIZED = { group: "", terms: [] };

function referencedNames(recipe, mainIngredient) {
  const refs = new Set(mainIngredient.ingredient_refs ?? []);
  return (recipe.ingredients ?? []).filter((item) => refs.has(item.id)).map((item) => item.name);
}

/**
 * 食材リストを、レシピに書かれた表記から引けるようにする。
 * 未整理の表記は、文字の種類だけが違うものを1つにまとめ、最初に見つかった書き方で表示する。
 */
export function createIngredientIndex(recipes = [], entries = []) {
  const found = new Map();
  const register = (name, item) => {
    const key = normalize(name);
    if (!found.has(key)) found.set(key, item);
  };
  const filterNames = new Set(entries.map((entry) => entry.filter_name));
  const nameBySpelling = new Map(entries.map((entry) => [normalize(entry.spelling), normalize(entry.name)]));
  const organized = entries.map((entry) => ({
    entry,
    item: {
      filterName: entry.filter_name,
      group: entry.group,
      terms: [entry.name, entry.filter_name].map(normalize),
    },
  }));
  for (const { entry, item } of organized) register(entry.spelling, item);
  for (const { entry, item } of organized) register(entry.name, item);
  for (const { entry, item } of organized) register(entry.filter_name, { ...item, terms: [normalize(entry.filter_name)] });
  for (const { name } of recipes.flatMap((recipe) => recipe.main_ingredients ?? [])) {
    register(name, { ...UNORGANIZED, filterName: name });
  }

  const find = (name) => found.get(normalize(name)) ?? { ...UNORGANIZED, filterName: name };

  return {
    // レシピの食材を、そろえた名前やまとめた名前でも検索できるようにする語。
    searchTerms: (name) => find(name).terms,
    // 検索語が登録済みの表記と同じなら、そろえた名前でも探す。
    // 表記のほうを検索の対象に加えると、「水（うどん用）」のような表記のために、水を使う全レシピが「うどん」で見つかってしまう。
    queryTerms(query) {
      const key = normalize(query);
      return [...new Set([key, nameBySpelling.get(key) ?? key])];
    },
    // 選択中の材料の名前を、今の食材リストでの名前に直す。すでにボタンの名前なら、別の食材の表記と同じでも変えない。
    filterNames: (names) => [...new Set(names.map((name) => (filterNames.has(name) ? name : find(name).filterName)))],
    // 主要材料は「豚肉」でも、実際の材料が「豚ひき肉」なら「ひき肉」からも探せるようにする。
    // 調味料などが混ざらないよう、主要材料と同じ区分のものに限る。
    filterItems(recipe) {
      const items = (recipe.main_ingredients ?? []).flatMap((main) => {
        const item = find(main.name);
        const related = referencedNames(recipe, main).map(find).filter(({ group }) => group && group === item.group);
        return [item, ...related];
      });
      return [...new Map(items.map((item) => [item.filterName, item])).values()];
    },
  };
}

/** 絞り込みに出す食材を区分ごとに分け、レシピの多い順に並べる。 */
export function ingredientOptions(recipes, index, groups = []) {
  const options = new Map();
  for (const { filterName, group } of recipes.flatMap((recipe) => index.filterItems(recipe))) {
    const option = options.get(filterName) ?? { name: filterName, group: groups.includes(group) ? group : OTHER_GROUP, count: 0 };
    option.count += 1;
    options.set(filterName, option);
  }
  const sorted = [...options.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "ja"));
  return [...new Set([...groups, OTHER_GROUP])]
    .map((group) => ({ group, items: sorted.filter((item) => item.group === group) }))
    .filter(({ items }) => items.length);
}
