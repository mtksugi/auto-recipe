import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app, { UserRecipeCoordinator } from "../../worker/index";
import { mergeIngredientEntries, readIngredientEntries } from "../../worker/ingredient-storage";
import { acceptedEntries, recipeSpellings } from "../../worker/ingredients";
import type { Env, IngredientEntry, Recipe } from "../../worker/types";
import { MemoryBucket, recipe } from "./fixtures";

const LIST_KEY = "users/dev%3Aowner/data/ingredients.json";
const carrot: IngredientEntry = { spelling: "人参", name: "にんじん", filter_name: "にんじん", group: "野菜・きのこ" };
const penne: IngredientEntry = { spelling: "ペンネ", name: "ペンネ", filter_name: "パスタ", group: "麺・ごはん・パン" };

function recipeWith(...names: string[]): Recipe {
  return {
    ...recipe("one", "架空の料理"),
    ingredients: names.map((name, index) => ({
      id: `i${index}`, name, reading: "", aliases: [], amount: null, unit: null, scalable: false, section: null,
    })),
  };
}

function environment(bucket: MemoryBucket, overrides: Partial<Env> = {}): Env {
  const coordinators = new Map<string, UserRecipeCoordinator>();
  const env = {
    RECIPES: bucket as unknown as R2Bucket,
    ASSETS: { fetch: async () => Response.json([]) } as unknown as Fetcher,
    OPENAI_API_KEY: "test-key",
    OPENAI_MODEL: "test-model",
    DEV_USER_ID: "owner",
    ...overrides,
  } as Env;
  env.RECIPE_COORDINATOR = {
    idFromName: (name: string) => name,
    get: (id: string) => {
      const coordinator = coordinators.get(id) ?? new UserRecipeCoordinator({} as DurableObjectState, env);
      coordinators.set(id, coordinator);
      return coordinator;
    },
  } as unknown as DurableObjectNamespace;
  return env;
}

function request(env: Env, value: Recipe, background: Promise<unknown>[]): Promise<Response> {
  const context = { waitUntil: (task: Promise<unknown>) => background.push(task), passThroughOnException() {} };
  return Promise.resolve(app.request("/api/save", {
    method: "POST",
    body: JSON.stringify({ recipe: value }),
  }, env, context as unknown as ExecutionContext));
}

async function save(env: Env, value: Recipe): Promise<Response> {
  const background: Promise<unknown>[] = [];
  const response = await request(env, value, background);
  await Promise.all(background);
  return response;
}

const openAI = vi.fn<typeof fetch>();

function answer(...entries: IngredientEntry[]): void {
  openAI.mockResolvedValueOnce(Response.json({ output_text: JSON.stringify({ entries }) }));
}

function sentText(call: number): string {
  const body = JSON.parse(String(openAI.mock.calls[call][1]?.body)) as { input: [{ content: [{ text: string }] }] };
  return body.input[0].content[0].text;
}

beforeEach(() => {
  openAI.mockReset();
  vi.stubGlobal("fetch", openAI);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("organizing ingredients after a save", () => {
  it("adds the organized spellings without rewriting the recipe", async () => {
    const bucket = new MemoryBucket();
    const env = environment(bucket);
    answer(carrot, penne);

    expect((await save(env, recipeWith("人参", "ペンネ"))).status).toBe(200);

    expect(JSON.parse(bucket.values.get(LIST_KEY)!)).toEqual([carrot, penne]);
    expect(bucket.values.get("users/dev%3Aowner/recipes/one.json")).toContain("人参");
  });

  it("sends only spellings that are not organized yet", async () => {
    const env = environment(new MemoryBucket());
    answer(carrot);
    await save(env, recipeWith("人参"));
    await save(env, recipeWith("人参"));
    expect(openAI).toHaveBeenCalledTimes(1);

    answer(penne);
    await save(env, recipeWith("人参", "ペンネ"));
    expect(openAI).toHaveBeenCalledTimes(2);
    expect(sentText(1)).toContain('"spellings":["ペンネ"]');
    expect(sentText(1)).toContain('"known":[{"name":"にんじん"');
  });

  it.each([
    ["the API fails", () => openAI.mockResolvedValueOnce(Response.json({ error: { message: "busy" } }, { status: 500 }))],
    ["the connection drops", () => openAI.mockRejectedValueOnce(new Error("network"))],
    ["the group is unknown", () => answer({ ...carrot, group: "根菜" })],
  ])("keeps the saved recipe and retries on the next save when %s", async (_name, fail) => {
    const bucket = new MemoryBucket();
    const env = environment(bucket);
    fail();
    expect((await save(env, recipeWith("人参"))).status).toBe(200);
    expect(bucket.values.has("users/dev%3Aowner/recipes/one.json")).toBe(true);
    expect(bucket.values.has(LIST_KEY)).toBe(false);

    answer(carrot);
    await save(env, recipeWith("人参"));
    expect(JSON.parse(bucket.values.get(LIST_KEY)!)).toEqual([carrot]);
  });

  it("responds before the organization finishes and gives up after the time limit", async () => {
    const bucket = new MemoryBucket();
    const env = environment(bucket);
    const timeout = new AbortController();
    const timer = vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    openAI.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("timeout")));
    }));
    const background: Promise<unknown>[] = [];

    expect((await request(env, recipeWith("人参"), background)).status).toBe(200);
    await vi.waitFor(() => expect(openAI).toHaveBeenCalledTimes(1));
    expect(timer.mock.calls[0][0]).toBeLessThan(30_000);
    timeout.abort();
    await Promise.all(background);
    expect(bucket.values.has(LIST_KEY)).toBe(false);

    answer(carrot);
    await save(env, recipeWith("人参"));
    expect(JSON.parse(bucket.values.get(LIST_KEY)!)).toEqual([carrot]);
  });

  it("does not organize a recipe that was rejected", async () => {
    const response = await save(environment(new MemoryBucket()), { ...recipeWith("人参"), title: "" });
    expect(response.status).toBe(400);
    expect(openAI).not.toHaveBeenCalled();
  });

  it("saves without calling OpenAI when no API key is set", async () => {
    const response = await save(environment(new MemoryBucket(), { OPENAI_API_KEY: "" }), recipeWith("人参"));
    expect(response.status).toBe(200);
    expect(openAI).not.toHaveBeenCalled();
  });

  it("keeps both results when two saves finish together", async () => {
    const bucket = new MemoryBucket();
    const env = environment(bucket);
    openAI.mockImplementation(async (_url, init) => {
      const entry = String(init?.body).includes('\\"spellings\\":[\\"人参\\"]') ? carrot : penne;
      return Response.json({ output_text: JSON.stringify({ entries: [entry] }) });
    });
    await Promise.all([
      save(env, recipeWith("人参")),
      save(env, { ...recipeWith("ペンネ"), id: "two" }),
    ]);
    const spellings = (JSON.parse(bucket.values.get(LIST_KEY)!) as IngredientEntry[]).map((entry) => entry.spelling);
    expect(spellings.sort()).toEqual(["ペンネ", "人参"].sort());
  });

  it("keeps each user's list separate", async () => {
    const bucket = new MemoryBucket();
    answer(carrot);
    await save(environment(bucket), recipeWith("人参"));
    answer(penne);
    await save(environment(bucket, { DEV_USER_ID: "other" }), recipeWith("人参", "ペンネ"));

    expect(sentText(1)).toContain('"known":[]');
    expect(JSON.parse(bucket.values.get(LIST_KEY)!)).toEqual([carrot]);
    expect(JSON.parse(bucket.values.get("users/dev%3Aother/data/ingredients.json")!)).toEqual([penne]);
  });
});

describe("organizing saved recipes in bulk", () => {
  async function organizeNext(env: Env): Promise<{ groups: string[]; entries: IngredientEntry[]; unorganized: number }> {
    const response = await app.request("/api/ingredients/organize", { method: "POST" }, env);
    expect(response.status).toBe(200);
    return response.json();
  }

  function answerEverything(): void {
    openAI.mockImplementation(async (_url, init) => {
      const { input } = JSON.parse(String(init?.body)) as { input: [{ content: [{ text: string }] }] };
      const { spellings } = JSON.parse(input[0].content[0].text.split("## 入力\n\n")[1]) as { spellings: string[] };
      const entries = spellings.map((spelling) => ({ ...carrot, spelling, name: spelling, filter_name: spelling }));
      return Response.json({ output_text: JSON.stringify({ entries }) });
    });
  }

  function storedOnly(names: string[]): MemoryBucket {
    const bucket = new MemoryBucket();
    bucket.values.set("users/dev%3Aowner/data/recipes.json", JSON.stringify([recipeWith(...names)]));
    return bucket;
  }

  it("counts unorganized names without calling OpenAI", async () => {
    const response = await app.request("/api/ingredients", {}, environment(storedOnly(["人参", "ペンネ"])));
    expect(await response.json()).toEqual({
      groups: ["麺・ごはん・パン", "肉", "野菜・きのこ", "卵・豆腐・大豆", "魚介", "その他"],
      entries: [],
      unorganized: 2,
    });
    expect(openAI).not.toHaveBeenCalled();
  });

  it("organizes one batch at a time, continues from the rest, and leaves recipes unchanged", async () => {
    const bucket = storedOnly(Array.from({ length: 50 }, (_, index) => `架空の食材${index}`));
    const recipes = bucket.values.get("users/dev%3Aowner/data/recipes.json");
    const env = environment(bucket);
    answerEverything();

    expect((await organizeNext(env)).unorganized).toBe(10);
    expect((await organizeNext(env)).unorganized).toBe(0);
    await organizeNext(env);

    expect(openAI).toHaveBeenCalledTimes(2);
    expect(bucket.values.get("users/dev%3Aowner/data/recipes.json")).toBe(recipes);
  });

  it("keeps finished batches when a later one fails", async () => {
    const bucket = storedOnly(Array.from({ length: 50 }, (_, index) => `架空の食材${index}`));
    const env = environment(bucket);
    answerEverything();
    await organizeNext(env);
    openAI.mockRejectedValueOnce(new Error("network"));
    expect((await app.request("/api/ingredients/organize", { method: "POST" }, env)).status).toBe(400);
    expect(JSON.parse(bucket.values.get(LIST_KEY)!)).toHaveLength(40);
  });

  it("requires authentication", async () => {
    const env = environment(storedOnly(["人参"]), { DEV_USER_ID: "" });
    expect((await app.request("/api/ingredients", {}, env)).status).toBe(400);
    expect((await app.request("/api/ingredients/organize", { method: "POST" }, env)).status).toBe(400);
    expect(openAI).not.toHaveBeenCalled();
  });
});

describe("ingredient list", () => {
  it("collects each trimmed spelling once", () => {
    const value = recipeWith("人参 ", "人参", "");
    value.main_ingredients = [{ name: "にんじん", reading: "", aliases: [], ingredient_refs: [] }];
    expect(recipeSpellings([value, recipeWith("人参")])).toEqual(["にんじん", "人参"]);
  });

  it("ignores spellings that were not requested and blank names", () => {
    const result = { entries: [carrot, penne, { ...carrot, spelling: "ニンジン", name: " " }] };
    expect(acceptedEntries(result, ["人参", "ニンジン"])).toEqual([carrot]);
  });

  it("never changes an organized spelling and follows the registered filter and group", () => {
    const merged = mergeIngredientEntries([carrot], [
      { ...carrot, name: "キャロット" },
      { spelling: "ニンジン", name: "にんじん", filter_name: "根菜", group: "その他" },
      { spelling: "金時人参", name: "金時にんじん", filter_name: "にんじん", group: "その他" },
    ]);
    expect(merged).toEqual([
      carrot,
      { ...carrot, spelling: "ニンジン" },
      { ...carrot, spelling: "金時人参", name: "金時にんじん" },
    ]);
  });

  it("refuses a broken list instead of overwriting it", async () => {
    const bucket = new MemoryBucket();
    bucket.values.set(LIST_KEY, JSON.stringify([{ spelling: "人参" }]));
    await expect(readIngredientEntries(environment(bucket), "dev:owner")).rejects.toThrow("食材リストの形式");
  });
});
