import {
  canonicalMainIngredient,
  displayAmount,
  escapeHtml,
  filterRecipes,
  resolveSelection,
  safeHttpUrl,
  uniqueValues,
} from "./recipe.js";
import { recipeIdFromLocation, recipeUrl } from "./navigation.js";
import { dropMissingOptions, emptyConditions, loadConditions, saveConditions } from "./search-conditions.js";
import { fixedAmountsNotice, stepHtml } from "./step-amounts.js";
import { fetchRecipeIndex } from "./viewer-data.js";
import { ScreenWakeLock } from "./wake-lock.js";

const state = {
  recipes: [],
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
  return filterRecipes(state.recipes, state);
}

function filterOptions() {
  return {
    categories: uniqueValues(state.recipes.flatMap((recipe) => recipe.categories ?? [])),
    mainIngredients: uniqueValues(state.recipes.flatMap((recipe) => (recipe.main_ingredients ?? []).map((item) => canonicalMainIngredient(item.name)))),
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
  $("#filterToggle").textContent = open ? "絞り込みを閉じる" : "カテゴリ・材料で絞り込む";
}

function changeFilter(changes) {
  setFiltersOpen(false);
  changeConditions(changes);
  // 押したボタンは消えるため、キーボードの操作位置を絞り込みのボタンへ移す。
  $("#filterToggle").focus();
}

function renderFilters() {
  const { categories, mainIngredients } = filterOptions();
  $("#categoryFilters").innerHTML = [chip("", "すべて", state.category === "", "category"), ...categories.map((value) => chip(value, value, state.category === value, "category"))].join("");
  $("#ingredientFilters").innerHTML = [chip("", "すべて", state.mainIngredient === "", "mainIngredient"), ...mainIngredients.map((value) => chip(value, value, state.mainIngredient === value, "mainIngredient"))].join("");
  $("#activeFilters").innerHTML = ["category", "mainIngredient"].filter((kind) => state[kind])
    .map((kind) => `<button class="chip active" type="button" data-remove-filter="${kind}" aria-label="${escapeHtml(state[kind])}の絞り込みを外す">${escapeHtml(state[kind])} <span aria-hidden="true">×</span></button>`).join("");
  document.querySelectorAll("[data-category]").forEach((button) => button.addEventListener("click", () => changeFilter({ category: button.dataset.category })));
  document.querySelectorAll("[data-main-ingredient]").forEach((button) => button.addEventListener("click", () => changeFilter({ mainIngredient: button.dataset.mainIngredient })));
  document.querySelectorAll("[data-remove-filter]").forEach((button) => button.addEventListener("click", () => changeFilter({ [button.dataset.removeFilter]: "" })));
}

function chip(value, label, active, kind) {
  const attribute = kind === "mainIngredient" ? `data-main-ingredient="${escapeHtml(value)}"` : `data-category="${escapeHtml(value)}"`;
  return `<button class="chip${active ? " active" : ""}" type="button" aria-pressed="${active}" ${attribute}>${escapeHtml(label)}</button>`;
}

function renderList(recipes) {
  $("#resultCount").textContent = `${recipes.length}件のレシピ`;
  $("#recipeList").innerHTML = recipes.length ? recipes.map((recipe) => {
    const meta = [...(recipe.categories ?? []), ...(recipe.main_ingredients ?? []).slice(0, 2).map((item) => item.name)];
    return `<button class="recipe-card${recipe.id === (state.selectedId || state.viewedId) ? " selected" : ""}" type="button" data-recipe-id="${escapeHtml(recipe.id)}">
      <h3>${escapeHtml(recipe.title)}</h3>
      <div class="card-meta">${meta.map((item) => `<span>${escapeHtml(item)}</span>`).join("")}</div>
    </button>`;
  }).join("") : `<p class="empty-detail">条件に合うレシピがありません。</p>`;
  document.querySelectorAll("[data-recipe-id]").forEach((button) => button.addEventListener("click", (event) => {
    // 1回目で画面が動くため、続けて押した2回目は別のレシピに当たることがある。
    if (event.detail > 1) return;
    openFromList(button.dataset.recipeId);
  }));
}

function renderDetail() {
  const recipe = state.recipes.find((item) => item.id === state.selectedId);
  if (!recipe) {
    $("#recipeDetail").innerHTML = `<div class="empty-detail"><span class="empty-icon">🍳</span><h2>レシピを選んでください</h2><p>手元にある材料や料理名から探せます。</p></div>`;
    return;
  }
  const targetServings = recipe.servings ? (state.servings || recipe.servings) : null;
  const flags = recipe.review_flags ?? [];
  const sourceUrl = safeHttpUrl(recipe.source?.url);
  const source = sourceUrl ? `<a class="source-link" href="${escapeHtml(sourceUrl)}" target="_blank" rel="noreferrer noopener">元ソースを開く</a>` : "";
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
    </header>
    <div class="detail-body">
      ${flags.length ? `<p class="warning"><strong>要確認：</strong>${flags.map(escapeHtml).join(" / ")}</p>` : ""}
      <div class="detail-toolbar">
        ${recipe.servings ? `<div class="servings-control"><span>何人分？</span><button class="servings-step" type="button" data-servings-delta="-1" aria-label="人数を1人減らす">−</button><input id="servingsInput" type="number" inputmode="numeric" pattern="[0-9]*" min="1" max="30" value="${targetServings}" aria-label="人数"><button class="servings-step" type="button" data-servings-delta="1" aria-label="人数を1人増やす">＋</button><span>人</span><button class="servings-reset" type="button" id="resetServings">標準に戻す</button></div>` : `<span class="servings-note">人数換算なし（原文量）</span>`}
        <div class="detail-meta">${recipe.time_minutes ? `<span class="time-badge"><span aria-hidden="true">◷</span> 調理時間 <strong>${recipe.time_minutes}分</strong></span>` : ""}${source}</div>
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

function render() {
  document.body.classList.toggle("viewing-recipe", Boolean(state.selectedId));
  renderFilters();
  renderList(filteredRecipes());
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
  try {
    state.recipes = await fetchRecipeIndex(fetch);
    state.loaded = true;
    Object.assign(state, dropMissingOptions(state, filterOptions()));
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
