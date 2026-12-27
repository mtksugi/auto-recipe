import { addIngredientEntries, readIngredientEntries } from "./ingredient-storage";
import {
  backUpBeforeStepAmounts, compareWithStepAmountsBackup, deleteRecipe, readRecipeIndex, saveRecipe, saveStepAmounts,
} from "./storage";
import type { BackupComparison } from "./storage";
import type { Env, IngredientEntry, Recipe } from "./types";

const USER_ID_HEADER = "x-auto-recipe-user-id";

export class UserRecipeCoordinator {
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly state: DurableObjectState,
    private readonly env: Env,
  ) {}

  fetch(request: Request): Promise<Response> {
    const result = this.queue.then(() => this.handle(request));
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async handle(request: Request): Promise<Response> {
    const userId = request.headers.get(USER_ID_HEADER)?.trim();
    if (!userId) return Response.json({ error: "ユーザーIDがありません" }, { status: 400 });

    const path = new URL(request.url).pathname;
    if (request.method === "GET" && path === "/recipes") {
      const recipes = await readRecipeIndex(this.env, userId);
      return Response.json({ recipes });
    }
    if (request.method === "POST" && path === "/recipes") {
      const payload = await request.json<{ recipe?: Recipe }>();
      if (!payload.recipe) return Response.json({ error: "レシピが必要です" }, { status: 400 });
      const recipes = await saveRecipe(this.env, userId, payload.recipe);
      return Response.json({ recipes });
    }
    if (request.method === "DELETE" && path.startsWith("/recipes/")) {
      const recipeId = decodeURIComponent(path.slice("/recipes/".length));
      const recipes = await deleteRecipe(this.env, userId, recipeId);
      return Response.json({ recipes });
    }
    if (request.method === "POST" && path === "/step-amounts") {
      const { recipes } = await request.json<{ recipes: Recipe[] }>();
      return Response.json({ saved: await saveStepAmounts(this.env, userId, recipes) });
    }
    if (request.method === "POST" && path === "/step-amounts/backup") {
      await backUpBeforeStepAmounts(this.env, userId);
      return Response.json(await compareWithStepAmountsBackup(this.env, userId));
    }
    if (request.method === "GET" && path === "/ingredients") {
      return Response.json({ entries: await readIngredientEntries(this.env, userId) });
    }
    if (request.method === "POST" && path === "/ingredients") {
      const payload = await request.json<{ entries: IngredientEntry[] }>();
      return Response.json({ entries: await addIngredientEntries(this.env, userId, payload.entries) });
    }
    return new Response("Not found", { status: 404 });
  }
}

async function coordinatorResponse(
  env: Env,
  userId: string,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const id = env.RECIPE_COORDINATOR.idFromName(userId);
  const stub = env.RECIPE_COORDINATOR.get(id);
  const headers = new Headers(init?.headers);
  headers.set(USER_ID_HEADER, userId);
  return stub.fetch(new Request(`https://recipe-coordinator${path}`, { ...init, headers }));
}

export async function listUserRecipes(env: Env, userId: string): Promise<Recipe[] | null> {
  const response = await coordinatorResponse(env, userId, "/recipes");
  if (!response.ok) throw new Error(`レシピ一覧を取得できませんでした (${response.status})`);
  return (await response.json<{ recipes: Recipe[] | null }>()).recipes;
}

export async function saveUserRecipe(env: Env, userId: string, recipe: Recipe): Promise<Recipe[]> {
  const response = await coordinatorResponse(env, userId, "/recipes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recipe }),
  });
  const payload = await response.json<{ recipes?: Recipe[]; error?: string }>();
  if (!response.ok || !payload.recipes) throw new Error(payload.error || `レシピを保存できませんでした (${response.status})`);
  return payload.recipes;
}

export async function saveUserStepAmounts(env: Env, userId: string, recipes: Recipe[]): Promise<string[]> {
  const response = await coordinatorResponse(env, userId, "/step-amounts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recipes }),
  });
  if (!response.ok) throw new Error(`手順の分量の印を保存できませんでした (${response.status})`);
  return (await response.json<{ saved: string[] }>()).saved;
}

/** 控えがまだなければ取り、今の一覧と照らし合わせる。 */
export async function checkStepAmountsBackup(env: Env, userId: string): Promise<BackupComparison> {
  const response = await coordinatorResponse(env, userId, "/step-amounts/backup", { method: "POST" });
  if (!response.ok) throw new Error(`変換前の控えを確かめられませんでした (${response.status})`);
  return response.json<BackupComparison>();
}

export async function deleteUserRecipe(env: Env, userId: string, recipeId: string): Promise<Recipe[]> {
  const response = await coordinatorResponse(env, userId, `/recipes/${encodeURIComponent(recipeId)}`, {
    method: "DELETE",
  });
  const payload = await response.json<{ recipes?: Recipe[]; error?: string }>();
  if (!response.ok || !payload.recipes) throw new Error(payload.error || `レシピを削除できませんでした (${response.status})`);
  return payload.recipes;
}

async function ingredientEntries(response: Response): Promise<IngredientEntry[]> {
  if (!response.ok) throw new Error(`食材リストを処理できませんでした (${response.status})`);
  return (await response.json<{ entries: IngredientEntry[] }>()).entries;
}

export async function listUserIngredients(env: Env, userId: string): Promise<IngredientEntry[]> {
  return ingredientEntries(await coordinatorResponse(env, userId, "/ingredients"));
}

export async function addUserIngredients(env: Env, userId: string, entries: IngredientEntry[]): Promise<IngredientEntry[]> {
  return ingredientEntries(await coordinatorResponse(env, userId, "/ingredients", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries }),
  }));
}
