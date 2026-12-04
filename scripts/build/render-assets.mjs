import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { googleDefines } from './read-env.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const esbuild = createRequire(path.join(ROOT, 'package.json'))('esbuild');

/** The page "vibecomics render" runs in headless Chrome, built first so the CLI can carry it. */
export async function buildRenderAssets() {
  const { outputFiles } = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'render', 'page.tsx')],
    outdir: path.join(ROOT, 'public'),
    write: false,
    bundle: true,
    minify: true,
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    define: {
      ...googleDefines(),
      'process.env.NODE_ENV': '"production"',
      'import.meta.env.BASE_URL': '"/"',
    },
    plugins: [
      {
        name: 'render-storage',
        setup(build) {
          build.onResolve({ filter: /\/storage\/activeBackend$/ }, () => ({
            path: path.join(ROOT, 'src', 'render', 'storageShim.ts'),
          }));
        },
      },
    ],
    logLevel: 'warning',
  });
  const text = (extension) => outputFiles.find((f) => f.path.endsWith(extension)).text;
  return { js: text('.js'), css: text('.css') };
}
