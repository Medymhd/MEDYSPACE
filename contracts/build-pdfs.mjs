/**
 * Render the MEDYSPACE contract and quotation HTML templates to PDF using
 * headless Chrome/Edge (no extra packages required).
 *
 *   node contracts/build-pdfs.mjs
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname);
const documents = [
  ['source/service-agreement.html', 'MEDYSPACE-Service-Agreement-Template.pdf'],
  ['source/quotation.html', 'MEDYSPACE-Quotation-Template.pdf'],
];

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find((candidate) => existsSync(candidate));
}

const browser = findBrowser();
if (!browser) {
  console.error('No Chrome/Edge found. Set CHROME_PATH to a Chromium browser executable.');
  process.exit(1);
}

for (const [source, output] of documents) {
  const sourcePath = join(root, source);
  const outputPath = join(root, output);
  if (!existsSync(sourcePath)) {
    console.error(`Missing source: ${sourcePath}`);
    process.exit(1);
  }
  const profile = mkdtempSync(join(tmpdir(), 'medyspace-pdf-'));
  try {
    const result = spawnSync(
      browser,
      [
        '--headless=new',
        '--disable-gpu',
        '--hide-scrollbars',
        '--no-pdf-header-footer',
        '--print-to-pdf-no-header',
        `--user-data-dir=${profile}`,
        `--print-to-pdf=${outputPath}`,
        '--virtual-time-budget=4000',
        pathToFileURL(sourcePath).href,
      ],
      { encoding: 'utf8', timeout: 60_000 },
    );
    if (result.status !== 0 || !existsSync(outputPath)) {
      console.error(`Failed to render ${source}`);
      if (result.stderr) console.error(result.stderr.slice(0, 1200));
      process.exit(1);
    }
    console.log(`wrote ${output}`);
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
