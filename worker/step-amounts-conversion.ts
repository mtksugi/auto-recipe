import { checkStepAmountsBackup, listUserRecipes, saveUserStepAmounts } from "./coordinator";
import { markStepAmounts, needsStepAmounts } from "./step-amounts";
import type { Env, Recipe } from "./types";

// 1回の応答を20秒ほどに収めるため、少しずつ同時に変換し、残りは画面が続けて頼む。
const BATCH_SIZE = 5;

interface StepAmountsConversion {
  converted: Array<{ id: string; title: string }>;
  failed: Array<{ id: string; title: string }>;
}

async function unmarkedRecipes(env: Env, userId: string): Promise<Recipe[]> {
  return (await listUserRecipes(env, userId) ?? []).filter(needsStepAmounts);
}

export async function countUnmarkedRecipes(env: Env, userId: string): Promise<number> {
  return (await unmarkedRecipes(env, userId)).length;
}

/** 保存済みのレシピに、1回分だけ印を付ける。skipは、この操作ですでに失敗したレシピ。 */
export async function convertNextRecipes(env: Env, userId: string, skip: string[], limit: number): Promise<StepAmountsConversion> {
  if (!Number.isInteger(limit) || limit < 1 || !Array.isArray(skip)) throw new Error("変換するレシピの指定が不正です");
  await checkStepAmountsBackup(env, userId);
  const recipes = (await unmarkedRecipes(env, userId))
    .filter((recipe) => !skip.includes(recipe.id))
    .slice(0, Math.min(limit, BATCH_SIZE));
  const marked = (await Promise.all(recipes.map((recipe) => markStepAmounts(env, recipe)))).filter((recipe) => !needsStepAmounts(recipe));
  const saved = marked.length ? await saveUserStepAmounts(env, userId, marked) : [];
  const named = (done: boolean) => recipes.filter((recipe) => saved.includes(recipe.id) === done).map(({ id, title }) => ({ id, title }));
  return { converted: named(true), failed: named(false) };
}
