# PlainShow Photo: notes for developers and AI agents

One engine, two hosts. `src/core` has the recipe (what an edit is), the WebGL
renderer, RAW development and syncing; `src/ui` the editor. The editor reaches
photos only through `Host` (`src/ui/host.ts`): `src/app` is the program's,
`src/cloud` the browser's, and both use `src/ui/cloud.ts` for photos in Cloud.

- `desktop/`: the program (C++20, Qt WebEngine). `main.cpp` serves the interface
  and the API at `app://photo/`. The page only sees ids of files the person
  opened. Request bodies do not pass through Qt's scheme handler reliably, so
  small ones travel in a header and large ones as a download (`call()` in
  `src/app/main.tsx`). `cloud.h` signs in and passes on only the few addresses
  the editor needs; the app password stays out of the page. `segment.cpp` runs
  the AI models.
- `cloud/`: the Nextcloud app `plainshow_photo`. It uses classes of Cloud's
  `plainshow` app (albums, kit), so it needs that app.
- An edit holds only values that differ from the defaults. Two devices' edits
  are merged per setting (`merge` in `recipe.ts`); the server answers 409 with
  the newest edit when it has moved on.
- On the server an edit's recipe, masks and previews are files in `<owner>/photo_edits/<file id>/` in Cloud's data folder (`Service/Edits.php`);
  the database only holds the revision and the recipe's place.
- AI masks are found where models can run and stored as PNG beside the edit.
  `computedFor` says which version of the photo a mask belongs to; pasting
  clears it, which is what queues the mask to be found again.
- The server never develops a photo. Whoever edits uploads the finished look.
- The interface follows kit: `ps-*` classes, `--ps-*` tokens, the theme's
  accent, no middle dots.

## Work

- After changing `src/`, `lang/` or `assets/kit.css`: `node build.mjs`, and commit
  `dist/` and `cloud/js/`. Servers and the CMake build do not run Node.
- `npm test` also fails when a text has no Swedish or Dutch translation
  (`lang/*.json`). Types: `npx tsc`.
- `tests/tools/build.sh <folder>` builds the program quickly;
  `tests/tools/screen.sh <program> --drive tests/x.steps.js <pictures> <photo>`
  runs steps in it on an invisible screen. Check with CMake too before a release.
- `tests/cloud_api.py` checks the server's API with two accounts. Use a test
  Cloud, never a real one.
- Releases: a `## vX.Y.Z` section in CHANGELOG.md, the version in
  `CMakeLists.txt`, `package.json` and `cloud/appinfo/info.xml`, a tag `vX.Y.Z`.
