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

  it.each([
    ["1～2カップ", 4, "2〜4カップ"],
    ["1〜2カップ", 4, "2〜4カップ"],
    ["1-2カップ", 4, "2〜4カップ"],
    ["大さじ1 1/2", 4, "大さじ3"],
    ["約25g", 3, "約37.5g"],
    ["約25g", 4, "約50g"],
    ["大さじ1", 3, "大さじ約1.5"],
  ])("scales the whole amount %s", (word, servings, expected) => {
    const text = `水${word}を加える。`;
    expect(shown(text, [mark(text, word, ["water"], "written")], servings)).toBe(`水${expected}を加える。`);
  });

  it("does not repeat 約 written before the amount", () => {
    expect(shown("水約25gを足す。", [mark("水約25gを足す。", "25g", ["water"], "written")], 3)).toBe("水約37.5gを足す。");
  });

  it.each(["大さじ1と小さじ1", "大さじ1〜大さじ2", "200ml（1カップ）", "1個半", "1,000ml", "少々"])(
    "keeps %s as written instead of scaling only a part of it",
    (word) => {
      const text = `水${word}を加える。`;
      const recipe = recipeWith(text, [mark(text, word, ["water"], "written")]);
      expect(shown(text, recipe.steps[0].amounts, 4)).toBe(text);
      if (/大さじ|ml/.test(word)) expect(fixedAmountsNotice(recipe, 4)).not.toBe("");
    },
  );

  it.each([
    ["水大さじ1と1/2を加える", "大さじ1"],
    ["水1〜2カップを加える", "2カップ"],
    ["水1〜2カップを加える", "1"],
    ["水1と1/2カップを加える", "1/2カップ"],
    ["水1カップ半を加える", "1カップ"],
    ["水1.5カップを加える", "5カップ"],
    ["水1,000mlを加える", "000ml"],
    ["水2-1/2カップを加える", "2-1/2カップ"],
    ["水1/0カップを加える", "1/0カップ"],
    ["水2カップと半分を加える", "2カップ"],
    ["水大さじ1から2を加える", "大さじ1"],
    ["1人前200mlを注ぐ", "200ml"],
    ["1人前は200mlを注ぐ", "200ml"],
    ["1晩おく", "1晩"],
    ["生地を30gずつ手で丸める", "30g"],
    ["あんを大さじ1ずつ皮にのせる", "大さじ1"],
    ["50mlずつ器に注ぐ", "50ml"],
    ["生地を30gずつフライパンに並べる", "30g"],
    ["1個ずつ割る", "1個"],
    ["10分煮る", "10分"],
    ["180℃で焼く", "180℃"],
    ["1cm角に切る", "1cm"],
    ["4等分にする", "4等分"],
    ["500Wで加熱する", "500W"],
    ["1人分を盛る", "1人分"],
    ["1個30gずつ丸める", "30g"],
    ["1切れ30gくらいに切る", "30g"],
  ])("does not scale a wrong mark in %s (%s)", (text, word) => {
    expect(shown(text, [mark(text, word, ["water"], "written")], 4)).toBe(text);
  });

  it("scales marks next to unrelated words and numbers", () => {
    const text = "水1カップ、しょうゆ大さじ1、水1⅛カップと水2カップで10分煮る。";
    const marks = [mark(text, "1カップ", ["water"], "written"), mark(text, "大さじ1", ["soy"], "written"), mark(text, "1⅛カップ", ["water"], "written"), mark(text, "2カップ", ["water"], "written")];
    expect(shown(text, marks, 4)).toBe("水2カップ、しょうゆ大さじ2、水約2.3カップと水4カップで10分煮る。");
  });

  it.each([
    ["しょうゆと水を大さじ1ずつ加える", "大さじ1", "しょうゆと水を大さじ2ずつ加える"],
    ["水としょうゆを大さじ1ずつ鍋に入れる", "大さじ1", "水としょうゆを大さじ2ずつ鍋に入れる"],
    ["水2個半分に切る", "2個", "水4個半分に切る"],
  ])("scales %s", (text, word, expected) => {
    expect(shown(text, [mark(text, word, ["water"], "written")], 4)).toBe(expected);
  });

  it("adds a share only when it can be calculated", () => {
    const text = "卵の半量を加える。";
    const withEgg = (amount: string, share: string, servings = 2) => {
      const recipe = {
        servings: 2,
        ingredients: [{ id: "egg", name: "卵", amount, unit: "個", scalable: true }],
        steps: [{ number: 1, text, amounts: [mark(text, "卵の半量", ["egg"], "all", share)] }],
      };
      return stepSegments(recipe.steps[0], recipe, servings).map((segment) => segment.text).join("");
    };
    expect(withEgg("2〜4", "1/2")).toBe("卵の半量（1〜2個）を加える。");
    expect(withEgg("2〜4", "1/2", 4)).toBe("卵の半量（2〜4個）を加える。");
    for (const share of ["半量", "50%", "1/0", "0", "2"]) expect(withEgg("4", share)).toBe(text);
    expect(withEgg("約4", "1/2")).toBe(text);
  });

  it("ignores empty marks", () => {
    expect(shown("水を加える。", [{ start: 1, text: "", ingredient_refs: ["water"], use: "all", share: null }], 4)).toBe("水を加える。");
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

  it("warns about counts only right after a scalable ingredient", () => {
    const egg = { id: "egg", name: "卵(M)", amount: "1", unit: "個", scalable: true };
    const notice = (text: string) => fixedAmountsNotice({ servings: 2, ingredients: [egg, ...ingredients], steps: [{ number: 1, text }] }, 4);
    expect(notice("卵(M)1個を割る。")).toBe("手順に書かれた分量は、元の2人分のままです。");
    expect(notice("生地を1個ずつ丸める。唐辛子1本を入れる。")).toBe("");
  });

  it.each(["2Lの鍋", "5合炊きの釜", "1個約30gに丸め", "1枚あたり50g流し", "1人分100gを盛り", "20gくらいずつ分け", "生地を30gずつラップで包む", "1個20gずつ", "2合わせ調味料", "3cmに切り180℃で10分焼き"])(
    "does not warn about %s",
    (text) => expect(fixedAmountsNotice(recipeWith(text), 4)).toBe(""),
  );

  it.each(["水200ｍｌ", "水200㎖", "水1リットル", "水1l", "塩10グラム", "米2合", "酢大さじ２", "酢大さじ約1", "水1ℓ", "鶏もも肉1枚300gを切る", "卵11個600gを割る", "酢とみりんを大さじ1ずつ加える", "水200mlと唐辛子を加える"])(
    "warns about %s",
    (text) => expect(fixedAmountsNotice(recipeWith(text), 4)).toBe("手順に書かれた分量は、元の2人分のままです。"),
  );
});
