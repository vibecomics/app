/**
 * Bundles the vibecomics command line (src/cli/bin.ts and everything it uses)
 * into one file, public/vibecomics.mjs (served at /app/vibecomics.mjs): an
 * agent downloads it and runs it with `node vibecomics.mjs`. The
 * Google client values are baked in from the dotenv files, like the web build
 * (the device client's secret ships by design; see src/drive/deviceOAuth.ts).
 *
 * Run after scripts/build/extract-docs.mjs, which generates the command table.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { googleDefines } from './read-env.mjs';
import { buildPrintAssets } from './print-assets.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const esbuild = createRequire(path.join(ROOT, 'package.json'))('esbuild');

const printAssets = await buildPrintAssets();

// Entries that carry the print page's bundle (they render pages in real Chrome, like `print`).
const CARRIES_PRINT_ASSETS = new Set(['bin.ts', 'cbzBin.ts', 'epubBin.ts']);

const BUNDLES = [
  // The full command line.
  { entry: 'bin.ts', out: 'vibecomics.mjs' },
  // The standalone, long-running "generate every dirty image" script (see src/cli/generateMain.ts).
  { entry: 'generateBin.ts', out: 'vibecomics-generate.mjs' },
  // The standalone CBZ- and EPUB-export scripts (see src/cli/cbzMain.ts, epubMain.ts).
  { entry: 'cbzBin.ts', out: 'vibecomics-to-cbz.mjs' },
  { entry: 'epubBin.ts', out: 'vibecomics-to-epub.mjs' },
];

for (const { entry, out } of BUNDLES) {
  const OUT = path.join(ROOT, 'public', out);
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'src', 'cli', entry)],
    outfile: OUT,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    define: {
      ...googleDefines(),
      ...(CARRIES_PRINT_ASSETS.has(entry) && { __PRINT_ASSETS__: JSON.stringify(printAssets) }),
    },
    banner: {
      js: "#!/usr/bin/env node\nimport { createRequire as __vcCreateRequire } from 'node:module';\nconst require = __vcCreateRequire(import.meta.url);",
    },
    logLevel: 'warning',
  });
  fs.chmodSync(OUT, 0o755);
  console.log(
    `build-cli: wrote ${path.relative(ROOT, OUT)} (${Math.round(fs.statSync(OUT).size / 1024)} KB)`
  );
}
