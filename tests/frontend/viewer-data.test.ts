import { describe, expect, it, vi } from "vitest";
import { fetchIngredientList, fetchRecipeIndex, organizeIngredients } from "../../web/js/viewer-data.js";

describe("viewer recipe loading", () => {
  it("bypasses the cache when loading recipes after a save", async () => {
    const recipes = [{ id: "updated", title: "更新済みレシピ" }];
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => recipes,
    });

    await expect(fetchRecipeIndex(fetcher)).resolves.toEqual(recipes);
    expect(fetcher).toHaveBeenCalledWith("data/recipes.json", { cache: "no-store" });
  });

  it("reports a failed response instead of showing an empty list", async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: false });
    await expect(fetchRecipeIndex(fetcher)).rejects.toThrow("レシピ一覧を取得できませんでした");
  });
});

describe("organizing ingredient names", () => {
  const list = (unorganized: number) => ({ groups: [], entries: Array.from({ length: 100 - unorganized }), unorganized });
  const respond = (...counts: number[]) => {
    const fetcher = vi.fn();
    for (const count of counts) fetcher.mockResolvedValueOnce(Response.json(list(count)));
    return fetcher;
  };

  it("continues until nothing is left and reports each step", async () => {
    const fetcher = respond(40, 0);
    const progress = vi.fn();
    expect(await organizeIngredients(fetcher, list(80), progress)).toMatchObject({ unorganized: 0 });
    expect(progress.mock.calls.map(([value]) => value.unorganized)).toEqual([40, 0]);
  });

  it("stops instead of repeating the cost when no progress is made", async () => {
    const fetcher = respond(3, 3);
    expect(await organizeIngredients(fetcher, list(5), () => {})).toMatchObject({ unorganized: 3 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("continues when recipes were added elsewhere during the run", async () => {
    const grown = { groups: [], entries: Array.from({ length: 140 }), unorganized: 30 };
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json(grown)).mockResolvedValueOnce(Response.json({ ...grown, entries: Array.from({ length: 170 }), unorganized: 0 }));
    expect((await organizeIngredients(fetcher, list(20), () => {})).unorganized).toBe(0);
  });

  it("does not call the server when everything is organized", async () => {
    const fetcher = vi.fn();
    await organizeIngredients(fetcher, list(0), () => {});
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("reports the server's reason when the list cannot be read", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ error: "食材リストの形式が不正です" }, { status: 400 }));
    await expect(fetchIngredientList(fetcher)).rejects.toThrow("食材リストの形式が不正です");
  });
});
