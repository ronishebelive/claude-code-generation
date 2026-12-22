// Builds dist/yom-echad.html: the whole app in one file (styles, scripts, fonts
// and images inlined), so it opens with a double-click and can be sent as is.
// Usage: node scripts/build.mjs
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(root, path), 'utf8');
const dataURI = (path, type) => `data:${type};base64,${readFileSync(join(root, path)).toString('base64')}`;

// Order matters: each module may only import modules listed before it.
const modules = ['ui', 'catalog', 'views', 'dialogs', 'store', 'assistant', 'app'];

function bundleModule(name) {
  const exported = [];
  let body = read(`js/${name}.js`)
    .replace(/^import \{([^}]+)\} from '\.\/(\w+)\.js';$/gm, (_, names, from) =>
      `const {${names.replace(/ as /g, ': ')}} = modules['${from}'];`)
    .replace(/^export (async function|function|const|let|class) (\w+)/gm, (_, kind, id) => {
      exported.push(id);
      return `${kind} ${id}`;
    })
    .replace(/^export \{([^}]+)\};\s*$/m, (_, names) => {
      exported.push(...names.split(',').map(item => item.trim()).filter(Boolean));
      return '';
    });
  if (/^\s*(import|export)\b/m.test(body)) throw new Error(`js/${name}.js: unsupported import/export form`);
  if (exported.length) body = `${body.trimEnd()}\nreturn { ${exported.join(', ')} };`;
  return `modules['${name}'] = (() => {\n${body.trimEnd()}\n})();`;
}

function inlineCSS(file) {
  return read(`css/${file}`).replace(/url\('\.\.\/(fonts|assets)\/([^']+)'\)/g, (_, folder, name) =>
    `url('${dataURI(`${folder}/${name}`, name.endsWith('.woff2') ? 'font/woff2' : 'image/webp')}')`);
}

const images = Object.fromEntries(readdirSync(join(root, 'assets'))
  .filter(name => (name.endsWith('.webp') && name !== 'hero.webp') || /^art-.*\.svg$/.test(name))
  .sort()
  .map(name => [name, dataURI(`assets/${name}`, name.endsWith('.svg') ? 'image/svg+xml' : 'image/webp')]));

const script = `(() => { 'use strict'; const modules = Object.create(null);
globalThis.embeddedDreamAssets = ${JSON.stringify(images)};
${modules.map(bundleModule).join('\n')}
})();`;

let html = read('index.html')
  .replace(/^\s*<link rel="preload"[^>]*>\n/m, '')
  .replace('href="assets/favicon.svg"', `href="${dataURI('assets/favicon.svg', 'image/svg+xml')}"`)
  .replace(/^(\s*)<link rel="stylesheet" href="css\/([\w-]+\.css)">$/gm, (_, indent, file) =>
    `${indent}<style>\n${inlineCSS(file)}</style>`)
  .replace('<script type="module" src="js/app.js"></script>', () => `<script>\n${script}\n</script>`)
  .replace('</html>', () => `<!-- Heebo font license\n${read('fonts/OFL.txt')}-->\n</html>`);

mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'yom-echad.html'), html);
console.log(`dist/yom-echad.html: ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(2)} MB, ${Object.keys(images).length} images`);
