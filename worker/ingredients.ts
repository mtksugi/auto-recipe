import organizerPrompt from "../prompts/ingredient_organizer.md";
import ingredientSchema from "../schemas/ingredient-list.schema.json";
import { addUserIngredients, listUserIngredients, listUserRecipes } from "./coordinator";
import { requestOpenAIJson } from "./openai";
import { validateSchema } from "./storage";
import type { Env, IngredientEntry, Recipe } from "./types";

// 応答を返したあとの処理は30秒で打ち切られるため、書き込みの時間を残して諦める。
const AFTER_SAVE_TIMEOUT_MS = 25_000;
const BATCH_TIMEOUT_MS = 90_000;
const BATCH_SIZE = 40;

export function recipeSpellings(recipes: Recipe[]): string[] {
  const names = recipes
    .flatMap((recipe) => [...recipe.main_ingredients, ...recipe.ingredients])
    .map((item) => item.name.trim());
  return [...new Set(names)].filter(Boolean);
}

function buildOrganizeRequest(
  spellings: string[],
  known: IngredientEntry[],
  env: Env,
): Record<string, unknown> {
  const knownNames = [...new Map(known.map(({ name, filter_name, group }) => [name, { name, filter_name, group }])).values()];
  const data = JSON.stringify({ known: knownNames, spellings });
  return {
    model: env.OPENAI_MODEL,
    reasoning: { effort: "low" },
    input: [{ role: "user", content: [{ type: "input_text", text: `${organizerPrompt}\n\n## 入力\n\n${data}` }] }],
    text: { format: { type: "json_schema", name: "ingredient_list", strict: true, schema: ingredientSchema } },
  };
}

/** 頼んだ表記の分だけを受け取る。空の名前は捨て、次の機会に整理し直す。 */
export function acceptedEntries(result: unknown, spellings: string[]): IngredientEntry[] {
  validateSchema(result, ingredientSchema, "ingredients");
  return (result as { entries: IngredientEntry[] }).entries
    .map((entry) => ({
      spelling: entry.spelling.trim(),
      name: entry.name.trim(),
      filter_name: entry.filter_name.trim(),
      group: entry.group,
    }))
    .filter((entry) => spellings.includes(entry.spelling) && entry.name && entry.filter_name);
}

function unorganizedSpellings(recipes: Recipe[], known: IngredientEntry[]): string[] {
  const organized = new Set(known.map((entry) => entry.spelling));
  return recipeSpellings(recipes).filter((spelling) => !organized.has(spelling));
}

async function organizeSpellings(
  env: Env,
  userId: string,
  spellings: string[],
  known: IngredientEntry[],
  timeoutMs: number,
): Promise<IngredientEntry[]> {
  const request = buildOrganizeRequest(spellings, known, env);
  const result = await requestOpenAIJson<unknown>(request, env, AbortSignal.timeout(timeoutMs));
  const entries = acceptedEntries(result, spellings);
  return entries.length ? addUserIngredients(env, userId, entries) : known;
}

export async function organizeRecipeIngredients(env: Env, userId: string, recipe: Recipe): Promise<void> {
  if (!env.OPENAI_API_KEY) return;
  const known = await listUserIngredients(env, userId);
  const spellings = unorganizedSpellings([recipe], known);
  if (spellings.length) await organizeSpellings(env, userId, spellings, known, AFTER_SAVE_TIMEOUT_MS);
}

export interface IngredientList {
  /** 絞り込みに並べる順の区分 */
  groups: string[];
  entries: IngredientEntry[];
  /** 保存済みのレシピにある、まだ整理していない表記の数 */
  unorganized: number;
}

function ingredientList(recipes: Recipe[], entries: IngredientEntry[]): IngredientList {
  return {
    groups: ingredientSchema.properties.entries.items.properties.group.enum,
    entries,
    unorganized: unorganizedSpellings(recipes, entries).length,
  };
}

export async function readIngredientList(env: Env, userId: string): Promise<IngredientList> {
  const recipes = await listUserRecipes(env, userId) ?? [];
  return ingredientList(recipes, await listUserIngredients(env, userId));
}

/** 保存済みのレシピにある未整理の表記を、1回分だけ整理する。残りがあれば、呼び出し側が続けて呼ぶ。 */
export async function organizeNextIngredients(env: Env, userId: string): Promise<IngredientList> {
  const recipes = await listUserRecipes(env, userId) ?? [];
  const known = await listUserIngredients(env, userId);
  const spellings = unorganizedSpellings(recipes, known).slice(0, BATCH_SIZE);
  if (!spellings.length) return ingredientList(recipes, known);
  return ingredientList(recipes, await organizeSpellings(env, userId, spellings, known, BATCH_TIMEOUT_MS));
}
