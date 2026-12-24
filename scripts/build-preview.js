// Builds one self-contained page that runs the real booking rules in the browser on demo data.
import { build } from 'esbuild'; import fs from 'node:fs'; import path from 'node:path';
const root = path.join(import.meta.dirname, '..'), r = await build({ entryPoints: [path.join(root, 'scripts/preview-entry.js')], bundle: true, format: 'iife', target: 'es2022', write: false, charset: 'utf8', legalComments: 'none' });
let html = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'); const css = fs.readFileSync(path.join(root, 'public/styles.css'), 'utf8');
html = html.replace('<link rel="stylesheet" href="/styles.css">', () => `<style>${css}</style>`).replace('<script type="module" src="/js/main.js"></script>', () => `<script>${r.outputFiles[0].text.replace(/<\/script/g, '<\\/script')}</script>`)
  .replace('</title>', '</title>\n<meta name="claude:search" content="A working preview of a Maldives speedboat and ferry booking website in navy and turquoise. Passengers search trips, pick numbered seats, pay in test mode and get a QR ticket. Operators and a Super Admin have their own dashboards. All data is demo data.">');
fs.mkdirSync(path.join(root, 'preview'), { recursive: true }); fs.writeFileSync(path.join(root, 'preview/index.html'), html); console.log('preview/index.html', Math.round(html.length / 1024) + ' KB');
