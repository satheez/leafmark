// Writes THIRD_PARTY_NOTICES.md: licenses of every open-source package bundled into the app.
// Usage: node scripts/collect-notices.mjs   (after `npm install` in renderer/)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rendererPkg = JSON.parse(fs.readFileSync(path.join(root, 'renderer/package.json'), 'utf8'));
const req = createRequire(path.join(root, 'renderer/package.json'));

const seen = new Map();
const missing = [];
function pkgDir(name, from) {
  try {
    const r = createRequire(path.join(from, 'package.json'));
    return path.dirname(r.resolve(`${name}/package.json`));
  } catch {
    // packages that block package.json via "exports"
    let dir = from;
    while (dir !== path.dirname(dir)) {
      const cand = path.join(dir, 'node_modules', name);
      if (fs.existsSync(path.join(cand, 'package.json'))) return cand;
      dir = path.dirname(dir);
    }
    return null;
  }
}
function visit(name, from) {
  const dir = pkgDir(name, from);
  if (!dir) { missing.push(name); return; }
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const key = `${pkg.name}@${pkg.version}`;
  if (seen.has(key)) return;
  const licFile = fs.readdirSync(dir).find((f) => /^(licen[sc]e|copying)(\.|$)/i.test(f));
  seen.set(key, {
    name: pkg.name, version: pkg.version,
    license: typeof pkg.license === 'string' ? pkg.license : (pkg.license?.type || 'see text'),
    homepage: pkg.homepage || (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) || '',
    text: licFile ? fs.readFileSync(path.join(dir, licFile), 'utf8').trim() : null,
  });
  for (const dep of Object.keys(pkg.dependencies || {})) visit(dep, dir);
}
for (const dep of Object.keys(rendererPkg.dependencies)) visit(dep, path.join(root, 'renderer'));

const entries = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
let out = '# Third-Party Notices\n\nLeafmark is MIT-licensed original work. Both apps bundle the open-source packages below, each used under its own licence: the Markdown preview (shared by the Mac and Windows apps) and, in the Windows app only, the Microsoft WebView2 SDK and the .NET runtime.\n\n';
out += '| Package | Version | License |\n|---|---|---|\n';
for (const e of entries) out += `| ${e.name} | ${e.version} | ${e.license} |\n`;
out += '\n---\n\n';
for (const e of entries) {
  out += `## ${e.name} ${e.version}\n\n${e.homepage ? e.homepage.replace(/^git\+/, '') + '\n\n' : ''}`;
  out += e.text ? '```text\n' + e.text.replace(/```/g, "'''") + '\n```\n\n' : `License: ${e.license}\n\n`;
}
out += fs.readFileSync(path.join(root, 'scripts/notices-windows.md'), 'utf8');
fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.md'), out);
console.log(`${entries.length} packages written to THIRD_PARTY_NOTICES.md` + (missing.length ? `; not installed (optional deps): ${[...new Set(missing)].join(', ')}` : ''));
