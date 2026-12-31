import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/web/', root);
const files = ['index.html', 'pointage.js', 'pointage-model.js', 'voyages.js', 'voyages-ui.js', 'pointage-storage.js', 'pointage-reports.js', 'dashboard.js', 'styles.css', 'pointage-catalog.js', 'atlas-cards.js', 'atlas-cards.css', 'custom-cards.js', 'custom-cards-ui.js', 'custom-cards.css', 'declarations.js', 'declarations-ui.js', 'declarations.css'];

await rm(dist, { recursive: true, force: true });
await mkdir(new URL('vendor/', dist), { recursive: true });
await Promise.all([
    copyFile(new URL('node_modules/fflate/umd/index.js', root), new URL('vendor/fflate.js', dist)),
    copyFile(new URL('node_modules/fflate/LICENSE', root), new URL('vendor/fflate-LICENSE.txt', dist)),
    copyFile(new URL('node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2', root), new URL('vendor/instrument-serif.woff2', dist)),
    copyFile(new URL('node_modules/@fontsource/instrument-serif/LICENSE', root), new URL('vendor/instrument-serif-LICENSE.txt', dist)),
    ...files.map(path => copyFile(new URL(path, root), new URL(path, dist))),
    copyFile(new URL('node_modules/html2canvas/dist/html2canvas.min.js', root), new URL('vendor/html2canvas.min.js', dist)),
    copyFile(new URL('node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2', root), new URL('vendor/manrope.woff2', dist)),
    copyFile(new URL('node_modules/@fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2', root), new URL('vendor/space-grotesk.woff2', dist)),
    copyFile(new URL('node_modules/@fontsource-variable/manrope/LICENSE', root), new URL('vendor/manrope-LICENSE.txt', dist)),
    copyFile(new URL('node_modules/@fontsource-variable/space-grotesk/LICENSE', root), new URL('vendor/space-grotesk-LICENSE.txt', dist)),
    copyFile(new URL('node_modules/html2canvas/LICENSE', root), new URL('vendor/html2canvas-LICENSE.txt', dist))
]);

const iconNames = ['archive', 'arrow-down-to-line', 'calendar-days', 'chevron-right', 'clipboard-list', 'files',
    'arrow-left', 'fuel', 'sprout', 'hard-hat', 'footprints', 'user-minus', 'layout-dashboard', 'leaf', 'list-checks', 'menu', 'plus', 'search', 'settings',
    'copy', 'file-pen-line', 'message-circle', 'pencil', 'package', 'boxes', 'arrow-up', 'arrow-down', 'eye', 'eye-off', 'trash-2', 'type', 'list-plus', 'sticky-note', 'layout-template', 'timer', 'tractor', 'truck', 'users', 'x'];
const icons = await Promise.all(iconNames.map(async name => {
    const source = await readFile(new URL('node_modules/lucide-static/icons/' + name + '.svg', root), 'utf8');
    return '.icon-' + name + '{--icon:url("data:image/svg+xml;base64,' + Buffer.from(source).toString('base64') + '")}';
}));
await Promise.all([
    writeFile(new URL('vendor/icons.css', dist), icons.join('\n')),
    copyFile(new URL('node_modules/lucide-static/LICENSE', root), new URL('vendor/lucide-LICENSE.txt', dist)),
    copyFile(new URL('node_modules/fuse.js/LICENSE', root), new URL('vendor/fuse-LICENSE.txt', dist)),
    build({
        absWorkingDir: fileURLToPath(root),
        stdin: { contents: "import Fuse from 'fuse.js/basic'; window.Fuse = Fuse;", resolveDir: fileURLToPath(root) },
        outfile: fileURLToPath(new URL('vendor/fuse.js', dist)),
        bundle: true, platform: 'browser', format: 'iife', target: ['es2018'], minify: true
    })
]);

// Upstream prebuilt bundles embed older jsPDF/DOMPurify copies even when npm resolves
// patched dependencies. Bundle source so package-lock.json controls the code we ship.
const result = await build({
    absWorkingDir: fileURLToPath(root),
    stdin: {
        contents: "import html2pdf from 'html2pdf.js/src/index.js'; window.html2pdf = html2pdf;",
        resolveDir: fileURLToPath(root),
        sourcefile: 'pointage-pdf-entry.js'
    },
    outfile: fileURLToPath(new URL('vendor/html2pdf.bundle.min.js', dist)),
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: ['es2018'],
    minify: true,
    legalComments: 'linked',
    metafile: true,
    banner: { js: '/*! Third-party notices: html2pdf-LICENSE.txt and html2pdf.bundle.min.js.LEGAL.txt */' }
});

// Retain full package licenses as well as esbuild's linked source-code notices.
// Deriving this list from the build inputs avoids attributing stale bundled versions.
const packagePaths = [...new Set(Object.keys(result.metafile.inputs)
    .map(path => path.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1])
    .filter(Boolean))].sort();
const packages = [];
const notices = ['Third-party packages included in html2pdf.bundle.min.js',
    'Source-code notices are also retained in html2pdf.bundle.min.js.LEGAL.txt.'];
for (const path of packagePaths) {
    const directory = new URL(path + '/', root);
    const metadata = JSON.parse(await readFile(new URL('package.json', directory), 'utf8'));
    const licenses = (await readdir(directory, { withFileTypes: true }))
        .filter(entry => entry.isFile() && /^(licen[cs]e|copying|notice)([._-]|$)/i.test(entry.name))
        .map(entry => entry.name).sort();
    if (!licenses.length) throw new Error('Missing license text for bundled package: ' + metadata.name);
    packages.push({ name: metadata.name, version: metadata.version });
    notices.push(`\n${metadata.name}@${metadata.version}\nLicense: ${metadata.license || 'See notices below'}`);
    for (const filename of licenses) {
        notices.push(`\n--- ${filename} ---\n` + await readFile(new URL(filename, directory), 'utf8'));
    }
}
const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
for (const [name, version] of Object.entries({
    'html2pdf.js': manifest.dependencies['html2pdf.js'],
    jspdf: manifest.overrides.jspdf,
    dompurify: manifest.overrides.dompurify
})) {
    const bundled = packages.filter(packageInfo => packageInfo.name === name);
    if (!bundled.length || bundled.some(packageInfo => packageInfo.version !== version)) {
        throw new Error(`Unexpected ${name} version in PDF bundle; expected ${version}.`);
    }
}
await writeFile(new URL('vendor/html2pdf-LICENSE.txt', dist), notices.join('\n'), 'utf8');
console.log('PDF bundle built from source:', packages.map(item => `${item.name}@${item.version}`).join(', '));
