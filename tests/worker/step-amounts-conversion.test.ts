import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../worker/index";
import type { Recipe } from "../../worker/types";
import { MemoryBucket, environment, recipe } from "./fixtures";

const INDEX = "users/dev%3Aowner/data/recipes.json";
const BACKUP = "users/dev%3Aowner/backups/step-amounts.json";
const openAI = vi.fn<typeof fetch>();

function water(id: string): Recipe {
  return {
    ...recipe(id, `架空の料理${id}`),
    ingredients: [{ id: "w", name: "水", reading: "", aliases: [], amount: "200", unit: "ml", scalable: true, section: null }],
    steps: [{ number: 1, text: "水を加える。", ingredient_refs: [], time_minutes: null }],
  };
}

function stored(bucket: MemoryBucket, key = INDEX): Recipe[] {
  return JSON.parse(bucket.values.get(key)!) as Recipe[];
}

function bucketWith(recipes: Recipe[]): MemoryBucket {
  const bucket = new MemoryBucket();
  bucket.values.set(INDEX, JSON.stringify(recipes));
  return bucket;
}

describe("converting saved recipes", () => {
  beforeEach(() => {
    openAI.mockReset();
    openAI.mockImplementation(async () => Response.json({ output_text: JSON.stringify({
      mentions: [{ step: 1, phrase: "水", occurrence: 1, role: "use", ingredient_ids: ["w"], share: null }], amounts: [],
    }) }));
    vi.stubGlobal("fetch", openAI);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function post<T>(env: ReturnType<typeof environment>, path: string, body: unknown = {}): Promise<T> {
    const response = await app.request(path, { method: "POST", body: JSON.stringify(body) }, env);
    expect(response.status).toBe(200);
    return response.json<T>();
  }

  it("backs up first, converts a few at a time, and changes only the marks", async () => {
    const recipes = ["1", "2", "3", "4", "5", "6"].map(water);
    const bucket = bucketWith(recipes);
    const env = environment(bucket);

    const first = await post<{ converted: unknown[] }>(env, "/api/step-amounts/convert", { skip: [], limit: 100 });
    expect(first.converted).toHaveLength(5);
    expect(stored(bucket, BACKUP)).toEqual(recipes);
    expect(await (await app.request("/api/step-amounts", {}, env)).json()).toEqual({ unmarked: 1 });

    await post(env, "/api/step-amounts/convert", { skip: [], limit: 100 });
    // 続きから変換しても、最初の控えは変えない。
    expect(stored(bucket, BACKUP)).toEqual(recipes);
    const saved = stored(bucket);
    expect(saved.every((item) => item.steps[0].amounts?.length === 1)).toBe(true);
    expect(saved.map((item) => ({ ...item, steps: [{ ...item.steps[0], amounts: undefined }] }))).toEqual(recipes);
    expect(await post(env, "/api/step-amounts/check")).toEqual({ checked: 6, missing: [], changed: [] });
  });

  it("does not exceed the limit and leaves out the recipes that failed", async () => {
    const env = environment(bucketWith(["1", "2", "3"].map(water)));
    expect(await post(env, "/api/step-amounts/convert", { skip: ["1"], limit: 1 })).toEqual({ converted: [{ id: "2", title: "架空の料理2" }], failed: [] });
    openAI.mockRejectedValue(new Error("offline"));
    expect(await post(env, "/api/step-amounts/convert", { skip: ["1"], limit: 5 })).toEqual({ converted: [], failed: [{ id: "3", title: "架空の料理3" }] });
  });

  it("writes the list once for each batch", async () => {
    const bucket = bucketWith(["1", "2", "3"].map(water));
    const put = vi.spyOn(bucket, "put");
    await post(environment(bucket), "/api/step-amounts/convert", { skip: [], limit: 5 });
    expect(put.mock.calls.filter(([key]) => key === INDEX)).toHaveLength(1);
  });

  it.each([{ skip: [], limit: -1 }, { skip: [], limit: 0 }, { skip: [], limit: "5" }, { limit: 5 }, { skip: "1", limit: 5 }])(
    "rejects an invalid request: %j", async (body) => {
      const env = environment(bucketWith(["1", "2"].map(water)));
      expect((await app.request("/api/step-amounts/convert", { method: "POST", body: JSON.stringify(body) }, env)).status).toBe(400);
      expect(openAI).not.toHaveBeenCalled();
    });

  it("ignores recipes that cannot be marked", async () => {
    const done = { ...water("1"), steps: [{ ...water("1").steps[0], amounts: [] }] };
    const env = environment(bucketWith([done, { ...water("2"), ingredients: [] }, { ...water("3"), steps: [] }]));
    expect(await (await app.request("/api/step-amounts", {}, env)).json()).toEqual({ unmarked: 0 });
  });

  it("reports recipes that disappeared or changed since the backup", async () => {
    const bucket = bucketWith(["1", "2", "3"].map(water));
    const env = environment(bucket);
    await post(env, "/api/step-amounts/check");
    bucket.values.set(INDEX, JSON.stringify([{ ...water("2"), title: "別の名前" }, water("3"), water("4")]));
    expect(await post(env, "/api/step-amounts/check")).toEqual({ checked: 3, missing: ["架空の料理1"], changed: ["架空の料理2"] });
  });

  it("removes a deleted recipe from the backup", async () => {
    const bucket = bucketWith(["1", "2"].map(water));
    const env = environment(bucket);
    await post(env, "/api/step-amounts/check");
    expect((await app.request("/api/recipes/1", { method: "DELETE" }, env)).status).toBe(200);
    expect(stored(bucket, BACKUP)).toEqual([water("2")]);
  });

  it("requires authentication", async () => {
    const env = environment(bucketWith([water("1")]), { DEV_USER_ID: undefined });
    for (const [path, method] of [["/api/step-amounts", "GET"], ["/api/step-amounts/convert", "POST"], ["/api/step-amounts/check", "POST"]]) {
      expect((await app.request(path, { method, body: method === "POST" ? "{}" : undefined }, env)).status).toBe(400);
    }
    expect(openAI).not.toHaveBeenCalled();
  });
});
