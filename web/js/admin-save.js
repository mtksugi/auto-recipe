import { recipeViewerUrl } from "./navigation.js";

export async function saveRecipeAndRedirect(recipe, { fetcher, storage, navigate }) {
  let response;
  try {
    response = await fetcher("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipe }),
    });
  } catch {
    throw new Error("通信が切れ、保存できたか確かめられませんでした。接続を確かめて、もう一度保存してください。");
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(`保存できませんでした。${data.error || "時間をおいて、もう一度お試しください。"}`);
  }
  storage.setItem("recipeSaved", recipe.title);
  navigate(recipeViewerUrl(recipe.id));
}
