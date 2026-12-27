import { describe, expect, it, vi } from "vitest";
import { saveRecipeAndRedirect } from "../../web/js/admin-save.js";

describe("admin recipe submission", () => {
  it("redirects to the saved recipe after a successful submission", async () => {
    const recipe = { id: "special/id", title: "保存したレシピ" };
    const fetcher = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ recipe }),
    });
    const storage = { setItem: vi.fn() };
    const navigate = vi.fn();

    await saveRecipeAndRedirect(recipe, { fetcher, storage, navigate });

    expect(fetcher).toHaveBeenCalledWith("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipe }),
    });
    expect(storage.setItem).toHaveBeenCalledWith("recipeSaved", recipe.title);
    expect(navigate).toHaveBeenCalledWith("/?recipe=special%2Fid");
  });

  it.each([
    ["the connection fails", () => Promise.reject(new TypeError("Failed to fetch")), "通信が切れ、保存できたか確かめられませんでした"],
    ["the response is not JSON", () => Promise.resolve(new Response("<html>", { status: 502 })), "時間をおいて"],
    ["the server gives a reason", () => Promise.resolve(Response.json({ error: "タイトルが必要です" }, { status: 400 })), "保存できませんでした。タイトルが必要です"],
  ])("explains the failure when %s", async (_case, fetcher, message) => {
    const navigate = vi.fn();
    await expect(saveRecipeAndRedirect({ id: "a", title: "a" }, { fetcher, storage: { setItem: vi.fn() }, navigate })).rejects.toThrow(message);
    expect(navigate).not.toHaveBeenCalled();
  });
});
