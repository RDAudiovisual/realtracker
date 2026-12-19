// Baixa as fontes (Geist e Archivo) do Google Fonts para fonts/.
// Os arquivos .woff2 são binários e não ficam no repositório; o CI roda
// este script antes do build. Localmente: npm run fonts
import { mkdir, writeFile } from "node:fs/promises";

const families = [
  { css: "Geist:wght@100..900", file: "geist" },
  { css: "Archivo:ital,wdth,wght@0,62..125,100..900", file: "archivo" },
];
const ua =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

await mkdir("fonts", { recursive: true });
for (const fam of families) {
  const res = await fetch(
    `https://fonts.googleapis.com/css2?family=${fam.css}&display=swap`,
    { headers: { "User-Agent": ua } }
  );
  const css = await res.text();
  // Blocos @font-face precedidos de comentário /* subset */
  const blocks = css.split(/\/\*\s*([a-z-]+)\s*\*\//).slice(1);
  for (let i = 0; i < blocks.length; i += 2) {
    const subset = blocks[i];
    if (subset !== "latin" && subset !== "latin-ext") continue;
    const url = blocks[i + 1].match(/url\((https:[^)]+\.woff2)\)/)?.[1];
    if (!url) continue;
    const font = await fetch(url);
    const name = `fonts/${fam.file}-${subset}.woff2`;
    await writeFile(name, Buffer.from(await font.arrayBuffer()));
    console.log("baixada", name);
  }
}
