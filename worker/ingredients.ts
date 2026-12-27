import organizerPrompt from "../prompts/ingredient_organizer.md";
import ingredientSchema from "../schemas/ingredient-list.schema.json";
import { addUserIngredients, listUserIngredients } from "./coordinator";
import { requestOpenAIJson } from "./openai";
import { validateSchema } from "./storage";
import type { Env, IngredientEntry, Recipe } from "./types";

// 応答を返したあとの処理は30秒で打ち切られるため、書き込みの時間を残して諦める。
const ORGANIZE_TIMEOUT_MS = 25_000;

export function recipeSpellings(recipe: Recipe): string[] {
  const names = [...recipe.main_ingredients, ...recipe.ingredients].map((item) => item.name.trim());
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

export async function organizeRecipeIngredients(env: Env, userId: string, recipe: Recipe): Promise<void> {
  if (!env.OPENAI_API_KEY) return;
  const known = await listUserIngredients(env, userId);
  const organized = new Set(known.map((entry) => entry.spelling));
  const spellings = recipeSpellings(recipe).filter((spelling) => !organized.has(spelling));
  if (!spellings.length) return;
  const request = buildOrganizeRequest(spellings, known, env);
  const result = await requestOpenAIJson<unknown>(request, env, AbortSignal.timeout(ORGANIZE_TIMEOUT_MS));
  const entries = acceptedEntries(result, spellings);
  if (entries.length) await addUserIngredients(env, userId, entries);
}
