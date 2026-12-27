import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../../worker/index";
import { normalizeRecipe } from "../../worker/openai";
import { shortSourceName } from "../../worker/source";
import type { Env, Recipe } from "../../worker/types";
import { environment, MemoryBucket, recipe } from "./fixtures";

const env = { OPENAI_MODEL: "test-model", OPENAI_API_KEY: "test-key" } as Env;

function stubFetch(source: Partial<Recipe["source"]>, youtube: () => Promise<Response>) {
  const base = recipe("sample", "見本の煮物");
  const output = { ...base, source: { ...base.source, ...source } };
  const fetcher = vi.fn(async (input: string) => new URL(input).hostname === "api.openai.com"
    ? Response.json({ output_text: JSON.stringify(output) })
    : youtube());
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

const channel = async () => Response.json({ author_name: "見本チャンネル【毎日更新】" });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("shortSourceName", () => {
  it.each([
    ["サンプルキッチン", "サンプルキッチン"],
    ["サンプルキッチン | 毎日の献立", "サンプルキッチン"],
    ["サンプルキッチン - かんたん料理", "サンプルキッチン"],
    ["サンプルキッチン ～ 毎日の献立", "サンプルキッチン"],
    ["【公式】サンプルキッチン（料理）", "サンプルキッチン"],
    ["Sample Kitchen", "Sample Kitchen"],
    ["Sample-Kitchen", "Sample-Kitchen"],
    ["【見本】", "【見本】"],
    [" ", null],
    [null, null],
  ])("%s を %s にする", (value, expected) => {
    expect(shortSourceName(value)).toBe(expected);
  });
});

describe("取り込んだレシピの引用元", () => {
  it("AIが別のURLを返しても、入力したURLを記録する", async () => {
    const fetcher = stubFetch({ type: "unknown", url: "https://example.com/other", site: "サンプルキッチン｜献立", filename: "x" }, channel);
    const { source } = await normalizeRecipe({ url: "https://example.com/recipe" }, env, async () => []);
    expect(source).toEqual({ type: "url", url: "https://example.com/recipe", site: "サンプルキッチン", filename: null });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["https://youtu.be/sample", "https://www.youtube.com/watch?v=sample&t=1"])("%s はチャンネル名を記録する", async (url) => {
    const fetcher = stubFetch({ site: "YouTube" }, channel);
    const { source } = await normalizeRecipe({ url }, env, async () => []);
    expect(source).toMatchObject({ url, site: "見本チャンネル" });
    const requested = new URL(fetcher.mock.calls[1]![0]);
    expect(requested.origin + requested.pathname).toBe("https://www.youtube.com/oembed");
    expect(requested.searchParams.get("url")).toBe(url);
  });

  it.each([
    ["通信できない", async () => { throw new Error("offline"); }],
    ["動画が非公開", async () => new Response("Unauthorized", { status: 401 })],
    ["名前がない", async () => Response.json({})],
  ])("チャンネル名を取得できなくても取り込める: %s", async (_, youtube: () => Promise<Response>) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch({ site: "AIが読んだ名前" }, youtube);
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => []);
    expect(source).toMatchObject({ url: "https://youtu.be/sample", site: "AIが読んだ名前" });
  });

  it("ファイル名を記録し、本文にあったURLは残す", async () => {
    stubFetch({ type: "text", url: "https://example.com/recipe", site: null, filename: null }, channel);
    const { source } = await normalizeRecipe({ filename: "煮物.txt", mime: "text/plain", data: "c2FtcGxl" }, env, async () => []);
    expect(source).toEqual({ type: "text", url: "https://example.com/recipe", site: null, filename: "煮物.txt" });
  });

  const saved = (url: string, site: string) => {
    const base = recipe(site, site);
    return { ...base, source: { ...base.source, type: "url" as const, url, site } };
  };
  const video = "https://youtu.be/saved";

  it.each([
    ["チャンネル名に含まれる名前を使う", [saved(video, "見本")], "見本"],
    ["最も長い名前を使う", [saved(video, "見本"), saved(video, "見本チャン")], "見本チャン"],
    ["別のチャンネルの名前は使わない", [saved(video, "別の料理人")], "見本チャンネル"],
    ["YouTube以外のサイトの名前は使わない", [saved("https://example.com/", "見本")], "見本チャンネル"],
    ["1文字の名前は使わない", [saved(video, "見")], "見本チャンネル"],
    ["まだ保存したレシピがない", null, "見本チャンネル"],
  ])("保存済みの短い名前にそろえる: %s", async (_, recipes, expected) => {
    stubFetch({ site: "YouTube" }, channel);
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => recipes);
    expect(source.site).toBe(expected);
  });

  it("名前に続く説明にある、別の人の名前は使わない", async () => {
    stubFetch({ site: null }, async () => Response.json({ author_name: "花子｜料理人タロウの弟子" }));
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => [saved(video, "料理人タロウ")]);
    expect(source.site).toBe("花子");
  });

  it.each([["owner", "見本"], ["other", "見本チャンネル"]])("本人の保存済みの名前だけを使う: %s", async (userId, expected) => {
    const bucket = new MemoryBucket();
    bucket.values.set("users/dev%3Aowner/data/recipes.json", JSON.stringify([saved(video, "見本")]));
    bucket.values.set("users/dev%3Aother/data/recipes.json", "[]");
    stubFetch({ site: null }, channel);
    const response = await app.request("/api/normalize", {
      method: "POST",
      body: JSON.stringify({ url: "https://youtu.be/sample" }),
    }, environment(bucket, { DEV_USER_ID: userId }));
    expect((await response.json<{ recipe: Recipe }>()).recipe.source.site).toBe(expected);
  });

  it.each(["YouTube", "Youtube"])("サービス名だけの引用元には、名前をそろえない: %s", async (service) => {
    stubFetch({ site: null }, async () => Response.json({ author_name: "見本 YouTube" }));
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => [saved(video, service)]);
    expect(source.site).toBe("見本 YouTube");
  });

  it("保存済みのレシピを読めなくても取り込める", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch({ site: "YouTube" }, channel);
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => { throw new Error("offline"); });
    expect(source.site).toBe("見本チャンネル");
  });
});
