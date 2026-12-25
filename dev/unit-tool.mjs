// Check or bundle a unit folder.
//   node dev/unit-tool.mjs check  content/units/demo      (a folder, or one unit file)
//   node dev/unit-tool.mjs bundle content/units/demo demo.json
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { mergeIncludes, validateUnit, unitKeys } from '../js/schema.js';

const MIME = { '.png': 'png', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.webp': 'webp', '.gif': 'gif', '.svg': 'svg+xml' };
const [command, path = 'content/units/demo', out] = process.argv.slice(2);
if (!['check', 'bundle'].includes(command)) {
  console.error('Usage: unit-tool.mjs check <unit folder or file>\n       unit-tool.mjs bundle <unit folder> <output.json>');
  process.exit(2);
}

const json = (f) => {
  try { return JSON.parse(readFileSync(f, 'utf8')); } catch (e) { console.error(`${f}: ${e.message}`); process.exit(1); }
};
const isFolder = statSync(path).isDirectory();
let data = json(isFolder ? join(path, 'unit.json') : path);
if (isFolder) data = mergeIncludes(data, (data.include ?? []).map((f) => json(join(path, f))));

const { errors, warnings } = validateUnit(data, { requireEmbedded: !isFolder });
const images = new Set([...(data.cards ?? []), ...(data.diagrams ?? [])].map((x) => x?.image).filter(Boolean));
if (isFolder && !errors.length) {
  for (const name of images) {
    if (data.images?.[name]) continue;
    const file = join(path, name);
    if (!existsSync(file)) errors.push({ path: name, message: 'This image file does not exist.' });
    else if (!MIME[extname(file).toLowerCase()]) errors.push({ path: name, message: 'Unsupported image type.' });
    else if (extname(file) === '.svg' && !/<svg[^>]*\swidth=[^>]*\sheight=/.test(readFileSync(file, 'utf8'))) {
      errors.push({ path: name, message: 'The <svg> element needs width and height attributes.' });
    }
  }
}
warnings.forEach((w) => console.log(`warning  ${w.path}: ${w.message}`));
errors.forEach((e) => console.log(`error    ${e.path}: ${e.message}`));
if (errors.length) process.exit(1);
console.log(`OK: ${data.unit.title} (version ${data.unit.version}), ${unitKeys(data).length} study points, ${images.size} images`);

if (command === 'bundle') {
  if (!out) { console.error('Give an output file name.'); process.exit(2); }
  data.images = { ...(data.images ?? {}) };
  for (const name of images) {
    data.images[name] ??= `data:image/${MIME[extname(name).toLowerCase()]};base64,${readFileSync(join(path, name)).toString('base64')}`;
  }
  delete data.$schema;
  writeFileSync(out, JSON.stringify(data, null, 1));
  console.log(`Wrote ${out}`);
}
