// web/favicon.svgから、SVGを使えないブラウザ用のICOと、iPhoneのホーム画面用のPNGを作る。
// 使い方: node tools/build_icons.mjs
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const web = new URL("../web/", import.meta.url);
const svg = await readFile(new URL("favicon.svg", web), "utf8");
const browser = await chromium.launch();
const page = await browser.newPage();

async function renderPng(size, { square = false } = {}) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body { margin: 0; } svg { display: block; width: 100vw; height: 100vh; }</style>${svg}`);
  // iPhoneは自分で角を丸める。透明な角を残すと黒く表示される。
  if (square) await page.locator("#background").evaluate((background) => background.setAttribute("rx", "0"));
  return page.screenshot({ omitBackground: !square });
}

// ICOは、6バイトのヘッダー、画像ごとに16バイトの目録、PNGの本体の順に並ぶ。
function packIco(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size, entry);
    header.writeUInt8(size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

const icoImages = [];
for (const size of [16, 32, 48]) icoImages.push({ size, png: await renderPng(size) });
await writeFile(new URL("favicon.ico", web), packIco(icoImages));
await writeFile(new URL("apple-touch-icon.png", web), await renderPng(180, { square: true }));
await browser.close();
