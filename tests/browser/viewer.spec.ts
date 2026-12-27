import type { APIRequestContext } from "@playwright/test";
import { expect, saveRecipe, test } from "./fixtures";
import { gingerPork, importedRecipe } from "./recipes";

// 一覧が画面より長くないと、画面を移動しなくても詳細や一覧の先頭が見えてしまう。
async function fillLongList(request: APIRequestContext): Promise<void> {
  for (let index = 0; index < 10; index += 1) {
    await saveRecipe(request, { ...importedRecipe, id: `sample-long-list-${index}`, title: `和え物${index}（架空）` });
  }
}

test("検索と絞り込みを重ね、該当なしから条件を戻せる", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");

  await page.getByRole("searchbox").fill("豚肉");
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");

  await page.locator("#categoryFilters").getByRole("button", { name: "汁物" }).click();
  await expect(page.locator(".recipe-card h3")).toHaveText(["具だくさん豚汁（架空）"]);

  await page.locator("#ingredientFilters").getByRole("button", { name: "なす" }).click();
  await expect(page.getByText("条件に合うレシピがありません。")).toBeVisible();

  await page.getByRole("button", { name: "検索条件をクリア" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");
});

test("詳細を開き、ブラウザの戻る・進むで表示を行き来できる", async ({ page, request }) => {
  await fillLongList(request);
  await page.goto("/");
  const detail = page.locator("#recipeDetail");
  await page.locator(".recipe-card", { hasText: gingerPork.title }).click();

  // スマートフォンでは詳細が一覧の下にあるため、画面内まで移動することも確かめる。
  await expect(detail.getByRole("heading", { name: gingerPork.title })).toBeInViewport();
  await expect(detail.locator(".step-list li")).toHaveText([/玉ねぎを切る。/, /豚肉と焼く。/]);
  await expect(page).toHaveURL(`/?recipe=${gingerPork.id}`);

  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(detail.getByRole("heading", { name: "レシピを選んでください" })).toBeVisible();

  await page.goForward();
  await expect(detail.getByRole("heading", { name: gingerPork.title })).toBeVisible();
});

test("詳細のボタンから一覧の先頭へ戻れる", async ({ page, request }) => {
  await fillLongList(request);
  await page.goto(`/?recipe=${gingerPork.id}`);
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();

  await expect(page).toHaveURL("/");
  await expect(page.locator(".recipe-card").first()).toBeInViewport();
});

test("存在しないレシピのURLでは一覧を表示する", async ({ page }) => {
  await page.goto("/?recipe=missing");
  await expect(page).toHaveURL("/");
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");
});

test("人数を変えると分量が変わり、標準に戻せる", async ({ page }) => {
  await page.goto(`/?recipe=${gingerPork.id}`);
  const amounts = page.locator(".ingredient-amount");
  await expect(amounts).toHaveText(["200g", "1個", "少々"]);

  await page.getByRole("button", { name: "人数を1人増やす" }).click();
  await expect(page.getByRole("spinbutton", { name: "人数" })).toHaveValue("3");
  await expect(amounts).toHaveText(["300g", "約1.5個", "少々"]);

  await page.getByRole("spinbutton", { name: "人数" }).fill("4");
  await page.getByRole("spinbutton", { name: "人数" }).press("Tab");
  await expect(amounts).toHaveText(["400g", "2個", "少々"]);

  await page.getByRole("button", { name: "標準に戻す" }).click();
  await expect(amounts).toHaveText(["200g", "1個", "少々"]);
});
