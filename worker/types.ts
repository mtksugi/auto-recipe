interface RecipeSource {
  type: "url" | "file" | "text" | "pdf" | "image" | "unknown";
  url: string | null;
  site: string | null;
  filename: string | null;
}

interface RecipeIngredient {
  id: string;
  name: string;
  reading: string;
  aliases: string[];
  amount: string | null;
  unit: string | null;
  scalable: boolean;
  section: string | null;
}

interface RecipeStep {
  number: number;
  text: string;
  ingredient_refs: string[];
  time_minutes: number | null;
}

interface MainIngredient {
  name: string;
  reading: string;
  aliases: string[];
  ingredient_refs: string[];
}

export interface Recipe {
  id: string;
  title: string;
  title_reading: string;
  source: RecipeSource;
  servings: number | null;
  ingredients: RecipeIngredient[];
  steps: RecipeStep[];
  categories: string[];
  main_ingredients: MainIngredient[];
  tags: string[];
  time_minutes: number | null;
  notes: string[];
  review_flags: string[];
}

/** 食材リストの1件。レシピに書かれた表記ごとに持つ。 */
export interface IngredientEntry {
  /** レシピに書かれた表記(例: 人参、ペンネ) */
  spelling: string;
  /** 同じ食材の表記をそろえた名前(例: にんじん、ペンネ) */
  name: string;
  /** 絞り込みのボタンにまとめる名前(例: にんじん、パスタ) */
  filter_name: string;
  /** 絞り込みのボタンを並べる区分(例: 野菜・きのこ) */
  group: string;
}

export interface Env {
  ASSETS: Fetcher;
  RECIPES: R2Bucket;
  RECIPE_COORDINATOR: DurableObjectNamespace;
  OPENAI_API_KEY: string;
  OPENAI_MODEL: string;
  TEAM_DOMAIN: string;
  POLICY_AUD: string;
  DEV_USER_ID?: string;
}
