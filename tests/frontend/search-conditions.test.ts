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
    const conditions = { query: "うどん", category: "麺", mainIngredients: ["豚肉", "なす"], source: "example.com" };
    const state = { ...conditions, recipes: [{ title: "非公開" }] };
    saveConditions(storage, state);
    expect(loadConditions(storage)).toEqual(conditions);
    expect(storage().getItem()).not.toContain("非公開");
  });

  it("reads conditions saved before several ingredients could be chosen, and ignores broken items", () => {
    expect(loadConditions(memoryStorage('{"query":"","category":"","mainIngredients":["豚肉"]}'))).toEqual({ ...emptyConditions(), mainIngredients: ["豚肉"] });
    expect(loadConditions(memoryStorage('{"mainIngredients":["豚肉",1,"","豚肉"]}')).mainIngredients).toEqual(["豚肉"]);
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
    const conditions = { query: "うどん", category: "麺", mainIngredients: ["豚肉", "なす"], source: "example.com" };
    expect(dropMissingOptions(conditions, { categories: ["麺"], mainIngredients: ["なす"], sources: ["example.com"] }))
      .toEqual({ query: "うどん", category: "麺", mainIngredients: ["なす"], source: "example.com" });
    expect(dropMissingOptions(conditions, { categories: [], mainIngredients: ["豚肉", "なす"], sources: [] }))
      .toEqual({ query: "うどん", category: "", mainIngredients: ["豚肉", "なす"], source: "" });
  });
});
