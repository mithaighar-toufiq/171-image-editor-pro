# #171 Image Editor Pro (Advanced)

Built by MITHAIGHAR TOUFIQ

A Canvas-based image editor that runs fully offline. Open `index.html` by
double-clicking it (file:// works). No server, no CDN, no external fonts,
images or libraries.

## Honest note about the sample image

No photo file is bundled with this project. The starting picture is a
generated sample scene (sky, sun, mountains, lake, pine trees) drawn in code
with the Canvas 2D API, and it is labelled "GENERATED SAMPLE IMAGE" inside
the picture itself. Upload your own image to edit a real photo. Uploads are
read locally with FileReader and never leave your device.

## Features

- Generated sample image plus upload of your own image (PNG, JPG, GIF, WebP,
  BMP and similar, max 15 MB, with type and size validation).
- Seven real filters applied through the canvas filter pipeline:
  brightness, contrast, saturation, grayscale, sepia, blur and hue rotate,
  each with a slider and a live value. The exact filter string is shown.
- Six one-click presets: Normal, Vivid, Mono, Vintage, Cool, Warm.
- Rotate left/right in 90 degree steps, flip horizontal and vertical.
- Center-crop presets: Original, 1:1, 4:3, 3:2, 16:9, 9:16. The canvas
  output size updates to the cropped size.
- Brush annotation: draw directly on the image with color and size controls.
  Strokes are stored as normalized points so they survive re-rendering.
- Text overlays with text, color, size and X/Y position, listed with remove
  buttons. User text is escaped before it is shown in the list.
- Undo and redo history (buttons and Ctrl+Z / Ctrl+Shift+Z), plus full reset.
- Download the edited result as a PNG at the current output size.
- Filter and crop settings are remembered in localStorage on this device.

## Files

- `index.html` - page structure
- `style.css` - styling (dark studio theme, amber accent, responsive)
- `script.js` - all editor logic, no dependencies
- `README.md` - this file

## Limits

- Filters use the browser canvas filter support; very old browsers without
  it will show the image unfiltered but every control still works.
- Editing is non-destructive inside the page; the downloaded PNG is the
  flattened result. The original uploaded file is never modified.

Built by MITHAIGHAR TOUFIQ
