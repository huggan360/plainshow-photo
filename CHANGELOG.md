# Changelog

## v0.2.1

- RAW files without a picture inside, such as many DNG files, have a thumbnail.
- One-click looks add less light to a photo that is already bright all over.

## v0.2.0

- A new Effects tab (G). One click fits a whole look to the photo: golden hour, dream, city lights, old film, morning mist or depth blur. Everything can be changed afterwards: a light source you place on the picture with glow and rays, bloom, red film glow, stars and streaks, dream glow and light leaks, and one slider for all of it.
- Effects that follow the scene, made in the program with a depth model that runs on the computer: light falling on the scene, mist between near and far, and depth blur where a click chooses what is sharp. Cloud keeps the depth map, so the web editor shows and changes these too.
- Automatic light: the wand beside Light sets exposure, highlights, shadows, whites, blacks and contrast from the photo itself, in every chosen photo at once.
- Effects are parted into Vignette, Blur vignette and Grain. Both vignettes have a shape from square to round and a middle that can be placed on the picture. The blur can be soft, like a lens, zoomed, spun or in motion.
- Your presets are the same for photos on the computer and in Cloud. What one place cannot make, such as AI masks on the web, waits until the photo is opened in the program.
- The program keeps small copies of your photos, so a folder shows at once the next time: 300 MB at most, the ones not used for longest go first.
- Cloud removes masks that no edit uses any more.

## v0.1.2

- In Cloud, edits, masks and previews are kept in the photo owner's own folder in Cloud's data folder (`<user>/photo_edits/<photo>/`), on the same drive as the files. The database only holds a small index. Edits from earlier versions keep working and move over the next time they are saved.
- Only Cloud's part changed; the program for the computer is the same as v0.1.1.

## v0.1.1

- The Windows program builds.

## v0.1.0

- The first version: a photo editor for the computer and for PlainShow Cloud, with RAW files, masks, AI masks on the computer, copying edits to many photos, presets, and edits that sync between devices and work without a connection.
- The top bar has the PlainShow mark, menus and settings (theme, accent color, language, picture viewer), and shows when edits were saved or synced.
- Masks have the same sections as the whole photo: light, color, presence, tone curve, color mixer, color grading and detail, and can be renamed, duplicated and inverted.
- The program has a file panel with the folders on the computer and in Cloud, panels that can be made wider, and a view with only the picture.
