import assert from 'node:assert/strict';
import fs from 'node:fs';

// Inspect the release bundle: mocked imports can hide the no-op service.
const filename = process.argv[2] || 'android/app/build/generated/sourcemaps/react/release/index.android.bundle.map';
const map = JSON.parse(fs.readFileSync(filename, 'utf8'));
function collectSources(sourceMap) {
  return [...(sourceMap.sources || []), ...(sourceMap.sections || []).flatMap((section) => collectSources(section.map))];
}
const sources = collectSources(map).map((source) => source.replaceAll('\\', '/'));
for (const module of ['register.android.ts', 'service.android.ts', 'FilamentWidget.tsx']) {
  assert.ok(sources.some((source) => source.endsWith('/src/widgets/' + module)), 'Android release is missing ' + module);
}
assert.ok(!sources.some((source) => source.endsWith('/src/widgets/service.ts')), 'Android release contains the no-op widget service');
console.log('Android release bundle includes the native widget renderer and sync service.');
