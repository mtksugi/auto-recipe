import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../../worker/index";
import { normalizeRecipe } from "../../worker/openai";
import { shortSourceName } from "../../worker/source";
import type { Env, Recipe } from "../../worker/types";
import { environment, MemoryBucket, recipe } from "./fixtures";

const env = { OPENAI_MODEL: "test-model", OPENAI_API_KEY: "test-key" } as Env;

function stubFetch(source: Partial<Recipe["source"]>, youtube: (video: string) => Promise<Response>) {
  const base = recipe("sample", "見本の煮物");
  const output = { ...base, source: { ...base.source, ...source } };
  const fetcher = vi.fn(async (input: string) => new URL(input).hostname === "api.openai.com"
    ? Response.json({ output_text: JSON.stringify(output) })
    : youtube(new URL(input).searchParams.get("url")!));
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

  const channels: Record<string, { author_name: string; author_url: string }> = {
    "https://youtu.be/sample": { author_name: "見本チャンネル【毎日更新】", author_url: "https://www.youtube.com/@sample" },
    "https://youtu.be/saved": { author_name: "見本チャンネル【毎日更新】", author_url: "https://www.youtube.com/@sample" },
    "https://youtu.be/other": { author_name: "見本チャンネル", author_url: "https://www.youtube.com/@other" },
  };
  // 一覧にない動画は、削除されたものとして扱う。
  const byVideo = async (url: string) => channels[url] ? Response.json(channels[url]) : new Response("Not Found", { status: 404 });
  const deleted = "https://youtu.be/deleted";
  const other = "https://youtu.be/other";

  it.each([
    ["元の名前に含まれない名前も使う", [saved(video, "花子のごはん")], "花子のごはん"],
    ["直した名前を、自動で付いた名前より優先する", [saved(video, "見本チャンネル"), saved(video, "見本チャンネル"), saved(video, "見本")], "見本"],
    ["名前が含まれていても、別のチャンネルなら使わない", [saved(other, "見本")], "見本チャンネル"],
    ["動画が削除されていれば、含まれる最も長い名前を使う", [saved(deleted, "見本"), saved(deleted, "見本チャン")], "見本チャン"],
    ["動画が削除されていて、名前も含まれなければ使わない", [saved(deleted, "別の料理人")], "見本チャンネル"],
    ["1文字の名前が含まれるだけでは使わない", [saved(deleted, "見")], "見本チャンネル"],
    ["YouTube以外のサイトの名前は使わない", [saved("https://example.com/", "見本")], "見本チャンネル"],
    ["まだ保存したレシピがない", null, "見本チャンネル"],
  ])("YouTubeの保存済みの名前を引き継ぐ: %s", async (_, recipes, expected) => {
    stubFetch({ site: "YouTube" }, byVideo);
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => recipes);
    expect(source.site).toBe(expected);
  });

  it("保存済みの動画を調べる通信が失敗しても取り込める", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    stubFetch({ site: "YouTube" }, async (url) => {
      if (url === video) throw new Error("timeout");
      return byVideo(url);
    });
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => [saved(video, "花子のごはん")]);
    expect(source.site).toBe("見本チャンネル");
  });

  it("保存済みの名前が多くても、チャンネルを調べる通信は30回までにする", async () => {
    const fetcher = stubFetch({ site: "YouTube" }, byVideo);
    const recipes = Array.from({ length: 40 }, (_, index) => saved(`https://youtu.be/v${index}`, `料理人${index}`));
    await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => recipes);
    // OpenAIと、取り込む動画の2回を加える。
    expect(fetcher).toHaveBeenCalledTimes(32);
  });

  const page = "https://www.example.com/new";
  it.each([
    ["同じドメインで直した名前を使う", page, [saved("https://example.com/old", "花子のごはん")], "花子のごはん"],
    ["最も多い名前を使う", page, [saved("https://example.com/1", "見本"), saved("https://example.com/2", "花子"), saved("https://example.com/3", "花子")], "花子"],
    ["同じ数なら、AIが読んだ名前より直した名前を使う", page, [saved("https://example.com/1", "AIが読んだ名前"), saved("https://example.com/2", "花子")], "花子"],
    ["AIが読んだ名前のほうが多ければ、それを使う", page, [saved("https://example.com/1", "AIが読んだ名前"), saved("https://example.com/2", "AIが読んだ名前"), saved("https://example.com/3", "花子")], "AIが読んだ名前"],
    ["名前の欄にドメインが入っているだけなら使わない", page, [saved("https://example.com/old", "example.com")], "AIが読んだ名前"],
    ["別のドメインの名前は使わない", page, [saved("https://other.example/old", "花子のごはん")], "AIが読んだ名前"],
    ["多くの発信者がいるサイトでは使わない", "https://note.com/hanako/n/1", [saved("https://note.com/taro/n/1", "タロウ")], "AIが読んだ名前"],
    ["共有用の短いURLでも、別の発信者の名前は使わない", "https://vt.tiktok.com/B/", [saved("https://vt.tiktok.com/A/", "投稿者A")], "AIが読んだ名前"],
  ])("サイトの保存済みの名前を引き継ぐ: %s", async (_, url, recipes, expected) => {
    stubFetch({ site: "AIが読んだ名前" }, byVideo);
    const { source } = await normalizeRecipe({ url }, env, async () => recipes);
    expect(source.site).toBe(expected);
  });

  it("名前に続く説明にある、別の人の名前は使わない", async () => {
    stubFetch({ site: null }, async (url) => url === deleted ? new Response("Not Found", { status: 404 }) : Response.json({ author_name: "花子｜料理人タロウの弟子" }));
    const { source } = await normalizeRecipe({ url: "https://youtu.be/sample" }, env, async () => [saved(deleted, "料理人タロウ")]);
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
