import { displayAmount, escapeHtml, parseNumber, scaledAmount } from "./recipe.js";

const DIGIT = "\\d０-９¼-¾⅐-⅞";
// 注意文で探す、手順の文中の分量。「1個」「2枚」は人数で変わらない使い方が多いため、材料名の直後にある場合だけ探す。
const NUMBER = `[${DIGIT}](?:[${DIGIT}.．/／と]*[${DIGIT}])?`;
const RANGE = `${NUMBER}(?:\\s*[〜～]\\s*${NUMBER})?`;
export const UNITS = "kg|㎏|g|ｇ|グラム|ml|mL|ｍｌ|㎖|cc|dl|L|l|ℓ|リットル|カップ|合(?!わ|炊)";
const WRITTEN = new RegExp(`(?:大さじ|小さじ|カップ)\\s*約?${RANGE}|${RANGE}\\s*(?:${UNITS})(?![a-zA-Z])`, "g");
// 数の続きの途中で切れた語は、別の数として換算してしまうため使わない。
const NUMBER_BEFORE = new RegExp(`[${DIGIT}](?:[.．,，/／と]|\\s)*$|(?:[〜～~]|から|ないし)\\s*$|[${DIGIT}]\\s*[-−–]\\s*$`);
const NUMBER_AFTER = new RegExp(`^(?:[${DIGIT}〜～~]|半(?!分)|と半分|(?:から|ないし)[${DIGIT}]|(?:[.．,，/／と\\-−–]|\\s)+[${DIGIT}])`);
// 1つあたりの量と、器具の大きさは人数で変わらない。
const PER_ITEM = new RegExp(`(?:^|[^${DIGIT}])[1１一](?:個|枚|本|切れ|(人[分前]?))(あたり|当たり|につき)?(?:を|が|は)?約?\\s*$`);
const PER_ITEM_AFTER = /^\s*(?:くらい|ぐらい|ほど|程度|位)?(?:ずつ|に)/;
// 「しょうゆとみりんを大さじ1ずつ加える」のように加える動作が続く「ずつ」は、材料ごとの量なので人数で変わる。ほかは1つあたりの量とみなす。
const FIXED_AFTER = /^\s*(?:(?:くらい|ぐらい|ほど|程度|位)?ずつ(?!、?\s*(?:(?:鍋|ボウル|フライパン)に)?(?:加え|入れ|混ぜ|合わせ|ふる|ふり|振|かけ|足))|の(?:鍋|フライパン|ボウル|容器|型|計量))/;
const FIXED_UNIT = /^\s*(?:分|秒|時間|日|晩|週|[かヶカケヵ箇]月|年|度|°|cm|mm|m$|センチ|ミリ(?!リットル)|等分|%|人|倍|回|w|ワット|番|段)/i;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function plainNumber(value) {
  return value
    .replace(/([\d０-９])([¼-¾⅐-⅞])/g, "$1と$2")
    .normalize("NFKC")
    .replace(/⁄/g, "/");
}

/** 文中の分量を人数に合わせる。語の全体を1つの分量として読めないときは、誤った数字を出さないようnullを返す。 */
function scaledText(text, factor) {
  if (/[⁰-⁹²³¹]/.test(text)) return null;
  const parts = plainNumber(text).match(/^(約?)((?:大さじ|小さじ|カップ)?\s*約?)([\d./と\s]+?(?:\s*[〜~-]\s*[\d./と\s]+?)?)(\s*[^\d\s半()、。,と〜~-]*)$/);
  if (!parts) return null;
  const [, about, prefix, number, unit] = parts;
  const range = number.split(/[〜~-]/).map((value) => value.trim());
  const values = range.map(parseNumber);
  if (!values.every((value) => value > 0 && Number.isFinite(value)) || values[0] > values.at(-1) || FIXED_UNIT.test(unit)) return null;
  if (factor === 1) return text;
  const scaled = scaledAmount(range.join("〜"), factor);
  const hasAbout = Boolean(about) || prefix.includes("約");
  return `${prefix.replace("約", "")}${hasAbout && !scaled.startsWith("約") ? "約" : ""}${scaled}${unit}`;
}

/** 「1個30gずつ」のような1つあたりの量や「2Lの鍋」のような器具の大きさは、人数で変わらない。 */
function isFixedAmount(before, after) {
  const perItem = before.match(PER_ITEM);
  return FIXED_AFTER.test(after) || Boolean(perItem && (perItem[1] || perItem[2] || PER_ITEM_AFTER.test(after)));
}

/** 文中の分量の印を、人数に合わせて変えてよいか。 */
export function canScale(mark, text) {
  const before = text.slice(0, mark.start);
  const after = text.slice(mark.start + mark.text.length);
  return scaledText(mark.text, 1) != null && !NUMBER_BEFORE.test(before) && !NUMBER_AFTER.test(after) && !isFixedAmount(before, after);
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
    .filter((mark) => mark.use === "written" ? canScale(mark, step.text) : canShare(mark, recipe))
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

// 「A」や「調味料」のようにまとめて指す語では、1つだけに添えるときも、どの材料の分量かを示す。
const GROUP_WORD = /^[A-ZＡ-Ｚ]$|材料|調味料|たれ|タレ|ソース/;

function addedText(mark, recipe, factor) {
  const labels = markedIngredients(mark, recipe).map((item) => {
    const label = ingredientLabel(item, mark, factor);
    if (mark.ingredient_refs.length === 1 && (!GROUP_WORD.test(mark.text) || item.name.includes(mark.text))) return label;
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
      if (!markedIngredients(mark, recipe).every((item) => item.scalable) || factor === 1) continue;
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

function writtenAmounts(text, recipe) {
  const counted = (recipe.ingredients ?? []).filter((item) => item.scalable && item.name && item.unit).flatMap((item) => {
    const pattern = new RegExp(`(${escapeRegExp(item.name)}\\s*)(${RANGE}\\s*${escapeRegExp(item.unit)})`, "g");
    return [...text.matchAll(pattern)].map((match) => ({ index: match.index + match[1].length, text: match[2] }));
  });
  const found = [...text.matchAll(WRITTEN)].map((match) => ({ index: match.index, text: match[0] }));
  return [...found, ...counted.filter((match) => !found.some((other) => other.index === match.index))].sort((a, b) => a.index - b.index);
}

/** 文中の分量のうち、人数に連動しないもの。 */
export function fixedAmounts(step, recipe) {
  const marks = usableMarks(step, recipe).filter((mark) => mark.use === "written");
  return writtenAmounts(step.text, recipe)
    .filter((match) => !isFixedAmount(step.text.slice(0, match.index), step.text.slice(match.index + match.text.length)))
    .filter((match) => !marks.some((mark) => mark.start < match.index + match.text.length && match.index < mark.start + mark.text.length))
    .map((match) => match.text);
}

/** 文中の分量が、材料欄の全量と同じか。同じなら、前に使った材料をもう一度指しているだけとみなす。 */
export function isFullAmount(text, ingredient) {
  const plain = (value) => plainNumber(String(value ?? "")).replace(/\s/g, "");
  return ["", ingredient.unit].some((unit) => plain(text) === plain(`${unit ?? ""}${ingredient.amount}`))
    || plain(text) === plain(`${ingredient.amount}${ingredient.unit ?? ""}`);
}

/** 印を付け終えたレシピで、どの手順でも分量を示せていない材料。 */
export function unmarkedIngredients(recipe) {
  const steps = recipe.steps ?? [];
  if (!steps.length || !steps.every((step) => step.amounts)) return [];
  const marked = new Set(steps.flatMap((step) => usableMarks(step, recipe).flatMap((mark) => mark.ingredient_refs)));
  return (recipe.ingredients ?? []).filter((item) => !marked.has(item.id));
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
