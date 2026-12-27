import app, { UserRecipeCoordinator } from "../../worker/index";
import type { Env, Recipe } from "../../worker/types";

export function recipe(id: string, title: string): Recipe {
  return {
    id,
    title,
    title_reading: "",
    source: { type: "unknown", url: null, site: null, filename: null },
    servings: null,
    ingredients: [],
    steps: [],
    categories: [],
    main_ingredients: [],
    tags: [],
    time_minutes: null,
    notes: [],
    review_flags: [],
  };
}

export class MemoryBucket {
  readonly values = new Map<string, string>();

  async get(key: string): Promise<R2ObjectBody | null> {
    const value = this.values.get(key);
    if (value == null) return null;
    return {
      json: async <T>() => JSON.parse(value) as T,
      text: async () => value,
    } as R2ObjectBody;
  }

  async put(key: string, value: string | ReadableStream | ArrayBuffer | ArrayBufferView | Blob | null, options?: R2PutOptions): Promise<R2Object | null> {
    if (options?.onlyIf && !(options.onlyIf instanceof Headers) && options.onlyIf.etagDoesNotMatch === "*" && this.values.has(key)) {
      return null;
    }
    this.values.set(key, String(value ?? ""));
    return {} as R2Object;
  }

  async list(options?: R2ListOptions): Promise<R2Objects> {
    const objects = [...this.values.keys()]
      .filter((key) => !options?.prefix || key.startsWith(options.prefix))
      .map((key) => ({ key }) as R2Object);
    return { objects, truncated: false } as R2Objects;
  }

  async delete(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) this.values.delete(key);
  }
}

export function environment(bucket: MemoryBucket, overrides: Partial<Env> = {}): Env {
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

export function request(env: Env, value: Recipe, background: Promise<unknown>[]): Promise<Response> {
  const context = { waitUntil: (task: Promise<unknown>) => background.push(task), passThroughOnException() {} };
  return Promise.resolve(app.request("/api/save", {
    method: "POST",
    body: JSON.stringify({ recipe: value }),
  }, env, context as unknown as ExecutionContext));
}

export async function save(env: Env, value: Recipe): Promise<Response> {
  const background: Promise<unknown>[] = [];
  const response = await request(env, value, background);
  await Promise.all(background);
  return response;
}
