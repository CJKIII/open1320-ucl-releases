// Builds Anti-Squat Lab from src/ into:
//   ../anti-squat-lab.html                      the shareable web page (loads Google Fonts)
//   android/app/src/main/assets/index.html      the offline page bundled into the Android app
//   android/app/src/main/assets/fonts/*         bundled fonts (SIL OFL 1.1)
// Usage: node anti-squat-lab/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = f => fs.readFileSync(path.join(here, f), 'utf8');
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); console.log('wrote', path.relative(process.cwd(), f), `${(s.length / 1024).toFixed(1)} KB`); };

const head = read('src/head.html');
const sim = read('src/sim.js');
const app = read('src/app.js');
if (!head.includes('<!--FONTS-->') || !head.includes('<!--BODY-->')) throw new Error('head.html is missing a build marker');
const [docHead, docBody] = head.split('<!--BODY-->');
const script = `<script>\n${sim}\n${app}\n</script>\n`;

const GOOGLE_FONTS = [
  '<link rel="preconnect" href="https://fonts.googleapis.com">',
  '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
  '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap">',
].join('\n');

const face = (family, weight, file) =>
  `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url("fonts/${file}") format("woff2")}`;
const LOCAL_FONTS = `<style>\n${[
  face('Barlow Condensed', 600, 'barlow-condensed-600.woff2'),
  face('Barlow Condensed', 700, 'barlow-condensed-700.woff2'),
  face('IBM Plex Mono', 400, 'ibm-plex-mono-400.woff2'),
  face('IBM Plex Mono', 500, 'ibm-plex-mono-500.woff2'),
  face('IBM Plex Sans', '100 700', 'ibm-plex-sans-var.woff2'),
].join('\n')}\n</style>`;

// 1. Web page (published as an Artifact; the host adds the document skeleton).
write(path.join(here, '..', 'anti-squat-lab.html'),
  docHead.replace('<!--FONTS-->', GOOGLE_FONTS) + docBody + script);

// 2. Android asset page: a complete, offline document.
const assets = path.join(here, 'android', 'app', 'src', 'main', 'assets');
const appDoc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
${docHead.replace('<meta name="claude:viewport-fit-sides" content="cover">\n', '').replace('<!--FONTS-->', LOCAL_FONTS).trim()}
<script>window.ASL_APP = true;</script>
</head>
<body>
${docBody.trim()}
${script}</body>
</html>
`;
write(path.join(assets, 'index.html'), appDoc);
for (const f of fs.readdirSync(path.join(here, 'fonts'))) {
  fs.mkdirSync(path.join(assets, 'fonts'), { recursive: true });
  fs.copyFileSync(path.join(here, 'fonts', f), path.join(assets, 'fonts', f));
}
console.log('copied fonts');
