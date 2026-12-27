import { describe, expect, it } from "vitest";
import { createIngredientIndex, ingredientOptions } from "../../web/js/ingredients.js";
import { normalize } from "../../web/js/normalize.js";
import { filterRecipes } from "../../web/js/recipe.js";

interface TestRecipe { id: string; title: string; ingredients: { id: string; name: string }[]; main_ingredients: { name: string; ingredient_refs: string[] }[] }

const GROUPS = ["麺・ごはん・パン", "肉", "野菜・きのこ", "その他"];
const entry = (spelling: string, name: string, filterName: string, group: string) => ({ spelling, name, filter_name: filterName, group });
const entries = [
  entry("茄子", "なす", "なす", "野菜・きのこ"),
  entry("人参", "にんじん", "にんじん", "野菜・きのこ"),
  entry("豚肉", "豚肉", "豚肉", "肉"),
  entry("豚バラ肉", "豚バラ肉", "豚肉", "肉"),
  entry("豚ひき肉", "豚ひき肉", "ひき肉", "肉"),
  entry("塩", "塩", "塩", "その他"),
  entry("ペンネ", "ペンネ", "パスタ", "麺・ごはん・パン"),
  entry("スパゲッティ", "スパゲッティ", "パスタ", "麺・ごはん・パン"),
];

function recipe(id: string, main: string, ...referenced: string[]): TestRecipe {
  return {
    id,
    title: id,
    ingredients: referenced.map((name) => ({ id: name, name })),
    main_ingredients: [{ name: main, ingredient_refs: referenced }],
  };
}

function names(recipes: TestRecipe[], list = entries): string[] {
  return ingredientOptions(recipes, createIngredientIndex(recipes, list), GROUPS)
    .flatMap(({ group, items }) => items.map((item: { name: string; count: number }) => `${group}/${item.name}/${item.count}`));
}

function search(recipes: TestRecipe[], filters: object, list = entries): string[] {
  return filterRecipes(recipes, filters, createIngredientIndex(recipes, list)).map((item: TestRecipe) => item.id);
}

describe("ingredient spellings", () => {
  it("normalizes width, spaces and katakana", () => {
    expect(normalize(" ナ ス ")).toBe("なす");
    expect(normalize("ﾅｽ")).toBe("なす");
  });

  it.each([
    ["茄子", "ナス", "なす"],
    ["人参", "ニンジン", "にんじん"],
  ])("treats %s, %s and %s as one ingredient", (...spellings) => {
    const recipes = spellings.map((name, index) => recipe(`r${index}`, name));
    expect(names(recipes)).toEqual([`野菜・きのこ/${spellings[2]}/3`]);
    for (const query of spellings) expect(search(recipes, { query })).toHaveLength(3);
  });

  it("finds a kind by its general name without widening a search for the kind", () => {
    const recipes = [recipe("penne", "ペンネ"), recipe("spaghetti", "スパゲッティ")];
    expect(search(recipes, { query: "パスタ" })).toHaveLength(2);
    expect(search(recipes, { query: "ペンネ" })).toEqual(["penne"]);
    expect(names(recipes)).toEqual(["麺・ごはん・パン/パスタ/2"]);
  });

  it("does not find an ingredient by a note that was removed from its name", () => {
    const list = [entry("水（うどん用）", "水", "水", "その他"), entry("水", "水", "水", "その他")];
    const recipes = [recipe("soup", "水"), recipe("noodle", "水（うどん用）")];
    expect(search(recipes, { query: "うどん" }, list)).toEqual(["noodle"]);
  });

  it("follows a chosen ingredient to its current name", () => {
    const index = createIngredientIndex([recipe("a", "ナス")], entries);
    expect(index.filterNames(["茄子", "ナス", "豚バラ肉", "豚肉"])).toEqual(["なす", "豚肉"]);
    expect(createIngredientIndex([recipe("a", "ナス")]).filterNames(["なす"])).toEqual(["ナス"]);
  });

  it("keeps a chosen button name that is also written for another ingredient", () => {
    const list = [entry("ねぎ", "長ねぎ", "長ねぎ", "野菜・きのこ"), entry("青ねぎ", "青ねぎ", "ねぎ", "野菜・きのこ")];
    expect(createIngredientIndex([], list).filterNames(["ねぎ"])).toEqual(["ねぎ"]);
  });

  it("still merges kana differences and searches before anything is organized", () => {
    const recipes = [recipe("a", "ナス"), recipe("b", "なす"), recipe("c", "豆腐")];
    expect(names(recipes, [])).toEqual(["その他/ナス/2", "その他/豆腐/1"]);
    expect(search(recipes, { query: "なす" }, [])).toEqual(["a", "b"]);
    expect(search(recipes, { mainIngredients: ["ナス"] }, [])).toEqual(["a", "b"]);
  });
});

describe("ingredient filters", () => {
  const recipes = [
    recipe("gyoza", "豚肉", "豚ひき肉", "塩"),
    recipe("kakuni", "豚肉", "豚バラ肉"),
    { ...recipe("miso", "豚肉"), main_ingredients: [{ name: "豚肉", ingredient_refs: [] }, { name: "茄子", ingredient_refs: [] }] },
  ];

  it("orders groups as given and ingredients by recipe count, without seasonings", () => {
    expect(names([...recipes, recipe("pasta", "ペンネ")])).toEqual([
      "麺・ごはん・パン/パスタ/1", "肉/豚肉/3", "肉/ひき肉/1", "野菜・きのこ/なす/1",
    ]);
  });

  it("requires every chosen ingredient, and each count matches the result", () => {
    expect(search(recipes, { mainIngredients: ["豚肉"] })).toHaveLength(3);
    expect(search(recipes, { mainIngredients: ["ひき肉"] })).toEqual(["gyoza"]);
    expect(search(recipes, { mainIngredients: ["豚肉", "なす"] })).toEqual(["miso"]);
  });

  it("puts a group that the screen does not know into その他", () => {
    expect(names([recipe("a", "架空の実")], [entry("架空の実", "架空の実", "架空の実", "果物")])).toEqual(["その他/架空の実/1"]);
  });
});
