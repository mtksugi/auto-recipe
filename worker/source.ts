import { normalize } from "../web/js/normalize.js";
import { isYouTubeUrl, savedChannels, savedSiteName } from "../web/js/sources.js";
import type { Recipe } from "./types";

const YOUTUBE_OEMBED_URL = "https://www.youtube.com/oembed";
const CHANNEL_TIMEOUT_MS = 5_000;
// 1回の取り込みでWorkerが送れる通信の数に上限があるため、調べる名前の数を抑える。
const MAX_CHANNEL_LOOKUPS = 30;

interface Channel {
  id: string;
  name: string;
}

export type SavedRecipes = () => Promise<Recipe[] | null>;

/** 名前に続く説明やキャッチコピーを除く。除くと何も残らない場合は、元の名前を使う。 */
export function shortSourceName(value: string | null | undefined): string | null {
  const name = value?.trim();
  if (!name) return null;
  const [short] = name
    .replace(/【[^】]*】|〖[^〗]*〗|（[^）]*）|\([^)]*\)|\[[^\]]*\]/g, " ")
    .split(/[|｜]|\s[-–—/／:：~〜～]\s/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return short ?? name;
}

// チャンネルは補助情報のため、取得できなくてもレシピの取り込みは続ける。
async function fetchYouTubeChannel(url: string): Promise<Channel | null> {
  try {
    const query = new URLSearchParams({ url, format: "json" });
    const response = await fetch(`${YOUTUBE_OEMBED_URL}?${query}`, { signal: AbortSignal.timeout(CHANNEL_TIMEOUT_MS) });
    if (!response.ok) return null;
    const { author_name: name, author_url: id } = await response.json<{ author_name?: unknown; author_url?: unknown }>();
    return typeof name === "string" && name.trim() ? { id: typeof id === "string" ? id : name, name } : null;
  } catch (error) {
    console.error("YouTubeのチャンネルを取得できませんでした", error);
    return null;
  }
}

// 保存済みの動画のチャンネルを調べ、同じチャンネルに付けた名前を使う。自動で付く名前と違うものは、利用者が直した名前として優先する。
async function savedChannelName(channel: Channel, automaticName: string, recipes: Recipe[]): Promise<string | null> {
  const saved = await Promise.all(savedChannels(recipes).map(async ({ name, url }, index) => ({
    name,
    channel: index < MAX_CHANNEL_LOOKUPS ? await fetchYouTubeChannel(url) : null,
  })));
  const same = saved.filter((item) => item.channel?.id === channel.id).map(({ name }) => name);
  if (same.length) return same.find((name) => name !== automaticName) ?? same[0];
  // 動画が削除されたなどでチャンネルが分からない名前は、チャンネル名に含まれていれば同じとみなす。1文字の名前は偶然含まれやすいため使わない。
  const target = normalize(automaticName);
  return saved.filter((item) => !item.channel && normalize(item.name).length > 1 && target.includes(normalize(item.name)))
    .map(({ name }) => name)
    .sort((a, b) => b.length - a.length)[0] ?? null;
}

// 利用者が名前を直していれば、同じ引用元の次の取り込みにも使う。保存済みのレシピを読めなくても取り込みは続ける。
async function savedName(url: string, channel: Channel | null, automaticName: string | null, savedRecipes: SavedRecipes): Promise<string | null> {
  try {
    const recipes = await savedRecipes() ?? [];
    return channel && automaticName ? await savedChannelName(channel, automaticName, recipes) : savedSiteName(url, automaticName, recipes);
  } catch (error) {
    console.error("保存済みの引用元の名前を確認できませんでした", error);
    return null;
  }
}

/** 利用者が指定したURLとファイル名は、AIの出力ではなく入力の値を記録する。 */
export async function withImportedSource(
  recipe: Recipe,
  imported: { url?: string; filename?: string },
  savedRecipes: SavedRecipes,
): Promise<Recipe> {
  const source = imported.url
    ? { ...recipe.source, type: "url" as const, url: new URL(imported.url).toString(), filename: null }
    : { ...recipe.source, filename: imported.filename?.trim() || null };
  const channel = source.url && isYouTubeUrl(source.url) ? await fetchYouTubeChannel(source.url) : null;
  const name = shortSourceName(channel?.name ?? source.site);
  const saved = source.url ? await savedName(source.url, channel, name, savedRecipes) : null;
  return { ...recipe, source: { ...source, site: saved ?? name } };
}
