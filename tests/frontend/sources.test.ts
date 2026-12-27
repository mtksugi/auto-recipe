import { describe, expect, it } from "vitest";
import { isYouTubeUrl, NO_URL, recipeSource, safeHttpUrl, sourceNames, sourceOptions } from "../../web/js/sources.js";

function from(url: string | null, site: string | null = null, filename: string | null = null) {
  return { source: { type: "url", url, site, filename } };
}

describe("recipe source", () => {
  it("accepts only safe source URL schemes", () => {
    expect(safeHttpUrl("https://example.com/recipe")).toBe("https://example.com/recipe");
    expect(safeHttpUrl("javascript:alert(1)")).toBeNull();
    expect(safeHttpUrl("not a url")).toBeNull();
  });

  it.each([
    ["保存した名前", from("https://www.example.com/a", "サンプルキッチン"), "サンプルキッチン"],
    ["一括移行で入ったドメイン", from("https://www.example.com/a", "www.example.com"), "example.com"],
    ["名前なし", from("https://www.example.com/a"), "example.com"],
    ["短いドメイン", from("https://m.example/a"), "m.example"],
    ["ドメインに似た正式名", from("https://example.com/a", "Sample.recipe"), "Sample.recipe"],
    ["YouTubeのチャンネル", from("https://youtu.be/a", "見本チャンネル"), "見本チャンネル"],
    ["名前のないYouTube", from("https://m.youtube.com/watch?v=a", "www.youtube.com"), "YouTube"],
    ["URLがなく名前だけある", from(null, "見本の本"), "見本の本"],
    ["何もない", from(null), null],
    ["引用元の項目がない", {}, null],
  ])("表示名: %s", (_, recipe, expected) => {
    expect(recipeSource(recipe).name).toBe(expected);
  });

  it("does not link an unsafe URL and falls back to the filename", () => {
    expect(recipeSource(from("javascript:alert(1)", null, "a.pdf"))).toMatchObject({ key: NO_URL, url: null, filename: "a.pdf" });
  });

  it("recognizes every YouTube address but not look-alikes", () => {
    for (const url of ["https://youtu.be/a", "https://www.youtube.com/watch?v=a", "https://music.youtube.com/watch?v=a"]) expect(isYouTubeUrl(url)).toBe(true);
    for (const url of ["https://youtube.com.example.com/a", "https://example.com/?u=youtube.com", null]) expect(isYouTubeUrl(url)).toBe(false);
  });
});

describe("source options", () => {
  it("groups a site by domain with its most common name, and puts recipes without URLs last", () => {
    const recipes = [
      from("https://example.com/a", "Sample"), from("https://www.example.com/b", "サンプル"), from("https://example.com/c", "サンプル"),
      from("https://example.com/d", "example.com"), from("https://other.example/a"),
      from(null), from(null), from(null), from(null), from(null),
    ];
    expect(sourceOptions(recipes, sourceNames(recipes))).toEqual([
      { key: "example.com", name: "サンプル", count: 4 },
      { key: "other.example", name: "other.example", count: 1 },
      { key: NO_URL, name: "URLなし", count: 5 },
    ]);
  });

  it("separates channels on a shared domain, ignoring width and case", () => {
    const recipes = [from("https://youtu.be/a", "見本Ａ"), from("https://www.youtube.com/watch?v=b", "見本a"), from("https://youtu.be/c", "見本B"), from("https://youtu.be/d")];
    expect(sourceOptions(recipes, sourceNames(recipes)).map(({ count }) => count)).toEqual([2, 1, 1]);
  });

  it("separates people on other addresses of a shared site", () => {
    const recipes = [
      from("https://twitter.com/a", "花子"), from("https://x.com/a", "花子"), from("https://mobile.twitter.com/b", "タロウ"),
      from("https://v.lemon8-app.com/a", "花子"), from("https://www.lemon8-app.com/b", "タロウ"),
    ];
    expect(sourceOptions(recipes, sourceNames(recipes)).map(({ key, count }) => [key.split("/")[0], count]))
      .toEqual([["x.com", 2], ["x.com", 1], ["lemon8-app.com", 1], ["lemon8-app.com", 1]]);
  });
});
