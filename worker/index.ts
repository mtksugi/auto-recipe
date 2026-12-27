import { Hono } from "hono";
import { requireAuthenticatedUser } from "./auth";
import { checkStepAmountsBackup, deleteUserRecipe, listUserRecipes, saveUserRecipe } from "./coordinator";
import { organizeNextIngredients, organizeRecipeIngredients, readIngredientList } from "./ingredients";
import { normalizeRecipe } from "./openai";
import { convertNextRecipes, countUnmarkedRecipes } from "./step-amounts-conversion";
import { markSavedRecipe, markStepAmounts } from "./step-amounts";
import type { NormalizePayload } from "./openai";
import type { Env, Recipe } from "./types";

export { UserRecipeCoordinator } from "./coordinator";

const app = new Hono<{ Bindings: Env }>();

app.onError((error, context) => {
  console.error(error);
  return context.json({ error: error.message || "処理に失敗しました" }, 400);
});

app.post("/api/normalize", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const payload = await context.req.json<NormalizePayload>();
  const recipe = await normalizeRecipe(payload, context.env, () => listUserRecipes(context.env, user.id));
  return context.json({ recipe: await markStepAmounts(context.env, recipe) });
});

app.post("/api/save", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const payload = await context.req.json<{ recipe?: Recipe }>();
  if (!payload.recipe) throw new Error("レシピが必要です");
  const recipes = await saveUserRecipe(context.env, user.id, payload.recipe);
  // 印を付ける間に画面を閉じても失われないよう、先に保存しておく。
  const marking = markSavedRecipe(context.env, user.id, payload.recipe);
  context.executionCtx.waitUntil(marking);
  // 食材の整理は保存の成否と切り離す。失敗した食材は、次に保存したときか、一覧の画面から整理し直す。
  context.executionCtx.waitUntil(
    organizeRecipeIngredients(context.env, user.id, payload.recipe)
      .catch((error: unknown) => console.error("食材を整理できませんでした", error)),
  );
  const recipe = await marking;
  return context.json({ saved: `recipes/${recipe.id}.json`, recipe, viewer_count: recipes.length });
});

app.delete("/api/recipes/:id", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const recipeId = context.req.param("id");
  const recipes = await deleteUserRecipe(context.env, user.id, recipeId);
  return context.json({ deleted: recipeId, viewer_count: recipes.length });
});

app.get("/api/ingredients", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  return context.json(await readIngredientList(context.env, user.id));
});

app.post("/api/ingredients/organize", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  return context.json(await organizeNextIngredients(context.env, user.id));
});

app.get("/api/step-amounts", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  return context.json({ unmarked: await countUnmarkedRecipes(context.env, user.id) });
});

app.post("/api/step-amounts/convert", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const { skip, limit } = await context.req.json<{ skip: string[]; limit: number }>();
  return context.json(await convertNextRecipes(context.env, user.id, skip, limit));
});

app.post("/api/step-amounts/check", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  return context.json(await checkStepAmountsBackup(context.env, user.id));
});

app.get("/data/recipes.json", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const recipes = await listUserRecipes(context.env, user.id);
  if (recipes) return context.json(recipes);
  return context.env.ASSETS.fetch(context.req.raw);
});

app.all("*", (context) => context.env.ASSETS.fetch(context.req.raw));

export default app;
