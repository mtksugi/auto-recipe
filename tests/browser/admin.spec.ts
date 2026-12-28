import { expect, listRecipes, saveRecipe, test } from "./fixtures";
import { gingerPork, importedRecipe, markedStew, storedRecipes } from "./recipes";

test("編集して保存すると、変更結果が表示される", async ({ page, request }) => {
  await page.goto(`/?recipe=${gingerPork.id}`);
  await page.getByRole("link", { name: "編集" }).click();
  await page.getByLabel("タイトル").fill("甘めのしょうが焼き（架空）");
  await page.getByPlaceholder("分量").first().fill("250");
  await page.getByRole("button", { name: "この内容で保存" }).click();

  await expect(page).toHaveURL(`/?recipe=${gingerPork.id}`);
  await expect(page.getByRole("status")).toHaveText("「甘めのしょうが焼き（架空）」を保存しました");
  await expect(page.locator("#recipeDetail h2")).toHaveText("甘めのしょうが焼き（架空）");
  await expect(page.locator(".ingredient-amount").first()).toHaveText("250g");

  const saved = (await listRecipes(request)).find(({ id }) => id === gingerPork.id);
  expect(saved).toEqual({
    ...gingerPork,
    title: "甘めのしょうが焼き（架空）",
    ingredients: [{ ...gingerPork.ingredients[0], amount: "250" }, ...gingerPork.ingredients.slice(1)],
  });
});

test("編集画面のどの入力欄も、入力中に×で消せる", async ({ page, request }) => {
  await saveRecipe(request, { ...markedStew, notes: ["架空のメモ"] });
  await page.goto(`/admin.html?recipe=${markedStew.id}`);
  await expect(page.getByLabel("タイトル", { exact: true })).toHaveValue(markedStew.title);
  const clear = page.getByRole("button", { name: "入力を消す" });
  await expect(clear).toHaveCount(0);

  await page.getByRole("button", { name: "材料を追加" }).click();
  await page.getByRole("button", { name: "手順を追加" }).click();
  const fields = page.locator("#recipeForm").locator("input:not([type=hidden], [type=checkbox]), textarea");
  const count = await fields.count();
  expect(count).toBeGreaterThan(15);
  for (let index = 0; index < count; index += 1) {
    const field = fields.nth(index);
    await field.fill(await field.getAttribute("type") === "number" ? "3" : "https://example.com/");
    // 入力中の欄だけに出るため、ボタンは1つに決まる。
    await clear.click();
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await expect(clear).toHaveCount(0);
  }
});

// iPhoneのSafariは、文字が16pxより小さい欄を選ぶと画面を拡大する。Chromiumでは再現しないため、文字の大きさで確かめる。
test("入力欄の文字を、iPhoneで画面が拡大されない大きさにする", async ({ page }) => {
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  await expect(page.getByLabel("タイトル", { exact: true })).toHaveValue(gingerPork.title);
  const fields = page.locator(".clear-field").locator("input, textarea");
  const count = await fields.count();
  expect(count).toBeGreaterThan(10);
  for (let index = 0; index < count; index += 1) {
    await expect(fields.nth(index)).toHaveCSS("font-size", "16px");
  }
});

test("複数行の欄では、文字と×が重ならない場所を空ける", async ({ page }) => {
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  const step = page.getByLabel("手順1", { exact: true });
  const textEnd = async () => {
    const box = (await step.boundingBox())!;
    return box.x + box.width - await page.evaluate<number>("parseFloat(getComputedStyle(document.querySelector('#stepsEditor textarea')).paddingRight)");
  };
  const before = await textEnd();
  await step.focus();
  const clear = page.getByRole("button", { name: "入力を消す" });
  await expect(clear).toBeVisible();
  expect(await textEnd()).toBe(before);
  expect(before).toBeLessThanOrEqual((await clear.boundingBox())!.x);
});

test("入力欄の右端をダブルクリックしても、内容を消さない", async ({ page }) => {
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  const title = page.getByLabel("タイトル", { exact: true });
  await expect(title).toHaveValue(gingerPork.title);
  const { width, height } = (await title.boundingBox())!;
  await title.dblclick({ position: { x: width - 22, y: height / 2 }, delay: 50 });
  await expect(page.getByRole("button", { name: "入力を消す" })).toBeVisible();
  await expect(title).toHaveValue(gingerPork.title);
});

test("数字の欄の矢印を続けて押しても、×に変わって消えない", async ({ page, isMobile }) => {
  test.skip(isMobile, "増減の矢印は、マウスを使う画面だけに出る。");
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  const servings = page.getByLabel("元の人数", { exact: true });
  await expect(servings).toHaveValue("2");
  const { width, height } = (await servings.boundingBox())!;
  const arrow = { x: width - 53, y: height / 2 - 5 };
  await servings.click({ position: arrow });
  await expect(servings).toHaveValue("3");
  await expect(page.getByRole("button", { name: "入力を消す" })).toBeVisible();
  await servings.click({ position: arrow });
  await expect(servings).toHaveValue("4");
});

test("手順を×で消すと、保存したあとの表示も消える", async ({ page, request }) => {
  await saveRecipe(request, markedStew);
  await page.goto(`/admin.html?recipe=${markedStew.id}`);
  await expect(page.locator(".step-preview").first()).toHaveText("表示: 水（200ml）を加えて沸騰させる。");
  await page.getByLabel("手順1", { exact: true }).click();
  await page.getByRole("button", { name: "入力を消す" }).click();
  await expect(page.locator(".step-preview").first()).toBeEmpty();
});

test("取り込むURLを×で消せ、読み取り中は消せない", async ({ page }) => {
  let finishReading = () => {};
  const reading = new Promise<void>((resolve) => { finishReading = resolve; });
  await page.route("**/api/normalize", async (route) => {
    await reading;
    await route.fulfill({ status: 400, json: { error: "ページを読み取れませんでした" } });
  });
  await page.goto("/admin.html");
  const url = page.getByLabel("レシピのURL", { exact: true });
  const clear = page.getByRole("button", { name: "入力を消す" });
  await url.fill("https://example.com/a");
  await clear.click();
  await url.fill("https://example.com/b");
  await url.press("Enter");
  await expect(page.getByText("レシピを読み取っています")).toBeVisible();
  await expect(clear).toHaveCount(0);
  finishReading();
  await expect(page.locator("#status")).toContainText("ページを読み取れませんでした");
  await expect(url).toHaveValue("https://example.com/b");
});

test("引用元の名前とURLを直して保存できる", async ({ page, request }) => {
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  await page.getByLabel("引用元の名前").fill("サンプルキッチン");
  await page.getByLabel("引用元のURL").fill("ftp://example.com/ginger-pork");
  await page.getByRole("button", { name: "この内容で保存" }).click();
  await expect(page.getByLabel("引用元のURL")).toBeFocused();

  await page.getByLabel("引用元のURL").fill("https://example.com/ginger-pork");
  await page.getByRole("button", { name: "この内容で保存" }).click();
  await expect(page).toHaveURL(`/?recipe=${gingerPork.id}`);
  const saved = (await listRecipes(request)).find(({ id }) => id === gingerPork.id);
  expect(saved?.source).toEqual({ type: "url", url: "https://example.com/ginger-pork", site: "サンプルキッチン", filename: null });
});

test("画面が知らない項目は、材料や手順を追加して保存しても消えない", async ({ page }) => {
  const stored = {
    ...gingerPork,
    future: "recipe",
    ingredients: gingerPork.ingredients.map((item) => ({ ...item, future: item.id })),
    steps: gingerPork.steps.map((item) => ({ ...item, future: item.number })),
  };
  await page.route("**/data/recipes.json", (route) => route.fulfill({ json: [stored] }));
  let saved: unknown;
  await page.route("**/api/save", async (route) => {
    saved = (route.request().postDataJSON() as { recipe: unknown }).recipe;
    await route.fulfill({ json: {} });
  });
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  await page.getByPlaceholder("分量").first().fill("250");
  await page.getByRole("button", { name: "材料を追加" }).click();
  await page.getByPlaceholder("材料名").last().fill("しょうが");
  await page.getByRole("button", { name: "手順を追加" }).click();
  await page.locator("#stepsEditor textarea").last().fill("盛りつける。");
  await page.getByRole("button", { name: "この内容で保存" }).click();
  await expect(page).toHaveURL(`/?recipe=${gingerPork.id}`);

  expect(saved).toEqual({
    ...stored,
    ingredients: [
      { ...stored.ingredients[0], amount: "250" },
      ...stored.ingredients.slice(1),
      expect.objectContaining({ name: "しょうが" }),
    ],
    steps: [...stored.steps, { number: 3, text: "盛りつける。", ingredient_refs: [], time_minutes: null }],
  });
});

test("手順に添える分量を編集画面で確かめ、手順ごとに外せる", async ({ page, request }) => {
  await saveRecipe(request, markedStew);
  await page.goto(`/admin.html?recipe=${markedStew.id}`);
  const previews = page.locator(".step-preview");
  await expect(previews).toHaveText(["表示: 水（200ml）を加えて沸騰させる。", ""]);
  await expect(page.locator("#amountsHelp")).toBeEmpty();

  await page.getByLabel("手順1: 分量を添え").uncheck();
  await expect(previews.first()).toBeEmpty();
  await expect(page.locator("#amountsHelp")).toHaveText("手順に分量を添えていない材料: 水");
  await page.getByRole("button", { name: "この内容で保存" }).click();
  await expect(page.locator(".step-text").first()).toHaveText("水を加えて沸騰させる。");

  const saved = (await listRecipes(request)).find(({ id }) => id === markedStew.id);
  expect(saved?.steps).toEqual([{ ...markedStew.steps[0], amounts_off: true }, markedStew.steps[1]]);
  await page.getByRole("link", { name: "編集" }).click();
  await expect(page.getByLabel("手順1: 分量を添え")).not.toBeChecked();
});

test("保存中は、入力、キャンセル、削除を止める", async ({ page, request }) => {
  await saveRecipe(request, markedStew);
  await page.goto(`/admin.html?recipe=${markedStew.id}`);
  let finishSaving = () => {};
  const saving = new Promise<void>((resolve) => { finishSaving = resolve; });
  await page.route("**/api/save", async (route) => {
    await saving;
    await route.abort();
  });
  await page.getByRole("button", { name: "この内容で保存" }).click();
  await expect(page.locator("#saveStatus")).toHaveText("保存中です。");
  await expect(page.locator("#recipeForm")).toHaveJSProperty("inert", true);
  await expect(page.locator("#dangerZone")).toHaveJSProperty("inert", true);
  await expect(page.locator("#importCard")).toHaveJSProperty("inert", true);

  finishSaving();
  await expect(page.locator("#saveError")).toContainText("保存できたか確かめられませんでした");
  await expect(page.locator("#recipeForm")).toHaveJSProperty("inert", false);
  await expect(page.locator("#dangerZone")).toHaveJSProperty("inert", false);
  await expect(page.getByRole("button", { name: "この内容で保存" })).toBeFocused();
});

test("手順を削除すると番号と表示を合わせ、空にすると表示を消す", async ({ page, request }) => {
  await saveRecipe(request, markedStew);
  await page.goto(`/admin.html?recipe=${markedStew.id}`);
  await page.getByLabel("手順1", { exact: true }).fill("");
  await expect(page.locator(".step-preview").first()).toBeEmpty();
  await page.locator("#stepsEditor").getByRole("button", { name: "削除" }).first().click();
  await page.getByRole("button", { name: "手順を追加" }).click();
  await expect(page.locator("#stepsEditor .step-number")).toHaveText(["1", "2"]);
});

test("手順に分量を添えていない材料を、編集画面で知らせる", async ({ page, request }) => {
  await saveRecipe(request, { ...markedStew, steps: [markedStew.steps[0]] });
  await page.goto(`/admin.html?recipe=${markedStew.id}`);
  await expect(page.locator("#amountsHelp")).toHaveText("手順に分量を添えていない材料: しょうゆ");
});

test("材料か手順を変えると、分量の印をすべて捨てて保存する", async ({ page, request }) => {
  await saveRecipe(request, markedStew);
  await page.goto(`/admin.html?recipe=${markedStew.id}`);
  await page.locator("#stepsEditor textarea").nth(1).fill("しょうゆを加える。");
  await expect(page.locator(".step-preview")).toHaveText(["", ""]);
  await expect(page.locator("#amountsHelp")).toHaveText("材料か手順を変えたため、保存するときに分量を添え直します。");
  await page.getByRole("button", { name: "この内容で保存" }).click();
  // この環境ではAIを使わないため、印のないまま元の文で表示する。
  await expect(page.locator(".step-text")).toHaveText(["水を加えて沸騰させる。", "しょうゆを加える。"]);

  const saved = (await listRecipes(request)).find(({ id }) => id === markedStew.id);
  for (const step of saved!.steps) expect(step).not.toHaveProperty("amounts");
});

test("保存に失敗すると、入力を残して理由を表示する", async ({ page }) => {
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  await page.getByLabel("タイトル").fill("保存できない変更");
  await page.route("**/api/save", (route) => route.fulfill({ status: 400, json: { error: "保存先に接続できません" } }));
  await page.getByRole("button", { name: "この内容で保存" }).click();

  await expect(page.locator("#saveError")).toHaveText("保存できませんでした。保存先に接続できません");
  await expect(page.getByLabel("タイトル")).toHaveValue("保存できない変更");
  await expect(page.getByRole("button", { name: "この内容で保存" })).toBeEnabled();
});

test("完全削除は、キャンセルでは消えず、確認すると消える", async ({ page, request }) => {
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "このレシピを完全に削除" }).click();
  await expect(dialog.getByText(`「${gingerPork.title}」を完全に削除します。`)).toBeVisible();
  await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused();
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dialog).toBeHidden();
  expect(await listRecipes(request)).toHaveLength(3);

  await page.getByRole("button", { name: "このレシピを完全に削除" }).click();
  await dialog.getByRole("button", { name: "完全に削除" }).click();

  await expect(page).toHaveURL("/");
  await expect(page.getByRole("status")).toHaveText(`「${gingerPork.title}」を完全に削除しました`);
  await expect(page.locator("#resultCount")).toHaveText("2件のレシピ");
  await expect(page.locator(".recipe-card", { hasText: gingerPork.title })).toHaveCount(0);
  expect((await listRecipes(request)).map(({ id }) => id)).not.toContain(gingerPork.id);
});

test("URLから取り込んで確認し、保存できる", async ({ page }) => {
  let finishReading = () => {};
  const reading = new Promise<void>((resolve) => { finishReading = resolve; });
  await page.route("**/api/normalize", async (route) => {
    expect(route.request().postDataJSON()).toEqual({ url: "https://example.com/recipe" });
    await reading;
    await route.fulfill({ json: { recipe: importedRecipe } });
  });
  await page.goto("/admin.html");
  await page.getByLabel("レシピのURL").fill("https://example.com/recipe");
  await page.getByRole("button", { name: "レシピを取り込む" }).click();

  await expect(page.getByText("レシピを読み取っています")).toBeVisible();
  await expect(page.getByRole("button", { name: "読み取り中…" })).toBeDisabled();
  await expect(page.locator("#recipeForm")).toHaveJSProperty("inert", true);
  finishReading();

  await expect(page.getByText("内容を読み取りました。確認して保存してください。")).toBeVisible();
  await expect(page.getByText("レシピを読み取っています")).toBeHidden();
  await expect(page.locator("#recipeForm")).toHaveJSProperty("inert", false);
  await expect(page.getByLabel("タイトル")).toHaveValue(importedRecipe.title);
  await page.getByRole("button", { name: "この内容で保存" }).click();
  await expect(page.locator("#recipeDetail h2")).toHaveText(importedRecipe.title);
});

test("ファイルの内容を送って取り込める", async ({ page }) => {
  await page.route("**/api/normalize", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      filename: "recipe.txt",
      mime: "text/plain",
      data: btoa("sample recipe\n"),
    });
    await route.fulfill({ json: { recipe: importedRecipe } });
  });
  await page.goto("/admin.html");
  await page.getByRole("tab", { name: "ファイルから" }).click();
  await page.getByLabel("レシピのファイル").setInputFiles("tests/browser/recipe.txt");
  await page.getByRole("button", { name: "レシピを取り込む" }).click();
  await expect(page.getByLabel("タイトル")).toHaveValue(importedRecipe.title);
});

test("取り込みに失敗すると、入力を残して再試行できる", async ({ page }) => {
  await page.route("**/api/normalize", (route) => route.fulfill({ status: 400, json: { error: "ページを読み取れませんでした" } }));
  await page.goto("/admin.html");
  await page.getByLabel("レシピのURL").fill("https://example.com/broken");
  await page.getByRole("button", { name: "レシピを取り込む" }).click();

  await expect(page.locator("#status")).toContainText("ページを読み取れませんでした");
  await expect(page.getByLabel("レシピのURL")).toHaveValue("https://example.com/broken");
  await expect(page.getByRole("button", { name: "レシピを取り込む" })).toBeEnabled();
  await expect(page.locator("#editor")).toBeHidden();
  await expect(page.locator("#recipeForm")).toHaveJSProperty("inert", false);
});

test("同時に保存しても、すべてのレシピが残る", async ({ request }) => {
  const added = Array.from({ length: 5 }, (_, index) => ({ ...importedRecipe, id: `sample-parallel-${index}` }));
  await Promise.all(added.map((recipe) => saveRecipe(request, recipe)));

  const ids = (await listRecipes(request)).map(({ id }) => id).sort();
  expect(ids).toEqual([...storedRecipes, ...added].map(({ id }) => id).sort());
});

test("保存済みレシピを10件だけ試してから、残りを変換できる", async ({ page }) => {
  let unmarked = 12;
  await page.route("**/api/step-amounts", (route) => route.fulfill({ json: { unmarked } }));
  await page.route("**/api/step-amounts/check", (route) => route.fulfill({ json: { checked: 12, missing: [], changed: [] } }));
  await page.route("**/api/step-amounts/convert", async (route) => {
    const { limit } = route.request().postDataJSON() as { limit: number };
    const count = Math.min(5, limit, unmarked);
    unmarked -= count;
    await route.fulfill({ json: { converted: Array.from({ length: count }, (_, i) => ({ id: `s${unmarked + i}`, title: `架空の料理${unmarked + i}` })), failed: [] } });
  });
  await page.goto("/admin.html");
  await page.getByRole("button", { name: "10件だけ試す" }).click();
  await expect(page.locator("#conversionStatus")).toContainText("10件の手順に分量を添えました。");
  await expect(page.locator("#convertedList a")).toHaveCount(10);
  await expect(page.locator("#conversionCount")).toHaveText("手順に分量を添えていないレシピが2件あります。");

  await page.getByRole("button", { name: "すべて変換する" }).click();
  await expect(page.locator("#conversionCount")).toHaveText("手順に分量を添えていないレシピはありません。");
  await expect(page.getByRole("button", { name: "すべて変換する" })).toBeHidden();
});

test("照らし合わせだけが失敗したら、もう一度確かめられる", async ({ page }) => {
  let unmarked = 1;
  let ready = false;
  await page.route("**/api/step-amounts", (route) => route.fulfill({ json: { unmarked } }));
  await page.route("**/api/step-amounts/convert", async (route) => {
    unmarked = 0;
    await route.fulfill({ json: { converted: [{ id: "s", title: "架空の料理" }], failed: [] } });
  });
  await page.route("**/api/step-amounts/check", (route) => ready
    ? route.fulfill({ json: { checked: 1, missing: [], changed: [] } })
    : route.fulfill({ status: 500, json: { error: "読めません" } }));
  await page.goto("/admin.html");
  await page.getByRole("button", { name: "すべて変換する" }).click();
  await expect(page.locator("#conversionStatus")).toContainText("1件の手順に分量を添えました。");
  await expect(page.locator("#conversionStatus")).toContainText("照らし合わせられませんでした");
  await expect(page.locator("#conversionStatus")).toBeFocused();

  ready = true;
  await page.getByRole("button", { name: "もう一度照らし合わせる" }).click();
  await expect(page.locator("#conversionStatus")).toContainText("変わっていないことを確かめました");
  await expect(page.locator("#conversionStatus")).toContainText("1件の手順に分量を添えました。");
  await expect(page.locator("#conversionStatus")).toBeFocused();
  await expect(page.getByRole("button", { name: "もう一度照らし合わせる" })).toBeHidden();
});

test("変換が途中で止まったら、続きから試せる", async ({ page }) => {
  let unmarked = 1;
  let online = false;
  let finishCheck = () => {};
  let finishCount = () => {};
  let checked = Promise.resolve();
  let counted = Promise.resolve();
  await page.route("**/api/step-amounts", async (route) => {
    await counted;
    await route.fulfill({ json: { unmarked } });
  });
  await page.route("**/api/step-amounts/convert", async (route) => {
    if (!online) return route.abort();
    unmarked = 0;
    await route.fulfill({ json: { converted: [{ id: "s", title: "架空の料理" }], failed: [] } });
  });
  await page.route("**/api/step-amounts/check", async (route) => {
    await checked;
    await route.fulfill({ json: { checked: 1, missing: [], changed: [] } });
  });
  await page.goto("/admin.html");
  await page.getByRole("button", { name: "すべて変換する" }).click();
  await expect(page.locator("#conversionStatus")).toContainText("途中で止まりました");
  await expect(page.locator("#conversionStatus")).toContainText("変わっていないことを確かめました");
  const recheck = page.getByRole("button", { name: "もう一度照らし合わせる" });
  const convertAll = page.getByRole("button", { name: "すべて変換する" });
  await expect(recheck).toBeVisible();
  await expect(convertAll).toBeEnabled();

  checked = new Promise((resolve) => { finishCheck = resolve; });
  counted = new Promise((resolve) => { finishCount = resolve; });
  await recheck.click();
  await expect(convertAll).toBeDisabled();
  finishCheck();
  await expect(recheck).toBeVisible();
  await expect(recheck).toBeDisabled();
  finishCount();
  await expect(convertAll).toBeEnabled();
  await expect(recheck).toBeVisible();

  online = true;
  await convertAll.click();
  await expect(page.locator("#conversionStatus")).toContainText("1件の手順に分量を添えました。");
  await expect(convertAll).toBeHidden();
  await expect(recheck).toBeHidden();
});

test("最後の応答だけが途切れても、控えと照らし合わせられる", async ({ page }) => {
  let unmarked = 1;
  let online = true;
  await page.route("**/api/step-amounts", (route) => online ? route.fulfill({ json: { unmarked } }) : route.abort());
  await page.route("**/api/step-amounts/convert", (route) => {
    unmarked = 0;
    online = false;
    return route.abort();
  });
  await page.route("**/api/step-amounts/check", (route) => online
    ? route.fulfill({ json: { checked: 1, missing: [], changed: [] } })
    : route.abort());
  await page.goto("/admin.html");
  await page.getByRole("button", { name: "すべて変換する" }).click();
  await expect(page.locator("#conversionStatus")).toContainText("照らし合わせられませんでした");

  online = true;
  await page.getByRole("button", { name: "もう一度照らし合わせる" }).click();
  await expect(page.locator("#conversionStatus")).toContainText("変わっていないことを確かめました");
  await expect(page.locator("#conversionCount")).toHaveText("手順に分量を添えていないレシピはありません。");
  await expect(page.getByRole("button", { name: "すべて変換する" })).toBeHidden();
  await expect(page.locator("#conversionStatus")).toBeFocused();
});

test("編集中は、保存済みレシピの変換を表示しない", async ({ page }) => {
  await page.goto(`/admin.html?recipe=${gingerPork.id}`);
  await expect(page.getByLabel("タイトル")).toHaveValue(gingerPork.title);
  await expect(page.locator("#conversionCard")).toBeHidden();
});
