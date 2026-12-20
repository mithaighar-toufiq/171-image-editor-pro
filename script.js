"use strict";
/* #171 Image Editor Pro - Advanced
   Canvas editor. Sample image is drawn in code. Uploads are read locally
   with FileReader and never leave the device. No external assets. */

var FILTER_DEFS = [
  { key: "brightness", label: "Brightness", min: 0, max: 200, def: 100, unit: "%" },
  { key: "contrast", label: "Contrast", min: 0, max: 200, def: 100, unit: "%" },
  { key: "saturation", label: "Saturation", min: 0, max: 300, def: 100, unit: "%" },
  { key: "grayscale", label: "Grayscale", min: 0, max: 100, def: 0, unit: "%" },
  { key: "sepia", label: "Sepia", min: 0, max: 100, def: 0, unit: "%" },
  { key: "blur", label: "Blur", min: 0, max: 20, def: 0, unit: "px" },
  { key: "hue", label: "Hue rotate", min: -180, max: 180, def: 0, unit: "deg" }
];

var PRESETS = {
  "Normal":  { brightness: 100, contrast: 100, saturation: 100, grayscale: 0, sepia: 0, blur: 0, hue: 0 },
  "Vivid":   { brightness: 108, contrast: 118, saturation: 165, grayscale: 0, sepia: 0, blur: 0, hue: 0 },
  "Mono":    { brightness: 102, contrast: 122, saturation: 100, grayscale: 100, sepia: 0, blur: 0, hue: 0 },
  "Vintage": { brightness: 104, contrast: 92, saturation: 78, grayscale: 0, sepia: 62, blur: 0, hue: -8 },
  "Cool":    { brightness: 100, contrast: 106, saturation: 112, grayscale: 0, sepia: 0, blur: 0, hue: 18 },
  "Warm":    { brightness: 106, contrast: 104, saturation: 124, grayscale: 0, sepia: 28, blur: 0, hue: -12 }
};

var MAX_FILE_BYTES = 15 * 1024 * 1024;
var STORAGE_KEY = "imageEditorPro171.settings.v1";

function clamp(v, lo, hi) {
  v = Number(v);
  if (!isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}
function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function defaultFilters() {
  var f = {};
  FILTER_DEFS.forEach(function (d) { f[d.key] = d.def; });
  return f;
}
function sanitizeFilters(input) {
  var out = defaultFilters();
  if (!input || typeof input !== "object") return out;
  FILTER_DEFS.forEach(function (d) {
    if (input[d.key] != null) out[d.key] = clamp(input[d.key], d.min, d.max);
  });
  return out;
}
function buildFilterString(filters) {
  var f = sanitizeFilters(filters);
  return "brightness(" + f.brightness + "%) contrast(" + f.contrast + "%) " +
    "saturate(" + f.saturation + "%) grayscale(" + f.grayscale + "%) " +
    "sepia(" + f.sepia + "%) blur(" + f.blur + "px) hue-rotate(" + f.hue + "deg)";
}
function validateImageFile(file) {
  if (!file) return { ok: false, error: "No file selected." };
  var type = String(file.type || "");
  var name = String(file.name || "");
  var looksImage = type.indexOf("image/") === 0 || /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i.test(name);
  if (!looksImage) return { ok: false, error: "That file is not an image. Choose a PNG, JPG, GIF, WebP or BMP file." };
  if (typeof file.size === "number" && file.size > MAX_FILE_BYTES) {
    return { ok: false, error: "Image is larger than 15 MB. Choose a smaller file." };
  }
  if (typeof file.size === "number" && file.size === 0) {
    return { ok: false, error: "That file is empty." };
  }
  return { ok: true, error: "" };
}
/* Center-crop rectangle for a preset ratio inside w x h. */
function cropRect(w, h, preset) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  if (!preset || preset === "original") return { x: 0, y: 0, w: w, h: h };
  var parts = String(preset).split(":");
  var rw = Number(parts[0]), rh = Number(parts[1]);
  if (!isFinite(rw) || !isFinite(rh) || rw <= 0 || rh <= 0) return { x: 0, y: 0, w: w, h: h };
  var target = rw / rh, current = w / h, cw, ch;
  if (current > target) { ch = h; cw = Math.round(h * target); }
  else { cw = w; ch = Math.round(w / target); }
  cw = Math.max(1, Math.min(w, cw)); ch = Math.max(1, Math.min(h, ch));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}
function validateTextOverlay(text, size, xPct, yPct) {
  var t = String(text == null ? "" : text).trim();
  if (!t) return { ok: false, error: "Type some text first." };
  if (t.length > 80) return { ok: false, error: "Text is too long. Keep it under 80 characters." };
  return {
    ok: true, error: "",
    value: { text: t, size: clamp(size, 14, 120), xPct: clamp(xPct, 0, 100), yPct: clamp(yPct, 0, 100) }
  };
}
function normalizeRotation(deg) {
  var d = Math.round(Number(deg) || 0) % 360;
  return d < 0 ? d + 360 : d;
}

/* ---------------- State ---------------- */
function freshState() {
  return {
    filters: defaultFilters(),
    rotation: 0,
    flipH: false,
    flipV: false,
    crop: "original",
    strokes: [],   /* {color,size,points:[{x,y} normalized 0..1]} */
    texts: []      /* {id,text,color,size,xPct,yPct} */
  };
}
var state = freshState();
var source = { kind: "sample", name: "Generated sample image", width: 960, height: 640, image: null };
var undoStack = [];
var redoStack = [];
var activePreset = "Normal";
var textSeq = 1;

function snapshot() { return JSON.stringify(state); }
function pushHistory() {
  undoStack.push(snapshot());
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
  updateHistoryButtons();
}
function restoreSnapshot(json) {
  try {
    var parsed = JSON.parse(json);
    var next = freshState();
    next.filters = sanitizeFilters(parsed.filters);
    next.rotation = normalizeRotation(parsed.rotation);
    next.flipH = !!parsed.flipH; next.flipV = !!parsed.flipV;
    next.crop = typeof parsed.crop === "string" ? parsed.crop : "original";
    next.strokes = Array.isArray(parsed.strokes) ? parsed.strokes : [];
    next.texts = Array.isArray(parsed.texts) ? parsed.texts : [];
    state = next;
    return true;
  } catch (e) { return false; }
}
function undo() {
  if (!undoStack.length) return false;
  redoStack.push(snapshot());
  var ok = restoreSnapshot(undoStack.pop());
  syncControls(); render(); updateHistoryButtons();
  return ok;
}
function redo() {
  if (!redoStack.length) return false;
  undoStack.push(snapshot());
  var ok = restoreSnapshot(redoStack.pop());
  syncControls(); render(); updateHistoryButtons();
  return ok;
}

/* ---------------- DOM ---------------- */
var $ = function (id) { return document.getElementById(id); };
var canvas, ctx;

function setStatus(msg, isError) {
  var el = $("statusMsg");
  if (!el) return;
  el.textContent = msg;
  el.className = "status" + (isError ? " error" : "");
}
function updateHistoryButtons() {
  if ($("undoBtn")) $("undoBtn").disabled = undoStack.length === 0;
  if ($("redoBtn")) $("redoBtn").disabled = redoStack.length === 0;
}

/* Draw the generated sample scene into any 2d context at w x h. */
function drawSampleScene(c, w, h) {
  var sky = c.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#7dd3fc"); sky.addColorStop(0.55, "#bae6fd"); sky.addColorStop(1, "#fef3c7");
  c.fillStyle = sky; c.fillRect(0, 0, w, h);
  /* sun */
  c.fillStyle = "#fbbf24";
  c.beginPath(); c.arc(w * 0.8, h * 0.2, Math.min(w, h) * 0.09, 0, Math.PI * 2); c.fill();
  c.fillStyle = "rgba(251,191,36,0.35)";
  c.beginPath(); c.arc(w * 0.8, h * 0.2, Math.min(w, h) * 0.14, 0, Math.PI * 2); c.fill();
  /* clouds */
  c.fillStyle = "rgba(255,255,255,0.92)";
  [[0.18, 0.16, 0.07], [0.26, 0.13, 0.055], [0.55, 0.1, 0.05], [0.62, 0.13, 0.065]].forEach(function (cl) {
    c.beginPath(); c.arc(w * cl[0], h * cl[1], Math.min(w, h) * cl[2], 0, Math.PI * 2); c.fill();
  });
  /* far mountains */
  c.fillStyle = "#64748b";
  c.beginPath();
  c.moveTo(0, h * 0.72); c.lineTo(w * 0.22, h * 0.38); c.lineTo(w * 0.4, h * 0.62);
  c.lineTo(w * 0.58, h * 0.34); c.lineTo(w * 0.78, h * 0.6); c.lineTo(w, h * 0.44);
  c.lineTo(w, h); c.lineTo(0, h); c.closePath(); c.fill();
  /* snow caps */
  c.fillStyle = "#f8fafc";
  [[0.22, 0.38], [0.58, 0.34]].forEach(function (p) {
    c.beginPath();
    c.moveTo(w * p[0] - w * 0.035, h * p[1] + h * 0.07);
    c.lineTo(w * p[0], h * p[1]);
    c.lineTo(w * p[0] + w * 0.035, h * p[1] + h * 0.07);
    c.lineTo(w * p[0] + w * 0.012, h * p[1] + h * 0.05);
    c.lineTo(w * p[0], h * p[1] + h * 0.075);
    c.lineTo(w * p[0] - w * 0.014, h * p[1] + h * 0.05);
    c.closePath(); c.fill();
  });
  /* lake / ground */
  var ground = c.createLinearGradient(0, h * 0.72, 0, h);
  ground.addColorStop(0, "#38bdf8"); ground.addColorStop(1, "#0369a1");
  c.fillStyle = ground; c.fillRect(0, h * 0.72, w, h * 0.28);
  c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = Math.max(1, h * 0.004);
  for (var i = 0; i < 7; i++) {
    var y = h * (0.77 + i * 0.032), x0 = w * (0.08 + (i % 3) * 0.22);
    c.beginPath(); c.moveTo(x0, y); c.lineTo(x0 + w * 0.16, y); c.stroke();
  }
  /* pine trees */
  function pine(x, baseY, s) {
    c.fillStyle = "#78350f"; c.fillRect(x - s * 0.05, baseY - s * 0.22, s * 0.1, s * 0.22);
    c.fillStyle = "#166534";
    for (var t = 0; t < 3; t++) {
      var tw = s * (0.62 - t * 0.16), ty = baseY - s * (0.18 + t * 0.26);
      c.beginPath();
      c.moveTo(x - tw / 2, ty); c.lineTo(x, ty - s * 0.42); c.lineTo(x + tw / 2, ty);
      c.closePath(); c.fill();
    }
  }
  pine(w * 0.07, h * 0.78, h * 0.3); pine(w * 0.15, h * 0.8, h * 0.22);
  pine(w * 0.9, h * 0.79, h * 0.27); pine(w * 0.96, h * 0.81, h * 0.2);
  /* label baked into the sample so nobody mistakes it for a photo */
  c.fillStyle = "rgba(15,23,42,0.72)";
  var labelW = Math.min(w * 0.52, 430);
  c.fillRect(w * 0.03, h * 0.04, labelW, h * 0.085);
  c.fillStyle = "#ffffff";
  c.font = "700 " + Math.round(h * 0.038) + "px sans-serif";
  c.textAlign = "left"; c.textBaseline = "middle";
  c.fillText("GENERATED SAMPLE IMAGE", w * 0.05, h * 0.082);
}

function outputSize() {
  var rect = cropRect(source.width, source.height, state.crop);
  var rotated = state.rotation === 90 || state.rotation === 270;
  return { rect: rect, w: rotated ? rect.h : rect.w, h: rotated ? rect.w : rect.h };
}

function render() {
  if (!canvas) return;
  var size = outputSize();
  if (canvas.width !== size.w) canvas.width = size.w;
  if (canvas.height !== size.h) canvas.height = size.h;
  var meta = $("canvasMeta");
  if (meta) meta.textContent = size.w + " x " + size.h + " px";
  var code = $("filterCode");
  if (code) code.textContent = "ctx.filter = \"" + buildFilterString(state.filters) + "\"";
  var tm = $("transformMeta");
  if (tm) tm.textContent = "Rotation " + state.rotation + " deg, flip horizontal " +
    (state.flipH ? "on" : "off") + ", flip vertical " + (state.flipV ? "on" : "off") +
    ", crop " + state.crop + ".";
  var sm = $("strokeMeta");
  if (sm) sm.textContent = state.strokes.length + (state.strokes.length === 1 ? " stroke" : " strokes");
  renderTextList();
  if (!ctx) {
    setStatus("Canvas 2D is not available in this browser, so the image cannot be drawn. Controls and settings still work.", true);
    return;
  }
  ctx.save();
  ctx.clearRect(0, 0, size.w, size.h);
  ctx.fillStyle = "#111111"; ctx.fillRect(0, 0, size.w, size.h);
  ctx.translate(size.w / 2, size.h / 2);
  ctx.rotate(state.rotation * Math.PI / 180);
  ctx.scale(state.flipH ? -1 : 1, state.flipV ? -1 : 1);
  try { ctx.filter = buildFilterString(state.filters); } catch (e) { /* older canvas: no filter support */ }
  var r = size.rect;
  if (source.kind === "upload" && source.image) {
    ctx.drawImage(source.image, r.x, r.y, r.w, r.h, -r.w / 2, -r.h / 2, r.w, r.h);
  } else {
    /* Draw the sample scene cropped: render full scene to offscreen, then blit crop. */
    var off = document.createElement("canvas");
    off.width = source.width; off.height = source.height;
    var octx = null;
    try { octx = off.getContext("2d"); } catch (e) { octx = null; }
    if (octx) {
      drawSampleScene(octx, source.width, source.height);
      ctx.drawImage(off, r.x, r.y, r.w, r.h, -r.w / 2, -r.h / 2, r.w, r.h);
    }
  }
  try { ctx.filter = "none"; } catch (e) {}
  ctx.restore();
  /* annotations in output space */
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  state.strokes.forEach(function (s) {
    if (!s.points || s.points.length < 1) return;
    ctx.strokeStyle = s.color; ctx.fillStyle = s.color;
    ctx.lineWidth = s.size;
    if (s.points.length === 1) {
      ctx.beginPath();
      ctx.arc(s.points[0].x * size.w, s.points[0].y * size.h, s.size / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    s.points.forEach(function (p, i) {
      var x = p.x * size.w, y = p.y * size.h;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });
  state.texts.forEach(function (t) {
    ctx.font = "700 " + t.size + "px sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    var x = t.xPct / 100 * size.w, y = t.yPct / 100 * size.h;
    ctx.lineWidth = Math.max(2, t.size / 12);
    ctx.strokeStyle = "rgba(0,0,0,0.65)";
    ctx.strokeText(t.text, x, y);
    ctx.fillStyle = t.color;
    ctx.fillText(t.text, x, y);
  });
  ctx.restore();
}

function renderTextList() {
  var list = $("textList");
  if (!list) return;
  if (!state.texts.length) {
    list.innerHTML = "<li><span class=\"muted\">No text overlays yet.</span></li>";
    return;
  }
  list.innerHTML = state.texts.map(function (t) {
    return "<li><span>" + escapeHtml(t.text) + " <span class=\"muted\">(" + t.size + "px, " +
      t.xPct + "%, " + t.yPct + "%)</span></span>" +
      "<button type=\"button\" data-remove-text=\"" + t.id + "\">Remove</button></li>";
  }).join("");
}

function buildControls() {
  var presetGrid = $("presetGrid");
  presetGrid.innerHTML = Object.keys(PRESETS).map(function (name) {
    return "<button type=\"button\" data-preset=\"" + escapeHtml(name) + "\">" + escapeHtml(name) + "</button>";
  }).join("");
  presetGrid.addEventListener("click", function (ev) {
    var btn = ev.target.closest ? ev.target.closest("[data-preset]") : null;
    if (!btn) return;
    applyPreset(btn.getAttribute("data-preset"));
  });
  var list = $("filterList");
  list.innerHTML = FILTER_DEFS.map(function (d) {
    return "<div class=\"filter-row\"><div class=\"fr-head\"><label for=\"filter-" + d.key + "\">" +
      d.label + "</label><b id=\"filterVal-" + d.key + "\"></b></div>" +
      "<input type=\"range\" id=\"filter-" + d.key + "\" min=\"" + d.min + "\" max=\"" + d.max +
      "\" step=\"1\" value=\"" + d.def + "\"></div>";
  }).join("");
  FILTER_DEFS.forEach(function (d) {
    var input = $("filter-" + d.key);
    input.addEventListener("input", function () {
      state.filters[d.key] = clamp(input.value, d.min, d.max);
      activePreset = "";
      syncFilterLabels(); markActivePreset(); render();
    });
    input.addEventListener("change", function () {
      /* one history entry per finished slider drag, holding the pre-drag value is
         approximated by pushing current state then keeping it; undo steps back
         through committed states. */
      commitHistoryAfterChange();
      saveSettings();
    });
  });
}
/* History model: pushHistory() is called BEFORE a discrete change.
   For sliders we remember the state at focus/pointerdown. */
var preDragSnapshot = null;
function commitHistoryAfterChange() {
  if (preDragSnapshot && preDragSnapshot !== snapshot()) {
    undoStack.push(preDragSnapshot);
    if (undoStack.length > 60) undoStack.shift();
    redoStack = [];
    updateHistoryButtons();
  }
  preDragSnapshot = null;
}
function syncFilterLabels() {
  FILTER_DEFS.forEach(function (d) {
    var el = $("filterVal-" + d.key);
    if (el) el.textContent = state.filters[d.key] + d.unit;
    var input = $("filter-" + d.key);
    if (input && Number(input.value) !== state.filters[d.key]) input.value = state.filters[d.key];
  });
}
function markActivePreset() {
  var grid = $("presetGrid");
  if (!grid) return;
  Array.prototype.forEach.call(grid.querySelectorAll("[data-preset]"), function (b) {
    b.className = b.getAttribute("data-preset") === activePreset ? "active" : "";
  });
}
function syncControls() {
  syncFilterLabels(); markActivePreset();
  if ($("cropSelect")) $("cropSelect").value = state.crop;
}
function applyPreset(name) {
  if (!PRESETS[name]) { setStatus("Unknown preset: " + name, true); return false; }
  pushHistory();
  state.filters = sanitizeFilters(PRESETS[name]);
  activePreset = name;
  syncControls(); render(); saveSettings();
  setStatus("Preset applied: " + name + ".");
  return true;
}
function setFilter(key, value) {
  var def = null;
  FILTER_DEFS.forEach(function (d) { if (d.key === key) def = d; });
  if (!def) return false;
  state.filters[key] = clamp(value, def.min, def.max);
  activePreset = "";
  syncFilterLabels(); markActivePreset(); render();
  return true;
}

function saveSettings() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      filters: state.filters, crop: state.crop, preset: activePreset
    }));
  } catch (e) { /* storage may be unavailable on file:// in some browsers */ }
}
function loadSettings() {
  try {
    var raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    var parsed = JSON.parse(raw);
    state.filters = sanitizeFilters(parsed.filters);
    if (typeof parsed.crop === "string") state.crop = parsed.crop;
    if (typeof parsed.preset === "string" && PRESETS[parsed.preset]) activePreset = parsed.preset;
    return true;
  } catch (e) { return false; }
}

function useSample() {
  source = { kind: "sample", name: "Generated sample image", width: 960, height: 640, image: null };
  $("sourceName").textContent = source.name;
  $("sourceMeta").textContent = "Sample scene drawn in code with Canvas. No photo file is bundled or loaded from the internet.";
  render();
  setStatus("Generated sample image loaded.");
}
function handleFile(file) {
  var check = validateImageFile(file);
  if (!check.ok) { setStatus(check.error, true); return false; }
  if (typeof FileReader === "undefined") { setStatus("File reading is not supported in this browser.", true); return false; }
  var reader = new FileReader();
  reader.onerror = function () { setStatus("Could not read that file. Try another image.", true); };
  reader.onload = function () {
    var img = new Image();
    img.onerror = function () { setStatus("That image could not be decoded. Try PNG or JPG.", true); };
    img.onload = function () {
      source = {
        kind: "upload", name: String(file.name || "Uploaded image"),
        width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, image: img
      };
      $("sourceName").textContent = source.name;
      $("sourceMeta").textContent = "Your uploaded image, read locally on this device (" +
        source.width + " x " + source.height + " px). It was not uploaded anywhere.";
      render();
      setStatus("Image loaded: " + source.name + " (" + source.width + " x " + source.height + ").");
    };
    img.src = String(reader.result || "");
  };
  reader.readAsDataURL(file);
  return true;
}

function addTextOverlay() {
  var check = validateTextOverlay($("textInput").value, $("textSize").value, $("textX").value, $("textY").value);
  if (!check.ok) { setStatus(check.error, true); return false; }
  pushHistory();
  state.texts.push({
    id: textSeq++, text: check.value.text, color: $("textColor").value || "#ffffff",
    size: check.value.size, xPct: check.value.xPct, yPct: check.value.yPct
  });
  $("textInput").value = "";
  render();
  setStatus("Text added to the image.");
  return true;
}
function removeText(id) {
  var before = state.texts.length;
  pushHistory();
  state.texts = state.texts.filter(function (t) { return t.id !== id; });
  if (state.texts.length === before) { undoStack.pop(); updateHistoryButtons(); return false; }
  render();
  setStatus("Text overlay removed.");
  return true;
}

function downloadPng() {
  if (!canvas || !ctx) { setStatus("Canvas is not available, so export is not possible here.", true); return false; }
  var done = function (blob) {
    if (!blob) { setStatus("Export failed in this browser.", true); return; }
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url; a.download = "image-editor-pro-171.png";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    setStatus("PNG downloaded (" + canvas.width + " x " + canvas.height + ").");
  };
  if (typeof canvas.toBlob === "function") { canvas.toBlob(done, "image/png"); return true; }
  try {
    var a2 = document.createElement("a");
    a2.href = canvas.toDataURL("image/png");
    a2.download = "image-editor-pro-171.png";
    document.body.appendChild(a2); a2.click(); a2.remove();
    setStatus("PNG downloaded.");
    return true;
  } catch (e) {
    setStatus("Export failed: " + e.message, true);
    return false;
  }
}

/* Brush drawing with pointer events, stored normalized so crop/rotate keeps data sane. */
var drawing = null;
function canvasPoint(ev) {
  var rect = canvas.getBoundingClientRect();
  var x = (ev.clientX - rect.left) / Math.max(1, rect.width);
  var y = (ev.clientY - rect.top) / Math.max(1, rect.height);
  return { x: clamp(x, 0, 1), y: clamp(y, 0, 1) };
}
function wireBrush() {
  canvas.addEventListener("pointerdown", function (ev) {
    if (!$("brushToggle").checked) return;
    pushHistory();
    drawing = {
      color: $("brushColor").value || "#dc2626",
      size: clamp($("brushSize").value, 1, 40),
      points: [canvasPoint(ev)]
    };
    state.strokes.push(drawing);
    if (canvas.setPointerCapture) { try { canvas.setPointerCapture(ev.pointerId); } catch (e) {} }
    render();
  });
  canvas.addEventListener("pointermove", function (ev) {
    if (!drawing) return;
    drawing.points.push(canvasPoint(ev));
    render();
  });
  function end() {
    if (!drawing) return;
    drawing = null;
    render();
    setStatus("Stroke added. Total strokes: " + state.strokes.length + ".");
  }
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
}

function init() {
  canvas = $("editorCanvas");
  try { ctx = canvas.getContext("2d"); } catch (e) { ctx = null; }
  buildControls();
  loadSettings();
  syncControls();
  render();
  updateHistoryButtons();
  wireBrush();

  FILTER_DEFS.forEach(function (d) {
    var input = $("filter-" + d.key);
    input.addEventListener("pointerdown", function () { preDragSnapshot = snapshot(); });
    input.addEventListener("focus", function () { if (!preDragSnapshot) preDragSnapshot = snapshot(); });
  });

  $("fileInput").addEventListener("change", function (ev) {
    if (ev.target.files && ev.target.files[0]) handleFile(ev.target.files[0]);
    ev.target.value = "";
  });
  $("sampleBtn").addEventListener("click", useSample);
  $("undoBtn").addEventListener("click", function () { if (undo()) setStatus("Undone."); });
  $("redoBtn").addEventListener("click", function () { if (redo()) setStatus("Redone."); });
  $("resetBtn").addEventListener("click", function () {
    pushHistory();
    state = freshState();
    activePreset = "Normal";
    syncControls(); render(); saveSettings();
    setStatus("All edits reset. The image itself was not changed.");
  });
  $("downloadBtn").addEventListener("click", downloadPng);
  $("rotateLeftBtn").addEventListener("click", function () {
    pushHistory(); state.rotation = normalizeRotation(state.rotation - 90); render();
    setStatus("Rotated to " + state.rotation + " degrees.");
  });
  $("rotateRightBtn").addEventListener("click", function () {
    pushHistory(); state.rotation = normalizeRotation(state.rotation + 90); render();
    setStatus("Rotated to " + state.rotation + " degrees.");
  });
  $("flipHBtn").addEventListener("click", function () {
    pushHistory(); state.flipH = !state.flipH; render();
    setStatus("Horizontal flip " + (state.flipH ? "on" : "off") + ".");
  });
  $("flipVBtn").addEventListener("click", function () {
    pushHistory(); state.flipV = !state.flipV; render();
    setStatus("Vertical flip " + (state.flipV ? "on" : "off") + ".");
  });
  $("cropSelect").addEventListener("change", function (ev) {
    pushHistory(); state.crop = ev.target.value; render(); saveSettings();
    setStatus("Crop preset: " + state.crop + ".");
  });
  $("brushToggle").addEventListener("change", function (ev) {
    canvas.className = ev.target.checked ? "brushing" : "";
    setStatus(ev.target.checked ? "Brush mode on. Draw directly on the image." : "Brush mode off.");
  });
  $("brushSize").addEventListener("input", function (ev) { $("brushSizeVal").textContent = ev.target.value; });
  $("clearStrokesBtn").addEventListener("click", function () {
    if (!state.strokes.length) { setStatus("There are no drawings to clear.", true); return; }
    pushHistory(); state.strokes = []; render();
    setStatus("Drawings cleared.");
  });
  [["textSize", "textSizeVal"], ["textX", "textXVal"], ["textY", "textYVal"]].forEach(function (pair) {
    $(pair[0]).addEventListener("input", function (ev) { $(pair[1]).textContent = ev.target.value; });
  });
  $("addTextBtn").addEventListener("click", addTextOverlay);
  $("textInput").addEventListener("keydown", function (ev) { if (ev.key === "Enter") addTextOverlay(); });
  $("textList").addEventListener("click", function (ev) {
    var btn = ev.target.closest ? ev.target.closest("[data-remove-text]") : null;
    if (btn) removeText(Number(btn.getAttribute("data-remove-text")));
  });
  document.addEventListener("keydown", function (ev) {
    var tag = ev.target && ev.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      if (ev.shiftKey) { if (redo()) setStatus("Redone."); }
      else if (undo()) setStatus("Undone.");
    }
  });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();

/* Exposed for automated checks; harmless in normal use. */
window.__app171 = {
  FILTER_DEFS: FILTER_DEFS, PRESETS: PRESETS,
  clamp: clamp, escapeHtml: escapeHtml, defaultFilters: defaultFilters,
  sanitizeFilters: sanitizeFilters, buildFilterString: buildFilterString,
  validateImageFile: validateImageFile, cropRect: cropRect,
  validateTextOverlay: validateTextOverlay, normalizeRotation: normalizeRotation,
  drawSampleScene: drawSampleScene,
  getState: function () { return state; },
  getSource: function () { return source; },
  applyPreset: applyPreset, setFilter: setFilter,
  undo: undo, redo: redo, addTextOverlay: addTextOverlay, removeText: removeText,
  handleFile: handleFile, useSample: useSample, render: render,
  historySizes: function () { return { undo: undoStack.length, redo: redoStack.length }; }
};
