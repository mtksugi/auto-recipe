const TRIAL_SIZE = 10;

async function post(fetcher, path, body) {
  const response = await fetcher(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "変換できませんでした");
  return data;
}

export async function countUnmarked(fetcher) {
  const response = await fetcher("/api/step-amounts", { cache: "no-store" });
  if (!response.ok) throw new Error("変換の状況を取得できませんでした");
  return (await response.json()).unmarked;
}

/** 頼んだ件数に達するか、残りがなくなるまで少しずつ変換する。失敗したレシピは、この回ではもう頼まない。 */
export async function convertRecipes(fetcher, limit, onProgress) {
  const converted = [];
  const failed = [];
  for (;;) {
    const remaining = limit - converted.length - failed.length;
    if (remaining <= 0) break;
    const next = await post(fetcher, "/api/step-amounts/convert", { skip: failed.map(({ id }) => id), limit: remaining });
    if (!next.converted.length && !next.failed.length) break;
    converted.push(...next.converted);
    failed.push(...next.failed);
    onProgress(converted, failed);
    // 1回分がすべて失敗したら、AIを使えない状態とみなして止める。
    if (!next.converted.length) break;
  }
  return { converted, failed, check: await post(fetcher, "/api/step-amounts/check", {}) };
}

export function conversionLimit(unmarked, trial) {
  return trial ? Math.min(TRIAL_SIZE, unmarked) : unmarked;
}

function names(titles) {
  const shown = titles.slice(0, 5).map((title) => `「${title}」`).join("、");
  return titles.length > 5 ? `${shown}ほか${titles.length - 5}件` : shown;
}

/** 変換の結果と、変換前の控えとの照らし合わせを伝える文。 */
export function conversionReport({ converted, failed, check }) {
  return [
    `${converted.length}件の手順に分量を添えました。`,
    ...(failed.length ? [`${names(failed.map(({ title }) => title))}には添えられませんでした。時間をおいて、もう一度お試しください。`] : []),
    ...(check.missing.length ? [`変換前の控えにあった${names(check.missing)}が、いまの一覧にありません。`] : []),
    ...(check.changed.length ? [`${names(check.changed)}は、分量のほかも変換前と違います。変換を始めたあとに編集していなければ、内容を確かめてください。`] : []),
    ...(!check.missing.length && !check.changed.length ? [`変換前の控え${check.checked}件と照らし合わせ、分量のほかは変わっていないことを確かめました。`] : []),
  ];
}
