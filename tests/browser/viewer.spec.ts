import type { APIRequestContext, Page } from "@playwright/test";
import { expect, saveRecipe, test } from "./fixtures";
import { gingerPork, importedRecipe, markedStew, storedRecipes } from "./recipes";

// 一覧が画面より長くないと、画面を移動しなくても詳細や一覧の先頭が見えてしまう。
async function fillLongList(request: APIRequestContext): Promise<void> {
  for (let index = 0; index < 10; index += 1) {
    await saveRecipe(request, { ...importedRecipe, id: `sample-long-list-${index}`, title: `和え物${index}（架空）` });
  }
}

async function openFilters(page: Page): Promise<void> {
  await page.getByRole("button", { name: "カテゴリ・材料で絞り込む" }).click();
}

test("検索と絞り込みを重ね、該当なしから条件を戻せる", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");

  await page.getByRole("searchbox").fill("豚肉");
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");

  await openFilters(page);
  await page.locator("#categoryFilters").getByRole("button", { name: "汁物" }).click();
  await expect(page.locator(".recipe-card h3")).toHaveText(["具だくさん豚汁（架空）"]);

  await openFilters(page);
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

  // 一覧を下まで見ていても、詳細の先頭が見えることを確かめる。
  await expect(detail.getByRole("heading", { name: gingerPork.title })).toBeInViewport();
  await expect(detail.locator(".step-list li")).toHaveText([/玉ねぎを切る。/, /豚肉と焼く。/]);
  await expect(page).toHaveURL(`/?recipe=${gingerPork.id}`);

  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(detail.getByRole("heading", { name: gingerPork.title })).toHaveCount(0);
  await expect(page.locator(".recipe-card", { hasText: gingerPork.title })).toBeInViewport();

  await page.goForward();
  await expect(detail.getByRole("heading", { name: gingerPork.title })).toBeVisible();
});

test("URLから開いた詳細のボタンで、一覧のそのレシピへ戻れる", async ({ page, request }) => {
  await fillLongList(request);
  await page.goto(`/?recipe=${gingerPork.id}`);
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();

  await expect(page).toHaveURL("/");
  await expect(page.locator(".recipe-card.selected", { hasText: gingerPork.title })).toBeInViewport();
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

test("手順に材料欄の分量を添え、人数に合わせて変える", async ({ page, request }) => {
  await saveRecipe(request, markedStew);
  await page.goto(`/?recipe=${markedStew.id}`);
  const steps = page.locator(".step-text");
  await expect(steps).toHaveText(["水（200ml）を加えて沸騰させる。", "しょうゆ大さじ3とゆで汁50mlを加え、10分煮る。"]);
  await expect(page.locator("#fixedAmounts")).toBeHidden();

  await page.getByRole("spinbutton", { name: "人数" }).fill("4");
  await page.getByRole("spinbutton", { name: "人数" }).press("Tab");
  await expect(steps).toHaveText(["水（400ml）を加えて沸騰させる。", "しょうゆ大さじ6とゆで汁50mlを加え、10分煮る。"]);
  await expect(steps.locator("strong")).toHaveText(["（400ml）", "大さじ6"]);
  await expect(page.locator("#fixedAmounts")).toHaveText("手順2の「50ml」は、元の2人分のままです。");

  await page.getByRole("button", { name: "標準に戻す" }).click();
  await expect(steps.first()).toHaveText("水（200ml）を加えて沸騰させる。");
  await expect(page.locator("#fixedAmounts")).toBeHidden();
});

test("一覧から開いて戻ると、検索条件と表示位置が残る", async ({ page, request }) => {
  await fillLongList(request);
  await page.goto("about:blank");
  await page.goto("/");
  await page.getByRole("searchbox").fill("和え物");
  const card = page.locator(".recipe-card", { hasText: "和え物8（架空）" });
  await card.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate<number>("window.scrollY");
  expect(scrollBefore).toBeGreaterThan(0);
  await card.click();
  await page.getByRole("button", { name: "← レシピ一覧へ" }).dblclick();

  await expect(page).toHaveURL("/");
  await expect(page.getByRole("searchbox")).toHaveValue("和え物");
  await expect(page.locator(".recipe-card.selected")).toHaveText(/和え物8/);
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(scrollBefore);

  // 戻った一覧からさらに戻っても、同じレシピへは戻らない。
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
});

test("スマートフォンでは一覧と詳細を分け、パソコンでは並べる", async ({ page, isMobile }) => {
  await page.goto("/");
  const list = page.locator(".search-panel");
  const detail = page.locator("#recipeDetail");
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");
  await expect(detail).toBeVisible({ visible: !isMobile });

  await page.locator(".recipe-card", { hasText: gingerPork.title }).click();
  await expect(detail).toBeVisible();
  await expect(list).toBeVisible({ visible: !isMobile });
});

test("開き直しても検索条件が残り、1つずつ外せる", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox").fill("架空");
  await openFilters(page);
  await page.locator("#categoryFilters").getByRole("button", { name: "汁物" }).click();
  await openFilters(page);
  await page.locator("#ingredientFilters").getByRole("button", { name: "豚肉" }).click();
  await expect(page.locator("#filterPanel")).toBeHidden();

  await page.goto("about:blank");
  await page.goto("/");
  await expect(page.getByRole("searchbox")).toHaveValue("架空");
  await expect(page.locator("#resultCount")).toHaveText("1件のレシピ");

  await page.getByRole("button", { name: "汁物の絞り込みを外す" }).click();
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");
  await page.getByRole("button", { name: "豚肉の絞り込みを外す" }).click();
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");
});

test("残った検索条件に合わないレシピも、URLから開ける", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("searchbox").fill("なす");
  await expect(page.locator("#resultCount")).toHaveText("1件のレシピ");

  await page.goto(`/?recipe=${gingerPork.id}`);
  await expect(page.locator("#recipeDetail h2")).toHaveText(gingerPork.title);
  await expect(page).toHaveURL(`/?recipe=${gingerPork.id}`);
});

test("検索条件を変えて対象外になったレシピは閉じる", async ({ page, isMobile }) => {
  test.skip(isMobile, "スマートフォンでは、詳細の表示中に検索条件を変えられない");
  await page.goto(`/?recipe=${gingerPork.id}`);
  await expect(page.locator("#recipeDetail h2")).toHaveText(gingerPork.title);
  await page.getByRole("searchbox").fill("なす");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "レシピを選んでください" })).toBeVisible();
});

test("人数欄を触ったあとも、1回で一覧の同じ位置へ戻れる", async ({ page, request }) => {
  await fillLongList(request);
  await page.goto("/");
  const card = page.locator(".recipe-card", { hasText: "和え物8（架空）" });
  await card.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate<number>("window.scrollY");
  expect(scrollBefore).toBeGreaterThan(0);

  await card.click();
  await page.getByRole("spinbutton", { name: "人数" }).fill("3");
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(scrollBefore);

  await card.click();
  await page.getByRole("spinbutton", { name: "人数" }).click();
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(scrollBefore);
});

test("ほかのページから戻ったときや、読み込み直したあとも、一覧の位置が残る", async ({ page, request }) => {
  await fillLongList(request);
  await page.goto("/");
  await expect(page.locator(".recipe-card")).toHaveCount(13);
  await page.evaluate("window.scrollTo(0, 300)");
  await page.goto("/admin.html");
  await page.goBack();
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(300);

  await page.evaluate("window.scrollTo(0, 250)");
  await expect.poll(() => page.evaluate<number>("history.state.listScroll")).toBe(250);
  await page.reload();
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(250);

  await page.locator(".recipe-card", { hasText: "和え物5（架空）" }).click();
  const scrollBefore = await page.evaluate<number>("history.state.listScroll");
  await page.reload();
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(scrollBefore);
});

test("レシピを開いたまま条件を変えて戻っても、見たレシピが見える", async ({ page, request, isMobile }) => {
  test.skip(isMobile, "スマートフォンでは、詳細の表示中に検索条件を変えられない");
  await fillLongList(request);
  await page.goto("/");
  await page.evaluate("window.scrollTo(0, document.body.scrollHeight)");
  await page.locator(".recipe-card", { hasText: "和え物8（架空）" }).click();
  await page.getByRole("searchbox").fill("和え物8");
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();
  await expect(page.locator(".recipe-card.selected")).toBeInViewport();
});

test("レシピを続けて開いてから戻ると、最初に開いたときの一覧の位置に戻る", async ({ page, request, isMobile }) => {
  test.skip(isMobile, "スマートフォンでは、詳細から別のレシピを直接開けない");
  await fillLongList(request);
  await page.goto("/");
  await expect(page.locator(".recipe-card")).toHaveCount(13);
  await page.evaluate("window.scrollTo(0, 300)");
  await page.locator(".recipe-card", { hasText: "和え物5（架空）" }).click();
  // クリックのときに表示位置が少し動くことがあるため、開いた時点の位置を基準にする。
  const openedAt = await page.evaluate<number>("history.state.listScroll");
  await page.evaluate("window.scrollTo(0, 200)");
  await page.locator(".recipe-card", { hasText: "和え物4（架空）" }).click();
  await expect(page.locator("#recipeDetail h2")).toHaveText("和え物4（架空）");
  expect(await page.evaluate<number>("history.state.listScroll")).not.toBe(openedAt);

  await page.goBack();
  await expect(page.locator("#recipeDetail h2")).toHaveText("和え物5（架空）");
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(openedAt);
});

test("カードをダブルクリックしても、押したレシピが開く", async ({ page, request, isMobile }) => {
  test.skip(isMobile, "スマートフォンでは、1回目で詳細の画面に変わる");
  await fillLongList(request);
  await page.goto("/");
  const card = page.locator(".recipe-card", { hasText: "和え物8（架空）" });
  await card.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate<number>("window.scrollY");
  expect(scrollBefore).toBeGreaterThan(0);
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down({ clickCount: 1 });
  await page.mouse.up({ clickCount: 1 });
  // 1回目の操作で画面が動いたあとに、2回目が届く間隔をあける。
  await page.waitForTimeout(200);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(page.locator("#recipeDetail h2")).toHaveText("和え物8（架空）");
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(scrollBefore);
});

test("一覧にないレシピから戻ると、一覧の先頭を表示する", async ({ page, request }) => {
  await fillLongList(request);
  await page.goto("/");
  await page.getByRole("searchbox").fill("和え物");
  await page.goto(`/?recipe=${gingerPork.id}`);
  await expect(page.locator("#recipeDetail h2")).toHaveText(gingerPork.title);
  await page.evaluate("window.scrollTo(0, document.body.scrollHeight)");
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();
  await expect(page).toHaveURL("/");
  await expect.poll(() => page.evaluate<number>("window.scrollY")).toBe(0);
});

test("戻った先のレシピがなくなっていたら、URLからも外す", async ({ page }) => {
  await page.goto(`/?recipe=${gingerPork.id}`);
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: storedRecipes.slice(1) }));
  await page.reload();
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");
  await page.goBack();
  await expect(page).toHaveURL("/");
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");
});

test("ブラウザに保存できなくても、検索と閲覧ができる", async ({ page }) => {
  await page.addInitScript(`for (const name of ["localStorage", "sessionStorage"]) {
    Object.defineProperty(window, name, { get() { throw new DOMException("blocked", "SecurityError"); } });
  }`);
  await page.goto("/");
  await page.getByRole("searchbox").fill("しょうが");
  await page.locator(".recipe-card", { hasText: gingerPork.title }).click();
  await expect(page.locator("#recipeDetail h2")).toHaveText(gingerPork.title);
});

test("一覧へ戻ると、画面を消さない設定を解除する", async ({ page }) => {
  await page.addInitScript(`Object.defineProperty(navigator, "wakeLock", { value: {
    request: async () => ({ released: false, addEventListener() {}, async release() { this.released = true; } }),
  } })`);
  await page.goto("/");
  const card = page.locator(".recipe-card", { hasText: gingerPork.title });
  await card.click();
  await page.getByRole("button", { name: "画面を消さない" }).click();
  await expect(page.getByRole("button", { name: "画面を消さない：オン" })).toBeVisible();
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();
  await card.click();
  await expect(page.getByRole("button", { name: "画面を消さない", exact: true })).toHaveAttribute("aria-pressed", "false");
});

test("読み込みを待つ間の入力と、戻る・進むも反映する", async ({ page }) => {
  let finishLoading = () => {};
  async function delayIndex(): Promise<void> {
    const waiting = new Promise<void>((resolve) => { finishLoading = resolve; });
    await page.unrouteAll();
    await page.route("**/data/recipes.json", async (route) => {
      await waiting;
      await route.fulfill({ json: storedRecipes });
    });
  }

  await delayIndex();
  await page.goto(`/?recipe=${gingerPork.id}`);
  await page.getByRole("searchbox").fill("なす");
  finishLoading();
  await expect(page).toHaveURL("/");
  await expect(page.locator("#resultCount")).toHaveText("1件のレシピ");

  await page.locator(".recipe-card").click();
  await expect(page).toHaveURL("/?recipe=sample-eggplant");
  await delayIndex();
  await page.reload();
  await page.goBack();
  await page.goForward();
  finishLoading();
  await expect(page).toHaveURL("/?recipe=sample-eggplant");
  await expect(page.locator("#recipeDetail h2")).toHaveText("なすの焼きびたし（架空）");
});

test("レシピからなくなった絞り込みは外して復元する", async ({ page }) => {
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: storedRecipes }));
  await page.goto("/");
  await openFilters(page);
  await page.locator("#categoryFilters").getByRole("button", { name: "副菜" }).click();
  await page.unroute("**/data/recipes.json");

  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [gingerPork] }));
  await page.reload();
  await expect(page.locator("#resultCount")).toHaveText("1件のレシピ");
  await expect(page.locator("#activeFilters button")).toHaveCount(0);
});

test("一覧を読み込めないときは、理由を表示する", async ({ page }) => {
  await page.route("**/data/recipes.json", (route) => route.fulfill({ status: 500 }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "レシピを読み込めませんでした" })).toBeVisible();
});
