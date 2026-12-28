import {
  displayAmount,
  escapeHtml,
  filterRecipes,
  resolveSelection,
  uniqueValues,
} from "./recipe.js";
import { clearable } from "./clear-button.js";
import { createIngredientIndex, ingredientOptions } from "./ingredients.js";
import { recipeIdFromLocation, recipeUrl } from "./navigation.js";
import { dropMissingOptions, emptyConditions, loadConditions, saveConditions } from "./search-conditions.js";
import { displaySourceName, NO_URL, recipeSource, sourceNames, sourceOptions } from "./sources.js";
import { fixedAmountsNotice, stepHtml } from "./step-amounts.js";
import { fetchIngredientList, fetchRecipeIndex, organizeIngredients } from "./viewer-data.js";
import { ScreenWakeLock } from "./wake-lock.js";

// 区分ごとに最初から見せる食材の数。
const VISIBLE_INGREDIENTS = 5;
// 最初から見せる引用元の数。
const VISIBLE_SOURCES = 8;

const state = {
  recipes: [],
  ingredientList: { groups: [], entries: [], unorganized: 0 },
  ingredientIndex: createIngredientIndex(),
  expandedGroups: new Set(),
  sourceNames: new Map(),
  allSourcesShown: false,
  organizing: false,
  organizeMessage: "",
  loaded: false,
  ...emptyConditions(),
  selectedId: "",
  viewedId: "",
  listScroll: null,
  servings: null,
};
const screenWakeLock = new ScreenWakeLock();
let wakeLockMessage = "";
const browserStorage = () => window.localStorage;

const $ = (selector) => document.querySelector(selector);

function filteredRecipes() {
  return filterRecipes(state.recipes, state, state.ingredientIndex, state.sourceNames);
}

function useIngredientList(list) {
  state.ingredientList = list;
  state.ingredientIndex = createIngredientIndex(state.recipes, list.entries);
  // 保存した条件や選択中の材料が、別の書き方や、まとめる前の名前のことがある。
  state.mainIngredients = state.ingredientIndex.filterNames(state.mainIngredients);
}

function filterOptions() {
  return {
    categories: uniqueValues(state.recipes.flatMap((recipe) => recipe.categories ?? [])),
    mainIngredients: state.recipes.flatMap((recipe) => state.ingredientIndex.filterItems(recipe).map((item) => item.filterName)),
    sources: [...state.sourceNames.keys()],
  };
}

// 条件を変えると一覧の長さが変わり、覚えていた位置は使えなくなる。
function forgetListScroll() {
  state.listScroll = null;
  if (history.state?.listScroll != null) history.replaceState({ ...history.state, listScroll: null }, "");
}

// 条件に合わなくなったレシピを閉じるのは、利用者が条件を変えたときだけにする。
// 復元した条件に合わないレシピも、URLを開いたときや編集を保存したあとは表示する。
function changeConditions(changes) {
  Object.assign(state, changes);
  saveConditions(browserStorage, state);
  forgetListScroll();
  if (state.selectedId && resolveSelection(filteredRecipes(), state.selectedId).changed) {
    state.selectedId = "";
    state.servings = null;
    history.replaceState({}, "", recipeUrl(window.location, ""));
    screenWakeLock.disable().catch(console.error);
  }
  render();
}

function setFiltersOpen(open) {
  $("#filterPanel").hidden = !open;
  $("#filterToggle").setAttribute("aria-expanded", String(open));
  renderFilterToggle(filteredRecipes().length);
  if (!open && !state.organizing) state.organizeMessage = "";
  renderOrganizer();
}

function renderFilterToggle(count) {
  $("#filterToggle").textContent = $("#filterPanel").hidden ? "カテゴリ・材料・引用元で絞り込む" : `閉じて${count}件を見る`;
}

function changeFilter(changes) {
  changeConditions(changes);
  // 押したボタンは消えるため、キーボードの操作位置を絞り込みのボタンへ移す。続けて選べるよう、表示位置は動かさない。
  $("#filterToggle").focus({ preventScroll: true });
}

// 選択肢の下のほうで選んでも、結果を先頭から見られるようにする。
function closeFiltersWith(changes) {
  setFiltersOpen(false);
  changeFilter(changes);
  $("#filterToggle").scrollIntoView({ block: "nearest" });
}

function selectCategory(category) {
  closeFiltersWith({ category });
}

function selectSource(source) {
  closeFiltersWith({ source: source === state.source ? "" : source });
}

// 続けて選べるよう、材料を選んでも絞り込みは開いたままにする。
function addIngredient(name) {
  changeFilter({ mainIngredients: [...state.mainIngredients, name] });
}

function removeIngredient(name) {
  changeFilter({ mainIngredients: state.mainIngredients.filter((item) => item !== name) });
}

function renderFilters(recipes) {
  const { categories } = filterOptions();
  $("#categoryFilters").innerHTML = [categoryChip("", "すべて"), ...categories.map((value) => categoryChip(value, value))].join("");
  $("#activeFilters").innerHTML = [
    ...(state.category ? [removeChip(state.category, "data-remove-category")] : []),
    ...state.mainIngredients.map((name) => removeChip(name, "data-remove-ingredient")),
    ...(state.source ? [removeChip(state.sourceNames.get(state.source), "data-remove-source")] : []),
  ].join("");
  renderFilterToggle(recipes.length);
  renderIngredientFilters(recipes);
  renderSourceFilters();
  onClick("[data-category]", (button) => selectCategory(button.dataset.category));
  onClick("[data-remove-category]", () => changeFilter({ category: "" }));
  onSingleClick("[data-remove-source]", () => changeFilter({ source: "" }));
  onSingleClick("[data-remove-ingredient]", (button) => removeIngredient(button.dataset.removeIngredient));
}

// 裏で一覧を描き直しても、キーボードの操作位置を失わないようにする。
function keepFocus(redraw) {
  const focused = document.activeElement;
  const attribute = [...focused.attributes].find(({ name }) => name.startsWith("data-"));
  redraw();
  if (focused === document.body || (focused.isConnected && focused.offsetParent)) return;
  const same = attribute && $(`[${attribute.name}="${CSS.escape(attribute.value)}"]`);
  (same ?? $("#filterToggle")).focus({ preventScroll: true });
}

function onClick(selector, action) {
  document.querySelectorAll(selector).forEach((button) => button.addEventListener("click", () => action(button)));
}

// 1回目で並びが変わるボタンでは、続けて押した2回目が隣のボタンに当たることがある。
function onSingleClick(selector, action) {
  document.querySelectorAll(selector).forEach((button) => button.addEventListener("click", (event) => {
    if (event.detail <= 1) action(button);
  }));
}

// 今の条件に合うレシピで使う食材だけを出す。件数は、その食材を選んだときに残るレシピの数になる。
function renderIngredientFilters(recipes) {
  const options = ingredientOptions(recipes, state.ingredientIndex, state.ingredientList.groups)
    .map(({ group, items }) => ({ group, items: items.filter((item) => !state.mainIngredients.includes(item.name)) }))
    .filter(({ items }) => items.length);
  $("#ingredientFilters").innerHTML = options.map(ingredientGroup).join("")
    || `<p class="filter-note">ほかに絞り込める材料はありません。</p>`;
  onSingleClick("[data-main-ingredient]", (button) => addIngredient(button.dataset.mainIngredient));
  onClick("[data-expand-group]", (button) => {
    const group = button.dataset.expandGroup;
    state.expandedGroups.add(group);
    renderIngredientFilters(filteredRecipes());
    document.querySelectorAll(`[data-ingredient-group="${CSS.escape(group)}"] .chip`)[VISIBLE_INGREDIENTS]?.focus();
  });
  renderOrganizer();
}

function ingredientGroup({ group, items }) {
  // 残りが1つだけなら、開くボタンの代わりにその食材を出す。
  const showAll = state.expandedGroups.has(group) || items.length <= VISIBLE_INGREDIENTS + 1;
  const shown = showAll ? items : items.slice(0, VISIBLE_INGREDIENTS);
  const chips = shown.map(({ name, count }) => `<button class="chip" type="button" data-main-ingredient="${escapeHtml(name)}" aria-label="${escapeHtml(name)} ${count}件">${escapeHtml(name)} <span class="chip-count">${count}</span></button>`);
  if (!showAll) chips.push(`<button class="chip" type="button" data-expand-group="${escapeHtml(group)}" aria-label="${escapeHtml(group)}のほか${items.length - shown.length}種類を見る">ほか${items.length - shown.length}種類を見る</button>`);
  return `<div class="filter-group" data-ingredient-group="${escapeHtml(group)}"><h3>${escapeHtml(group)}</h3><div class="chips">${chips.join("")}</div></div>`;
}

// 別の引用元へ選び直せるよう、引用元以外の条件に合うレシピから選択肢を作る。
function renderSourceFilters() {
  const options = sourceOptions(filterRecipes(state.recipes, { ...state, source: "" }, state.ingredientIndex, state.sourceNames), state.sourceNames);
  $("#sourceFilterGroup").hidden = !options.some(({ key }) => key !== NO_URL);
  // 残りが1つだけなら、開くボタンの代わりにその引用元を出す。
  const showAll = state.allSourcesShown || options.length <= VISIBLE_SOURCES + 1;
  const shown = showAll ? options : options.filter(({ key }, index) => index < VISIBLE_SOURCES || key === state.source);
  const chips = shown.map(({ key, name, count }) => {
    const active = key === state.source;
    return `<button class="chip${active ? " active" : ""}" type="button" aria-pressed="${active}" data-source="${escapeHtml(key)}" aria-label="${escapeHtml(name)} ${count}件">${escapeHtml(name)} <span class="chip-count">${count}</span></button>`;
  });
  if (!showAll) chips.push(`<button class="chip" type="button" data-expand-sources aria-label="引用元のほか${options.length - shown.length}種類を見る">ほか${options.length - shown.length}種類を見る</button>`);
  $("#sourceFilters").innerHTML = chips.join("");
  onSingleClick("[data-source]", (button) => selectSource(button.dataset.source));
  onClick("[data-expand-sources]", () => {
    state.allSourcesShown = true;
    renderSourceFilters();
    document.querySelectorAll("[data-source]")[VISIBLE_SOURCES]?.focus();
  });
}

function categoryChip(value, label) {
  const active = state.category === value;
  return `<button class="chip${active ? " active" : ""}" type="button" aria-pressed="${active}" data-category="${escapeHtml(value)}">${escapeHtml(label)}</button>`;
}

function removeChip(value, attribute) {
  return `<button class="chip active" type="button" ${attribute}="${escapeHtml(value)}" aria-label="${escapeHtml(value)}の絞り込みを外す">${escapeHtml(value)} <span aria-hidden="true">×</span></button>`;
}

function renderOrganizer() {
  const { unorganized } = state.ingredientList;
  $("#ingredientOrganizer").hidden = !unorganized && !state.organizeMessage;
  $("#organizeButton").hidden = !unorganized;
  $("#organizeButton").setAttribute("aria-disabled", String(state.organizing));
  $("#organizeButton").textContent = state.organizing ? "整理しています…" : "食材名を整理する";
  $("#organizeStatus").textContent = state.organizeMessage
    || `まだ整理していない食材名が${unorganized}件あります。整理すると、書き方の違う同じ食材が1つにまとまります。AIの利用料が少しかかります。`;
}

async function organize() {
  if (state.organizing) return;
  state.organizing = true;
  const showProgress = (list) => {
    useIngredientList(list);
    saveConditions(browserStorage, state);
    state.organizeMessage = `整理しています。残り${list.unorganized}件です。`;
    keepFocus(renderSearch);
  };
  showProgress(state.ingredientList);
  try {
    const { unorganized } = await organizeIngredients(fetch, state.ingredientList, showProgress);
    state.organizeMessage = unorganized ? `${unorganized}件は整理できませんでした。時間をおいて、もう一度お試しください。` : "食材名を整理しました。";
  } catch (error) {
    state.organizeMessage = "食材名の整理が途中で止まりました。整理できた分は残っています。もう一度押すと、続きから整理します。";
    console.error(error);
  }
  state.organizing = false;
  keepFocus(renderOrganizer);
}

function renderList(recipes) {
  $("#resultCount").textContent = `${recipes.length}件のレシピ`;
  $("#recipeList").innerHTML = recipes.length ? recipes.map((recipe) => {
    const meta = [...(recipe.categories ?? []), ...(recipe.main_ingredients ?? []).slice(0, 2).map((item) => item.name)];
    const source = sourceLabel(recipe);
    return `<button class="recipe-card${recipe.id === (state.selectedId || state.viewedId) ? " selected" : ""}" type="button" data-recipe-id="${escapeHtml(recipe.id)}">
      <h3>${escapeHtml(recipe.title)}</h3>
      ${source ? `<p class="card-source">${escapeHtml(source)}</p>` : ""}
      <div class="card-meta">${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
    </button>`;
  }).join("") : `<p class="empty-detail">条件に合うレシピがありません。</p>`;
  document.querySelectorAll("[data-recipe-id]").forEach((button) => button.addEventListener("click", (event) => {
    // 1回目で画面が動くため、続けて押した2回目は別のレシピに当たることがある。
    if (event.detail > 1) return;
    openFromList(button.dataset.recipeId);
  }));
}

function sourceLabel(recipe) {
  const source = recipeSource(recipe);
  return displaySourceName(source, state.sourceNames) ?? (source.filename && `${source.filename}（ファイル）`);
}

function sourceLine(recipe) {
  const { url } = recipeSource(recipe);
  const label = sourceLabel(recipe);
  if (url) return `<a class="source-line" href="${escapeHtml(url)}" target="_blank" rel="noreferrer noopener">引用元：${escapeHtml(label)}&nbsp;<span aria-hidden="true">↗</span></a>`;
  return label ? `<p class="source-line">引用元：${escapeHtml(label)}</p>` : "";
}

function renderDetail() {
  const recipe = state.recipes.find((item) => item.id === state.selectedId);
  if (!recipe) {
    $("#recipeDetail").innerHTML = `<div class="empty-detail"><span class="empty-icon">🍳</span><h2>レシピを選んでください</h2><p>手元にある材料や料理名から探せます。</p></div>`;
    return;
  }
  const targetServings = recipe.servings ? (state.servings || recipe.servings) : null;
  const flags = recipe.review_flags ?? [];
  $("#recipeDetail").innerHTML = `<article>
    <div class="detail-actions">
      <button id="backToList" class="back-to-list" type="button">← レシピ一覧へ</button>
      <button id="wakeLockButton" class="wake-lock-button${screenWakeLock.requested ? " active" : ""}" type="button" aria-pressed="${screenWakeLock.requested}">${screenWakeLock.requested ? "画面を消さない：オン" : "画面を消さない"}</button>
      ${wakeLockMessage ? `<p class="wake-lock-message">${escapeHtml(wakeLockMessage)}</p>` : ""}
    </div>
    <header class="detail-header">
      <div class="detail-title-row">
        <div>
          <p class="detail-kicker">${escapeHtml((recipe.categories ?? []).join(" · ") || "RECIPE")}</p>
          <h2>${escapeHtml(recipe.title)}</h2>
        </div>
        <a class="edit-recipe-link" href="admin.html?recipe=${encodeURIComponent(recipe.id)}"><span aria-hidden="true">✎</span> 編集</a>
      </div>
      ${sourceLine(recipe)}
    </header>
    <div class="detail-body">
      ${flags.length ? `<p class="warning"><strong>要確認：</strong>${flags.map(escapeHtml).join(" / ")}</p>` : ""}
      <div class="detail-toolbar">
        ${recipe.servings ? `<div class="servings-control"><span>何人分？</span><button class="servings-step" type="button" data-servings-delta="-1" aria-label="人数を1人減らす">−</button><input id="servingsInput" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="30" value="${targetServings}" aria-label="人数"><button class="servings-step" type="button" data-servings-delta="1" aria-label="人数を1人増やす">＋</button><span>人</span><button class="servings-reset" type="button" id="resetServings">標準に戻す</button></div>` : `<span class="servings-note">人数換算なし（原文量）</span>`}
        <div class="detail-meta">${recipe.time_minutes ? `<span class="time-badge"><span aria-hidden="true">◷</span> 調理時間 <strong>${recipe.time_minutes}分</strong></span>` : ""}</div>
      </div>
      <section class="detail-section"><h3>材料</h3><ul class="ingredient-list">${(recipe.ingredients ?? []).map((ingredient) => `<li><span>${escapeHtml(ingredient.name)}</span><span class="ingredient-amount">${escapeHtml(displayAmount(ingredient, recipe, targetServings))}</span></li>`).join("")}</ul></section>
      <section class="detail-section"><h3>作り方</h3><p id="fixedAmounts" class="fixed-amounts" role="status">${escapeHtml(fixedAmountsNotice(recipe, targetServings))}</p><ol class="step-list">${(recipe.steps ?? []).map((step) => `<li><span class="step-number">${step.number}</span><span class="step-text">${stepHtml(step, recipe, targetServings)}</span></li>`).join("")}</ol></section>
      ${(recipe.notes ?? []).length ? `<section class="detail-section"><h3>メモ</h3><ul class="notes">${recipe.notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul></section>` : ""}
      ${(recipe.tags ?? []).length ? `<section class="detail-section"><div class="detail-tags">${recipe.tags.map((tag) => `<span class="detail-tag">${escapeHtml(tag)}</span>`).join("")}</div></section>` : ""}
    </div>
  </article>`;
  $("#backToList")?.addEventListener("click", returnToList);
  $("#wakeLockButton")?.addEventListener("click", toggleWakeLock);
  const servingsInput = $("#servingsInput");
  const amounts = [...document.querySelectorAll(".ingredient-amount")];
  const stepTexts = [...document.querySelectorAll(".step-text")];
  // 詳細全体を描き直すと、入力欄を離れるきっかけになったボタンが消えて押せなくなるため、分量だけを直す。
  const changeServings = (value) => {
    if (state.selectedId !== recipe.id) return;
    state.servings = Math.min(30, Math.max(1, value || recipe.servings));
    servingsInput.value = state.servings;
    (recipe.ingredients ?? []).forEach((ingredient, index) => { amounts[index].textContent = displayAmount(ingredient, recipe, state.servings); });
    (recipe.steps ?? []).forEach((step, index) => { stepTexts[index].innerHTML = stepHtml(step, recipe, state.servings); });
    $("#fixedAmounts").textContent = fixedAmountsNotice(recipe, state.servings);
  };
  const commitServings = () => changeServings(Number(servingsInput.value));
  servingsInput?.addEventListener("input", (event) => {
    state.servings = event.target.value === "" ? null : Math.min(30, Math.max(1, Number(event.target.value)));
  });
  servingsInput?.addEventListener("change", commitServings);
  servingsInput?.addEventListener("blur", commitServings);
  document.querySelectorAll("[data-servings-delta]").forEach((button) => button.addEventListener("click", () => {
    changeServings((Number(servingsInput.value) || recipe.servings) + Number(button.dataset.servingsDelta));
  }));
  $("#resetServings")?.addEventListener("click", () => changeServings(recipe.servings));
}

async function toggleWakeLock() {
  wakeLockMessage = "";
  try {
    if (screenWakeLock.requested) await screenWakeLock.disable();
    else if (!await screenWakeLock.enable()) wakeLockMessage = "この端末では画面消灯の防止を利用できません。";
  } catch (error) {
    screenWakeLock.requested = false;
    wakeLockMessage = "画面を消さない設定を有効にできませんでした。端末の設定をご確認ください。";
    console.error(error);
  }
  renderDetail();
}

// 一覧から開いた場合は履歴を1つ戻し、戻る操作で同じレシピへ戻らないようにする。
function returnToList(event) {
  if (history.state?.openedFromList) {
    // 続けて押されても、履歴を2つ戻さないようにする。
    event.currentTarget.disabled = true;
    history.back();
    return;
  }
  history.pushState({}, "", recipeUrl(window.location, ""));
  showList();
}

function showList() {
  screenWakeLock.disable().catch(console.error);
  wakeLockMessage = "";
  state.selectedId = "";
  state.servings = null;
  render();
  const viewedCard = $(".recipe-card.selected");
  if (state.listScroll !== null) window.scrollTo(0, state.listScroll);
  else if (viewedCard) viewedCard.scrollIntoView({ block: "center" });
  else window.scrollTo(0, 0);
  viewedCard?.focus({ preventScroll: true });
}

function selectRecipe(id) {
  const recipe = state.recipes.find((item) => item.id === id);
  if (!recipe) return false;
  state.selectedId = recipe.id;
  state.viewedId = recipe.id;
  state.servings = recipe.servings ?? null;
  render();
  showDetailTop();
  $("#recipeDetail").focus({ preventScroll: true });
  return true;
}

function showDetailTop() {
  const detail = $("#recipeDetail");
  const { top } = detail.getBoundingClientRect();
  if (top >= 0 && top < window.innerHeight / 2) return;
  detail.scrollIntoView({ block: "start" });
}

function openFromList(id) {
  if (id !== state.selectedId) {
    const openedFromList = !state.selectedId;
    state.listScroll = window.scrollY;
    history.pushState({ openedFromList, listScroll: state.listScroll }, "", recipeUrl(window.location, id));
  }
  selectRecipe(id);
}

function renderSearch() {
  const recipes = filteredRecipes();
  renderFilters(recipes);
  renderList(recipes);
}

function render() {
  document.body.classList.toggle("viewing-recipe", Boolean(state.selectedId));
  renderSearch();
  renderDetail();
}

function takeSavedNotice() {
  try {
    const savedRecipe = sessionStorage.getItem("recipeSaved");
    const deletedRecipe = sessionStorage.getItem("recipeDeleted");
    sessionStorage.removeItem("recipeSaved");
    sessionStorage.removeItem("recipeDeleted");
    if (savedRecipe) return `「${savedRecipe}」を保存しました`;
    return deletedRecipe ? `「${deletedRecipe}」を完全に削除しました` : "";
  } catch {
    return "";
  }
}

async function init() {
  // 一覧とレシピで画面の長さが違うため、表示位置はブラウザに任せず自分で戻す。
  history.scrollRestoration = "manual";
  Object.assign(state, loadConditions(browserStorage));
  $("#searchInput").value = state.query;
  clearable($("#searchInput"));
  try {
    // 食材リストを読めなくても、レシピに書かれた食材名のままで検索と閲覧を続ける。
    const [recipes, ingredientList] = await Promise.all([
      fetchRecipeIndex(fetch),
      fetchIngredientList(fetch).catch((error) => { console.error(error); return null; }),
    ]);
    state.recipes = recipes;
    state.sourceNames = sourceNames(recipes);
    useIngredientList(ingredientList ?? state.ingredientList);
    state.loaded = true;
    // 食材リストがないと、まとめた名前の条件が一時的に見つからなくなる。材料の条件は外さず、理由を伝える。
    $("#ingredientListNotice").hidden = Boolean(ingredientList);
    const options = filterOptions();
    if (!ingredientList) options.mainIngredients = state.mainIngredients;
    Object.assign(state, dropMissingOptions(state, options));
    saveConditions(browserStorage, state);
    const savedNotice = takeSavedNotice();
    if (savedNotice) {
      const notice = document.createElement("p");
      notice.className = "toast";
      notice.setAttribute("role", "status");
      notice.textContent = savedNotice;
      document.body.append(notice);
      setTimeout(() => notice.remove(), 4500);
    }
    $("#searchInput").addEventListener("input", (event) => changeConditions({ query: event.target.value }));
    $("#clearFilters").addEventListener("click", () => { $("#searchInput").value = ""; changeConditions(emptyConditions()); });
    $("#filterToggle").addEventListener("click", () => setFiltersOpen($("#filterPanel").hidden));
    $("#organizeButton").addEventListener("click", organize);
    state.listScroll = history.state?.listScroll ?? null;
    const requestedId = recipeIdFromLocation(window.location);
    if (!requestedId || !selectRecipe(requestedId)) {
      if (requestedId) history.replaceState({}, "", recipeUrl(window.location, ""));
      render();
      window.scrollTo(0, state.listScroll ?? 0);
    }
    // 読み込みを待つ間に入力された検索語は、利用者が条件を変えたものとして扱う。
    const typedQuery = $("#searchInput").value;
    if (typedQuery !== state.query) changeConditions({ query: typedQuery });
  } catch (error) {
    document.body.classList.add("load-failed");
    $("#recipeDetail").innerHTML = `<div class="empty-detail"><h2>レシピを読み込めませんでした</h2><p>HTTPサーバー経由で web/ を開いてください。</p></div>`;
    console.error(error);
  }
}

window.addEventListener("popstate", () => {
  // 読み込みが終わるまではレシピの有無が分からない。終わったときに、その時点のURLを表示する。
  if (!state.loaded) return;
  const recipeId = recipeIdFromLocation(window.location);
  if (!recipeId) {
    showList();
    return;
  }
  // 別のレシピから戻ったときは、そのレシピを開いた時点の一覧の位置に合わせる。
  // 一覧から進んだときは、今の一覧の位置をそのレシピの履歴にも残す。
  if (state.selectedId) state.listScroll = history.state?.listScroll ?? null;
  else {
    state.listScroll = window.scrollY;
    history.replaceState({ ...history.state, listScroll: state.listScroll }, "");
  }
  if (!selectRecipe(recipeId)) {
    history.replaceState({}, "", recipeUrl(window.location, ""));
    showList();
  }
});

// ページを読み直すと覚えた位置が消えるため、一覧の履歴に残しておく。
// 再読み込みでは、ページを離れるときの保存が残らない。そのため、スクロールが止まったときにも保存する。
function rememberListScroll() {
  if (state.loaded && !state.selectedId) history.replaceState({ ...history.state, listScroll: window.scrollY }, "");
}
let scrollTimer;
window.addEventListener("scroll", () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(rememberListScroll, 200);
}, { passive: true });
window.addEventListener("pagehide", rememberListScroll);

document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !state.selectedId) return;
  try { await screenWakeLock.reacquire(); }
  catch (error) { console.error(error); }
  renderDetail();
});

init();
