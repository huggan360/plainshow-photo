# Changelog

## v0.9.1

- **Water** shows lights as it does in the world: a streak of glints broken up by the ripples, in place of a smooth white spot. Clouds are mirrored in it too.
- **Clouds** are built up from billows with a flat bottom, and drawn finer without grain. They get sharper still when you stop moving things, and follow hair and leaves in front without a dark rim.
- **Fog** has a **Height**, so that it can lie over just a field, and a **Variation** that makes it thicker in some places than in others.
- Light on dark woods and clothes keeps them dark instead of painting them flat.

## v0.9.0

- **3D** is a tab of its own (D), with light sources, fog and clouds.
- **Fog** is a real volume in the scene instead of the old mist. It has banks and wisps that are as large up close as far away, lies along the ground as low as you want, and glows around lamps and against the light. Photos with mist keep their settings, but look a little different.
- **Clouds** can be placed in the scene, up to six. Each is a billowing body with a bright and a dark side, lit by the photo's light and your light sources, and stands behind or in front of things by depth. Drag it on the photo or in 3D, and roll the dice for another shape.
- **Light sources** are lit anew. Their light fills the air around them, passes in front of and behind things by depth, falls off with distance and lands on what is near, so it no longer stops at whatever stands closest to you.
- **One way**: a light can shine in one direction. Drag the end of its line on the photo or in 3D to turn it, and set how wide the beam is.
- **A much better depth model** for lights, mist, depth blur and the 3D view: hair, faces, branches and skies keep their shape. It downloads once (670 MB) and needs 5 GB of free memory; with less, the small one is used as before. A photo that already has a depth map keeps it until you press **Measure the depth again** in the 3D view.
- **The 3D view** is a solid relief with the depth in colors from near to far, a scale that shows where each light is, height lines and a faint mesh. It can show the photo's own colors too. The glow is gone.
- **NVIDIA cards**: the light is path traced. It bounces between surfaces and gets more exact for as long as the photo is left alone, and a saved photo gets 96 paths for each point. The AI models run on the card as well, with nothing but its usual driver.
- The button for AI suggestions no longer glows.

## v0.8.0

- **Mist** is a volume of its own now. It drifts in banks, lies thicker along the ground and stands between things at different distances.
- The lights in the photo light it up by themselves: street lamps, signs, windows, the moon and the sun, each in its own color. What stands in between throws shadows through the mist. Your own light sources do the same.
- What is far into the mist gets softer, while hair and leaves in front stay sharp.
- Reflections and light on things follow their real outlines. The subject is cut out by the same model as for masks, and surfaces follow the photo's own edges, so light no longer leaves a rim around people or spots on dark streets.
- **Frames** is a tab of its own (T), with 64 frames in eight categories shown on your photo: mats, wood, metal, film, instant photos, torn paper, brush strokes, blurred edges and more. Each can be made wider or narrower, and most can have any color.
- Removing noise shows its progress in the corner only, and you can go on editing meanwhile. The progress on the photo no longer flashes by when something is already found.
- The sliders for mist are the same. How fine the mist is drawn while you edit follows the graphics card, and a saved photo gets it finer.

## v0.7.0

- **AI suggestions** shows six edits drawn on your photo to choose from: three that make the best of it and three bold ones, such as Blockbuster, Cyberpunk, Moonlight, Fairy tale and Film noir. Point at one to see it on the photo. Nothing changes until you click.
- While a model works, its progress is shown on the photo with a way to cancel, and the settings wait until it is done.
- The 3D view works for depth blur and mist too. A glowing frame shows what is sharp or where the mist begins, and can be dragged. The view has its own bar with pictures instead of words.
- Much less text. Buttons and sliders speak for themselves, and what a button is called shows when you point at it.
- A light finds its depth by itself and has one **Depth** slider. Double-click it to go back to automatic. **Behind an object** is gone, as it is no longer needed.
- The settings go all the way down, and the photos below end beside them. Tall, wide and very small photos are shown whole.
- A cleaner start page.

## v0.6.0

- **Suggest an edit**, above Light: AI looks at what the photo is of, its light and its noise, and makes a whole edit that suits it, with a look, areas such as the sky or the subject where they need it, and noise taken away or kept as grain. It says what it did and why. **Another suggestion** gives another style, small previews show the first ones, and a slider sets the strength. It works for many photos at once.
- **Denoise** has its own section. **Denoise with AI** cleans photos taken at high ISO and keeps the detail, with a strength of its own (in the program; the result shows in the browser too). The sliders for doing it by hand are there as well, also for masks.
- Light sources know the depth of the whole photo. A new light goes behind the subject by itself, with nothing to click, and its rays go around what stands in front. **Depth of the light** is always there to move it.
- **Reflections**: a light shines on what is around it the way each surface would. Wet roads, water, glass and metal mirror it, stone only a little. Rays are traced through the photo's depth, so round things are lit evenly, shadows are soft when the light is large, and lit walls give some of their color to what is beside them. **Wet ground** makes a road drier or wetter.
- **See it in 3D**: the photo's depth as a mesh with the light's rays, where they land and what they are thrown on to. Turn it to see it from the side or from above, and drag the light closer or further away.
- When you choose an object, what is under the pointer turns red before you click. The pointer shows what a click will do.
- Depth is measured in much finer steps. Use **Find AI masks and depth again** to measure photos from before.

## v0.5.0

- AI masks can be found again. **Find it again** on a mask looks in another way each time, with another model, and the presets you use afterwards take the new mask. Undo brings back the one before. **Click to add**, **Click to remove**, **Paint more** and **Paint away** correct what is left. **Photo, Find AI masks and depth again** starts over for all chosen photos.
- Fixed: after switching photos while a mask was being found, the next photo could get and keep the mask of the photo before. Photos that already have such a mask are put right with **Find AI masks and depth again**.
- Masks of a photo you leave before they are ready are now finished in the background.
- 100 presets, 37 of them new. **Retro** is a new category of 19: decades, instant film, home movies, video tape, toy cameras, old prints and more.
- The preset you just used has a strength, from 0 to 150. Presets can be searched and marked as favorites, which follow to your other devices.
- **Retro** in Effects: frames, dust and scratches, color shift and scan lines. A frame makes the photo a little smaller instead of covering it.
- **Compare side by side** (Y): before and after with a line to drag.

## v0.4.0

- A light source can stand behind something in the photo. Choose **Behind something** and click the person or thing: the program finds it, measures how far away it is and puts the light behind it. What is in front hides the light, its edges catch it, and rays are shadowed by it. **Depth of the light** moves it further away or closer. In the browser this works for photos whose depth the program has measured.
- Light on the scene from a light behind something falls on what is further away, not on the front of the subject.
- Depth blur, mist and lights follow leaves, hair and other fine outlines much more closely.

## v0.3.0

- Automatic light understands the photo. A model on the computer recognises what it is of, among 21 kinds of scene, and light, white balance, presence and noise reduction follow from that: snow stays white, night stays night, fog keeps its veil, a sunset stays warm, and a portrait is measured on the skin. The program says which scene it saw. Color and presence you have set yourself are left alone. In the browser it goes by the photo's light and colors.
- Presets have their own tab (P): 63 of them in nine categories, with previews on your photo. You can add categories of your own. Icons show which use AI masks, depth, automatic light or effects.
- A preset replaces your edits instead of adding to them. **Keep my other edits** leaves what the preset does not change.
- Up to six light sources in one photo, each with its own color, glow, rays and place. The lowest settings are much finer. Photos with the earlier light source look as before.
- Masks have their settings before you place them: brush size, feather and strength shown on the picture, and color ranges by hand with hue, saturation and brightness.
- Linear and radial gradients, the point of an object mask, and healing spots can be moved and reshaped at any time.
- Hold the right mouse button on the picture to see it without edits, or click it to switch.
- Zooming goes to where the pointer is.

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
