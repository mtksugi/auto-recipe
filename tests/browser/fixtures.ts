import { expect, test as base } from "@playwright/test";
import type { APIRequestContext } from "@playwright/test";
import type { Recipe } from "../../worker/types";
import { storedRecipes } from "./recipes";

export async function listRecipes(request: APIRequestContext): Promise<Recipe[]> {
  const response = await request.get("/data/recipes.json");
  expect(response.ok()).toBe(true);
  return await response.json() as Recipe[];
}

export async function saveRecipe(request: APIRequestContext, recipe: Recipe): Promise<void> {
  const response = await request.post("/api/save", { data: { recipe } });
  expect(response.ok()).toBe(true);
}

async function resetRecipes(request: APIRequestContext): Promise<void> {
  for (const recipe of storedRecipes) await saveRecipe(request, recipe);
  const expectedIds = new Set(storedRecipes.map(({ id }) => id));
  for (const { id } of await listRecipes(request)) {
    if (expectedIds.has(id)) continue;
    const response = await request.delete(`/api/recipes/${encodeURIComponent(id)}`);
    expect(response.ok()).toBe(true);
  }
}

// どのテストも同じ架空のレシピから始める。取り込みはOpenAIの費用がかかるため、差し替えない限り通信させない。
export const test = base.extend<{ cleanState: void }>({
  cleanState: [async ({ page, request }, use) => {
    await resetRecipes(request);
    await page.route("**/api/normalize", (route) => route.abort());
    await use();
  }, { auto: true }],
});

export { expect };
