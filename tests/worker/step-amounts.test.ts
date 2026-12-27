import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stepSegments, unmarkedIngredients } from "../../web/js/step-amounts.js";
import app from "../../worker/index";
import { stepAmountMarks } from "../../worker/step-amounts";
import type { StepAmountsAnswer } from "../../worker/step-amounts";
import type { Recipe } from "../../worker/types";
import { MemoryBucket, environment, recipe, request, save } from "./fixtures";

type Mention = StepAmountsAnswer["mentions"][number];

function recipeWith(ingredients: Array<[name: string, amount: string, unit: string]>, ...texts: string[]): Recipe {
  return {
    ...recipe("one", "架空の料理"),
    servings: 2,
    ingredients: ingredients.map(([name, amount, unit]) => ({
      id: name, name, reading: "", aliases: [], amount, unit, scalable: /\d/.test(amount), section: null,
    })),
    steps: texts.map((text, index) => ({ number: index + 1, text, ingredient_refs: [], time_minutes: null })),
  };
}

function mention(step: number, phrase: string, more: Partial<Mention> = {}): Mention {
  return { step, phrase, occurrence: 1, role: "use", ingredient_ids: [phrase], share: null, ...more };
}

function amount(step: number, text: string, id: string, occurrence = 1): StepAmountsAnswer["amounts"][number] {
  return { step, text, occurrence, ingredient_id: id };
}

function shown(value: Recipe, servings = 2): string[] {
  return value.steps.map((step) => (stepSegments(step, value, servings) as Array<{ text: string }>).map(({ text }) => text).join(""));
}

function marked(value: Recipe, mentions: Mention[], amounts: StepAmountsAnswer["amounts"] = []): Recipe {
  const marks = stepAmountMarks(value, { mentions, amounts });
  return { ...value, steps: value.steps.map((step) => ({ ...step, amounts: marks.get(step.number) })) };
}

describe("turning the answer into marks", () => {
  it("adds the listed amount once and scales the amounts in the text", () => {
    const value = recipeWith([["水", "200", "ml"], ["しょうゆ", "2", "大さじ"]], "水を加える。", "水が沸いたら、しょうゆ大さじ2を加えて10分煮る。");
    const result = marked(value, [mention(1, "水"), mention(2, "水", { role: "again" })], [amount(2, "大さじ2", "しょうゆ"), amount(2, "10分", "しょうゆ")]);
    expect(shown(result, 4)).toEqual(["水（400ml）を加える。", "水が沸いたら、しょうゆ大さじ4を加えて10分煮る。"]);
  });

  it("shows a divided ingredient as a part and the rest", () => {
    const value = recipeWith([["しょうゆ", "3", "大さじ"], ["バター", "40", "g"]],
      "肉にしょうゆをもみ込む。バターの半量を溶かす。", "しょうゆを加え、残りのバターを加える。");
    expect(shown(marked(value, [
      mention(1, "しょうゆ"), mention(1, "バターの半量", { ingredient_ids: ["バター"], share: "1/2" }),
      mention(2, "しょうゆ", { role: "again" }), mention(2, "残りのバター", { ingredient_ids: ["バター"], role: "add_more" }),
    ]))).toEqual(["肉にしょうゆ（大さじ3の一部）をもみ込む。バターの半量（20g）を溶かす。", "しょうゆ（残り全部）を加え、残りのバターを加える。"]);
  });

  const sauce: Array<[string, string, string]> = [["しょうゆ", "3", "大さじ"], ["酒", "2", "大さじ"]];
  const group = (step: number, phrase: string, more: Partial<Mention> = {}) => mention(step, phrase, { ingredient_ids: ["しょうゆ", "酒"], ...more });
  const later = { role: "add_more" } as const;
  const soy = "しょうゆ（大さじ3）";

  it.each([
    ["shows the full amounts of a prepared group", ["Aを混ぜ合わせる。", "残りのAをかける。"], [group(1, "A"), group(2, "A", later)],
      ["A（しょうゆ大さじ3、酒大さじ2）を混ぜ合わせる。", "残りのAをかける。"]],
    ["shows the full amounts before a stated share", ["Aを小鍋で煮立てる。", "肉にAの半量をもみ込む。", "残りのAをかける。"],
      [group(1, "A"), group(2, "Aの半量", { role: "again", share: "1/2" }), group(3, "A", later)],
      ["A（しょうゆ大さじ3、酒大さじ2）を小鍋で煮立てる。", "肉にAの半量をもみ込む。", "残りのAをかける。"]],
    ["hides amounts that may be a part", ["肉にAを加えて混ぜる。", "残りのAをかける。"], [group(1, "A"), group(2, "A", later)],
      ["肉にAを加えて混ぜる。", "残りのAをかける。"]],
    ["hides amounts of a vague part", ["肉にAの一部をもみ込む。", "残りのAをかける。"], [group(1, "Aの一部"), group(2, "A", later)],
      ["肉にAの一部をもみ込む。", "残りのAをかける。"]],
    ["matches a shorter name of the group", ["合わせ調味料をもみ込む。", "残りの調味料を加える。"], [group(1, "合わせ調味料"), group(2, "調味料", later)],
      ["合わせ調味料をもみ込む。", "残りの調味料を加える。"]],
    ["shows a part when the rest is named", ["しょうゆと酒をもみ込む。", "残りのしょうゆと酒を加える。"],
      [mention(1, "しょうゆ"), mention(1, "酒"), group(2, "しょうゆと酒", later)],
      ["しょうゆ（大さじ3の一部）と酒（大さじ2の一部）をもみ込む。", "残りのしょうゆと酒を加える。"]],
    ["keeps the amounts mixed into a sauce", ["しょうゆと酒を混ぜる。", "残りのたれをかける。"], [mention(1, "しょうゆ"), mention(1, "酒"), group(2, "たれ", later)],
      [`${soy}と酒（大さじ2）を混ぜる。`, "残りのたれをかける。"]],
    ["adds only the ingredients not used yet", ["しょうゆをもみ込む。", "残りの調味料を加える。"], [mention(1, "しょうゆ"), group(2, "調味料", later)],
      [`${soy}をもみ込む。`, "残りの調味料（酒大さじ2）を加える。"]],
    ["hides amounts mixed into another ingredient", ["ひき肉にAを混ぜる。", "残りのAをかける。"], [group(1, "A"), group(2, "A", later)],
      ["ひき肉にAを混ぜる。", "残りのAをかける。"]],
    ["matches another name of the same group", ["Aを肉にもみ込む。", "残りのたれをかける。"], [group(1, "A"), group(2, "たれ", later)],
      ["Aを肉にもみ込む。", "残りのたれをかける。"]],
    ["keeps the amounts of a mixture named after its ingredients", ["しょうゆと酒を混ぜる。", "残りの酒しょうゆをかける。"],
      [mention(1, "しょうゆ"), mention(1, "酒"), group(2, "酒しょうゆ", later)], [`${soy}と酒（大さじ2）を混ぜる。`, "残りの酒しょうゆをかける。"]],
    ["keeps the amounts mixed in a bowl", ["ボウルにAを混ぜ合わせる。", "残りのAをかける。"], [group(1, "A"), group(2, "A", later)],
      ["ボウルにA（しょうゆ大さじ3、酒大さじ2）を混ぜ合わせる。", "残りのAをかける。"]],
    ["hides amounts dissolved into a pan", ["鍋にAを溶き入れる。", "残りのAをかける。"], [group(1, "A"), group(2, "A", later)],
      ["鍋にAを溶き入れる。", "残りのAをかける。"]],
    ["hides amounts mixed into a filled bowl", ["ひき肉を入れたボウルにAを混ぜる。", "残りのAをかける。"], [group(1, "A"), group(2, "A", later)],
      ["ひき肉を入れたボウルにAを混ぜる。", "残りのAをかける。"]],
    ["does not take what is left in the pan for a kept portion", ["酒を熱し、肉を焼く。", "フライパンに残った酒でにんにくを炒める。"],
      [mention(1, "酒"), mention(2, "酒", { role: "again" })], ["酒（大さじ2）を熱し、肉を焼く。", "フライパンに残った酒でにんにくを炒める。"]],
    ["hides amounts before what is left of a group", ["Aを肉にもみ込む。", "残ったAをかける。"], [group(1, "A"), group(2, "A", later)],
      ["Aを肉にもみ込む。", "残ったAをかける。"]],
    ["shows a part before what is left of an ingredient", ["酒をふる。", "残った酒を加える。"], [mention(1, "酒"), mention(2, "酒", { role: "again" })],
      ["酒（大さじ2の一部）をふる。", "残った酒を加える。"]],
    ["looks before the whole phrase for what is left in the pan", ["酒を熱し、肉を焼く。", "フライパンに残った酒を加える。"],
      [mention(1, "酒"), mention(2, "残った酒", { ingredient_ids: ["酒"], role: "again" })], ["酒（大さじ2）を熱し、肉を焼く。", "フライパンに残った酒を加える。"]],
    ["tells a kept portion from a prepared seasoning", ["酒をふる。", "取っておいた酒を加える。"], [mention(1, "酒"), mention(2, "酒", { role: "again" })],
      ["酒（大さじ2の一部）をふる。", "取っておいた酒を加える。"]],
    ["does not add a prepared seasoning again", ["酒を煮切る。", "煮切った酒を加える。"], [mention(1, "酒"), mention(2, "酒", { role: "again" })],
      ["酒（大さじ2）を煮切る。", "煮切った酒を加える。"]],
  ])("%s", (_case, texts, mentions, expected) => {
    expect(shown(marked(recipeWith(sauce, ...texts), mentions))).toEqual(expected);
  });

  const listed: Array<[string, string, string]> = [["酒", "2", "大さじ"], ["塩", "少々", ""], ["人参", "2", "本"], ["水", "300", "ml"]];
  const again = { role: "add_more" } as const;

  it.each([
    ["does not repeat an amount written next to the name", ["塩少々と人参（2本）を入れ、酒 大さじ半分を足す。"],
      [mention(1, "塩"), mention(1, "人参"), mention(1, "酒")], ["塩少々と人参（2本）を入れ、酒 大さじ半分を足す。"]],
    ["does not repeat an amount shared by several names", ["酒、塩各少々をふる。", "人参を各半量のせる。水と酒を各大さじ1加え、塩（分量外）をふる。"],
      [mention(1, "酒"), mention(1, "塩"), mention(2, "人参"), mention(2, "酒", again), mention(2, "塩", again)],
      ["酒、塩各少々をふる。", "人参を各半量のせる。水と酒を各大さじ1加え、塩（分量外）をふる。"]],
    ["does not repeat an amount written after を", ["塩を少々ふる。", "塩を軽くふる。"], [mention(1, "塩"), mention(2, "塩", again)],
      ["塩を少々ふる。", "塩（少々）を軽くふる。"]],
    ["keeps the amount before a size or a manner", ["人参を1cm幅に切る。", "酒を少しずつ加える。"], [mention(1, "人参"), mention(2, "酒")],
      ["人参（2本）を1cm幅に切る。", "酒（大さじ2）を少しずつ加える。"]],
    ["does not count an excluded ingredient", ["酒以外を混ぜる。", "酒を加える。"], [mention(1, "酒"), mention(2, "酒", again)],
      ["酒以外を混ぜる。", "酒（大さじ2）を加える。"]],
    ["shows the full amount where all of it is trimmed", ["人参の皮をむく。", "人参を切る。", "残りの人参を加える。"],
      [mention(1, "人参"), mention(2, "人参", { role: "again" }), mention(3, "人参", again)],
      ["人参（2本）の皮をむく。", "人参を切る。", "残りの人参を加える。"]],
    ["hides pieces that may be handled one by one", ["人参を並べる。", "人参を入れる。"], [mention(1, "人参"), mention(2, "人参", again)],
      ["人参を並べる。", "人参を入れる。"]],
    ["does not count water added only when needed", ["水を入れる。", "煮汁が足りなければ水を足す。"], [mention(1, "水"), mention(2, "水", again)],
      ["水（300ml）を入れる。", "煮汁が足りなければ水を足す。"]],
    ["adds nothing when a prepared sauce is named again", ["酒と塩を混ぜる。", "たれをかける。"],
      [mention(1, "酒"), mention(1, "塩"), mention(2, "たれ", { ingredient_ids: ["酒", "塩", "水"], role: "again" })],
      ["酒（大さじ2）と塩（少々）を混ぜる。", "たれをかける。"]],
  ])("%s", (_case, texts, mentions, expected) => {
    expect(shown(marked(recipeWith(listed, ...texts), mentions))).toEqual(expected);
  });

  const seasonings: Array<[string, string, string]> = [["塩", "1", "小さじ"], ["酒", "2", "大さじ"], ["水", "300", "ml"], ["人参", "2", "本"], ["粉チーズ", "40", "ｇ"]];
  const twice = (name: string) => [mention(1, name), mention(2, name, again)];

  it.each([
    ["塩", ["きゅうりに塩をふって水気をしぼる。", "塩を加える。"], ["きゅうりに塩（小さじ1の一部）をふって水気をしぼる。", "塩（残り全部）を加える。"]],
    ["酒", ["酒を切り身にふる。", "酒を加える。"], ["酒（大さじ2の一部）を切り身にふる。", "酒（残り全部）を加える。"]],
    ["粉チーズ", ["粉チーズをゆでた麺にかける。", "粉チーズを加える。"], ["粉チーズ（40 ｇの一部）をゆでた麺にかける。", "粉チーズ（残り全部）を加える。"]],
    ["粉チーズ", ["粉チーズを薄切りの豚肉にまぶす。", "粉チーズを加える。"], ["粉チーズ（40 ｇの一部）を薄切りの豚肉にまぶす。", "粉チーズ（残り全部）を加える。"]],
    ["粉チーズ", ["粉チーズを刻んだパセリと混ぜる。", "粉チーズを加える。"], ["粉チーズ（40 ｇの一部）を刻んだパセリと混ぜる。", "粉チーズ（残り全部）を加える。"]],
    ["粉チーズ", ["粉チーズは半分だけすりおろす。", "粉チーズを加える。"], ["粉チーズ（40 ｇの一部）は半分だけすりおろす。", "粉チーズ（残り全部）を加える。"]],
    ["粉チーズ", ["粉チーズを10g切り、鍋に入れる。", "粉チーズを加える。"], ["粉チーズ（40 ｇの一部）を10g切り、鍋に入れる。", "粉チーズ（残り全部）を加える。"]],
    ["粉チーズ", ["粉チーズを薄切りにする。", "粉チーズを加える。"], ["粉チーズ（40 ｇ）を薄切りにする。", "粉チーズを加える。"]],
    ["人参", ["人参の1本を薄切りにする。", "残りの人参をおろす。"], ["人参の1本を薄切りにする。", "残りの人参をおろす。"]],
    ["人参", ["飾り用に人参を薄切りにする。", "残りの人参を切る。"], ["飾り用に人参を薄切りにする。", "残りの人参を切る。"]],
    ["人参", ["人参は、皮をむく。", "人参を加える。"], ["人参（2本）は、皮をむく。", "人参を加える。"]],
    ["人参", ["人参の根元のかたい皮をむく。", "人参を加える。"], ["人参（2本）の根元のかたい皮をむく。", "人参を加える。"]],
    ["粉チーズ", ["粉チーズは水に浸して戻す。", "粉チーズを加える。"], ["粉チーズ（40 ｇ）は水に浸して戻す。", "粉チーズを加える。"]],
    ["塩", ["塩（分量外）で板ずりする。", "塩を加える。"], ["塩（分量外）で板ずりする。", "塩（小さじ1）を加える。"]],
    ["塩", ["塩を加える。", "分量外の塩をふる。"], ["塩（小さじ1）を加える。", "分量外の塩をふる。"]],
    ["酒", ["酒をもみ込む。", "煮汁が足りなければ水を足し、酒を加える。"], ["酒（大さじ2の一部）をもみ込む。", "煮汁が足りなければ水を足し、酒（残り全部）を加える。"]],
    ["水", ["水を加える。", "固いようなら水を加える。"], ["水（300ml）を加える。", "固いようなら水を加える。"]],
  ])("tells whether %s is divided: %j", (name, texts, expected) => {
    expect(shown(marked(recipeWith(seasonings, ...texts), twice(name)))).toEqual(expected);
  });

  it.each([
    ["酒", "酒を少量の水で溶く。", "酒（大さじ2）を少量の水で溶く。"],
    ["人参", "人参1.5cm幅に切る。", "人参（2本）1.5cm幅に切る。"],
    ["人参", "人参の千切りと酒大さじ2を混ぜる。", "人参（2本）の千切りと酒大さじ2を混ぜる。"],
    ["人参", "人参二本を切る。", "人参二本を切る。"],
    ["酒", "酒を大さじ1加える。", "酒を大さじ1加える。"],
    ["酒", "半量の酒を加える。", "半量の酒を加える。"],
    ["酒", "酒をひとつまみ加える。", "酒をひとつまみ加える。"],
    ["酒", "少量の酒を加える。", "少量の酒を加える。"],
  ])("reads the words around %s: %s", (name, text, expected) => {
    expect(shown(marked(recipeWith(seasonings, text), [mention(1, name)]))).toEqual([expected]);
  });

  it("shows the full amount of a headed sauce even when one of its ingredients is added later", () => {
    const value = recipeWith(seasonings, "鍋に★の材料を加えて煮る。", "塩を加える。");
    value.ingredients = value.ingredients.map((item) => ({ ...item, section: "★" }));
    expect(shown(marked(value, [mention(1, "★の材料", { ingredient_ids: ["塩", "酒"] }), mention(2, "塩", again)])))
      .toEqual(["鍋に★の材料（塩小さじ1、酒大さじ2）を加えて煮る。", "塩を加える。"]);
  });

  it.each([
    "粉チーズを洗ったなすにまぶす。", "粉チーズを常温に戻した鶏肉にまぶす。", "粉チーズを刻んでおいたパセリと混ぜる。", "粉チーズを1/3すりおろす。",
    "粉チーズを3cm切り、すりおろす。", "粉チーズは飾り用に薄切りにする。", "粉チーズは少しすりおろす。",
  ])("does not take a part or another ingredient for all of it: %s", (text) => {
    expect(shown(marked(recipeWith(seasonings, text, "粉チーズを加える。"), twice("粉チーズ")))[1]).toBe("粉チーズ（残り全部）を加える。");
  });

  it.each(["人参を2cm角に切る。", "人参を縦半分に切る。", "人参と酒を洗う。", "人参は食べやすい大きさに切る。", "人参を細かく刻み、炒める。"])(
    "shows the full amount where all of it is cut or washed: %s", (text) => {
      expect(shown(marked(recipeWith(seasonings, text, "人参を加える。"), twice("人参")))).toEqual([text.replace("人参", "人参（2本）"), "人参を加える。"]);
    });

  it("does not take food prepared earlier for a part of the sauce", () => {
    const value = recipeWith(seasonings, "人参を切る。", "ボウルに人参、塩、酒を入れて混ぜる。", "塩をふる。");
    value.ingredients = value.ingredients.map((item) => ({ ...item, section: ["塩", "酒"].includes(item.name) ? "ソース" : "具" }));
    expect(shown(marked(value, [mention(1, "人参"), mention(2, "人参", { role: "again" }), mention(2, "塩"), mention(2, "酒"), mention(3, "塩", again)])))
      .toEqual(["人参（2本）を切る。", "ボウルに人参、塩（小さじ1の一部）、酒（大さじ2）を入れて混ぜる。", "塩（残り全部）をふる。"]);
  });

  it("keeps the amounts of a sauce prepared after an unrelated に", () => {
    const a = (step: number, more = {}) => mention(step, "A", { ingredient_ids: ["塩", "酒"], ...more });
    for (const lead of ["先に、", "先に", "鍋に湯をわかし、"]) {
      expect(shown(marked(recipeWith(seasonings, `${lead}Aを混ぜ合わせる。`, "残りのAをかける。"), [a(1), a(2, again)])))
        .toEqual([`${lead}A（塩小さじ1、酒大さじ2）を混ぜ合わせる。`, "残りのAをかける。"]);
    }
  });

  it("keeps a stated share after all of it is trimmed", () => {
    const share = mention(2, "人参の半量", { ingredient_ids: ["人参"], share: "1/2", role: "add_more" });
    expect(shown(marked(recipeWith(seasonings, "人参の皮をむく。", "人参の半量を加える。"), [mention(1, "人参"), share])))
      .toEqual(["人参（2本）の皮をむく。", "人参の半量（1本）を加える。"]);
  });

  it("does not show the full amount after a part was written", () => {
    const value = recipeWith(seasonings, "人参1本をおろす。", "人参を千切りにする。");
    expect(shown(marked(value, [mention(2, "人参")], [amount(1, "1本", "人参")]))).toEqual(["人参1本をおろす。", "人参を千切りにする。"]);
  });

  it("shows the full amount only when the listed items are mixed by themselves", () => {
    const both = mention(1, "塩と酒", { ingredient_ids: ["塩", "酒"] });
    const show = (text: string, first = both) => {
      const value = recipeWith(seasonings, text, "塩を加える。");
      value.ingredients = value.ingredients.map((item) => ({ ...item, section: ["塩", "酒"].includes(item.name) ? "ソース" : "具" }));
      return shown(marked(value, [first, mention(2, "塩", again)]))[0];
    };
    expect(show("粗熱が取れたら塩を混ぜる。", mention(1, "塩"))).toBe("粗熱が取れたら塩（小さじ1の一部）を混ぜる。");
    expect(show("フライパンで塩を溶かす。", mention(1, "塩"))).toBe("フライパンで塩（小さじ1の一部）を溶かす。");
    expect(show("ボウルに人参と塩を入れて混ぜる。", mention(1, "人参と塩", { ingredient_ids: ["人参", "塩"] }))).toBe("ボウルに人参と塩を入れて混ぜる。");
    expect(show("鶏肉に塩と酒をふる。")).toBe("鶏肉に塩と酒をふる。");
    expect(show("鶏肉に塩と酒を混ぜる。")).toBe("鶏肉に塩と酒を混ぜる。");
    expect(show("ボウルに塩と酒を入れて混ぜる。")).toBe("ボウルに塩と酒（塩小さじ1、酒大さじ2）を入れて混ぜる。");
  });

  it("adds nothing to a group whose amounts are listed in the same step", () => {
    const value = recipeWith([["酒", "2", "大さじ"], ["水", "300", "ml"]], "Aを加える。Aは、水300mlと酒。");
    expect(shown(marked(value, [mention(1, "A", { ingredient_ids: ["酒", "水"] })], [amount(1, "300ml", "水")]))).toEqual(["Aを加える。Aは、水300mlと酒。"]);
  });

  it("shows the full amount in a mixed sauce even when the same ingredient is added later", () => {
    const value = recipeWith([["酒", "2", "大さじ"], ["塩", "1", "小さじ"]], "酒、塩を合わせる。", "酒を入れて炒める。");
    value.ingredients = value.ingredients.map((item) => ({ ...item, section: "合わせ調味料" }));
    expect(shown(marked(value, [mention(1, "酒"), mention(1, "塩"), mention(2, "酒", { role: "add_more" })])))
      .toEqual(["酒（大さじ2）、塩（小さじ1）を合わせる。", "酒を入れて炒める。"]);
  });

  it("does not guess which of two lines an overlapping name means", () => {
    const value = recipeWith([["塩", "1/2", "小さじ"], ["黒こしょう", "1/3", "小さじ"], ["塩こしょう", "1/3", "小さじ"]], "塩こしょうをする。", "塩こしょうをふる。");
    const all = { ingredient_ids: ["塩", "黒こしょう", "塩こしょう"] };
    for (const more of [{}, all]) {
      expect(shown(marked(value, [mention(1, "塩こしょう", more), mention(2, "塩こしょう", { ...more, role: "add_more" })])))
        .toEqual(["塩こしょうをする。", "塩こしょうをふる。"]);
    }
    const water = recipeWith([["さらす水", "1", "L"], ["煮る水", "200", "ml"]], "水にさらす。", "水で煮る。");
    water.ingredients = water.ingredients.map((item) => ({ ...item, name: "水" }));
    const both = { ingredient_ids: ["さらす水", "煮る水"] };
    expect(shown(marked(water, [mention(1, "水", both), mention(2, "水", { ...both, role: "again" })]))).toEqual(["水にさらす。", "水で煮る。"]);
  });

  it("treats 塩こしょう as the names of two ingredients", () => {
    const value = recipeWith([["塩", "1", "小さじ"], ["こしょう", "1", "小さじ"]], "塩、こしょうをふる。", "残りの塩こしょうをふる。");
    expect(shown(marked(value, [mention(1, "塩"), mention(1, "こしょう"), mention(2, "塩こしょう", { ingredient_ids: ["塩", "こしょう"], role: "add_more" })])))
      .toEqual(["塩（小さじ1の一部）、こしょう（小さじ1の一部）をふる。", "残りの塩こしょうをふる。"]);
  });

  it("does not count a repeated mention in one step or a mixture as a second use", () => {
    const value = recipeWith([["みそ", "2", "大さじ"], ["卵", "2", "個"]],
      "卵を溶き、半分を流す。", "残りの卵液を流す。みそを溶き入れ、みそを入れたら火を止める。");
    expect(shown(marked(value, [
      mention(1, "卵"), mention(2, "卵液", { ingredient_ids: ["卵"], role: "add_more" }),
      mention(2, "みそ"), mention(2, "みそ", { occurrence: 2, role: "again" }),
    ]))).toEqual(["卵（2個）を溶き、半分を流す。", "残りの卵液を流す。みそ（大さじ2）を溶き入れ、みそを入れたら火を止める。"]);
  });

  it("does not count the full amount in the text as a divided use", () => {
    const value = recipeWith([["水", "200", "ml"]], "水を量る。", "水200mlを加える。");
    expect(shown(marked(value, [mention(1, "水")], [amount(2, "200ml", "水")]))).toEqual(["水（200ml）を量る。", "水200mlを加える。"]);
  });

  it("ignores answers that do not match the recipe", () => {
    const value = recipeWith([["水", "200", "ml"], ["米", "2", "合"]], "米を浸水させ、1を炊く。");
    const result = marked(value, [
      mention(1, "水"), mention(1, "1", { ingredient_ids: ["米"] }), mention(1, "だし", { ingredient_ids: ["水"] }), mention(9, "米"),
      mention(1, "米", { occurrence: 0 }), mention(1, "米", { occurrence: -1 }), mention(1, "米", { occurrence: 1e9 }),
      mention(1, "米", { ingredient_ids: ["不明"] }),
    ], [amount(1, "3合", "米"), amount(1, "", "米")]);
    expect(result.steps[0].amounts).toEqual([]);
    expect((unmarkedIngredients(result) as Array<{ name: string }>).map(({ name }) => name)).toEqual(["水", "米"]);
  });

  it("names the ingredient when only one of a group is new", () => {
    const value = recipeWith([["塩", "1", "小さじ"], ["酒", "1", "大さじ"]], "塩をふる。", "調味料を加える。");
    expect(shown(marked(value, [mention(1, "塩"), mention(2, "調味料", { ingredient_ids: ["塩", "酒"], role: "add_more" })])))
      .toEqual(["塩（小さじ1）をふる。", "調味料（酒大さじ1）を加える。"]);
  });

  it("adds nothing to a group whose ingredients are used differently", () => {
    const value = recipeWith([["塩", "1", "小さじ"], ["酒", "1", "大さじ"]], "塩と酒をふる。", "塩を加える。");
    expect(shown(marked(value, [mention(1, "塩と酒", { ingredient_ids: ["塩", "酒"] }), mention(2, "塩", { role: "add_more" })])))
      .toEqual(["塩と酒をふる。", "塩（残り全部）を加える。"]);
  });
});

describe("marking on save", () => {
  const openAI = vi.fn<typeof fetch>();
  const water = recipeWith([["水", "200", "ml"], ["塩", "少々", ""]], "水と塩を加える。");
  const waterMark = { start: 0, text: "水", ingredient_refs: ["水"], use: "all", share: null };
  const saltMark = { start: 2, text: "塩", ingredient_refs: ["塩"], use: "all", share: null };

  function answer(...mentions: Mention[]): Response {
    return Response.json({ output_text: JSON.stringify({ mentions, amounts: [] }) });
  }

  /** 保存のあとに続く食材の整理には、空の答えを返す。 */
  function stepAnswers(...answers: Array<() => Response | Promise<Response>>): void {
    openAI.mockImplementation(async (_url, init) => {
      if (!String(init?.body).includes("step_amounts")) return Response.json({ output_text: '{"entries":[]}' });
      return answers.shift()!();
    });
  }

  function stepCalls(): string[] {
    return openAI.mock.calls.map(([, init]) => String(init?.body)).filter((body) => body.includes("step_amounts"));
  }

  async function savedSteps(value: Recipe, overrides = {}): Promise<Recipe["steps"]> {
    const bucket = new MemoryBucket();
    const response = await save(environment(bucket, { OPENAI_STEP_MODEL: "step-model", ...overrides }), value);
    expect(response.status).toBe(200);
    return (JSON.parse(bucket.values.get("users/dev%3Aowner/recipes/one.json")!) as Recipe).steps;
  }

  beforeEach(() => {
    openAI.mockReset();
    vi.stubGlobal("fetch", openAI);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("stores the marks and keeps the text", async () => {
    stepAnswers(() => answer(mention(1, "水"), mention(1, "塩")));
    expect(await savedSteps(water)).toEqual([{ ...water.steps[0], amounts: [waterMark, saltMark] }]);
    expect(stepCalls()).toHaveLength(1);
    expect(stepCalls()[0]).toContain('"model":"step-model"');
  });

  it("asks once more about unmarked ingredients and keeps the more complete answer", async () => {
    stepAnswers(() => answer(mention(1, "水")), () => answer(mention(1, "水"), mention(1, "塩")));
    expect((await savedSteps(water))[0].amounts).toEqual([waterMark, saltMark]);
    expect(stepCalls()[1]).toContain("次の材料や分量に印がありませんでした: 塩");

    stepAnswers(() => answer(mention(1, "水")), () => answer());
    expect((await savedSteps(water))[0].amounts).toEqual([waterMark]);
  });

  it("keeps the first answer when the second request fails", async () => {
    stepAnswers(() => answer(mention(1, "水")), () => { throw new Error("timeout"); });
    expect((await savedSteps(water))[0].amounts).toEqual([waterMark]);
  });

  it("keeps a later save and a deletion made while the marks are being decided", async () => {
    for (const interrupt of ["save", "delete"]) {
      const bucket = new MemoryBucket();
      const env = environment(bucket);
      let reply: (response: Response) => void = () => {};
      const asked = new Promise<void>((resolve) => {
        stepAnswers(() => { resolve(); return new Promise<Response>((done) => { reply = done; }); });
      });
      const background: Promise<unknown>[] = [];
      const first = request(env, water, background);
      await asked;
      // 答えを待つ前に保存は済んでいる。
      expect(bucket.values.get("users/dev%3Aowner/recipes/one.json")).toContain("水と塩を加える。");
      const later = { ...water, title: "あとの保存", steps: [{ ...water.steps[0], amounts: [] }] };
      if (interrupt === "save") await save(env, later);
      else await app.request("/api/recipes/one", { method: "DELETE" }, env);
      reply(answer(mention(1, "水"), mention(1, "塩")));
      expect((await first).status).toBe(200);
      await Promise.all(background);
      expect(JSON.parse(bucket.values.get("users/dev%3Aowner/data/recipes.json")!)).toEqual(interrupt === "save" ? [later] : []);
    }
  });

  it("asks again when the share cannot be shown", async () => {
    const half = recipeWith([["牛乳", "200", "ml"]], "牛乳の半量を加える。");
    const milk = (share: string) => answer(mention(1, "牛乳の半量", { ingredient_ids: ["牛乳"], share }));
    stepAnswers(() => milk("半量"), () => milk("1/2"));
    expect((await savedSteps(half))[0].amounts).toEqual([expect.objectContaining({ share: "1/2" })]);
  });

  it("gives up after the time limit", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    timeout.mockImplementation((ms) => ms === 20_000 ? AbortSignal.abort() : new AbortController().signal);
    openAI.mockImplementation(async (_url, init) => {
      init?.signal?.throwIfAborted();
      return Response.json({ output_text: '{"entries":[]}' });
    });
    expect(await savedSteps(water)).toEqual(water.steps);
  });

  it.each([
    ["the request fails", () => { throw new Error("offline"); }],
    ["the answer has an unexpected shape", () => Response.json({ output_text: '{"mentions":[{}]}' })],
  ])("saves without marks when %s", async (_case, reply) => {
    stepAnswers(reply);
    expect(await savedSteps(water)).toEqual(water.steps);
  });

  it("does not ask when there is nothing to mark or no key", async () => {
    stepAnswers();
    const done = { ...water, steps: [{ ...water.steps[0], amounts: [], amounts_off: true }] };
    expect(await savedSteps(done)).toEqual(done.steps);
    await savedSteps({ ...water, ingredients: [] });
    await savedSteps({ ...water, steps: [water.steps[0], water.steps[0]] });
    await savedSteps(water, { OPENAI_API_KEY: "" });
    expect(stepCalls()).toHaveLength(0);
  });

  it("rejects an invalid recipe before asking", async () => {
    const response = await save(environment(new MemoryBucket()), { ...water, title: "" });
    expect(response.status).toBe(400);
    expect(openAI).not.toHaveBeenCalled();
  });

  it("marks an imported recipe so that it can be checked before saving", async () => {
    openAI.mockResolvedValueOnce(Response.json({ output_text: JSON.stringify(water) }))
      .mockResolvedValueOnce(answer(mention(1, "水"), mention(1, "塩")));
    const response = await app.request("/api/normalize", {
      method: "POST", body: JSON.stringify({ url: "https://example.com/recipe" }),
    }, environment(new MemoryBucket()));
    expect((await response.json<{ recipe: Recipe }>()).recipe.steps[0].amounts).toEqual([waterMark, saltMark]);
  });
});
