import { describe, expect, it } from "vitest";
import { dropStaleAmounts, editRecipeId, updateIngredient, updateStep } from "../../web/js/admin-model.js";

describe("admin editor model", () => {
  it("keeps ingredient metadata while applying edits", () => {
    const original = {
      id: "egg",
      name: "卵",
      reading: "たまご",
      aliases: ["玉子"],
      amount: "2",
      unit: "個",
      scalable: true,
      section: "具材",
    };
    expect(updateIngredient(original, {
      name: "卵（Mサイズ）",
      amount: "3",
      unit: "個",
      scalable: true,
    }, "fallback")).toEqual({
      ...original,
      name: "卵（Mサイズ）",
      amount: "3",
    });
  });

  it("keeps step references and time while renumbering", () => {
    const original = { number: 4, text: "炒める", ingredient_refs: ["egg"], time_minutes: 3 };
    expect(updateStep(original, { text: "中火で炒める", amountsOff: false }, 2)).toEqual({
      number: 2,
      text: "中火で炒める",
      ingredient_refs: ["egg"],
      time_minutes: 3,
    });
  });

  it("keeps fields the editor does not know", () => {
    const ingredient = {
      id: "egg", name: "卵", reading: "", aliases: [], amount: "2", unit: "個", scalable: true, section: null, future: { value: 1 },
    };
    const step = { number: 1, text: "炒める", ingredient_refs: [], time_minutes: null, future: ["value"] };

    expect(updateIngredient(ingredient, { name: "卵", amount: "3", unit: "個", scalable: true }, "fallback"))
      .toEqual({ ...ingredient, amount: "3" });
    expect(updateStep(step, { text: "弱火で炒める", amountsOff: false }, 2)).toEqual({ ...step, text: "弱火で炒める", number: 2 });
  });

  it("turns the amounts of a step off and on", () => {
    const step = { number: 1, text: "卵を炒める", ingredient_refs: ["egg"], time_minutes: null, amounts: [] };
    const off = { ...step, amounts_off: true };
    expect(updateStep(step, { text: "卵を炒める", amountsOff: true }, 1)).toEqual(off);
    expect(updateStep(off, { text: "卵を炒める", amountsOff: false }, 1)).toEqual(step);
  });

  it("drops every step's marks when an ingredient or a step changes", () => {
    const original = {
      title: "卵焼き",
      ingredients: [{ id: "egg", name: "卵", amount: "2", unit: "個" }],
      steps: [{ number: 1, text: "卵を溶く", amounts: [] }, { number: 2, text: "焼く", amounts: [] }],
    };
    const unmarked = [{ number: 1, text: "卵を溶く" }, { number: 2, text: "焼く" }];
    expect(dropStaleAmounts(original, { ...original, title: "だし巻き" }).steps).toEqual(original.steps);
    expect(dropStaleAmounts(original, { ...original, steps: original.steps.slice(0, 1) }).steps).toEqual(unmarked.slice(0, 1));
    expect(dropStaleAmounts(original, { ...original, ingredients: [{ ...original.ingredients[0], amount: "3" }] }).steps).toEqual(unmarked);
    expect(dropStaleAmounts(original, { ...original, ingredients: [] }).steps).toEqual(unmarked);
  });

  it("creates complete new ingredients and steps", () => {
    expect(updateIngredient(undefined, { name: "塩", amount: "", unit: "", scalable: false }, "ingredient_1")).toEqual({
      id: "ingredient_1", name: "塩", reading: "", aliases: [], amount: null, unit: null, scalable: false, section: null,
    });
    expect(updateStep(undefined, { text: "混ぜる", amountsOff: false }, 1)).toEqual({ number: 1, text: "混ぜる", ingredient_refs: [], time_minutes: null });
  });

  it("reads an encoded recipe id from the edit URL", () => {
    expect(editRecipeId({ href: "https://example.com/admin.html?recipe=special%2Fid" })).toBe("special/id");
    expect(editRecipeId({ href: "https://example.com/admin.html" })).toBe("");
  });
});
