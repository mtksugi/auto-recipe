import { expect, test } from "./fixtures";

// ICOは、入っている画像のうち一番大きいものの寸法になる。SVGは寸法を持たないため、縦横が等しいことだけを見る。
const expectedSizes = new Map([["/favicon.ico", 48], ["/apple-touch-icon.png", 180]]);

for (const path of ["/", "/admin.html"]) {
  test(`${path}のアイコンをすべて読み込める`, async ({ page, request }) => {
    await page.goto(path);
    const paths = await page.evaluate<string[]>(
      `[...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')].map((link) => new URL(link.href).pathname)`,
    );
    expect(paths).toEqual(["/favicon.ico", "/favicon.svg", "/apple-touch-icon.png"]);

    for (const iconPath of paths) {
      // 通信を差し替えたページでは、Playwrightがfavicon.icoの読み込みを止めるため、ページの外で取得する。
      const response = await request.get(iconPath);
      expect(response.ok()).toBe(true);
      const source = `data:${response.headers()["content-type"]};base64,${(await response.body()).toString("base64")}`;
      const [width, height] = await page.evaluate<[number, number]>(`(async () => {
        const image = new Image();
        image.src = ${JSON.stringify(source)};
        await image.decode();
        return [image.naturalWidth, image.naturalHeight];
      })()`);
      expect(width).toBe(height);
      expect(width).toBe(expectedSizes.get(iconPath) ?? width);
    }
  });
}
