import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('typescript');
function load(path, imports) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { module, exports: module.exports, require: name => imports[name] ?? {} });
  return module.exports;
}
const photo = load('../lib/deskPhotoLayout.ts', {});
const service = load('../lib/recruitService.ts', {
  './deskPhotoLayout': photo,
  './mediaService': { replitMediaPath: value => value.replace('jhmedia://', '') },
});
const normalize = value => JSON.parse(JSON.stringify(value));
for (const key of service.DESK_PHOTO_KEYS) {
  assert.ok(typeof photo.DESK_PHOTO_ASPECTS[key] === 'number' && photo.DESK_PHOTO_ASPECTS[key] > 0, `Missing aspect ratio for ${key}`);
}
assert.deepEqual(normalize(photo.normalizeDeskPhotoAdjustment({ zoom: Infinity, x: NaN, y: 'bad' })), { zoom: 1, x: 0, y: 0 });
assert.deepEqual(normalize(photo.normalizeDeskPhotoAdjustment({ zoom: 99, x: -9, y: 9 })), { zoom: 4, x: -1, y: 1 });
let cases = 0;
for (const width of [140, 320, 390, 724]) {
  for (const aspect of Object.values(photo.DESK_PHOTO_ASPECTS)) {
    for (const [iw, ih] of [[1200, 800], [600, 1600], [1000, 1000]]) {
      for (const adjustment of [{ zoom: 1, x: 0, y: 0 }, { zoom: 2.3, x: -1, y: 1 }, { zoom: 4, x: 1, y: -1 }]) {
        const height = width / aspect;
        const geometry = photo.deskPhotoGeometry(width, height, iw, ih, adjustment);
        assert.ok(geometry.left <= 1e-8 && geometry.top <= 1e-8);
        assert.ok(geometry.left + geometry.width >= width - 1e-8);
        assert.ok(geometry.top + geometry.height >= height - 1e-8);
        cases++;
      }
    }
  }
}
const content = {
  text: {
    main_headline: 'Saved framing',
    front_featured_caption: 'Front featured caption',
    continuation_featured_caption: 'Continuation featured caption',
  },
  photos: {
    main_photo: 'jhmedia://users/test-owner/admin-test-photo.jpg',
    front_featured_photo: 'jhmedia://users/test-owner/admin-front-featured.jpg',
    continuation_featured_photo: 'jhmedia://users/test-owner/admin-cont-featured.jpg',
    side_column_photo: 'jhmedia://users/test-owner/admin-side-col.jpg',
    short_notes_photo: 'jhmedia://users/test-owner/admin-short-notes.jpg',
    editor_note_photo: 'jhmedia://users/test-owner/admin-editor-note.jpg',
    behind_story_photo: 'jhmedia://users/test-owner/admin-behind-story.jpg',
    reader_notes_photo: 'jhmedia://users/test-owner/admin-reader-notes.jpg',
    from_desk_caption_photo: 'jhmedia://users/test-owner/admin-from-desk-cap.jpg',
    reader_favorites_photo: 'jhmedia://users/test-owner/admin-reader-fav.jpg',
  },
  photoAdjustments: {
    main_photo: { zoom: 2.3, x: -0.4, y: 0.8 },
    front_featured_photo: { zoom: 1.5, x: 0.2, y: -0.3 },
    continuation_featured_photo: { zoom: 2, x: -0.5, y: 0.5 },
    editor_note_photo: { zoom: 1.8, x: 0.4, y: -0.2 },
  },
};
const encode = content => JSON.stringify({ version: 1, template: 'jesters-desk', content });
const saved = service.parseRecruitPostDesign(encode(content));
const reopened = service.parseRecruitPostDesign(encode(saved.content));
assert.deepEqual(normalize(reopened.content), content);
const legacy = service.parseRecruitPostDesign(encode({ text: {}, photos: content.photos }));
assert.deepEqual(normalize(legacy.content.photoAdjustments), {});
const missing = service.parseRecruitPostDesign(encode({ text: {}, photos: {}, photoAdjustments: content.photoAdjustments }));
assert.deepEqual(normalize(missing.content.photoAdjustments), {});
assert.equal(service.parseRecruitPostDesign('[]').template, 'classic');
assert.ok(!encode(reopened.content).includes('data:image'));
console.log(`PASS: ${cases} crop geometries cover their unchanged frames; framing survives serialize/reopen; legacy and removed photos handled. No database writes.`);
