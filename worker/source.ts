import { isYouTubeUrl, savedChannelName } from "../web/js/sources.js";
import type { Recipe } from "./types";

const YOUTUBE_OEMBED_URL = "https://www.youtube.com/oembed";
const CHANNEL_TIMEOUT_MS = 5_000;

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

// チャンネル名は補助情報のため、取得できなくてもレシピの取り込みは続ける。
async function fetchYouTubeChannel(url: string): Promise<string | null> {
  try {
    const query = new URLSearchParams({ url, format: "json" });
    const response = await fetch(`${YOUTUBE_OEMBED_URL}?${query}`, { signal: AbortSignal.timeout(CHANNEL_TIMEOUT_MS) });
    if (!response.ok) return null;
    const { author_name: name } = await response.json<{ author_name?: unknown }>();
    return typeof name === "string" ? name : null;
  } catch (error) {
    console.error("YouTubeのチャンネル名を取得できませんでした", error);
    return null;
  }
}

// 利用者が短く直した名前があれば、同じチャンネルの動画にも使う。読めなくても取り込みは続ける。
async function savedName(channel: string, savedRecipes: SavedRecipes): Promise<string | null> {
  try {
    return savedChannelName(channel, await savedRecipes() ?? []);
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
  // 名前に続く説明に別の人の名前があっても選ばないよう、短くした名前と比べる。
  const name = shortSourceName(channel ?? source.site);
  const saved = channel && name ? await savedName(name, savedRecipes) : null;
  return { ...recipe, source: { ...source, site: saved ?? name } };
}
