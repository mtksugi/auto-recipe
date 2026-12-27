import { describe, expect, it, vi } from "vitest";
import { conversionLimit, conversionReport, convertRecipes } from "../../web/js/step-conversion.js";

const item = (id: string) => ({ id, title: `料理${id}` });
const check = { checked: 3, missing: [], changed: [] };

function fetcherWith(...answers: unknown[]) {
  const fetcher = vi.fn();
  for (const answer of answers) fetcher.mockResolvedValueOnce(Response.json(answer));
  return fetcher;
}

describe("converting saved recipes from the page", () => {
  it("asks until the limit is reached and does not ask again for failed recipes", async () => {
    const fetcher = fetcherWith({ converted: [item("1")], failed: [item("2")] }, { converted: [item("3")], failed: [] }, check);
    const progress = vi.fn();
    expect(await convertRecipes(fetcher, 3, progress)).toEqual({ converted: [item("1"), item("3")], failed: [item("2")], check });
    expect(JSON.parse(String(fetcher.mock.calls[1][1].body))).toEqual({ skip: ["2"], limit: 1 });
    expect(progress).toHaveBeenCalledTimes(2);
  });

  it("stops when a whole batch fails or nothing is left", async () => {
    const failing = fetcherWith({ converted: [], failed: [item("1")] }, check);
    expect((await convertRecipes(failing, 10, vi.fn())).failed).toHaveLength(1);
    const empty = fetcherWith({ converted: [], failed: [] }, check);
    expect((await convertRecipes(empty, 10, vi.fn())).converted).toHaveLength(0);
    expect(empty).toHaveBeenCalledTimes(2);
  });

  it("limits a trial to ten recipes", () => {
    expect([conversionLimit(190, true), conversionLimit(4, true), conversionLimit(190, false)]).toEqual([10, 4, 190]);
  });

  it("reports failures and differences from the backup", () => {
    expect(conversionReport({ converted: [item("1")], failed: [], check })).toEqual([
      "1件の手順に分量を添えました。", "変換前の控え3件と照らし合わせ、分量のほかは変わっていないことを確かめました。",
    ]);
    const report = conversionReport({ converted: [], failed: [item("1")], check: { checked: 3, missing: ["a"], changed: ["1", "2", "3", "4", "5", "6"] } }).join("\n");
    expect(report).toContain("「料理1」には添えられませんでした");
    expect(report).toContain("「a」が、いまの一覧にありません");
    expect(report).toContain("「5」ほか1件は、分量のほかも変換前と違います");
  });
});
