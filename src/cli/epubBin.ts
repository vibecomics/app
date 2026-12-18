/** Entry point of the bundled EPUB-export script (public/vibecomics-to-epub.mjs). */
import { runEpub } from './epubMain';
import type { PrintAssets } from './print';

declare const __PRINT_ASSETS__: PrintAssets;

const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  process.stderr.write(
    `error: vibecomics-to-epub needs Node.js 20 or newer (this is ${process.version}).\n`
  );
  process.exit(1);
}

process.exitCode = await runEpub(process.argv.slice(2), {
  env: process.env,
  cwd: process.cwd(),
  printAssets: __PRINT_ASSETS__,
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
});
