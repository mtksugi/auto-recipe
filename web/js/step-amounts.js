import { displayAmount, escapeHtml, parseNumber, scaledAmount } from "./recipe.js";

// 手順の文中の分量。「大さじ2」のように単位が前に付くものと、「200ml」のように後ろに付くものがある。
const NUMBER = "[\\d０-９½¼¾⅓⅔](?:[\\d０-９½¼¾⅓⅔./／と]*[\\d０-９½¼¾⅓⅔])?";
const RANGE = `${NUMBER}(?:\\s*[〜～]\\s*${NUMBER})?`;
const WRITTEN = new RegExp(`(?:大さじ|小さじ|カップ)\\s*${RANGE}|${RANGE}\\s*(?:kg|g|ml|cc|L|カップ|合)(?![a-zA-Z])`, "g");

function plainNumber(value) {
  return value
    .replace(/(\d)([½¼¾⅓⅔])/g, "$1と$2")
    .normalize("NFKC")
    .replace(/⁄/g, "/");
}

function scaledText(text, factor) {
  return text.replace(new RegExp(RANGE), (amount) => scaledAmount(plainNumber(amount), factor).replace(/^約(.*)〜約/, "約$1〜"));
}

function servingsFactor(recipe, servings) {
  return recipe.servings && servings ? servings / recipe.servings : 1;
}

/** 文が変わって位置がずれた印や、なくなった材料を指す印は使わない。 */
function usableMarks(step, recipe) {
  if (step.amounts_off) return [];
  const ids = new Set((recipe.ingredients ?? []).map((item) => item.id));
  let end = 0;
  return (step.amounts ?? [])
    .filter((mark) => step.text.startsWith(mark.text, mark.start) && mark.ingredient_refs.some((id) => ids.has(id)))
    .sort((a, b) => a.start - b.start)
    .filter((mark) => {
      if (mark.start < end) return false;
      end = mark.start + mark.text.length;
      return true;
    });
}

function ingredientLabel(ingredient, mark, factor) {
  const share = parseNumber(ingredient.amount) == null ? null : parseNumber(mark.share);
  const scale = (ingredient.scalable ? factor : 1) * (share ?? 1);
  const amount = displayAmount({ ...ingredient, scalable: true }, { servings: 1 }, scale);
  // 「少々」や「適量」は、分けて使っても量の言い方が変わらない。
  if (!/\d/.test(ingredient.amount ?? "")) return amount;
  if (mark.use === "part") return `${amount}の一部`;
  if (mark.use === "rest") return "残り全部";
  return amount;
}

function addedText(mark, recipe, factor) {
  const items = mark.ingredient_refs
    .map((id) => recipe.ingredients.find((item) => item.id === id))
    .filter(Boolean);
  const labels = items.map((item) => {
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
      const ingredient = recipe.ingredients.find((item) => mark.ingredient_refs.includes(item.id));
      if (!ingredient.scalable || factor === 1) continue;
      const text = scaledText(mark.text, factor);
      segments.push({ text: step.text.slice(position, mark.start), changed: false }, { text, changed: text !== mark.text });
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

/** 文中の分量のうち、人数に連動しないもの。「1個30gずつ」のような1つあたりの量は、人数で変わらないので含めない。 */
function fixedAmounts(step, recipe) {
  const marks = usableMarks(step, recipe).filter((mark) => mark.use === "written");
  return [...step.text.matchAll(WRITTEN)]
    .filter((match) => !/^\s*ずつ/.test(step.text.slice(match.index + match[0].length)))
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
