import { normalize } from "./normalize.js";

export const NO_URL = "no-url";
const YOUTUBE = "youtube.com";
const HOST_ALIASES = new Map([
  ["youtu.be", YOUTUBE],
  ["music.youtube.com", YOUTUBE],
  ["fb.watch", "facebook.com"],
  ["v.lemon8-app.com", "lemon8-app.com"],
  ["threads.net", "threads.com"],
  ["twitter.com", "x.com"],
  ["mobile.twitter.com", "x.com"],
  ["vm.tiktok.com", "tiktok.com"],
  ["vt.tiktok.com", "tiktok.com"],
]);
// 1つのドメインに多くの発信者がいるサイト。ドメインではなく、発信者の名前ごとに分ける。
const SHARED_HOSTS = [YOUTUBE, "ameblo.jp", "blog.livedoor.jp", "facebook.com", "instagram.com", "lemon8-app.com", "note.com", "threads.com", "tiktok.com", "x.com"];

export function safeHttpUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(String(value));
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function siteHost(url) {
  const host = new URL(url).hostname.replace(/^(www|m)\.(?=.+\.)/, "");
  return HOST_ALIASES.get(host) ?? host;
}

export function isYouTubeUrl(value) {
  const url = safeHttpUrl(value);
  return url !== null && siteHost(url) === YOUTUBE;
}

/**
 * レシピの引用元。一括移行したレシピは名前の欄にドメインが入っているため、名前がないものとして扱う。
 * keyは、絞り込みで同じ引用元としてまとめる単位。
 */
export function recipeSource(recipe) {
  const url = safeHttpUrl(recipe.source?.url);
  const saved = recipe.source?.site?.trim() || null;
  if (!url) return { key: NO_URL, name: saved, named: Boolean(saved), url, host: "", filename: recipe.source?.filename || null };
  const host = siteHost(url);
  const savedUrl = saved && safeHttpUrl(`https://${saved}`);
  const named = Boolean(saved) && !(savedUrl && siteHost(savedUrl) === host);
  const name = named ? saved : host === YOUTUBE ? "YouTube" : host;
  return { key: SHARED_HOSTS.includes(host) ? `${host}/${normalize(name)}` : host, name, named, url, host, filename: null };
}

/** 画面に出す名前。名前がないレシピでも、同じサイトのほかのレシピから分かれば、その名前を使う。 */
export function displaySourceName({ key, name, named, url }, names) {
  return named || !url ? name : names.get(key) ?? name;
}

function mostCommon(names) {
  const counts = new Map();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"))[0]?.[0];
}

/** 引用元ごとの表示名。同じサイトの名前の書き方が分かれていたら、最も多いものを使う。 */
export function sourceNames(recipes) {
  const sources = new Map();
  for (const source of recipes.map(recipeSource)) sources.set(source.key, [...(sources.get(source.key) ?? []), source]);
  return new Map([...sources].map(([key, items]) => [
    key,
    key === NO_URL ? "URLなし" : mostCommon(items.filter((item) => item.named).map((item) => item.name)) ?? items[0].name,
  ]));
}

/** 絞り込みに出す引用元を、レシピの多い順に並べる。「URLなし」は最後に置く。 */
export function sourceOptions(recipes, names) {
  const counts = new Map();
  for (const { key } of recipes.map(recipeSource)) counts.set(key, (counts.get(key) ?? 0) + 1);
  return [...counts].map(([key, count]) => ({ key, name: names.get(key), count }))
    .sort((a, b) => (a.key === NO_URL) - (b.key === NO_URL) || b.count - a.count || a.name.localeCompare(b.name, "ja"));
}

/**
 * 同じサイトのレシピに最も多く保存されている名前。同じ数なら、自動で付く名前と違うものを利用者が直した名前として選ぶ。
 * 多くの発信者がいるサイトは、ドメインだけでは同じ引用元か分からないため探さない。
 * @returns {string | null}
 */
export function savedSiteName(url, automaticName, recipes) {
  const host = siteHost(url);
  if (SHARED_HOSTS.includes(host)) return null;
  const names = recipes.map(recipeSource).filter((source) => source.host === host && source.named).map(({ name }) => name);
  const count = (target) => names.filter((name) => name === target).length;
  const other = mostCommon(names.filter((name) => name !== automaticName));
  return other && count(other) >= count(automaticName) ? other : null;
}

/**
 * YouTubeのレシピに保存されている名前と、その名前の動画を1つずつ、レシピの多い順に返す。サービス名だけのものは除く。
 * @returns {{ name: string, url: string }[]}
 */
export function savedChannels(recipes) {
  const videos = new Map();
  for (const { host, named, name, url } of recipes.map(recipeSource)) {
    if (host === YOUTUBE && named && normalize(name) !== "youtube") videos.set(name, [...(videos.get(name) ?? []), url]);
  }
  return [...videos].sort((a, b) => b[1].length - a[1].length).map(([name, urls]) => ({ name, url: urls[0] }));
}
