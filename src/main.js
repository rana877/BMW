import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { FrameLoader, FrameSequence } from './lib/sequence.js';
import { EngineSound } from './lib/engine.js';
import media from './generated/media.json';
import { ORDER_URL } from './config.js';

const root = document.documentElement;
const reduced = root.classList.contains('rm');

const order = document.querySelector('[data-order]');
if (ORDER_URL) order.href = ORDER_URL;
else {
  order.hidden = true;
  document.querySelector('[data-order-soon]').hidden = false;
}

// The bar is see-through over the dark footage and solid over the white remote section.
const nav = document.querySelector('.nav');
new IntersectionObserver(([e]) => nav.classList.toggle('is-solid', e.isIntersecting), { rootMargin: '0px 0px -92% 0px' })
  .observe(document.getElementById('remote'));

// Browsers only allow sound after a click, so the visitor starts the engine.
// It drops to a murmur once the driving scenes are over.
if (window.AudioContext || window.webkitAudioContext) {
  const remote = document.getElementById('remote');
  const engine = new EngineSound(() => (remote.getBoundingClientRect().top < window.innerHeight * 0.5 ? 0.25 : 1));
  const buttons = document.querySelectorAll('[data-sound]');
  for (const button of buttons) {
    button.hidden = false;
    button.addEventListener('click', () => {
      if (engine.on) engine.stop();
      else engine.start();
      for (const b of buttons) {
        if ('soundLabel' in b.dataset) b.textContent = engine.on ? 'Stop the engine' : 'Start the engine';
        else b.setAttribute('aria-pressed', engine.on);
      }
    });
  }
}

// A scene without footage is taken out, so the page never shows an empty screen.
const scenes = [];
for (const el of document.querySelectorAll('[data-scene]')) {
  const id = el.dataset.scene;
  if (!media.sequences[id]) { el.remove(); continue; }
  scenes.push({ id, el, seq: new FrameSequence(id, el.querySelector('canvas')) });
}

const loader = new FrameLoader(scenes.map((s) => s.seq));

if (reduced) showStills();
else start();

function showStills() {
  for (const { el, seq } of scenes) seq.loadStill(Number(el.dataset.still ?? 0.85));
}

async function start() {
  gsap.registerPlugin(ScrollTrigger);
  ScrollTrigger.config({ ignoreMobileResize: true });
  history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  const lenis = new Lenis({ lerp: 0.1, anchors: true });
  lenis.stop();
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);

  scenes.forEach(buildScene);

  const hero = scenes[0].seq;
  const bar = document.querySelector('.loader__bar');
  loader.start();
  hero.onProgress((p) => bar.style.setProperty('--p', p));
  await Promise.race([hero.ready, new Promise((r) => setTimeout(r, 12000))]);
  root.classList.add('is-ready');
  lenis.start();
}

function buildScene({ el, seq }) {
  const frame = { p: 0 };
  const length = Number(el.dataset.length);

  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: el,
      start: 'top top',
      end: () => '+=' + window.innerHeight * length,
      pin: el.querySelector('.scene__stage'),
      scrub: 0.5,
      invalidateOnRefresh: true,
      onToggle: (self) => { if (self.isActive) loader.focus(seq); },
    },
  });

  // Footage ends at 92% of the scroll, then the last frame rests for a moment.
  tl.to(frame, { p: 1, duration: 0.92, onUpdate: () => seq.seek(frame.p) }, 0);
  tl.set({}, {}, 1);

  for (const beat of el.querySelectorAll('.beat')) {
    const from = Number(beat.dataset.in);
    const to = Number(beat.dataset.out);
    if (from === 0) gsap.set(beat, { autoAlpha: 1 });
    else tl.fromTo(beat, { autoAlpha: 0, y: 28 }, { autoAlpha: 1, y: 0, duration: 0.07, ease: 'power2.out' }, from);
    if (to < 1) tl.to(beat, { autoAlpha: 0, y: -28, duration: 0.07, ease: 'power2.in' }, to - 0.07);
  }
}
