import { displayAmount, escapeHtml, parseNumber, scaledAmount } from "./recipe.js";

// 注意文で探す、手順の文中の分量。「1個」「2枚」は人数で変わらない使い方が多いため、重さ、容量、さじ、カップ、合だけを探す。
const NUMBER = "[\\d０-９½¼¾⅓⅔](?:[\\d０-９½¼¾⅓⅔.．/／と]*[\\d０-９½¼¾⅓⅔])?";
const RANGE = `${NUMBER}(?:\\s*[〜～]\\s*${NUMBER})?`;
const UNITS = "kg|g|ｇ|グラム|ml|mL|ｍｌ|㎖|cc|dl|L|l|リットル|カップ|合(?!わ|炊)";
const WRITTEN = new RegExp(`(?:大さじ|小さじ|カップ)\\s*${RANGE}|${RANGE}\\s*(?:${UNITS})(?![a-zA-Z])`, "g");
// 1つあたりの量と、器具の大きさは人数で変わらない。
const PER_ITEM_BEFORE = /(?:1|１|一)(?:個|枚|本|切れ|人)(?:分|あたり|当たり)?(?:を|が|は)?約?\s*$/;
const FIXED_AFTER = /^\s*(?:(?:くらい|ぐらい|ほど|程度)?ずつ|の(?:鍋|フライパン|ボウル|容器|型|計量))/;

function plainNumber(value) {
  return value
    .replace(/([\d０-９])([½¼¾⅓⅔])/g, "$1と$2")
    .normalize("NFKC")
    .replace(/⁄/g, "/");
}

/** 文中の分量を人数に合わせる。語の全体を1つの分量として読めないときは、誤った数字を出さないようnullを返す。 */
function scaledText(text, factor) {
  const parts = plainNumber(text).match(/^(約?)((?:大さじ|小さじ|カップ)?\s*約?)([\d./と\s]+?(?:\s*[〜~-]\s*[\d./と\s]+?)?)(\s*[^\d\s半()、。,と〜~-]*)$/);
  if (!parts) return null;
  const [, about, prefix, number, unit] = parts;
  const range = number.split(/[〜~-]/).map((value) => value.trim());
  if (range.some((value) => parseNumber(value) == null)) return null;
  if (factor === 1) return text;
  const scaled = scaledAmount(range.join("〜"), factor);
  const hasAbout = Boolean(about) || prefix.includes("約");
  return `${prefix.replace("約", "")}${hasAbout && !scaled.startsWith("約") ? "約" : ""}${scaled}${unit}`;
}

function servingsFactor(recipe, servings) {
  return recipe.servings && servings ? servings / recipe.servings : 1;
}

function markedIngredients(mark, recipe) {
  return mark.ingredient_refs.map((id) => recipe.ingredients.find((item) => item.id === id)).filter(Boolean);
}

/** 割合を計算できないときは、全量を誤って示さないよう、分量を添えない。 */
function canShare(mark, recipe) {
  if (mark.share == null) return true;
  const share = parseNumber(mark.share);
  return share > 0 && share <= 1
    && markedIngredients(mark, recipe).every((item) => scaledAmount(item.amount, 2) !== item.amount);
}

/** 文が変わって位置がずれた印や、なくなった材料を指す印は使わない。 */
function usableMarks(step, recipe) {
  if (step.amounts_off) return [];
  const ids = new Set((recipe.ingredients ?? []).map((item) => item.id));
  let end = 0;
  return (step.amounts ?? [])
    .filter((mark) => mark.text && step.text.startsWith(mark.text, mark.start) && mark.ingredient_refs.some((id) => ids.has(id)))
    .filter((mark) => mark.use === "written" ? scaledText(mark.text, 1) != null : canShare(mark, recipe))
    .sort((a, b) => a.start - b.start)
    .filter((mark) => {
      if (mark.start < end) return false;
      end = mark.start + mark.text.length;
      return true;
    });
}

function ingredientLabel(ingredient, mark, factor) {
  const scale = (ingredient.scalable ? factor : 1) * (parseNumber(mark.share) ?? 1);
  const amount = displayAmount({ ...ingredient, scalable: true }, { servings: 1 }, scale);
  // 「少々」や「適量」は、分けて使っても量の言い方が変わらない。
  if (!/\d/.test(ingredient.amount ?? "")) return amount;
  if (mark.use === "part") return `${amount}の一部`;
  if (mark.use === "rest") return "残り全部";
  return amount;
}

function addedText(mark, recipe, factor) {
  const labels = markedIngredients(mark, recipe).map((item) => {
    const label = ingredientLabel(item, mark, factor);
    if (mark.ingredient_refs.length === 1) return label;
    return `${item.name}${/^[\d約]/.test(label) ? " " : ""}${label}`;
  });
  return `（${labels.join("、")}）`;
}

/** 手順の文に材料欄の分量を添え、文中の分量を人数に合わせる。changedは、人数に合わせて変えた部分。 */
export function stepSegments(step, recipe, servings) {
  const factor = servingsFactor(recipe, servings);
  const segments = [];
  let position = 0;
  for (const mark of usableMarks(step, recipe)) {
    const end = mark.start + mark.text.length;
    if (mark.use === "written") {
      if (!markedIngredients(mark, recipe)[0].scalable || factor === 1) continue;
      const before = step.text.slice(position, mark.start);
      const text = scaledText(mark.text, factor).replace(before.endsWith("約") ? /^約/ : "", "");
      segments.push({ text: before, changed: false }, { text, changed: true });
    } else {
      const text = addedText(mark, recipe, factor);
      segments.push({ text: step.text.slice(position, end), changed: false }, { text, changed: text !== addedText(mark, recipe, 1) });
    }
    position = end;
  }
  segments.push({ text: step.text.slice(position), changed: false });
  return segments.filter((segment) => segment.text);
}

export function stepHtml(step, recipe, servings) {
  return stepSegments(step, recipe, servings)
    .map(({ text, changed }) => changed ? `<strong>${escapeHtml(text)}</strong>` : escapeHtml(text))
    .join("");
}

/** 文中の分量のうち、人数に連動しないもの。 */
function fixedAmounts(step, recipe) {
  const marks = usableMarks(step, recipe).filter((mark) => mark.use === "written");
  return [...step.text.matchAll(WRITTEN)]
    .filter((match) => !PER_ITEM_BEFORE.test(step.text.slice(0, match.index)) && !FIXED_AFTER.test(step.text.slice(match.index + match[0].length)))
    .filter((match) => !marks.some((mark) => mark.start < match.index + match[0].length && match.index < mark.start + mark.text.length))
    .map((match) => match[0]);
}

/** 人数を変えたとき、手順に元の人数の分量が残っていれば知らせる文。 */
export function fixedAmountsNotice(recipe, servings) {
  if (servingsFactor(recipe, servings) === 1) return "";
  const steps = recipe.steps ?? [];
  const fixed = steps.flatMap((step) => fixedAmounts(step, recipe).map((amount) => `手順${step.number}の「${amount}」`));
  if (!fixed.length) return "";
  if (!steps.some((step) => usableMarks(step, recipe).length)) return `手順に書かれた分量は、元の${recipe.servings}人分のままです。`;
  return `${fixed.join("、")}は、元の${recipe.servings}人分のままです。`;
}
