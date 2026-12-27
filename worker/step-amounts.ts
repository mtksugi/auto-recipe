import stepAmountsPrompt from "../prompts/step_amounts.md";
import stepAmountsSchema from "../schemas/step-amounts.schema.json";
import { UNITS, canScale, fixedAmounts, isFullAmount, unmarkedIngredients } from "../web/js/step-amounts.js";
import { saveUserStepAmounts } from "./coordinator";
import { requestOpenAIJson } from "./openai";
import { validateSchema } from "./storage";
import type { Env, Recipe, StepAmount } from "./types";

// 取り込みと編集の画面を待たせすぎず、応答後の処理の上限の30秒にも収まるよう、見直しを含めてこの時間で諦める。
const MARK_TIMEOUT_MS = 20_000;

interface Mention {
  step: number;
  phrase: string;
  occurrence: number;
  role: "use" | "add_more" | "again";
  ingredient_ids: string[];
  share: string | null;
}

export interface StepAmountsAnswer {
  mentions: Mention[];
  amounts: Array<{ step: number; text: string; occurrence: number; ingredient_id: string }>;
}

type Ingredient = Recipe["ingredients"][number];
interface Located { step: number; start: number }
type LocatedMention = Mention & Located;
/** unlabeledは、使った回数には数えるが、分量を添えない箇所。wholeは、あとで分けて使っても、この箇所では全量を扱うと分かる材料。 */
type CountedMention = LocatedMention & { unlabeled: boolean; whole: string[] };
type WrittenAmount = Located & { text: string; id: string };

// 「しょうゆを加え」「塩とこしょうをふり」のように、入れる動作が続くか。「加えた鍋」のような修飾は除く。
const ADDED = /^(?:[、と][^。、]{1,12})*を[^。、]{0,8}(?:加え(?!た)|入れ(?!た)|かけ(?!た)|ふる|ふり|振り|回し|たら|熱し|ひき|ひく|溶き入れ|からめ)/;

// 「フライパンに残った油」や「皮を残したなす」は、使ったものを指すことがあるため除く。
const REST = "残りの?|(?<![にを])(?:残った|残した|取り分けた)|残しておいた|取っておいた|とっておいた|取り分けておいた";
const REST_BEFORE = new RegExp(`(?:${REST})$`);
const REST_PREFIX = new RegExp(`^(?:${REST})`);

// 「Aを混ぜ合わせる」のように、全量を用意するだけの動作が続くか。
const PREPARED = /^を?(?:よく|しっかり|すべて|全部)?(?:混ぜ|合わせ|溶(?!き入れ|き加え|か)|作)/;

// 「塩少々」「ごま油 大さじ1」「塩、こしょう各少々」のように、すぐあとに分量が書かれているか。「少量の水」は次の材料の分量。
const AMOUNT_WORD = "少々|少し(?!ず)|少量(?!の)|適量(?!の)|適宜|軽く|多め|たっぷり|お?好みで|[ひふ一二][とた]?つまみ";
const SPOON = "大さじ|小さじ|カップ";
const WRITTEN_NEXT = new RegExp(
  `^(?:(?:[、・と][^、・。（]{1,12}){0,3}|を)各(?:半量|${AMOUNT_WORD}|${SPOON}|\\d)`
  + `|^を(?:少々|少し(?!ず)|少量(?!の)|適量(?!の)|適宜|半量(?!ずつ)|[ひふ一二][とた]?つまみ|(?:${SPOON})\\s*[\\d０-９半])`
  + `|^[\\s（(]*(?:約|正味|大|中|小(?!さじ))?(?:${AMOUNT_WORD}|[一二三四五六七八九十]+[個本枚つ片束]|(?:${SPOON})\\s*半`
  + `|(?:${SPOON})?\\s*[\\d０-９¼-¾⅐-⅞](?![\\d.．〜～~-]*\\s*(?:cm|mm|センチ|ミリ|等分|分(?!の)|秒|時間|度|℃|W)))`
  + `|^の[^。、と]{0,20}(?:各|大さじ|小さじ)[^。、と]*[\\d０-９]`,
);
const PORTION_BEFORE = /(?:半[量分]|少々|少量|適量|ひとつまみ|(?:大さじ|小さじ|カップ)\s*[\d０-９/／と½]+)の$/;
// 「ごま油以外の調味料」「水が残っていないか」「塩（分量外）」は、その材料を使う箇所ではない。
const NOT_USED = /^(?:以外|を除|分?が残|[（(]分量外)/;
const NOT_USED_BEFORE = /分量外の$/;
// 「水分が足りなければ水を足す」は、その場の加減で、取り分けた分ではない。
const ONLY_IF_NEEDED = /(?:足り(?:な|ず)|必要(?:なら|であれば|に応じ)|よう(?:なら|であれば))[^。、を]*、?[^。、を]*$/;

// 「皮をむく」「水で戻す」「1cm幅に切る」のように、材料の全部に下ごしらえをする動作が続くか。
// 「刻んだパセリと」「洗ったなすに」はほかの材料の説明、「飾り用に」「3cm切り」は一部のことなので、動作の前に置ける語を限る。
const LIST = "(?:[、・と][^、・。をは]{1,12}){0,4}";
const LISTED_WITH = new RegExp(`^${LIST}`);
const OBJECT = `^${LIST}(?:を|は、?)`;
const DOES = "(?:す|し(?!た|ておいた|てある))";
const CLEANED = new RegExp("^の(?!一部|半|[\\d０-９])[^。、をにで葉]{0,16}(?:皮|筋|水気|へた|ヘタ|種|わた)[をは]"
  + `|${OBJECT}(?:皮を(?:む[きく]|むいて(?!おいた|ある))|筋を(?:取[りる]|取って(?!おいた|ある))|(?:よく|流水で|水で)?洗(?:[いう]|って(?!おいた|ある))`
  + `|(?:水|湯|ぬるま湯)[でに](?:(?:浸し|漬け|つけ)て)?(?:戻|もど)${DOES}|(?:室温|常温)に(?:(?:戻|もど|出)${DOES}|[お置][きく])|解凍(?:する|し(?!た|ておいた|てある)))`);
const SIZE = "(?:(?:厚さ|幅|長さ)?[\\d０-９.．〜～~/／]+\\s*(?:cm|mm|センチ|ミリ)(?:幅|角|厚さ?|長さ|四方|大)?(?:ほど|くらい|程度)?(?:の[^。、を]{1,8})?|(?:食べやす|一口|ひと口|ひとくち)[^。、を]{0,6}|半分|[\\d０-９]+(?:つ|等分))に";
const MANNER = `(?:${SIZE}|[縦横]に?|斜めに?|細かく|粗く|粗めに|薄く|ざっくり|ざっと){0,3}`;
const CUT = new RegExp(`${OBJECT}${MANNER}(?:切(?:る(?!よう)|って(?!おいた|ある)|り(?:分け(?!た)|そろえ(?!た)|[、。]|$))`
  + `|[^。、をにで\\d０-９半量数枚本個少]{1,7}切りに(?:する|し(?!た|ておいた|てある)|[、。]|$)|刻(?:む|んで(?!おいた|ある)|み(?:[、。]|$))|すりおろ${DOES})`);
// さじや重さで量る材料は、下ごしらえのほかで分けて使うことがある。「4本」「10枚」は、1つずつ扱う手順と見分けられない。
const POURED = /大さじ|小さじ|カップ|cc|m[lL]|ｍｌ|㎖/;
const MEASURED = new RegExp(`大さじ|小さじ|(?:${UNITS})(?![a-zA-Z])`);

function locate(text: string, part: string, occurrence: number): number {
  let start = -1;
  if (!part) return start;
  for (let count = 0; count < occurrence; count += 1) {
    start = text.indexOf(part, start + 1);
    if (start < 0) return start;
  }
  return start;
}

function inOrder(a: Located, b: Located): number {
  return a.step - b.step || a.start - b.start;
}

/** 文中に実在し、人数で変わる分量として読めるものだけを受け取る。 */
function acceptedWritten(recipe: Recipe, texts: Map<number, string>, answer: StepAmountsAnswer): WrittenAmount[] {
  const accepted: WrittenAmount[] = [];
  for (const item of answer.amounts) {
    const text = texts.get(item.step) ?? "";
    const start = locate(text, item.text, item.occurrence);
    const overlaps = accepted.some((other) => other.step === item.step
      && other.start < start + item.text.length && start < other.start + other.text.length);
    const known = recipe.ingredients.some(({ id }) => id === item.ingredient_id);
    if (start < 0 || overlaps || !known || !canScale({ start, text: item.text }, text)) continue;
    accepted.push({ step: item.step, start, text: item.text, id: item.ingredient_id });
  }
  return accepted;
}

/** 文中に実在する材料の呼び名だけを受け取る。「浸水」の「水」や、手順番号だけの「1」は除く。 */
function locatedMentions(recipe: Recipe, texts: Map<number, string>, answer: StepAmountsAnswer): LocatedMention[] {
  const ids = new Set(recipe.ingredients.map(({ id }) => id));
  const located: LocatedMention[] = [];
  for (const mention of answer.mentions) {
    const text = texts.get(mention.step) ?? "";
    const start = locate(text, mention.phrase, mention.occurrence);
    const partOfWord = /^[一-龥]$/.test(mention.phrase) && /[一-龥]/.test(text[start - 1] ?? "");
    if (start < 0 || partOfWord || /^[\d①-⑳]+$/.test(mention.phrase)) continue;
    if (located.some((other) => other.step === mention.step && other.start === start)) continue;
    const ingredientIds = [...new Set(mention.ingredient_ids)].filter((id) => ids.has(id));
    located.push({ ...mention, start, ingredient_ids: ingredientIds });
  }
  return located.sort(inOrder);
}

/** 「しょうゆと酒」のように、材料の名前を並べただけの語か。「水溶き片栗粉」や「みそマヨネーズ」は、混ぜたものを指す。 */
function listsNames(phrase: string, names: string[]): boolean {
  if (!names.every((name) => phrase.includes(name))) return false;
  const others = [...names].sort((a, b) => b.length - a.length).reduce((text, name) => text.replace(name, ""), phrase);
  return /^[とや、・\s]+$/.test(others) || /^塩(?:こしょう|コショウ|胡椒)$/.test(phrase);
}

function sameIngredients(a: LocatedMention, b: LocatedMention): boolean {
  return a.ingredient_ids.length === b.ingredient_ids.length && a.ingredient_ids.every((id) => b.ingredient_ids.includes(id));
}

/** 「ボウルにAを入れて混ぜる」のように、ほかの材料に加えず、それだけを混ぜ合わせているか。 */
function preparedAlone(before: string, after: string): boolean {
  const inBowl = /(?:^|[。、])(?:別の|大きめの|大きな|小さめの|耐熱)?(?:ボウル|ボール|容器|器)に[^。にへ]*$/.test(before);
  if (inBowl && /^を?入れて?、?/.test(after)) return PREPARED.test(after.replace(/^を?入れて?、?/, ""));
  return PREPARED.test(after) && (inBowl || !/(?<![先次間])[にへ][^。、]*$/.test(before));
}

/**
 * 「残りのA」の前の「A」は、全量を用意したのか、一部を取り分けて使ったのかを文から見分けきれない。
 * 誤った量を示さないよう、全量と分かるときを除いて、前の「A」に添えるのをやめる。
 */
function hideUnclearAmounts(
  rest: LocatedMention,
  name: string,
  texts: Map<number, string>,
  mentions: LocatedMention[],
  counted: CountedMention[],
): void {
  const sameGroup = (other: LocatedMention) => inOrder(other, rest) < 0 && other.ingredient_ids.length > 1
    && (other.phrase.includes(name) || name.includes(other.phrase) || sameIngredients(other, rest));
  // 「Aの半量」と書かれていれば、その前の「A」は全量。
  if (mentions.some((other) => sameGroup(other) && other.share)) return;
  for (const before of counted.filter(sameGroup)) {
    const text = texts.get(before.step) ?? "";
    // 「ひき肉にAを混ぜ」は、ほかの材料に加えるだけなので、全量とは限らない。
    before.unlabeled ||= !preparedAlone(text.slice(0, before.start), text.slice(before.start + before.phrase.length));
  }
}

/** 添えようとする分量が、その手順の文にもう書かれているか。 */
function alreadyTold(
  mention: LocatedMention,
  kept: string[],
  after: string,
  ingredients: Map<string, Ingredient>,
  written: WrittenAmount[],
): boolean {
  // 「材料Aを加える。材料Aは、水300ml…」のように、同じ手順に内訳が書かれている。
  if (mention.ingredient_ids.length > 1 && written.some(({ id, step }) => step === mention.step && mention.ingredient_ids.includes(id))) return true;
  // 「塩を軽くふる」に「（軽く）」を重ねない。
  const amounts = kept.map((id) => ingredients.get(id)!.amount ?? "");
  return WRITTEN_NEXT.test(after) || amounts.some((amount) => /^\D/.test(amount) && after.startsWith(`を${amount}`));
}

/** 「水」が2つ載っていて、さらす水と煮る水のように何度も出てくるときは、どちらの分量か分からない。 */
function sharesName(mention: LocatedMention, bare: string, ingredients: Map<string, Ingredient>, mentions: LocatedMention[]): boolean {
  const names = mention.ingredient_ids.map((id) => ingredients.get(id)!.name);
  return (names.includes(bare) || new Set(names).size < names.length)
    && mentions.some((other) => other !== mention && other.phrase === mention.phrase);
}

/** 材料を初めて使う箇所と、取っておいた分を足す箇所だけを残し、もう一度指すだけの箇所を除く。 */
function countedMentions(
  ingredients: Map<string, Ingredient>,
  texts: Map<number, string>,
  mentions: LocatedMention[],
  written: WrittenAmount[],
): CountedMention[] {
  const lastStep = new Map<string, number>();
  const counted: CountedMention[] = [];
  for (const mention of mentions) {
    const text = texts.get(mention.step) ?? "";
    const restWord = mention.phrase.match(REST_PREFIX)?.[0] ?? "";
    const bare = mention.phrase.slice(restWord.length);
    const lead = text.slice(0, mention.start) + restWord;
    const single = mention.ingredient_ids.length === 1;
    const saysRest = REST_BEFORE.test(lead);
    const after = text.slice(mention.start + mention.phrase.length);
    if (NOT_USED.test(after) || NOT_USED_BEFORE.test(lead)) continue;
    const added = ADDED.test(after);
    const amountsOf = (id: string) => written.filter((amount) => amount.id === id);
    const previousStep = (id: string) => Math.max(
      lastStep.get(id) ?? 0, ...amountsOf(id).filter(({ step }) => step < mention.step).map(({ step }) => step));
    // 「残りのしょうゆと酒」のように材料の名前で指すときは、1つの材料と同じく、取り分けた残りとみなす。
    const named = listsNames(bare, mention.ingredient_ids.map((id) => ingredients.get(id)!.name));
    const usedAll = mention.ingredient_ids.every((id) => previousStep(id) > 0);
    const rest = saysRest && usedAll && (single || named);
    if (saysRest && usedAll && !rest) hideUnclearAmounts(mention, bare, texts, mentions, counted);
    // 用意しておいた「タレ」をもう一度指すだけなら、数えもれた材料があっても、その1つだけを使うわけではない。
    if (!single && mention.role === "again" && mention.ingredient_ids.some((id) => previousStep(id) > 0)) continue;
    const kept = mention.ingredient_ids.filter((id) => {
      const item = ingredients.get(id)!;
      const amounts = amountsOf(id);
      const previous = previousStep(id);
      if (amounts.some(({ step }) => step === mention.step) && (!single || mention.role !== "add_more")) return false;
      if (previous === 0) return true;
      if (ONLY_IF_NEEDED.test(lead)) return false;
      // 「残りの卵液」は、混ぜたものの残りで、卵を取り分けたわけではない。
      const mixture = bare !== item.name && bare.startsWith(item.name) && /[液汁地種]$/.test(bare);
      if (!single) return rest;
      if (mixture) return false;
      // さじで量る調味料は、別の手順で「しょうゆを加え」と出てきたら追加とみなす。同じ手順や「溶かしたバター」のような言い方なら、前の動作の言い直しとみなす。
      return mention.role === "add_more" || rest || (previous !== mention.step && added && !/[ただ]$/.test(lead) && /大さじ|小さじ/.test(item.unit ?? ""));
    });
    if (!kept.length) continue;
    for (const id of kept) lastStep.set(id, mention.step);
    const unlabeled = rest || PORTION_BEFORE.test(lead) || alreadyTold(mention, kept, after, ingredients, written) || (!single && sharesName(mention, bare, ingredients, mentions));
    counted.push({ ...mention, ingredient_ids: kept, unlabeled, whole: [] });
  }
  settleDivided(ingredients, texts, mentions, counted, written);
  return counted;
}

/** 同じ見出しの材料をすべて、ほかの見出しの材料を交えずに、1つの文で混ぜ合わせているか。 */
function mixesSection(
  ingredients: Map<string, Ingredient>,
  texts: Map<number, string>,
  mentions: LocatedMention[],
  first: LocatedMention,
  item: Ingredient,
): boolean {
  if (!item.section) return false;
  const text = texts.get(first.step) ?? "";
  const sentence = (start: number) => text.slice(0, start).split("。").length;
  // すでに下ごしらえをした材料も、一緒に混ぜていればほかの材料とみなす。
  const together = mentions.filter((other) => other.step === first.step && sentence(other.start) === sentence(first.start));
  const listed = new Set(together.flatMap((other) => other.ingredient_ids));
  const members = [...ingredients.values()].filter(({ section }) => section === item.section);
  return members.length > 1 && listed.size === members.length && members.every(({ id }) => listed.has(id))
    && preparedAlone(text.slice(0, together[0].start), text.slice(first.start + first.phrase.length).replace(LISTED_WITH, ""));
}

/**
 * 2回以上使うように見える材料は、最初に全部を下ごしらえしたか、合わせ調味料に全量を入れたと分かれば、最初に全量を示す。
 * 分けて使うと言い切れなければ、誤った量を示さないよう、どの箇所にも添えない。
 */
function settleDivided(
  ingredients: Map<string, Ingredient>,
  texts: Map<number, string>,
  mentions: LocatedMention[],
  counted: CountedMention[],
  written: WrittenAmount[],
): void {
  const known = new Set([...counted.flatMap((mention) => mention.ingredient_ids), ...written.map(({ id }) => id)]);
  for (const [id, item] of ingredients) {
    const uses = counted.filter((mention) => mention.ingredient_ids.includes(id));
    const [first, ...later] = uses;
    if (!first || first.share || uses.length + written.filter((amount) => amount.id === id).length < 2) continue;
    // 「少々」や「適量」は、分けて使っても言い方が変わらない。
    if (!/\d/.test(item.amount ?? "")) continue;
    const text = texts.get(first.step) ?? "";
    const after = text.slice(first.start + first.phrase.length);
    const partial = written.filter((amount) => amount.id === id && !isFullAmount(amount.text, item));
    const heading = !/^の(?:一部|半)/.test(after) && first.ingredient_ids.length > 1 && item.section && (first.phrase.includes(item.section) || item.section.includes(first.phrase));
    const sauce = !partial.length && (heading || mixesSection(ingredients, texts, mentions, first, item));
    const saidRest = later.some((mention) => mention.unlabeled || REST_PREFIX.test(mention.phrase));
    // 「塩こしょう」が、別に載っている「塩」と「こしょう」を指すのか、材料の「塩こしょう」を指すのか分からない。
    const overlaps = [...ingredients.values()].some((other) => !known.has(other.id) && other.name !== item.name && item.name.includes(other.name));
    const measure = `${item.unit ?? ""}${item.amount ?? ""}`.replace(/[（(].*/, "");
    // 「飾り用に人参を切る。残りの人参を…」と「油を切る」は、全部を切るとは限らない。
    const trimmed = CLEANED.test(after) || (CUT.test(after) && !saidRest && !POURED.test(measure));
    if ((trimmed && !partial.some((amount) => inOrder(amount, first) < 0)) || (sauce && !saidRest)) first.whole.push(id);
    else if (!overlaps && MEASURED.test(measure)) continue;
    else first.unlabeled = true;
    for (const mention of later) if (mention.ingredient_ids.length === 1 && !mention.share) mention.unlabeled = true;
  }
}

function useOf(mention: CountedMention, id: string, uses: Map<string, Located[]>): "all" | "part" | "rest" {
  const all = uses.get(id)!;
  if (all.length === 1 || mention.share || mention.whole.includes(id)) return "all";
  const last = all.at(-1)!;
  return last.step === mention.step && last.start === mention.start ? "rest" : "part";
}

/** AIの答えを検査し、保存する印に直す。数字はAIから受け取らず、表示のときに材料欄から取る。 */
export function stepAmountMarks(recipe: Recipe, answer: StepAmountsAnswer): Map<number, StepAmount[]> {
  const texts = new Map(recipe.steps.map((step) => [step.number, step.text]));
  const ingredients = new Map(recipe.ingredients.map((item) => [item.id, item]));
  const written = acceptedWritten(recipe, texts, answer);
  const mentions = countedMentions(ingredients, texts, locatedMentions(recipe, texts, answer), written);

  const uses = new Map<string, Located[]>();
  const partial = written.filter((amount) => !isFullAmount(amount.text, ingredients.get(amount.id)!));
  for (const use of [...mentions.flatMap((item) => item.ingredient_ids.map((id) => ({ ...item, id }))), ...partial].sort(inOrder)) {
    uses.set(use.id, [...uses.get(use.id) ?? [], use]);
  }

  const marks = new Map<number, StepAmount[]>(recipe.steps.map((step) => [step.number, []]));
  for (const { step, start, text, id } of written) {
    marks.get(step)!.push({ start, text, ingredient_refs: [id], use: "written", share: null });
  }
  for (const mention of mentions) {
    const kinds = new Set(mention.ingredient_ids.map((id) => useOf(mention, id, uses)));
    // 「残りのしょうゆ」には添えるまでもない。まとめた語の中で使い方が分かれるときは、誤って示さないよう添えない。
    if (mention.unlabeled || kinds.size > 1) continue;
    const share = mention.share && /半|分の|\/|／/.test(mention.phrase) ? mention.share : null;
    marks.get(mention.step)!.push({
      start: mention.start, text: mention.phrase, ingredient_refs: mention.ingredient_ids, use: [...kinds][0], share,
    });
  }
  for (const list of marks.values()) list.sort((a, b) => a.start - b.start);
  return marks;
}

function withMarks(recipe: Recipe, answer: StepAmountsAnswer): Recipe {
  const marks = stepAmountMarks(recipe, answer);
  return { ...recipe, steps: recipe.steps.map((step) => ({ ...step, amounts: marks.get(step.number)! })) };
}

/** 印のない材料と分量。AIの見落としか、本当に手順に出てこないものかは分からない。 */
function unmarked(recipe: Recipe): string[] {
  const shown = { ...recipe, steps: recipe.steps.map((step) => ({ ...step, amounts_off: false })) };
  const amounts = shown.steps.flatMap((step) => (fixedAmounts(step, shown) as string[]).map((text) => `手順${step.number}の「${text}」`));
  return [...(unmarkedIngredients(shown) as Ingredient[]).map((item) => item.name), ...amounts];
}

async function askMarks(recipe: Recipe, env: Env, signal: AbortSignal, missed: string[]): Promise<Recipe> {
  const data = JSON.stringify({
    ingredients: recipe.ingredients.map(({ id, name, amount, unit, section }) => ({ id, name, amount, unit, section })),
    steps: recipe.steps.map(({ number, text }) => ({ number, text })),
  });
  const review = missed.length
    ? `\n\n前回の答えでは、次の材料や分量に印がありませんでした: ${missed.join("、")}。材料は手順の文中で使われていないか(別の呼び名やまとめた語も含めて)、分量は材料一覧のどれに当たるかを確かめ、すべての印を最初から付け直してください。本当に出てこない材料には付けないでください。`
    : "";
  const answer = await requestOpenAIJson<unknown>({
    model: env.OPENAI_STEP_MODEL,
    reasoning: { effort: missed.length ? "medium" : "low" },
    input: [{ role: "user", content: [{ type: "input_text", text: `${stepAmountsPrompt}\n\n## 入力\n\n${data}${review}` }] }],
    text: { format: { type: "json_schema", name: "step_amounts", strict: true, schema: stepAmountsSchema } },
  }, env, signal);
  validateSchema(answer, stepAmountsSchema, "step_amounts");
  return withMarks(recipe, answer as StepAmountsAnswer);
}

/** まだ印のない手順があり、印を付けられるレシピか。手順番号で答えを受け取るため、番号が重なるレシピには付けられない。 */
export function needsStepAmounts(recipe: Recipe): boolean {
  return recipe.ingredients.length > 0 && recipe.steps.some((step) => !step.amounts)
    && new Set(recipe.steps.map((step) => step.number)).size === recipe.steps.length;
}

/** まだ印のない手順があれば、レシピ全体に分量の印を付ける。失敗したら、印のないまま返す。 */
export async function markStepAmounts(env: Env, recipe: Recipe): Promise<Recipe> {
  if (!env.OPENAI_API_KEY || !needsStepAmounts(recipe)) return recipe;
  const signal = AbortSignal.timeout(MARK_TIMEOUT_MS);
  let marked = recipe;
  try {
    marked = await askMarks(recipe, env, signal, []);
    const missed = unmarked(marked);
    if (!missed.length) return marked;
    const reviewed = await askMarks(recipe, env, signal, missed);
    return unmarked(reviewed).length < missed.length ? reviewed : marked;
  } catch (error) {
    console.error("手順の分量に印を付けられませんでした", error);
    return marked;
  }
}

/** 保存済みのレシピに印を書き足し、いま保存されている内容を返す。書き足せなくても、保存は成功のままにする。 */
export async function markSavedRecipe(env: Env, userId: string, recipe: Recipe): Promise<Recipe> {
  const marked = await markStepAmounts(env, recipe);
  if (marked === recipe) return recipe;
  try {
    return (await saveUserStepAmounts(env, userId, [marked])).length ? marked : recipe;
  } catch (error) {
    console.error("手順の分量の印を保存できませんでした", error);
    return recipe;
  }
}
