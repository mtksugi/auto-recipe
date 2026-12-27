import type { Recipe } from "../../worker/types";

function recipe(values: Partial<Recipe> & Pick<Recipe, "id" | "title">): Recipe {
  return {
    title_reading: "",
    source: { type: "unknown", url: null, site: null, filename: null },
    servings: 2,
    ingredients: [],
    steps: [],
    categories: [],
    main_ingredients: [],
    tags: [],
    time_minutes: null,
    notes: [],
    review_flags: [],
    ...values,
  };
}

function ingredient(id: string, name: string, amount: string, unit: string): Recipe["ingredients"][number] {
  return { id, name, reading: "", aliases: [], amount, unit, scalable: true, section: null };
}

export const gingerPork = recipe({
  id: "sample-ginger-pork",
  title: "豚のしょうが焼き（架空）",
  source: { type: "url", url: "https://www.example.com/ginger-pork", site: "サンプルキッチン", filename: null },
  ingredients: [
    ingredient("pork", "豚肉", "200", "g"),
    ingredient("onion", "玉ねぎ", "1", "個"),
    { ...ingredient("salt", "塩", "少々", ""), unit: null, scalable: false },
  ],
  steps: [
    { number: 1, text: "玉ねぎを切る。", ingredient_refs: ["onion"], time_minutes: null },
    { number: 2, text: "豚肉と焼く。", ingredient_refs: ["pork", "onion"], time_minutes: 10 },
  ],
  categories: ["主菜"],
  main_ingredients: [{ name: "豚肉", reading: "ぶたにく", aliases: [], ingredient_refs: ["pork"] }],
});

export const markedStew = recipe({
  id: "sample-marked-stew",
  title: "印付きの煮物（架空）",
  ingredients: [ingredient("water", "水", "200", "ml"), ingredient("soy", "しょうゆ", "3", "大さじ")],
  steps: [
    {
      number: 1, text: "水を加えて沸騰させる。", ingredient_refs: ["water"], time_minutes: null,
      amounts: [{ start: 0, text: "水", ingredient_refs: ["water"], use: "all", share: null }],
    },
    {
      number: 2, text: "しょうゆ大さじ3とゆで汁50mlを加え、10分煮る。", ingredient_refs: ["soy"], time_minutes: 10,
      amounts: [{ start: 4, text: "大さじ3", ingredient_refs: ["soy"], use: "written", share: null }],
    },
  ],
  categories: ["主菜"],
});

const porkSoup = recipe({
  id: "sample-pork-soup",
  title: "具だくさん豚汁（架空）",
  source: { type: "url", url: "https://example.com/pork-soup", site: "example.com", filename: null },
  servings: 4,
  ingredients: [ingredient("pork", "豚肉", "150", "g")],
  steps: [{ number: 1, text: "煮る。", ingredient_refs: ["pork"], time_minutes: 20 }],
  categories: ["汁物"],
  main_ingredients: [{ name: "豚肉", reading: "ぶたにく", aliases: [], ingredient_refs: ["pork"] }],
});

const friedEggplant = recipe({
  id: "sample-eggplant",
  title: "なすの焼きびたし（架空）",
  source: { type: "pdf", url: null, site: null, filename: "なすの焼きびたし.pdf" },
  ingredients: [ingredient("eggplant", "なす", "3", "本")],
  steps: [{ number: 1, text: "焼いて浸す。", ingredient_refs: ["eggplant"], time_minutes: 15 }],
  categories: ["副菜"],
  main_ingredients: [{ name: "なす", reading: "なす", aliases: ["茄子"], ingredient_refs: ["eggplant"] }],
});

export const storedRecipes = [gingerPork, porkSoup, friedEggplant];

export const importedRecipe = recipe({
  id: "sample-imported",
  title: "取り込んだ卵焼き（架空）",
  ingredients: [ingredient("egg", "卵", "3", "個")],
  steps: [{ number: 1, text: "巻きながら焼く。", ingredient_refs: ["egg"], time_minutes: 5 }],
  categories: ["副菜"],
});
