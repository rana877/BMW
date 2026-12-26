import media from '../generated/media.json';

// Portrait screens get the cropped, every-2nd-frame set; everything else the 16:9 set.
export const VARIANT = window.matchMedia('(max-aspect-ratio: 1/1)').matches ? 'm' : 'd';

const pad = (n) => String(n).padStart(4, '0');

/**
 * Coarse-to-fine load order: every 8th frame first, then 4th, 2nd, 1st.
 * After the first pass the whole clip is scrubbable (at lower temporal
 * resolution) and fills in while the user is already scrolling.
 */
function progressiveOrder(count) {
  const seen = new Uint8Array(count);
  const order = [];
  let firstPass = 0;
  for (const stride of [8, 4, 2, 1]) {
    for (let i = 0; i < count; i += stride) {
      if (!seen[i]) { seen[i] = 1; order.push(i); }
    }
    if (!seen[count - 1]) { seen[count - 1] = 1; order.push(count - 1); }
    if (!firstPass) firstPass = order.length;
  }
  return { order, firstPass };
}

/**
 * One download queue for the whole page, so scenes do not wait for each other:
 * the scene on screen gets its coarse pass, then every other scene its first frame,
 * then their coarse passes, and only then the in-between frames.
 */
export class FrameLoader {
  constructor(sequences, concurrency = 24) {
    this.sequences = sequences;
    this.concurrency = concurrency;
    this.active = 0;
  }

  start() { for (let k = 0; k < this.concurrency; k++) this.pump(); }

  /** Tell the loader which scene the visitor is looking at. */
  focus(seq) { this.active = this.sequences.indexOf(seq); }

  pick() {
    let best = null;
    let bestScore = Infinity;
    this.sequences.forEach((seq, i) => {
      if (seq.next >= seq.count) return;
      const here = i === this.active;
      const coarse = seq.next < seq.firstPass;
      let tier;
      if (here) tier = coarse ? 0 : 3;
      else if (seq.next === 0) tier = 1;
      else tier = coarse ? 2 : 4;
      // scenes ahead come before scenes already passed
      const distance = i >= this.active ? i - this.active : 50 + this.active - i;
      const score = tier * 100 + distance;
      if (score < bestScore) { bestScore = score; best = seq; }
    });
    return best;
  }

  async pump() {
    for (let seq = this.pick(); seq; seq = this.pick()) await seq.loadNext();
  }
}

export class FrameSequence {
  /**
   * @param {string} id               key in media.json (hero, orbit, drive, ...)
   * @param {HTMLCanvasElement} canvas
   */
  constructor(id, canvas) {
    const meta = media.sequences[id];
    this.id = id;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.variant = meta[VARIANT];
    this.count = this.variant.count;
    canvas.style.setProperty('--ratio', this.variant.w / this.variant.h);
    this.base = `${meta.path}/${VARIANT}/`;
    this.frames = new Array(this.count);
    this.loaded = new Uint8Array(this.count);
    this.loadedCount = 0;
    ({ order: this.order, firstPass: this.firstPass } = progressiveOrder(this.count));
    this.current = 0;
    this.drawn = -1;
    this.listeners = new Set();
    this.next = 0;
    this.settled = 0;
    /** Resolves when the coarse pass is in. */
    this.ready = new Promise((resolve) => (this.resolveReady = resolve));

    this.resize = this.resize.bind(this);
    new ResizeObserver(this.resize).observe(canvas);
  }

  onProgress(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  /** Fraction of the first (coarse) pass that has loaded, 0–1. */
  get readyProgress() { return Math.min(1, this.loadedCount / this.firstPass); }

  /** Fetches the next frame in the coarse-to-fine order. */
  async loadNext() {
    const i = this.order[this.next++];
    const img = new Image();
    img.decoding = 'async';
    img.src = this.base + pad(i) + '.webp';
    try {
      await img.decode();
      this.frames[i] = img;
      this.loaded[i] = 1;
      this.loadedCount++;
      // a better frame for the current position may have just arrived
      if (Math.abs(i - this.current) < Math.abs(this.drawn - this.current) || this.drawn < 0) this.render();
    } catch { /* a missing frame is covered by its nearest neighbour */ }
    this.settled++;
    this.listeners.forEach((fn) => fn(this.readyProgress, this));
    if (this.settled === this.firstPass) this.resolveReady();
  }

  /** Loads and draws a single frame, for visitors who prefer reduced motion. */
  loadStill(p) {
    const i = Math.round(p * (this.count - 1));
    const img = new Image();
    img.src = this.base + pad(i) + '.webp';
    img.decode().then(() => { this.frames[i] = img; this.loaded[i] = 1; this.current = i; this.resize(); this.render(); });
  }

  /** @param {number} p progress 0–1 */
  seek(p) {
    this.current = Math.round(Math.min(1, Math.max(0, p)) * (this.count - 1));
    this.render();
  }

  nearestLoaded(i) {
    if (this.loaded[i]) return i;
    for (let d = 1; d < this.count; d++) {
      if (i - d >= 0 && this.loaded[i - d]) return i - d;
      if (i + d < this.count && this.loaded[i + d]) return i + d;
    }
    return -1;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(this.canvas.clientWidth * dpr);
    const h = Math.round(this.canvas.clientHeight * dpr);
    if (!w || !h || (w === this.canvas.width && h === this.canvas.height)) return;
    this.canvas.width = w;
    this.canvas.height = h;
    this.drawn = -1;
    this.render();
  }

  render() {
    const i = this.nearestLoaded(this.current);
    if (i < 0 || i === this.drawn || !this.canvas.width) return;
    const img = this.frames[i];
    const { width: cw, height: ch } = this.canvas;
    const s = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
    const w = img.naturalWidth * s;
    const h = img.naturalHeight * s;
    this.ctx.drawImage(img, (cw - w) / 2, (ch - h) / 2, w, h);
    this.drawn = i;
  }
}
