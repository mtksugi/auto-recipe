import type { APIRequestContext, Page } from "@playwright/test";
import { expect, saveRecipe, test } from "./fixtures";
import { gingerPork, importedRecipe, markedStew, storedRecipes } from "./recipes";

// 一覧が画面より長くないと、画面を移動しなくても詳細や一覧の先頭が見えてしまう。
async function fillLongList(request: APIRequestContext): Promise<void> {
  for (let index = 0; index < 10; index += 1) {
    await saveRecipe(request, { ...importedRecipe, id: `sample-long-list-${index}`, title: `和え物${index}（架空）` });
  }
}

// 読み込みが終わるまでは、押しても入力しても条件に反映されない。
async function waitForList(page: Page): Promise<void> {
  await expect(page.locator("#resultCount")).toContainText("件のレシピ");
}

async function openFilters(page: Page): Promise<void> {
  await waitForList(page);
  await page.getByRole("button", { name: "カテゴリ・材料・引用元で絞り込む" }).click();
}

test("一覧、追加、編集の画面とホーム画面用の設定に、同じサイト名を出す", async ({ page, request }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Recifolio");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Recifolio");

  await page.goto("/admin.html");
  await expect(page).toHaveTitle("レシピを追加 | Recifolio");

  await page.goto(`/admin.html?recipe=${encodeURIComponent(gingerPork.id)}`);
  await expect(page).toHaveTitle(`${gingerPork.title}を編集 | Recifolio`);

  const manifest = await (await request.get("/manifest.webmanifest")).json() as { name: string; short_name: string };
  expect([manifest.name, manifest.short_name]).toEqual(["Recifolio", "Recifolio"]);
});

test("検索と絞り込みを重ね、該当なしから条件を戻せる", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");

  await page.getByRole("searchbox").fill("豚肉");
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");

  await openFilters(page);
  await page.locator("#categoryFilters").getByRole("button", { name: "汁物" }).click();
  await expect(page.locator(".recipe-card h3")).toHaveText(["具だくさん豚汁（架空）"]);

  // 今の条件に合うレシピで使わない材料は、選択肢に出さない。
  await openFilters(page);
  await expect(page.locator("#ingredientFilters").getByRole("button")).toHaveText([/豚肉/]);
  await page.locator("#ingredientFilters").getByRole("button", { name: "豚肉" }).click();
  await page.getByRole("searchbox").fill("なす");
  await expect(page.getByText("条件に合うレシピがありません。")).toBeVisible();

  await page.getByRole("button", { name: "検索条件をクリア" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");
});

test("検索欄の×で検索語だけを消し、続けて入力できる", async ({ page }) => {
  await page.goto("/");
  await openFilters(page);
  await page.locator("#categoryFilters").getByRole("button", { name: "汁物" }).click();
  const search = page.getByRole("searchbox", { name: "材料や料理名で探す", exact: true });
  const clear = page.getByRole("button", { name: "入力を消す" });
  await expect(clear).toBeHidden();
  await search.fill("なす");
  await expect(page.getByText("条件に合うレシピがありません。")).toBeVisible();

  // 復元した検索語も、入力欄を選ばずに消せる。
  await page.reload();
  await waitForList(page);
  await expect(search).not.toBeFocused();
  await clear.click();
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await expect(clear).toBeHidden();
  await expect(page.locator(".recipe-card h3")).toHaveText(["具だくさん豚汁（架空）"]);

  await page.keyboard.type("豚肉");
  await expect(clear).toBeVisible();
  await page.getByRole("button", { name: "検索条件をクリア" }).click();
  await expect(clear).toBeHidden();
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
  // 16pxより小さいと、iPhoneで選んだときに画面が拡大される。
  await expect(page.getByRole("spinbutton", { name: "人数" })).toHaveCSS("font-size", "16px");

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
  await page.getByRole("button", { name: "閉じて1件を見る" }).click();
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
  await waitForList(page);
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

const organizedList = {
  groups: ["麺・ごはん・パン", "肉", "野菜・きのこ", "卵・豆腐・大豆", "魚介", "その他"],
  entries: [
    { spelling: "豚肉", name: "豚肉", filter_name: "豚肉", group: "肉" },
    { spelling: "茄子", name: "なす", filter_name: "なす", group: "野菜・きのこ" },
    { spelling: "ピーマン", name: "ピーマン", filter_name: "ピーマン", group: "野菜・きのこ" },
  ],
  unorganized: 0,
};

function withMain(id: string, title: string, ...names: string[]) {
  return { ...importedRecipe, id, title, main_ingredients: names.map((name) => ({ name, reading: "", aliases: [], ingredient_refs: [] })) };
}

test("材料を続けて選ぶと、一緒に使うレシピと材料だけが残る", async ({ page }) => {
  await page.route("**/api/ingredients", (route) => route.fulfill({ json: organizedList }));
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [
    withMain("a", "肉巻き（架空）", "豚肉", "茄子"),
    withMain("b", "みそ炒め（架空）", "豚肉", "ナス", "ピーマン"),
    withMain("c", "角煮（架空）", "豚肉"),
  ] }));
  await page.goto("/");
  await openFilters(page);
  const options = page.locator("#ingredientFilters").getByRole("button");
  await expect(page.locator("#ingredientFilters h3")).toHaveText(["肉", "野菜・きのこ"]);
  await expect(options).toHaveText(["豚肉 3", "なす 2", "ピーマン 1"]);

  await options.filter({ hasText: "豚肉" }).click();
  await options.filter({ hasText: "なす" }).click();
  await expect(options).toHaveText(["ピーマン 1"]);
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");

  await page.reload();
  await expect(page.locator("#activeFilters button")).toHaveText([/豚肉/, /なす/]);
  await page.getByRole("button", { name: "豚肉の絞り込みを外す" }).click();
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");
});

// 選ぶと並びが変わり、押した位置に別の材料やレシピが来る。
test("押した位置に来た別の材料やレシピを、選んだように見せない", async ({ page, isMobile }) => {
  await page.route("**/api/ingredients", (route) => route.fulfill({ json: organizedList }));
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [
    withMain("a", "肉巻き（架空）", "豚肉", "茄子"), withMain("b", "角煮（架空）", "豚肉"), withMain("c", "ピーマン炒め（架空）", "ピーマン"),
  ] }));
  await page.goto("/");
  await openFilters(page);
  const pork = page.locator("#ingredientFilters").getByRole("button", { name: "豚肉" });
  await pork.click();
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");

  const moved = page.locator("#ingredientFilters").getByRole("button", { name: "なす" });
  // 色が変わる原因の「:hover」が、押した位置に来た材料に付いていることを先に確かめる。
  await expect.poll(() => moved.evaluate((element) => element.matches(":hover"))).toBe(true);
  const chosen = page.locator("#activeFilters button");
  await expect(chosen).toHaveCSS("background-color", "rgb(247, 227, 220)");
  await expect(moved).not.toHaveCSS("background-color", "rgb(247, 227, 220)");
  // マウスでは枠を灰色にし、タッチ操作では何も変えない。
  const hoveredBorder = isMobile ? "rgb(230, 224, 213)" : "rgb(119, 113, 106)";
  await expect(moved).toHaveCSS("border-color", hoveredBorder);

  const card = page.locator(".recipe-card").first();
  await card.hover();
  await expect(card).toHaveCSS("border-color", hoveredBorder);
});

test("種類の多い区分は、残りを開いて選べる", async ({ page }) => {
  await page.route("**/data/recipes.json", (route) => route.fulfill({
    json: Array.from({ length: 8 }, (_, index) => withMain(`r${index}`, `料理${index}（架空）`, `架空の食材${index}`)),
  }));
  await page.goto("/");
  await openFilters(page);
  const options = page.locator("#ingredientFilters").getByRole("button");
  await expect(options).toHaveCount(6);
  await page.getByRole("button", { name: "その他のほか3種類を見る" }).press("Enter");
  await expect(options).toHaveCount(8);
  await expect(options.nth(5)).toBeFocused();
});

test("食材名を整理すると、同じ食材が1つにまとまる", async ({ page }) => {
  const list = (unorganized: number) => ({ ...organizedList, entries: unorganized ? [] : organizedList.entries, unorganized });
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [
    withMain("a", "肉巻き（架空）", "茄子"), withMain("b", "焼きびたし（架空）", "なす"),
  ] }));
  await page.route("**/api/ingredients", (route) => route.fulfill({ json: list(2) }));
  let attempts = 0;
  await page.route("**/api/ingredients/organize", (route) => {
    attempts += 1;
    return attempts === 1 ? route.fulfill({ status: 400, json: { error: "busy" } }) : route.fulfill({ json: list(0) });
  });
  await page.goto("/");
  await openFilters(page);
  const options = page.locator("#ingredientFilters").getByRole("button");
  await expect(options).toHaveCount(2);

  await page.getByRole("button", { name: "食材名を整理する" }).click();
  await expect(page.locator("#organizeStatus")).toContainText("途中で止まりました");
  await page.getByRole("button", { name: "食材名を整理する" }).click();
  await expect(page.locator("#organizeStatus")).toHaveText("食材名を整理しました。");
  await expect(options).toHaveText(["なす 2"]);
  await expect(page.locator("#organizeButton")).toBeHidden();
});

test("食材リストを読めないときは理由を示し、まとめた名前の条件も残す", async ({ page }) => {
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [withMain("a", "肉巻き（架空）", "茄子"), withMain("b", "角煮（架空）", "豚肉")] }));
  await page.route("**/api/ingredients", (route) => route.fulfill({ json: organizedList }));
  await page.goto("/");
  await openFilters(page);
  await page.locator("#ingredientFilters").getByRole("button", { name: "なす" }).click();
  await expect(page.locator("#ingredientListNotice")).toBeHidden();

  // 応答がないままでも、一覧は表示する。
  await page.unroute("**/api/ingredients");
  await page.route("**/api/ingredients", () => {});
  await page.reload();
  await expect(page.locator("#ingredientListNotice")).toBeVisible();
  const remove = page.getByRole("button", { name: "なすの絞り込みを外す" });
  await expect(remove).toBeVisible();

  await page.unroute("**/api/ingredients");
  await page.route("**/api/ingredients", (route) => route.fulfill({ json: organizedList }));
  await page.reload();
  await expect(page.locator(".recipe-card h3")).toHaveText(["肉巻き（架空）"]);
  await remove.click();
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");
});

test("整理の途中でも、選んだ材料、操作の位置、開いたレシピと一覧の位置を保つ", async ({ page }) => {
  const recipes = Array.from({ length: 20 }, (_, index) => withMain(`r${index}`, `なす料理${index}（架空）`, "茄子"));
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [...recipes, withMain("x", "角煮（架空）", "豚肉")] }));
  await page.route("**/api/ingredients", (route) => route.fulfill({ json: { ...organizedList, entries: [], unorganized: 2 } }));
  const finish: (() => void)[] = [];
  await page.route("**/api/ingredients/organize", async (route) => {
    await new Promise<void>((resolve) => { finish.push(resolve); });
    const done = finish.length > 1;
    await route.fulfill({ json: { ...organizedList, entries: organizedList.entries.slice(0, done ? 3 : 2), unorganized: done ? 0 : 1 } });
  });
  await page.goto("/");
  await openFilters(page);
  await page.locator("#ingredientFilters").getByRole("button", { name: "茄子" }).click();
  const button = page.locator("#organizeButton");
  await button.press("Enter");
  await expect(button).toBeFocused();
  await button.press("Enter");
  await expect.poll(() => finish.length).toBe(1);
  finish[0]();
  await expect(page.locator("#organizeStatus")).toContainText("残り1件");
  await expect(button).toBeFocused();
  await expect(page.locator("#activeFilters button")).toHaveText([/なす/]);
  await expect(page.locator("#resultCount")).toHaveText("20件のレシピ");

  await page.locator(".recipe-card").nth(15).click();
  const openedAt = await page.evaluate<number>("history.state.listScroll");
  await expect.poll(() => finish.length).toBe(2);
  finish[1]();
  await expect(page.locator("#organizeStatus")).toHaveText("食材名を整理しました。");
  await expect(page.locator("#recipeDetail h2")).toBeVisible();
  expect(await page.evaluate<number>("history.state.listScroll")).toBe(openedAt);
  await page.getByRole("button", { name: "← レシピ一覧へ" }).click();
  await expect(page.locator(".recipe-card.selected")).toBeInViewport();
});

test("材料をダブルクリックしても、隣の材料は選ばず、外さない", async ({ page }) => {
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [withMain("a", "炒め物（架空）", "架空の実", "架空の葉", "架空の根")] }));
  await page.goto("/");
  await openFilters(page);
  const options = page.locator("#ingredientFilters").getByRole("button");
  const chosen = page.locator("#activeFilters button");
  await options.first().dblclick();
  await expect(chosen).toHaveCount(1);
  await options.first().click();
  await options.first().click();
  await expect(chosen).toHaveCount(3);
  await chosen.first().dblclick();
  await expect(chosen).toHaveCount(2);
});

test("引用元の名前を表示し、サイトならリンクにする", async ({ page }) => {
  await page.goto(`/?recipe=${gingerPork.id}`);
  const link = page.locator("#recipeDetail").getByRole("link", { name: "引用元：サンプルキッチン" });
  await expect(link).toHaveAttribute("href", "https://www.example.com/ginger-pork");
  await expect(link).toHaveAttribute("target", "_blank");

  // 名前が保存されていないレシピにも、同じサイトの名前を出す。
  await page.goto("/?recipe=sample-pork-soup");
  await expect(page.locator(".source-line")).toHaveText(/引用元：サンプルキッチン/);

  await page.goto("/?recipe=sample-eggplant");
  await expect(page.getByText("引用元：なすの焼きびたし.pdf（ファイル）")).toBeVisible();
});

test("引用元がないレシピでは、引用元の行を出さない", async ({ page, request }) => {
  await saveRecipe(request, importedRecipe);
  await page.goto(`/?recipe=${importedRecipe.id}`);
  await expect(page.locator("#recipeDetail h2")).toHaveText(importedRecipe.title);
  await expect(page.locator(".source-line")).toHaveCount(0);
});

test("引用元で絞り込み、開き直しても条件が残り、外せる", async ({ page }) => {
  await page.goto("/");
  await openFilters(page);
  const sources = page.locator("#sourceFilters").getByRole("button");
  await expect(sources).toHaveText([/サンプルキッチン\s*2/, /URLなし\s*1/]);
  await sources.first().click();
  await expect(page.locator("#filterPanel")).toBeHidden();
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");

  await page.reload();
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");
  // ほかの引用元へ、条件を外さずに選び直せる。
  await openFilters(page);
  await sources.last().click();
  await expect(page.locator(".recipe-card h3")).toHaveText(["なすの焼きびたし（架空）"]);

  await page.getByRole("button", { name: "URLなしの絞り込みを外す" }).click();
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");
});

test("同じ料理名のレシピを、一覧の引用元で見分けられる", async ({ page, request }) => {
  const title = "麻婆豆腐（架空）";
  const sources = [
    { type: "url" as const, url: "https://one.example/a", site: "見本サイト", filename: null },
    { type: "text" as const, url: null, site: null, filename: "豆腐.txt" },
    { type: "url" as const, url: "https://two.example/a", site: "見本".repeat(40), filename: null },
    { type: "unknown" as const, url: null, site: null, filename: null },
  ];
  for (const [index, source] of sources.entries()) await saveRecipe(request, { ...importedRecipe, id: `sample-same-${index}`, title, source });
  await page.goto("/");
  const cards = page.locator(".recipe-card").filter({ hasText: title });
  await expect(cards).toHaveCount(4);
  await expect(cards.locator(".card-source")).toHaveText(["見本サイト", "豆腐.txt（ファイル）", "見本".repeat(40)]);
  // 長い名前でも1行に収め、カードの幅は一覧からはみ出さない。
  const [short, long] = [await cards.nth(0).boundingBox(), await cards.nth(2).boundingBox()];
  expect(long!.height).toBe(short!.height);
  expect(long!.width).toBeLessThanOrEqual((await page.locator("#recipeList").boundingBox())!.width);
});

test("主要材料を選んでも、選択肢の表示位置を動かさない", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 400 });
  await page.goto("/");
  await openFilters(page);
  await page.addStyleTag({ content: "#ingredientFilters { padding-top: 600px; } #recipeList { min-height: 1500px; }" });
  const chip = page.locator("[data-main-ingredient]").first();
  await chip.scrollIntoViewIfNeeded();
  const before = await page.evaluate("window.scrollY");
  expect(before).toBeGreaterThan(100);
  await chip.click();
  await expect(page.locator("#filterPanel")).toBeVisible();
  await expect(page.locator("#filterToggle")).not.toBeInViewport();
});

test("選択肢の下のほうで引用元を選んでも、結果を先頭から見せる", async ({ page, request }) => {
  for (let index = 0; index < 30; index += 1) {
    await saveRecipe(request, { ...importedRecipe, id: `sample-scroll-${index}`, source: { type: "url", url: "https://scroll.example/a", site: "見本サイト", filename: null } });
  }
  await page.setViewportSize({ width: 390, height: 500 });
  await page.goto("/");
  // iPhoneのSafariに合わせ、上の内容が縮んだときの自動スクロールを止める。
  await page.addStyleTag({ content: "* { overflow-anchor: none; }" });
  await openFilters(page);
  await page.locator("#sourceFilters").getByRole("button", { name: /見本サイト/ }).click();
  await expect(page.locator("#resultCount")).toHaveText("30件のレシピ");
  await expect(page.locator("#filterToggle")).toBeInViewport();
  await expect(page.locator(".recipe-card").first()).toBeInViewport();
});

test("引用元が多いときは一部だけを見せ、残りを開ける", async ({ page, request }) => {
  for (let index = 0; index < 9; index += 1) {
    await saveRecipe(request, { ...importedRecipe, id: `sample-site-${index}`, source: { type: "url", url: `https://site${index}.example/a`, site: null, filename: null } });
  }
  await page.goto("/");
  await openFilters(page);
  await expect(page.locator("[data-source]")).toHaveCount(8);
  // 2回押しても、ボタンのあった場所に出た引用元を選ばない。
  await page.getByRole("button", { name: "引用元のほか3種類を見る" }).dblclick();
  await expect(page.locator("[data-source]")).toHaveCount(11);
  await expect(page.locator("#filterPanel")).toBeVisible();
  await expect(page.locator("#activeFilters").getByRole("button")).toHaveCount(0);

  // キーボードで開くと、新しく出た最初の引用元へ移る。
  await page.reload();
  await openFilters(page);
  await page.getByRole("button", { name: "引用元のほか3種類を見る" }).press("Enter");
  await expect(page.locator("[data-source]").nth(8)).toBeFocused();
});

test("食材リストを読めなくても、なくなった引用元の条件は外す", async ({ page }) => {
  await page.addInitScript(`localStorage.setItem("searchConditions", '{"mainIngredients":[],"source":"gone.example"}')`);
  await page.route("**/ingredients*", (route) => route.request().resourceType() === "fetch" ? route.abort() : route.continue());
  await page.goto("/");
  await expect(page.locator("#ingredientListNotice")).toBeVisible();
  await expect(page.locator("#resultCount")).toHaveText("3件のレシピ");
  await expect(page.locator("#activeFilters").getByRole("button")).toHaveCount(0);
});
