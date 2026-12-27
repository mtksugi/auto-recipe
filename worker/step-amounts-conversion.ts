import { checkStepAmountsBackup, listUserRecipes } from "./coordinator";
import { markSavedRecipe, needsStepAmounts } from "./step-amounts";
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
  await checkStepAmountsBackup(env, userId);
  const recipes = (await unmarkedRecipes(env, userId))
    .filter((recipe) => !skip.includes(recipe.id))
    .slice(0, Math.min(limit, BATCH_SIZE));
  const results = await Promise.all(recipes.map(async (recipe) => {
    const saved = await markSavedRecipe(env, userId, recipe);
    return { id: recipe.id, title: recipe.title, done: !needsStepAmounts(saved) };
  }));
  const named = (done: boolean) => results.filter((item) => item.done === done).map(({ id, title }) => ({ id, title }));
  return { converted: named(true), failed: named(false) };
}
