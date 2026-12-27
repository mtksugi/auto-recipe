import { describe, expect, it } from "vitest";
import { fixedAmountsNotice, stepHtml, stepSegments } from "../../web/js/step-amounts.js";

const ingredients = [
  { id: "water", name: "水", amount: "200", unit: "ml", scalable: true },
  { id: "soy", name: "しょうゆ", amount: "3", unit: "大さじ", scalable: true },
  { id: "salt", name: "塩", amount: "少々", unit: null, scalable: false },
  { id: "chili", name: "唐辛子", amount: "1", unit: "本", scalable: false },
];

function mark(text: string, word: string, refs: string[], use = "all", share: string | null = null) {
  return { start: text.indexOf(word), text: word, ingredient_refs: refs, use, share };
}

function recipeWith(text: string, amounts?: ReturnType<typeof mark>[], extra = {}) {
  return { servings: 2, ingredients, steps: [{ number: 1, text, ...(amounts ? { amounts } : {}), ...extra }] };
}

function shown(text: string, amounts: ReturnType<typeof mark>[] | undefined, servings: number | null, extra = {}): string {
  const recipe = recipeWith(text, amounts, extra);
  return stepSegments(recipe.steps[0], recipe, servings).map((segment) => segment.text).join("");
}

describe("step amounts", () => {
  it("adds the ingredient amount and follows the servings", () => {
    const text = "水を加えて沸騰させる。";
    expect(shown(text, [mark(text, "水", ["water"])], 2)).toBe("水（200ml）を加えて沸騰させる。");
    expect(shown(text, [mark(text, "水", ["water"])], 4)).toBe("水（400ml）を加えて沸騰させる。");
    expect(shown(text, [mark(text, "水", ["water"])], null)).toBe("水（200ml）を加えて沸騰させる。");
  });

  it("names each ingredient when a word stands for several", () => {
    const text = "調味料を加える。";
    expect(shown(text, [mark(text, "調味料", ["soy", "water", "salt"])], 4)).toBe("調味料（しょうゆ大さじ6、水 400ml、塩少々）を加える。");
  });

  it("scales amounts written in the text without adding them again", () => {
    const text = "しょうゆ大さじ1と1/2と水１００ml、だし½カップを加え、10分煮る。";
    const marks = [mark(text, "大さじ1と1/2", ["soy"], "written"), mark(text, "１００ml", ["water"], "written"), mark(text, "½カップ", ["water"], "written")];
    expect(shown(text, marks, 2)).toBe(text);
    expect(shown(text, marks, 4)).toBe("しょうゆ大さじ3と水200ml、だし1カップを加え、10分煮る。");
  });

  it("does not guess how a divided ingredient is split", () => {
    const text = "しょうゆと塩をふる。";
    expect(shown(text, [mark(text, "しょうゆ", ["soy"], "part"), mark(text, "塩", ["salt"], "part")], 4)).toBe("しょうゆ（大さじ6の一部）と塩（少々）をふる。");
    expect(shown(text, [mark(text, "しょうゆ", ["soy"], "rest")], 4)).toBe("しょうゆ（残り全部）と塩をふる。");
  });

  it("calculates a stated share", () => {
    const text = "水の半量を加える。";
    expect(shown(text, [mark(text, "水の半量", ["water"], "all", "1/2")], 2)).toBe("水の半量（100ml）を加える。");
    expect(shown(text, [mark(text, "水の半量", ["water"], "all", "1/2")], 4)).toBe("水の半量（200ml）を加える。");
  });

  it("keeps ingredients that do not scale", () => {
    const text = "唐辛子1本と唐辛子を加える。";
    const marks = [mark(text, "1本", ["chili"], "written"), { ...mark(text, "唐辛子", ["chili"]), start: text.lastIndexOf("唐辛子") }];
    expect(shown(text, marks, 4)).toBe("唐辛子1本と唐辛子（1本）を加える。");
  });

  it("falls back to the original text when marks no longer fit", () => {
    const text = "水を加える。";
    expect(shown(text, [{ ...mark(text, "水", ["water"]), start: 3 }], 4)).toBe(text);
    expect(shown(text, [mark(text, "水", ["removed"])], 4)).toBe(text);
    expect(shown(text, [mark(text, "水", ["water"])], 4, { amounts_off: true })).toBe(text);
    expect(shown(text, undefined, 4)).toBe(text);
    expect(shown(text, [mark(text, "水を", ["water"]), mark(text, "水", ["water"])], 2)).toBe("水を（200ml）加える。");
  });

  it("escapes the text and emphasizes only what the servings changed", () => {
    const text = "<b>水</b>と塩を加える。";
    const recipe = recipeWith(text, [mark(text, "水", ["water"]), mark(text, "塩", ["salt"])]);
    expect(stepHtml(recipe.steps[0], recipe, 2)).toBe("&lt;b&gt;水（200ml）&lt;/b&gt;と塩（少々）を加える。");
    expect(stepHtml(recipe.steps[0], recipe, 4)).toBe("&lt;b&gt;水<strong>（400ml）</strong>&lt;/b&gt;と塩（少々）を加える。");
  });

  it("tells which written amounts stay at the original servings", () => {
    const text = "水200mlとしょうゆ大さじ1を混ぜ、1個30gずつ丸めて10分置く。";
    expect(fixedAmountsNotice(recipeWith(text), 2)).toBe("");
    expect(fixedAmountsNotice(recipeWith(text), 4)).toBe("手順に書かれた分量は、元の2人分のままです。");
    expect(fixedAmountsNotice(recipeWith(text, [mark(text, "200ml", ["water"], "written")]), 4)).toBe("手順1の「大さじ1」は、元の2人分のままです。");
    expect(fixedAmountsNotice(recipeWith("水を加えて10分煮る。"), 4)).toBe("");
    expect(fixedAmountsNotice({ ...recipeWith(text), servings: null }, null)).toBe("");
  });
});
