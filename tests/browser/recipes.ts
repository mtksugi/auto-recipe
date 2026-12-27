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
