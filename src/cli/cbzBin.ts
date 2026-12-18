/** Entry point of the bundled CBZ-export script (public/vibecomics-to-cbz.mjs). */
import { runCbz } from './cbzMain';
import type { PrintAssets } from './print';

declare const __PRINT_ASSETS__: PrintAssets;

const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  process.stderr.write(
    `error: vibecomics-to-cbz needs Node.js 20 or newer (this is ${process.version}).\n`
  );
  process.exit(1);
}

process.exitCode = await runCbz(process.argv.slice(2), {
  env: process.env,
  cwd: process.cwd(),
  printAssets: __PRINT_ASSETS__,
  stdout: (text) => void process.stdout.write(text),
  stderr: (text) => void process.stderr.write(text),
});
