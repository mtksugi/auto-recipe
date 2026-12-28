import { dropStaleAmounts, updateIngredient, updateSource, updateStep } from "./admin-model.js";
import { clearable } from "./clear-button.js";
import { configureEditNavigation } from "./admin-edit.js";
import { recipeViewerUrl } from "./navigation.js";
import { saveRecipeAndRedirect } from "./admin-save.js";
import { backupReport, checkBackup, conversionLimit, conversionReport, convertRecipes, countUnmarked } from "./step-conversion.js";
import { stepSegments, unmarkedIngredients } from "./step-amounts.js";

const $ = (selector) => document.querySelector(selector);
const AMOUNTS_LABEL = "分量を添え、人数に合わせる";
let candidate = null;
let editingRecipeId = "";
let deletingRecipe = false;
let saving = false;

const importState = { method: "url", loading: false };
const importTabs = [$("#urlTab"), $("#fileTab")];

function setImportMethod(method, focus = false) {
  if (importState.loading) return;
  importState.method = method;
  const urlSelected = method === "url";
  $("#urlPanel").hidden = !urlSelected;
  $("#filePanel").hidden = urlSelected;
  importTabs.forEach((tab) => {
    const selected = tab.id === (urlSelected ? "urlTab" : "fileTab");
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  if (focus) $(urlSelected ? "#urlInput" : "#fileInput").focus();
}

// 読み取りが終わると編集欄が入れ替わり、保存中の変更は保存に反映されないため、その間は操作を止める。
function lockEditor() {
  $("#recipeForm").inert = saving || importState.loading;
  ["#importCard", "#dangerZone"].forEach((selector) => { $(selector).inert = saving; });
}

function setImportLoading(loading) {
  importState.loading = loading;
  $("#importForm").setAttribute("aria-busy", String(loading));
  $("#loadingStatus").hidden = !loading;
  lockEditor();
  $("#importButton").disabled = loading;
  $("#importButton").textContent = loading ? "読み取り中…" : "レシピを取り込む";
  [$("#urlInput"), $("#fileInput"), ...importTabs].forEach((control) => { control.disabled = loading; });
}

importTabs.forEach((tab, index) => {
  tab.addEventListener("click", () => setImportMethod(tab.id === "urlTab" ? "url" : "file", true));
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const next = importTabs[index === 0 ? 1 : 0];
    setImportMethod(next.id === "urlTab" ? "url" : "file", true);
    next.focus();
  });
});

function setStatus(message, error = false) { const el = $("#status"); el.textContent = message; el.classList.toggle("error", error); }
function rowInput(value = "", placeholder = "") { const input = document.createElement("input"); input.value = value ?? ""; input.placeholder = placeholder; return clearable(input); }

function renderEditor(recipe) {
  candidate = structuredClone(recipe);
  $("#editor").hidden = false;
  $("#recipeId").value = recipe.id ?? "";
  $("#titleInput").value = recipe.title ?? "";
  $("#servingsInput").value = recipe.servings ?? "";
  $("#timeInput").value = recipe.time_minutes ?? "";
  $("#tagsInput").value = (recipe.tags ?? []).join(", ");
  $("#notesInput").value = (recipe.notes ?? []).join("\n");
  $("#sourceSiteInput").value = recipe.source?.site ?? "";
  $("#sourceUrlInput").value = recipe.source?.url ?? "";
  renderIngredients(recipe.ingredients ?? []);
  renderSteps(recipe.steps ?? []);
  renderStepAmounts();
  $("#editor").scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadRecipeForEditing() {
  editingRecipeId = configureEditNavigation(window.location, {
    importCard: $("#importCard"),
    cancelEdit: $("#cancelEdit"),
    headerReturnLink: $("#headerReturnLink"),
  });
  if (!editingRecipeId) return;
  try {
    const response = await fetch("/data/recipes.json", { cache: "no-store" });
    if (!response.ok) throw new Error("レシピ一覧を取得できませんでした");
    const recipes = await response.json();
    const recipe = recipes.find((item) => item.id === editingRecipeId);
    if (!recipe) throw new Error("編集するレシピが見つかりません");
    document.title = `${recipe.title}を編集 | auto-recipe`;
    $("#pageTitle").textContent = "レシピを編集";
    $("#editorTitle").textContent = "保存済みレシピを編集";
    $("#editorHelp").textContent = "変更内容を確認して保存してください";
    $("#dangerZone").hidden = false;
    renderEditor(recipe);
  } catch (error) {
    $("#importCard").hidden = false;
    setStatus(error.message, true);
  }
}

function renderIngredients(items) {
  const root = $("#ingredientsEditor"); root.innerHTML = "";
  items.forEach((item) => {
    const row = document.createElement("div"); row.className = "ingredient-row"; row.dataset.id = item.id ?? "";
    row.append(rowInput(item.name, "材料名"), rowInput(item.amount, "分量"), rowInput(item.unit, "単位"));
    const label = document.createElement("label"); const check = document.createElement("input"); check.type = "checkbox"; check.checked = item.scalable !== false; label.append(check, "換算"); row.append(label);
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "remove-button"; remove.textContent = "削除"; remove.addEventListener("click", () => { row.remove(); renderStepAmounts(); }); row.append(remove); root.append(row);
  });
}

function renderSteps(items) {
  const root = $("#stepsEditor"); root.innerHTML = "";
  items.forEach((item, index) => {
    appendStepRow(root, item, index);
  });
}

function appendStepRow(root, item, originalIndex) {
  const row = document.createElement("div"); row.className = "step-row"; row.dataset.originalIndex = originalIndex;
  const number = document.createElement("span"); number.className = "step-number";
  const text = document.createElement("textarea"); text.rows = 2; text.value = item.text ?? "";
  const remove = document.createElement("button"); remove.type = "button"; remove.className = "remove-button"; remove.textContent = "削除"; remove.addEventListener("click", () => { row.remove(); renderStepAmounts(); });
  const amounts = document.createElement("div"); amounts.className = "step-amounts";
  const label = document.createElement("label"); const check = document.createElement("input"); check.type = "checkbox"; check.checked = !item.amounts_off; label.append(check, AMOUNTS_LABEL);
  const preview = document.createElement("p"); preview.className = "step-preview";
  amounts.append(label, preview);
  row.append(number, clearable(text), remove, amounts); root.append(row);
}

/** 手順の番号と、保存したあとの表示を、今の入力に合わせる。 */
function renderStepAmounts() {
  const recipe = collectRecipe();
  const steps = [...recipe.steps];
  document.querySelectorAll("#stepsEditor .step-row").forEach((row, index) => {
    const text = row.querySelector("textarea");
    row.querySelector(".step-number").textContent = index + 1;
    text.setAttribute("aria-label", `手順${index + 1}`);
    row.querySelector('input[type="checkbox"]').setAttribute("aria-label", `手順${index + 1}: ${AMOUNTS_LABEL}`);
    const step = text.value.trim() ? steps.shift() : null;
    const shown = step ? stepSegments(step, recipe, recipe.servings).map((segment) => segment.text).join("") : "";
    row.querySelector(".step-preview").textContent = shown === (step?.text ?? "") ? "" : `表示: ${shown}`;
  });
  $("#amountsHelp").textContent = amountsHelp(recipe);
}

function amountsHelp(recipe) {
  if (needsMarking(recipe)) {
    return needsMarking(candidate)
      ? "保存するときに、材料欄の分量を手順に添えます。"
      : "材料か手順を変えたため、保存するときに分量を添え直します。";
  }
  const unmarked = unmarkedIngredients(recipe).map((item) => item.name);
  return unmarked.length ? `手順に分量を添えていない材料: ${unmarked.join("、")}` : "";
}

function needsMarking(recipe) {
  return (recipe.steps ?? []).some((step) => !step.amounts);
}

function collectRecipe() {
  const recipe = structuredClone(candidate ?? {});
  recipe.id = $("#recipeId").value || recipe.id;
  recipe.title = $("#titleInput").value.trim();
  recipe.servings = $("#servingsInput").value ? Number($("#servingsInput").value) : null;
  recipe.time_minutes = $("#timeInput").value ? Number($("#timeInput").value) : null;
  recipe.tags = $("#tagsInput").value.split(",").map((x) => x.trim()).filter(Boolean);
  recipe.notes = $("#notesInput").value.split("\n").map((x) => x.trim()).filter(Boolean);
  recipe.source = updateSource(candidate?.source, {
    site: $("#sourceSiteInput").value.trim(),
    url: $("#sourceUrlInput").value.trim(),
  });
  recipe.ingredients = [...document.querySelectorAll("#ingredientsEditor .ingredient-row")].map((row, index) => {
    const inputs = row.querySelectorAll("input");
    const original = (candidate?.ingredients ?? []).find((item) => item.id === row.dataset.id);
    return updateIngredient(original, {
      name: inputs[0].value.trim(),
      amount: inputs[1].value.trim(),
      unit: inputs[2].value.trim(),
      scalable: row.querySelector('input[type="checkbox"]').checked,
    }, row.dataset.id || `ingredient_${index + 1}`);
  }).filter((item) => item.name);
  recipe.steps = [...document.querySelectorAll("#stepsEditor .step-row")].map((row, index) => {
    const original = (candidate?.steps ?? [])[Number(row.dataset.originalIndex)];
    return updateStep(original, {
      text: row.querySelector("textarea").value.trim(),
      amountsOff: !row.querySelector('input[type="checkbox"]').checked,
    }, index + 1);
  }).filter((item) => item.text);
  return dropStaleAmounts(candidate, recipe);
}

$("#importForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  setStatus("");
  setImportLoading(true);
  try {
    const url = $("#urlInput").value.trim(); const file = $("#fileInput").files[0]; const payload = {};
    if (importState.method === "url" && url) payload.url = url;
    else if (importState.method === "file" && file) {
      if (file.size > 15 * 1024 * 1024) throw new Error("ファイルは15MB以下にしてください");
      payload.filename = file.name; payload.mime = file.type || "application/octet-stream"; payload.data = (await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]); reader.onerror = reject; reader.readAsDataURL(file); })); }
    else throw new Error(importState.method === "url" ? "URLを入力してください" : "ファイルを選択してください");
    const response = await fetch("/api/normalize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const data = await response.json(); if (!response.ok) throw new Error(data.error || "レシピを読み取れませんでした");
    renderEditor(data.recipe); setStatus("内容を読み取りました。確認して保存してください。");
  } catch (error) { setStatus(`${error.message} 入力内容を確認して、もう一度お試しください。`, true); }
  finally { setImportLoading(false); }
});

$("#addIngredient").addEventListener("click", () => renderIngredients([...collectRecipe().ingredients, { id: `ingredient_${Date.now()}`, name: "", amount: null, unit: null, scalable: true }]));
$("#addStep").addEventListener("click", () => {
  const root = $("#stepsEditor");
  appendStepRow(root, { text: "" }, -1);
  renderStepAmounts();
});
$("#recipeForm").addEventListener("input", renderStepAmounts);

function setSaving(value) {
  saving = value;
  lockEditor();
  $("#recipeForm").setAttribute("aria-busy", String(saving));
  if (!saving) $("#saveStatus").textContent = "";
}

// 保存したあとにブラウザで戻ると、止めたままの画面が再び表示されることがある。
window.addEventListener("pageshow", (event) => { if (event.persisted) setSaving(false); });

$("#recipeForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("#saveError").textContent = "";
  setSaving(true);
  try {
    const recipe = collectRecipe();
    $("#saveStatus").textContent = needsMarking(recipe)
      ? "保存中です。手順に分量を添えるため、数十秒かかることがあります。"
      : "保存中です。";
    await saveRecipeAndRedirect(recipe, {
      fetcher: fetch,
      storage: sessionStorage,
      navigate: (url) => { window.location.href = url; },
    });
  } catch (error) {
    setSaving(false);
    $("#saveError").textContent = error.message;
    event.submitter?.focus();
  }
});

async function showConversion() {
  const unmarked = await countUnmarked(fetch);
  $("#conversionCount").textContent = unmarked
    ? `手順に分量を添えていないレシピが${unmarked}件あります。`
    : "手順に分量を添えていないレシピはありません。";
  $(".conversion-actions").hidden = !unmarked;
  $("#convertTrial").hidden = unmarked <= conversionLimit(unmarked, true);
  if (unmarked) $("#conversionCard").hidden = false;
  return unmarked;
}

function conversionStatus(...lines) {
  $("#conversionStatus").replaceChildren(...lines.map((line) => Object.assign(document.createElement("p"), { textContent: line })));
}

function appendConverted(converted) {
  const list = $("#convertedList");
  // 変換中に開いたリンクの操作位置を失わないよう、増えた分だけを足す。
  list.append(...converted.slice(list.children.length).map(({ id, title }) => {
    const row = document.createElement("li");
    row.append(Object.assign(document.createElement("a"), { href: recipeViewerUrl(id), textContent: title, target: "_blank" }));
    return row;
  }));
}

let postponed = [];
let resultLines = [];
let interrupted = false;

async function reportCheck() {
  $("#recheckBackup").hidden = true;
  conversionStatus(...resultLines, "変換前の控えと照らし合わせています。");
  const check = await checkBackup(fetch);
  conversionStatus(...resultLines, ...backupReport(check));
  // 途切れた変換は、照らし合わせたあとに保存が終わることもあるため、確かめ直せるようにしておく。
  $("#recheckBackup").hidden = Boolean(check) && !interrupted;
}

function disableConversionCard(disabled) {
  [$("#convertTrial"), $("#convertAll"), $("#recheckBackup")].forEach((item) => { item.disabled = disabled; });
}

async function convert(button, trial) {
  disableConversionCard(true);
  $("#recheckBackup").hidden = true;
  $("#convertedList").replaceChildren();
  try {
    const limit = conversionLimit(await countUnmarked(fetch), trial);
    conversionStatus(`変換しています。0/${limit}件`);
    const result = await convertRecipes(fetch, limit, postponed, (converted, failed) => {
      conversionStatus(`変換しています。${converted.length + failed.length}/${limit}件。この画面を閉じると途中で止まります。`);
      appendConverted(converted);
    });
    postponed = result.failed.map(({ id }) => id);
    resultLines = conversionReport(result);
    interrupted = false;
  } catch (error) {
    console.error(error);
    interrupted = true;
    resultLines = ["変換が途中で止まりました。終わった分は保存しています。残りがあれば、変換のボタンをもう一度押すと続きから変換します。"];
  }
  // 応答だけが途切れて、変換は終わっていることもあるため、止まったときも照らし合わせる。
  await reportCheck();
  await showConversion().catch(console.error);
  disableConversionCard(false);
  // 押したボタンがなくなったら、結果の文へ操作位置を移す。
  (button.offsetParent ? button : $("#conversionStatus")).focus();
}

$("#convertTrial").addEventListener("click", (event) => convert(event.currentTarget, true));
$("#convertAll").addEventListener("click", (event) => convert(event.currentTarget, false));
$("#recheckBackup").addEventListener("click", async () => {
  disableConversionCard(true);
  await reportCheck();
  await showConversion().catch(console.error);
  disableConversionCard(false);
  $("#conversionStatus").focus();
});

$("#deleteRecipe").addEventListener("click", async () => {
  if (!candidate || !editingRecipeId) return;
  const title = $("#titleInput").value.trim() || candidate.title;
  $("#deleteDialogDescription").textContent = `「${title}」を完全に削除します。`;
  $("#deleteDialog").showModal();
  $("#cancelDelete").focus();
});

$("#deleteDialog").addEventListener("cancel", (event) => {
  if (deletingRecipe) event.preventDefault();
});

$("#confirmDelete").addEventListener("click", async () => {
  if (!candidate || !editingRecipeId || deletingRecipe) return;
  deletingRecipe = true;
  $("#confirmDelete").disabled = true;
  $("#cancelDelete").disabled = true;
  $("#saveError").textContent = "";
  setStatus("削除中です。");
  try {
    const response = await fetch(`/api/recipes/${encodeURIComponent(editingRecipeId)}`, { method: "DELETE" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "削除に失敗しました");
    sessionStorage.setItem("recipeDeleted", candidate.title);
    window.location.href = "/";
  } catch (error) {
    $("#deleteDialog").close();
    setStatus("削除できませんでした。", true);
    $("#saveError").textContent = error.message;
  } finally {
    deletingRecipe = false;
    $("#confirmDelete").disabled = false;
    $("#cancelDelete").disabled = false;
  }
});

document.querySelectorAll("input:not([type=hidden], [type=file]), textarea").forEach(clearable);
loadRecipeForEditing();
if (!editingRecipeId) showConversion().catch(console.error);
