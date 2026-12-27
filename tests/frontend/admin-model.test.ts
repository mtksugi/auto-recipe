import { describe, expect, it } from "vitest";
import { editRecipeId, updateIngredient, updateStep } from "../../web/js/admin-model.js";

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
    expect(updateStep(original, "中火で炒める", 2)).toEqual({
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
    expect(updateStep(step, "弱火で炒める", 2)).toEqual({ ...step, text: "弱火で炒める", number: 2 });
  });

  it("keeps step amount marks until the text changes", () => {
    const amounts = [{ start: 0, text: "卵", ingredient_refs: ["egg"], use: "all", share: null }];
    const step = { number: 1, text: "卵を炒める", ingredient_refs: ["egg"], time_minutes: null, amounts, amounts_off: true };
    expect(updateStep(step, "卵を炒める", 2)).toEqual({ ...step, number: 2 });
    expect(updateStep(step, "溶いた卵を炒める", 1)).toEqual({
      number: 1, text: "溶いた卵を炒める", ingredient_refs: ["egg"], time_minutes: null, amounts_off: true,
    });
  });

  it("creates complete new ingredients and steps", () => {
    expect(updateIngredient(undefined, { name: "塩", amount: "", unit: "", scalable: false }, "ingredient_1")).toEqual({
      id: "ingredient_1", name: "塩", reading: "", aliases: [], amount: null, unit: null, scalable: false, section: null,
    });
    expect(updateStep(undefined, "混ぜる", 1)).toEqual({ number: 1, text: "混ぜる", ingredient_refs: [], time_minutes: null });
  });

  it("reads an encoded recipe id from the edit URL", () => {
    expect(editRecipeId({ href: "https://example.com/admin.html?recipe=special%2Fid" })).toBe("special/id");
    expect(editRecipeId({ href: "https://example.com/admin.html" })).toBe("");
  });
});
