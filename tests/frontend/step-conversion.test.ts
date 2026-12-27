import { describe, expect, it, vi } from "vitest";
import { backupReport, checkBackup, conversionLimit, conversionReport, convertRecipes } from "../../web/js/step-conversion.js";

const item = (id: string) => ({ id, title: `料理${id}` });
const check = { checked: 3, missing: [], changed: [] };

function fetcherWith(...answers: unknown[]) {
  const fetcher = vi.fn();
  for (const answer of answers) fetcher.mockResolvedValueOnce(Response.json(answer));
  return fetcher;
}

describe("converting saved recipes from the page", () => {
  it("asks until the limit is reached and does not ask again for failed recipes", async () => {
    const fetcher = fetcherWith({ converted: [item("1")], failed: [item("2")] }, { converted: [item("3")], failed: [] });
    const progress = vi.fn();
    expect(await convertRecipes(fetcher, 3, [], progress)).toEqual({ converted: [item("1"), item("3")], failed: [item("2")] });
    expect(JSON.parse(String(fetcher.mock.calls[1][1].body))).toEqual({ skip: ["2"], limit: 1 });
    expect(progress).toHaveBeenCalledTimes(2);
  });

  it("stops when a whole batch fails or nothing is left", async () => {
    const failing = fetcherWith({ converted: [], failed: [item("1")] });
    expect((await convertRecipes(failing, 10, [], vi.fn())).failed).toHaveLength(1);
    const empty = fetcherWith({ converted: [], failed: [] });
    expect((await convertRecipes(empty, 10, [], vi.fn())).converted).toHaveLength(0);
    expect(empty).toHaveBeenCalledTimes(1);
  });

  it("limits a trial to ten recipes", () => {
    expect([conversionLimit(190, true), conversionLimit(4, true), conversionLimit(190, false)]).toEqual([10, 4, 190]);
  });

  it("asks for the recipes that failed last time after the others", async () => {
    const fetcher = fetcherWith({ converted: [item("2")], failed: [] }, { converted: [], failed: [] }, { converted: [item("1")], failed: [] });
    expect((await convertRecipes(fetcher, 2, ["1"], vi.fn())).converted).toEqual([item("2"), item("1")]);
    expect(fetcher.mock.calls.map(([, init]) => (JSON.parse(String(init.body)) as { skip: string[] }).skip)).toEqual([["1"], ["1"], []]);
  });

  it("reports failures and differences from the backup", async () => {
    expect(conversionReport({ converted: [item("1")], failed: [] })).toEqual(["1件の手順に分量を添えました。"]);
    expect(conversionReport({ converted: [], failed: [item("1")] })).toEqual(["「料理1」には添えられませんでした。時間をおいて、もう一度お試しください。"]);
    expect(backupReport(check)).toEqual(["変換前の控え3件と照らし合わせ、分量のほかは変わっていないことを確かめました。"]);
    const report = backupReport({ checked: 3, missing: ["a"], changed: ["1", "2", "3", "4", "5", "6"] }).join("\n");
    expect(report).toContain("「a」が、いまの一覧にありません");
    expect(report).toContain("「5」ほか1件は、分量のほかも変換前と違います");

    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(backupReport(await checkBackup(vi.fn().mockRejectedValue(new Error("offline"))))).toEqual(["変換前の控えと照らし合わせられませんでした。"]);
  });
});
