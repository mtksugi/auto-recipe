import { describe, expect, it } from "vitest";
import { dropMissingOptions, emptyConditions, loadConditions, saveConditions } from "../../web/js/search-conditions.js";

function memoryStorage(initial: string | null = null) {
  let saved = initial;
  return () => ({
    getItem: () => saved,
    setItem: (_key: string, value: string) => { saved = value; },
  });
}

describe("search conditions", () => {
  it("restores the saved conditions without saving anything else", () => {
    const storage = memoryStorage();
    const conditions = { query: "うどん", category: "麺", mainIngredient: "豚肉" };
    const state = { ...conditions, recipes: [{ title: "非公開" }] };
    saveConditions(storage, state);
    expect(loadConditions(storage)).toEqual(conditions);
    expect(storage().getItem()).not.toContain("非公開");
  });

  it("keeps the main ingredient in a list so that several can be stored later", () => {
    const storage = memoryStorage();
    saveConditions(storage, { query: "", category: "", mainIngredient: "豚肉" });
    expect(JSON.parse(storage().getItem()!)).toEqual({ query: "", category: "", mainIngredients: ["豚肉"] });
  });

  it.each([null, "broken", "null", "[]", '{"query":1,"category":{},"mainIngredients":"豚肉"}'])("starts without conditions when the saved value is %s", (saved) => {
    expect(loadConditions(memoryStorage(saved))).toEqual(emptyConditions());
  });

  it("continues without saving when browser storage is unavailable", () => {
    const blocked = () => { throw new Error("SecurityError"); };
    expect(loadConditions(blocked)).toEqual(emptyConditions());
    expect(() => saveConditions(blocked, emptyConditions())).not.toThrow();
  });

  it("removes only the options that no recipe has", () => {
    const conditions = { query: "うどん", category: "麺", mainIngredient: "豚肉" };
    expect(dropMissingOptions(conditions, { categories: ["麺"], mainIngredients: ["鶏肉"] }))
      .toEqual({ query: "うどん", category: "麺", mainIngredient: "" });
    expect(dropMissingOptions(conditions, { categories: [], mainIngredients: ["豚肉"] }))
      .toEqual({ query: "うどん", category: "", mainIngredient: "豚肉" });
  });
});
