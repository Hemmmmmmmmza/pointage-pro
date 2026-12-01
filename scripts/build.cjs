'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist');
fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
for (const entry of ['index.html', 'Index.html', 'manifest.webmanifest', 'sw.js', 'pwa.js', 'icons', 'vendor']) {
  fs.cpSync(path.join(root, entry), path.join(output, entry), { recursive: true });
}
fs.writeFileSync(path.join(output, '.nojekyll'), '');
console.log('Static phone app packaged in dist/. No user records included.');
