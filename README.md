# PlainShow Photo

A photo editor for PlainShow, in two forms built from one engine:

- **The program** for Windows and Linux. It opens photos and RAW files from the computer on its own, works as a picture viewer, and edits the photos in a PlainShow Cloud when signed in. It finds subjects, skies and objects with AI models that run on the computer.
- **The Cloud extension**, which puts a pen on photos and albums in PlainShow Cloud and opens the same editor in the browser, also on phones. It needs PlainShow Cloud.

Originals are never touched. An edit is a small recipe kept beside the photo, until **Replace original** makes it part of the file.

## What it does

- Light, color, presence, tone curve, color mixer, color grading, detail, lens, effects, crop, straighten, perspective, healing and cloning
- **AI suggestions**: six whole edits made for the photo, from what it is of, how it measures and how much noise it has. Three make the best of it and three take it somewhere else, and there are always more
- AI denoise for photos at high ISO (in the program), and noise reduction by hand
- Light sources, up to six in any color, that stand in the photo's own depth: things in front cover them, their rays and shadows go around what is there, and wet roads, water, glass and metal reflect them. A 3D view shows the depth as a mesh with the rays, or with what depth blur keeps sharp and where mist begins, and can be turned to move them closer or further away
- Effects: bloom, stars, dream glow, light leaks, and (made in the program) fog and clouds in the scene that the lights in the photo and your own shine through, depth blur and light that follow how far away things are
- 64 frames in eight categories, from mats and wood to film, instant photos and torn paper, in any width and color
- Automatic light, for one photo or many: the program recognises what the photo is of (a portrait, a night street, snow, fog and so on) and sets light and color the way that scene asks for. In the browser it goes by the photo's light and colors
- Masks: subject, sky, background and object (AI, in the program), brush, linear and radial gradients, color and luminance ranges, which can be added, subtracted and intersected. Settings come before the mask is made, and gradients and healing spots can be moved and reshaped afterwards
- RAW files, developed from the sensor's data, with a RAW mark on them
- Masks have the same settings as the whole photo, with their own tone curve, color mixer and color grading
- A file panel with the folders on the computer and in Cloud (in the program)
- A view with only the picture, used when a photo is opened from the computer's file manager
- Copy edits and choose what goes along, paste to many photos at once. AI masks are found again in each photo
- 100 presets in ten categories with previews, strength, search and favorites, and your own presets and categories. Icons show which use AI masks, depth, automatic light or effects
- Every change is saved by itself. Edits to Cloud photos show up on other devices within seconds, and wait on the device while there is no connection
- Save as JPEG, PNG or WebP on the computer or in Cloud

| Key | Action |
| --- | --- |
| E, P, G, D, R, Q, W | Edit, presets, effects, 3D, crop, healing, masking |
| Left, Right | Previous and next photo |
| Ctrl+C, Ctrl+V | Copy and paste edits |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo |
| Ctrl+A, Ctrl+click, Shift+click | Select photos |
| Ctrl+S | Save as |
| Right mouse button, `\` | Before and after |
| Mouse wheel | Zoom where the pointer is |
| O | Show the mask |
| [ and ] | Brush size |
| Z | Zoom to full size |
| V, F | Only the picture, full screen |
| Ctrl+O, Ctrl+, | Open photos, settings |

## The program

Download the archive for your system from [Releases](https://github.com/huggan360/plainshow-photo/releases).

- **Windows:** extract the ZIP and run `bin/plainshow-photo.exe`.
- **Arch and CachyOS:** install `qt6-webengine` and `qtkeychain-qt6`, extract the archive and run `sh ops/install-linux.sh` in it.
- **Other Linux distributions:** build from source.

AI masks, depth effects, denoise and scene recognition download their model the first time (15 to 180 MB each, 670 MB for the exact depth model) and check it. The photos stay on the computer. The exact subject model needs about 7 GB of memory while it works; with less than 9 GB free, a lighter and less exact one is used. The exact depth model needs 5 GB in the same way.

With an NVIDIA card the models run on it, and lights are path traced. On a Linux laptop with two graphics cards, start the program with `prime-run` to draw on the NVIDIA card. `PLAINSHOW_GPU=off` keeps the models on the processor.

### Build

Needs CMake, a C++20 compiler, Qt 6.8 with WebEngine, and QtKeychain on Linux.

```sh
python3 ops/runtime.py
cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build --parallel 3
cmake --install build --prefix "$PWD/out"
```

The interface in `dist/` and `cloud/js/` is committed. After changing `src/` or `lang/`, run `npm ci` and `node build.mjs`.

## The Cloud extension

`plainshow-install` offers it with Cloud. On a server that has PlainShow already, once, as the user that owns Cloud's checkout:

```sh
git clone --branch vX.Y.Z https://github.com/huggan360/plainshow-photo.git <folder beside Cloud>/plainshow-photo
ln -s <that folder>/plainshow-photo/cloud <Cloud>/custom_apps/plainshow_photo
sudo -u www-data php <Cloud>/occ app:enable plainshow_photo
cd /srv/plainshow/core/current && php artisan config:cache   # so Core lists it under Updates
```

After that it is listed under Updates. It needs a Cloud release with the pen (v1.15.0). The server does no image work: browsers and the program develop the photos and upload the finished previews.

## License

AGPL-3.0-or-later, see [LICENSE](LICENSE). [licenses/](licenses/README.md) lists the parts by others.
