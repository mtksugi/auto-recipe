import { Hono } from "hono";
import { requireAuthenticatedUser } from "./auth";
import { deleteUserRecipe, listUserRecipes, saveUserRecipe } from "./coordinator";
import { organizeRecipeIngredients } from "./ingredients";
import { normalizeRecipe } from "./openai";
import type { NormalizePayload } from "./openai";
import type { Env, Recipe } from "./types";

export { UserRecipeCoordinator } from "./coordinator";

const app = new Hono<{ Bindings: Env }>();

app.onError((error, context) => {
  console.error(error);
  return context.json({ error: error.message || "処理に失敗しました" }, 400);
});

app.post("/api/normalize", async (context) => {
  await requireAuthenticatedUser(context.req.raw, context.env);
  const payload = await context.req.json<NormalizePayload>();
  const recipe = await normalizeRecipe(payload, context.env);
  return context.json({ recipe });
});

app.post("/api/save", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const payload = await context.req.json<{ recipe?: Recipe }>();
  if (!payload.recipe) throw new Error("レシピが必要です");
  const recipes = await saveUserRecipe(context.env, user.id, payload.recipe);
  // 食材の整理は保存の成否と切り離す。失敗した食材は、そのレシピを次に保存したときに整理し直す。
  context.executionCtx.waitUntil(
    organizeRecipeIngredients(context.env, user.id, payload.recipe)
      .catch((error: unknown) => console.error("食材を整理できませんでした", error)),
  );
  return context.json({ saved: `recipes/${payload.recipe.id}.json`, recipe: payload.recipe, viewer_count: recipes.length });
});

app.delete("/api/recipes/:id", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const recipeId = context.req.param("id");
  const recipes = await deleteUserRecipe(context.env, user.id, recipeId);
  return context.json({ deleted: recipeId, viewer_count: recipes.length });
});

app.get("/data/recipes.json", async (context) => {
  const user = await requireAuthenticatedUser(context.req.raw, context.env);
  const recipes = await listUserRecipes(context.env, user.id);
  if (recipes) return context.json(recipes);
  return context.env.ASSETS.fetch(context.req.raw);
});

app.all("*", (context) => context.env.ASSETS.fetch(context.req.raw));

export default app;
