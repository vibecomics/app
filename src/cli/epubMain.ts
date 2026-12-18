/**
 * The standalone EPUB-export script, `vibecomics-to-epub.mjs`:
 *
 *   node vibecomics-to-epub.mjs [--project <name>] [options]
 *
 * Builds a fixed-layout EPUB from a VibeComics project — one full-page image per page, like
 * `vibecomics-to-cbz` but packaged as an EPUB instead of a CBZ, with Amazon's Kindle "Panel View"
 * regions written into every page (buildEpub.ts, shared with the browser's own "Export to EPUB"
 * button): tapping a panel on a Kindle zooms to just that panel, in panel order. Storage and
 * rendering are exactly vibecomics-to-cbz's — see openProjectSession.ts and renderPages.ts — this
 * script only differs in the archive it packages the rendered pages into.
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildEpub } from '../utils/cbz/buildEpub';
import { errorMessage } from '../utils/errors';
import { UsageError, parseArgv } from './args';
import { openProjectSession } from './openProjectSession';
import type { PrintAssets } from './print';
import { renderPages } from './renderPages';

export interface EpubIo {
  env: Record<string, string | undefined>;
  cwd: string;
  fetch?: typeof fetch;
  printAssets: PrintAssets;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export const EPUB_HELP = `vibecomics-to-epub: build a fixed-layout EPUB from a VibeComics project.

Usage
  node vibecomics-to-epub.mjs [--project <name>] [options]

Storage
  Uses the same login/connection vibecomics.mjs already has saved (run "vibecomics auth login"
  or "vibecomics storage connect <connectionString>", and "vibecomics storage openProject <name>",
  with the main CLI first) — nothing is configured separately here.
  --project <name>  Open this project instead of whichever one is already open. Or set
                     VIBECOMICS_PROJECT.

Options
  --out <file>      Where to write. Default: "<Title>.epub" in the current folder.
  --width <px>      Page width in pixels; height follows the project's own page ratio. Default 1600.
  --quality <0-100> JPEG quality. Default 85.
  --chrome <path>   The Chrome or Chromium to use (or set VIBECOMICS_CHROME). Needed on this
                     machine, the same as "vibecomics print".
  --help            This text.

What it does
  Renders each page in real Chrome exactly like "vibecomics print" does for its PDF — the panel
  image (if visible) or its visible layers, then bubbles on top — and writes one full-page JPEG
  per page into a fixed-layout EPUB 3, plus Amazon's Kindle Panel View regions for every panel.
  Validate the result (epubcheck, or Kindle Previewer) before publishing: this is a best-effort
  package, not guaranteed to pass every store's checks unmodified.`;

interface Args {
  help: boolean;
  project?: string;
  out?: string;
  width: number;
  quality: number;
  chrome?: string;
}

function parseArguments(argv: string[], env: EpubIo['env']): Args {
  const { positional, flags } = parseArgv(argv);
  if (positional.length)
    throw new UsageError(`Unexpected argument "${positional[0]}". See --help.`);
  const known = ['out', 'width', 'quality', 'project', 'chrome', 'help'];
  for (const name of flags.keys()) {
    if (!known.includes(name)) throw new UsageError(`Unknown option --${name}. See --help.`);
  }
  const text = (name: string, fallback?: string): string | undefined => {
    const value = flags.get(name);
    if (value === true) throw new UsageError(`--${name} needs a value.`);
    return value ?? fallback;
  };
  const width = Number(text('width', '1600'));
  if (!Number.isFinite(width) || width <= 0)
    throw new UsageError('--width must be a positive number.');
  const quality = Number(text('quality', '85'));
  if (!Number.isFinite(quality) || quality < 1 || quality > 100) {
    throw new UsageError('--quality must be between 1 and 100.');
  }
  return {
    help: flags.has('help'),
    project: text('project', env.VIBECOMICS_PROJECT),
    out: text('out'),
    width,
    quality,
    chrome: text('chrome', env.VIBECOMICS_CHROME),
  };
}

const slug = (title: string) => title.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'comic';

/** Run the script; resolves to the process exit code. */
export async function runEpub(argv: string[], io: EpubIo): Promise<number> {
  let finish: (() => Promise<void>) | undefined;
  try {
    const args = parseArguments(argv, io.env);
    if (args.help) {
      io.stdout(`${EPUB_HELP}\n`);
      return 0;
    }

    const session = await openProjectSession(io, args.project);
    finish = session.finish;
    const { project } = session;

    io.stdout(`${project.title}: ${project.pages.length} pages.\n`);
    const pages = await renderPages(
      project,
      { chrome: args.chrome, width: args.width, quality: args.quality },
      io.printAssets,
      session.download,
      (i, total, title) => io.stdout(`  page ${i}/${total}${title ? ` - ${title}` : ''}\n`)
    );

    const outPath = path.resolve(io.cwd, args.out ?? `${slug(project.title || 'comic')}.epub`);
    const epub = buildEpub(project, pages);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, epub);
    io.stdout(
      `Wrote ${outPath} (${(epub.length / 1048576).toFixed(1)} MB, ${pages.length} pages)\n`
    );
    return 0;
  } catch (e) {
    io.stderr(`error: ${errorMessage(e)}\n`);
    return e instanceof UsageError ? 2 : 1;
  } finally {
    await finish?.();
  }
}
