import { userPrefix } from "./storage";
import type { Env, IngredientEntry } from "./types";

function ingredientListKey(userId: string): string {
  return `${userPrefix(userId)}/data/ingredients.json`;
}

function isIngredientEntry(value: unknown): value is IngredientEntry {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return [entry.spelling, entry.name, entry.filter_name, entry.group]
    .every((field) => typeof field === "string" && field.trim() !== "");
}

export async function readIngredientEntries(env: Env, userId: string): Promise<IngredientEntry[]> {
  const object = await env.RECIPES.get(ingredientListKey(userId));
  if (!object) return [];
  const entries = await object.json<unknown>();
  if (!Array.isArray(entries) || !entries.every(isIngredientEntry)) throw new Error("食材リストの形式が不正です");
  return entries;
}

/**
 * 追加分を既存のリストに加える。整理済みの表記は変えない。
 * 同じ名前の食材が別のボタンや区分に分かれないよう、先に登録された側にそろえる。
 */
export function mergeIngredientEntries(current: IngredientEntry[], added: IngredientEntry[]): IngredientEntry[] {
  const merged = [...current];
  for (const entry of added) {
    if (merged.some((item) => item.spelling === entry.spelling)) continue;
    const filterName = merged.find((item) => item.name === entry.name)?.filter_name ?? entry.filter_name;
    const group = merged.find((item) => item.filter_name === filterName)?.group ?? entry.group;
    merged.push({ spelling: entry.spelling, name: entry.name, filter_name: filterName, group });
  }
  return merged;
}

export async function addIngredientEntries(
  env: Env,
  userId: string,
  added: IngredientEntry[],
): Promise<IngredientEntry[]> {
  if (!Array.isArray(added) || !added.every(isIngredientEntry)) throw new Error("追加する食材の形式が不正です");
  const current = await readIngredientEntries(env, userId);
  const entries = mergeIngredientEntries(current, added);
  if (entries.length === current.length) return current;
  await env.RECIPES.put(ingredientListKey(userId), JSON.stringify(entries, null, 2) + "\n", {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });
  return entries;
}
