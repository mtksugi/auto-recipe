import { describe, expect, it } from "vitest";
import { sourceNames } from "../../web/js/sources.js";
import { createIngredientIndex } from "../../web/js/ingredients.js";
import {
  displayAmount,
  escapeHtml,
  filterRecipes,
  parseNumber,
  resolveSelection,
  scaledAmount,
  scoreRecipe,
  uniqueValues,
} from "../../web/js/recipe.js";

const eggRecipe = {
  id: "egg",
  title: "トマトと卵の炒め物",
  title_reading: "とまととたまごのいためもの",
  servings: 2,
  categories: ["主菜"],
  tags: [],
  main_ingredients: [{ name: "卵", reading: "たまご", aliases: ["玉子"] }],
  ingredients: [{ name: "トマト", reading: "とまと", aliases: [] }],
};

const porkRecipe = {
  id: "pork",
  title: "豚ニラ玉",
  title_reading: "ぶたにらたま",
  servings: 2,
  categories: ["主菜"],
  tags: [],
  main_ingredients: [{ name: "豚肉", reading: "ぶたにく", aliases: ["豚こま"] }],
  ingredients: [{ name: "卵", reading: "たまご", aliases: [] }],
};

describe("frontend recipe behavior", () => {
  it("parses fractions and mixed fractions", () => {
    expect(parseNumber("1/2")).toBe(0.5);
    expect(parseNumber("1と1/2")).toBe(1.5);
  });

  it("scales ranges", () => {
    expect(scaledAmount("2〜3", 2)).toBe("4〜6");
  });

  it("keeps non-scalable ingredients unchanged", () => {
    expect(displayAmount({ amount: "少々", unit: null, scalable: false }, eggRecipe, 4)).toBe("少々");
  });

  it("formats Japanese spoon units", () => {
    expect(displayAmount({ amount: "1", unit: "大さじ", scalable: true }, eggRecipe, 4)).toBe("大さじ2");
  });

  it("ranks a main ingredient match above an ordinary ingredient match", () => {
    const results = filterRecipes([porkRecipe, eggRecipe], { query: "卵" });
    expect(results.map((recipe: { id: string }) => recipe.id)).toEqual(["egg", "pork"]);
  });

  it("keeps title readings searchable even when they are not displayed", () => {
    expect(scoreRecipe(porkRecipe, "ぶたにらたま")).toBe(100);
  });

  it("filters by category and main ingredient", () => {
    const results = filterRecipes([porkRecipe, eggRecipe], { category: "主菜", mainIngredients: ["豚肉"] }, createIngredientIndex([porkRecipe, eggRecipe]));
    expect(results.map((recipe: { id: string }) => recipe.id)).toEqual(["pork"]);
  });

  it("selects the first filtered recipe when the previous selection disappeared", () => {
    expect(resolveSelection([porkRecipe], "egg")).toEqual({ recipe: porkRecipe, changed: true });
    expect(resolveSelection([porkRecipe], "pork")).toEqual({ recipe: porkRecipe, changed: false });
  });

  it("escapes recipe text before it is placed in HTML", () => {
    expect(escapeHtml(`<b title="x">'&'</b>`)).toBe("&lt;b title=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/b&gt;");
    expect(escapeHtml(null)).toBe("");
  });

  it("lists each filter option once", () => {
    expect(uniqueValues(["麺", "主菜", "麺"])).toHaveLength(2);
  });

  it("finds recipes by category, ingredient and tag, and excludes the rest", () => {
    const tagged = { ...eggRecipe, tags: ["時短"] };
    expect(scoreRecipe(tagged, "主菜")).toBe(60);
    expect(scoreRecipe(tagged, "トマト缶")).toBe(-1);
    expect(scoreRecipe({ ...tagged, title: "炒め物", title_reading: "" }, "トマト")).toBe(40);
    expect(scoreRecipe(tagged, "時短")).toBe(20);
  });

  it("shows amounts with units, without units and when missing", () => {
    expect(displayAmount({ amount: "3", unit: "個", scalable: true }, eggRecipe, 3)).toBe("約4.5個");
    expect(displayAmount({ amount: "1", unit: "かけ", scalable: false }, eggRecipe, 4)).toBe("1 かけ");
    expect(displayAmount({ amount: null, unit: null, scalable: false }, eggRecipe, 4)).toBe("適量");
  });

  it("finds recipes by the source after every other match", () => {
    const source = { type: "url", url: "https://www.example.com/a", site: "豚肉キッチン", filename: null };
    const other = { ...eggRecipe, source };
    expect(scoreRecipe(other, "豚肉キッチン")).toBe(10);
    expect(scoreRecipe(other, "example.com")).toBe(10);
    expect(scoreRecipe(other, "www.example.com")).toBe(10);
    expect(filterRecipes([other, porkRecipe], { query: "豚肉" })).toEqual([porkRecipe, other]);
    const unnamed = { ...eggRecipe, source: { ...source, site: "www.example.com" } };
    expect(filterRecipes([other, unnamed], { query: "豚肉キッチン" }, undefined, sourceNames([other, unnamed]))).toHaveLength(2);
    const renamed = { ...eggRecipe, source: { ...source, site: "Pork Kitchen" } };
    expect(filterRecipes([other, other, renamed], { query: "豚肉キッチン" }, undefined, sourceNames([other, other, renamed]))).toHaveLength(3);
    expect(filterRecipes([eggRecipe], { query: "URLなし" }, undefined, sourceNames([eggRecipe]))).toEqual([]);
  });
});
