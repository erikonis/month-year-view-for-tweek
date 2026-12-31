// Builds the store packages into dist/: a folder to load unpacked and a zip, for each
// browser. They differ only in the manifest.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));

const notes = (await readFile(path.join(root, 'CHANGELOG.md'), 'utf8')).split(/^## /m)
  .find((part) => part.startsWith(`${manifest.version}\n`))?.slice(manifest.version.length).trim();
if (!notes) throw new Error(`CHANGELOG.md has no part for ${manifest.version}`);

for (const browser of ['chrome', 'firefox']) {
  const out = path.join(root, 'dist', browser);
  const zip = path.join(root, 'dist', `${browser}-${manifest.version}.zip`);
  await rm(out, { recursive: true, force: true });
  await rm(zip, { force: true });
  await mkdir(out, { recursive: true });
  for (const part of ['src', 'icons']) await cp(path.join(root, part), path.join(out, part), { recursive: true });

  const own = structuredClone(manifest);
  if (browser === 'firefox') {
    delete own.minimum_chrome_version;
    own.background = { scripts: [own.background.service_worker], type: 'module' };
    own.incognito = 'not_allowed'; // Mozilla forbids saving anything from private windows
    own.browser_specific_settings = {
      gecko: {
        id: 'month-year-view@for-tweek', // never change it: Firefox would see another add-on
        strict_min_version: '147.0', // the first with the Navigation API, used in content.js
        data_collection_permissions: { required: ['none'] }, // tasks stay in the browser
      },
    };
  }
  await writeFile(path.join(out, 'manifest.json'), `${JSON.stringify(own, null, 2)}\n`);
  execFileSync('zip', ['-qrX', zip, '.'], { cwd: out });
  console.log(path.relative(root, zip));
}
console.log(`\nRelease notes for ${manifest.version}:\n\n${notes}`);
