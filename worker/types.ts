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

/** 手順の文中で、分量を添える材料名か、人数に合わせて変える分量の位置。 */
export interface StepAmount {
  /** textの始まりの位置 */
  start: number;
  /** 手順の文から抜き出した語。文と合わなくなった印は表示に使わない。 */
  text: string;
  ingredient_refs: string[];
  /** all: 全量を添える、part: 一部を使う、rest: 残りを使う、written: 文中に書かれた分量 */
  use: "all" | "part" | "rest" | "written";
  /** 「半量」のように割合が書かれているときの割合(例: 1/2) */
  share: string | null;
}

interface RecipeStep {
  number: number;
  text: string;
  ingredient_refs: string[];
  time_minutes: number | null;
  /** 分量の印。項目がなければ、まだ印を付けていない。 */
  amounts?: StepAmount[];
  /** 利用者がこの手順の分量の表示を外した */
  amounts_off?: boolean;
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
  /** 手順の分量に印を付けるモデル */
  OPENAI_STEP_MODEL: string;
  TEAM_DOMAIN: string;
  POLICY_AUD: string;
  DEV_USER_ID?: string;
}
