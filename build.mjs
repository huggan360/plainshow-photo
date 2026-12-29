// Builds the interface into dist/app. dist/ is committed, so the program builds without Node.
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
await rm('dist/app', { recursive: true, force: true }); await mkdir('dist/app', { recursive: true });
await build({ entryPoints: ['src/app/main.tsx'], bundle: true, minify: true, format: 'esm', target: 'chrome120', jsx: 'automatic', loader: { '.webp': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"' }, outfile: 'dist/app/app.js', logLevel: 'warning' });
await writeFile('dist/app/app.css', (await Promise.all(['assets/kit.css', 'src/ui/editor.css'].map((f) => readFile(f, 'utf8')))).join('\n'));
await cp('src/app/index.html', 'dist/app/index.html');
for (const f of ['worker.js', 'libraw.js', 'libraw.wasm']) await cp('node_modules/libraw-wasm/dist/' + f, 'dist/app/' + f);

// The Cloud extension's page: the same editor on another host. cloud/js is committed too; Cloud's server does not build.
await rm('cloud/js', { recursive: true, force: true }); await mkdir('cloud/js', { recursive: true });
await build({ entryPoints: ['src/cloud/main.tsx'], bundle: true, minify: true, format: 'esm', target: ['chrome107', 'firefox115', 'safari16.4'], jsx: 'automatic', loader: { '.webp': 'dataurl' }, define: { 'process.env.NODE_ENV': '"production"' }, outfile: 'cloud/js/editor.js', logLevel: 'warning' });
await cp('src/ui/editor.css', 'cloud/js/editor.css'); await cp('lang', 'cloud/js/lang', { recursive: true });
for (const f of ['worker.js', 'libraw.js', 'libraw.wasm']) await cp('node_modules/libraw-wasm/dist/' + f, 'cloud/js/' + f);
