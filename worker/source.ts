import type { Recipe } from "./types";

const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"];
const YOUTUBE_OEMBED_URL = "https://www.youtube.com/oembed";
const CHANNEL_TIMEOUT_MS = 5_000;

/** 名前に続く説明やキャッチコピーを除く。除くと何も残らない場合は、元の名前を使う。 */
export function shortSourceName(value: string | null | undefined): string | null {
  const name = value?.trim();
  if (!name) return null;
  const [short] = name
    .replace(/【[^】]*】|〖[^〗]*〗|（[^）]*）|\([^)]*\)|\[[^\]]*\]/g, " ")
    .split(/[|｜]|\s[-–—/／:：~〜]\s/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return short ?? name;
}

function isYouTubeUrl(url: string): boolean {
  return URL.canParse(url) && YOUTUBE_HOSTS.includes(new URL(url).hostname);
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

/** 利用者が指定したURLとファイル名は、AIの出力ではなく入力の値を記録する。 */
export async function withImportedSource(
  recipe: Recipe,
  imported: { url?: string; filename?: string },
): Promise<Recipe> {
  const source = imported.url
    ? { ...recipe.source, type: "url" as const, url: new URL(imported.url).toString(), filename: null }
    : { ...recipe.source, filename: imported.filename?.trim() || null };
  const channel = source.url && isYouTubeUrl(source.url) ? await fetchYouTubeChannel(source.url) : null;
  return { ...recipe, source: { ...source, site: shortSourceName(channel ?? source.site) } };
}
