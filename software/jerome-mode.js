/*
 * <jerome-mode> — Author: Tianshun Wu, DCART 484 Accessible Weather Station
 *
 * Two short experiences for sighted visitors:
 *  1. Explore this page roughly as Jérôme does: he sees some light and colour
 *     but no detail, and listens to a screen reader at high speed. The page is
 *     blurred, a TalkBack-style green box shows the focus, and each element is
 *     spoken with its role ("heading 1", "link", "image").
 *  2. Hear what we changed in the station's phone page for TalkBack: the same
 *     controls read before and after our adjustments.
 * Uses the browser's own speech (Web Speech API); captions show every word.
 */

const RATES = { Normal: 1, Fast: 1.8, 'Jérôme': 3 };   // Jérôme listens at about 3× speed

// What TalkBack announced on the station page before and after our changes.
// "after" texts are the real accessible names and live messages of the page.
const CHANGES = [
  { what: 'Volume button',
    before: { say: 'Bouton.', note: 'A “−” sign has no spoken name, so TalkBack only says “button”.' },
    after: { say: 'Baisser le volume, bouton. Volume : 9 sur 10.', note: 'Every button has a French name, and is linked to the value it changes.' } },
  { what: 'After pressing it',
    before: { say: '', note: 'Nothing is announced: the change is only visible on screen.' },
    after: { say: 'Volume : 8 sur 10.', note: 'A live region confirms the new value in one short sentence, and the station says it aloud.' } },
  { what: 'Air quality reading',
    before: { say: 'Qualité de l’air : 62 k oméga.', note: 'The kΩ symbol is read letter by letter, which means little when heard.' },
    after: { say: 'Qualité de l’air : excellente. 62 kilo-ohms.', note: 'A word Jérôme can use first, then the unit written out in full.' } },
  { what: 'Asking for the temperature',
    before: { say: 'Écouter, bouton.', note: 'The phone read the whole page aloud with its own voice, on top of TalkBack.' },
    after: { say: 'Température, bouton.', note: 'The station’s speaker answers. The phone stays quiet, so TalkBack is never interrupted.' } },
  { what: 'Speech speed',
    before: { say: 'La température est de 6 degrés.', rate: 0.85, note: 'Our first page read slower than normal: rate 0.85.' },
    after: { say: 'La température est de 6 degrés.', rate: 3, note: 'Jérôme listens much faster, so speed now starts at the maximum.' } },
];

const CSS = `
:host{display:block;max-width:640px;margin:20px auto 40px;font:inherit;color:#000;text-align:left}
*{box-sizing:border-box}
.card{border:1px solid #000;padding:18px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
button,select{font:inherit;min-height:44px;border:1px solid #000;background:#fff;color:#000;padding:0 14px;cursor:pointer}
button.main{background:#000;color:#fff}
button:hover{background:#000;color:#fff}
:focus-visible{outline:3px solid #0a8f3c;outline-offset:2px}
.hint{font-size:14px;color:#444;margin:10px 0 0}
.layer{position:fixed;inset:0;z-index:2147483646;display:none}
.layer.on{display:block}
.catch{position:absolute;inset:0;background:transparent;touch-action:pan-y}
.focus{position:fixed;border:4px solid #0a8f3c;border-radius:6px;box-shadow:0 0 0 3px rgba(255,255,255,.7);pointer-events:none;transition:all .18s ease;display:none}
.bar{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);width:min(680px,calc(100% - 24px));background:#111;color:#fff;padding:14px 16px;border-radius:10px;box-shadow:0 6px 30px rgba(0,0,0,.45)}
.bar .cap{font-size:20px;line-height:1.35;min-height:2.7em}
.bar .sub{font-size:14px;color:#cfcfcf;margin-top:6px;min-height:1.4em}
.bar .row{margin-top:10px}
.bar button,.bar select{background:#222;color:#fff;border-color:#888;min-height:40px;font-size:15px}
.bar button:hover{background:#fff;color:#000}
.tag{display:inline-block;font-size:13px;font-weight:700;padding:2px 8px;border-radius:4px;margin-right:8px;vertical-align:2px}
.tag.before{background:#5a5a5a}.tag.after{background:#0a8f3c}
@media (prefers-reduced-motion:reduce){.focus{transition:none}}
`;

class JeromeMode extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${CSS}</style>
      <div class="card">
        <div class="row">
          <button type="button" class="main" id="explore">Explore this page like Jérôme</button>
          <button type="button" id="changes">Hear what we changed for TalkBack</button>
        </div>
        <div class="row" style="margin-top:10px">
          <label for="rate">Speech speed</label>
          <select id="rate">${Object.keys(RATES).map(k => `<option${k === 'Jérôme' ? ' selected' : ''}>${k}</option>`).join('')}</select>
        </div>
        <p class="hint">Turn your sound on. Use the arrow keys or swipe left and right to move, Esc to leave. If you already use a screen reader, keep yours: this demo speaks on its own.</p>
        <p class="hint">The “Jérôme” speed is about 3× normal. Chrome’s built-in voices top out at about 2×, and the browser quietly caps anything faster, so in Chrome “Fast” and “Jérôme” may sound the same. Edge’s voices can usually read faster.</p>
      </div>
      <div class="layer" id="layer" role="dialog" aria-modal="true" aria-label="Screen reader simulation">
        <div class="catch" id="catch"></div>
        <div class="focus" id="focus"></div>
        <div class="bar">
          <div class="cap" id="cap" aria-live="polite"></div>
          <div class="sub" id="sub"></div>
          <div class="row">
            <button type="button" id="prev">← Previous</button>
            <button type="button" id="next">Next →</button>
            <button type="button" id="all">Read all</button>
            <button type="button" id="exit">Exit (Esc)</button>
          </div>
        </div>
      </div>`;
    this.$ = id => this.root.getElementById(id);
    this.items = []; this.i = -1; this.mode = null; this.token = 0;
  }

  connectedCallback() {
    this.$('explore').onclick = () => this.start('explore');
    this.$('changes').onclick = () => this.start('changes');
    this.$('exit').onclick = () => this.stop();
    this.$('next').onclick = () => this.move(1);
    this.$('prev').onclick = () => this.move(-1);
    this.$('all').onclick = () => this.readAll();
    this.onKey = e => {
      if (!this.mode) return;
      const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (e.key === 'Escape') { e.preventDefault(); this.stop(); }
      else if (d) { e.preventDefault(); this.move(d); }
    };
    let x0 = null;
    this.$('catch').addEventListener('pointerdown', e => { x0 = e.clientX; });
    this.$('catch').addEventListener('pointerup', e => {
      if (x0 == null) return;
      const dx = e.clientX - x0; x0 = null;
      this.move(Math.abs(dx) > 40 ? (dx > 0 ? 1 : -1) : 1);   // swipe, or tap for next
    });
    this.onScroll = () => this.place();
    // Speech voices load asynchronously in some browsers.
    if ('speechSynthesis' in window) {
      speechSynthesis.getVoices();
      speechSynthesis.addEventListener?.('voiceschanged', () => speechSynthesis.getVoices());
    }
    // Some browsers pause speech when the tab is hidden: resume when it comes back.
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.mode && 'speechSynthesis' in window) speechSynthesis.resume(); });
  }

  disconnectedCallback() { this.stop(); }

  // ---------- shared ----------
  start(mode) {
    this.unlock();
    this.mode = mode; this.lastMode = mode; this.i = -1; this.reading = false;
    this.items = mode === 'explore' ? this.collect() : CHANGES.flatMap(c => [
      { kind: 'before', c }, { kind: 'after', c }]);
    document.documentElement.classList.add('jm-blur');
    this.ensureStyle();
    this.$('layer').classList.add('on');
    this.root.querySelector('.card').style.filter = 'blur(14px) saturate(1.3)';
    document.addEventListener('keydown', this.onKey);
    addEventListener('scroll', this.onScroll, { passive: true });
    addEventListener('resize', this.onScroll);
    this.$('next').focus();
    this.$('all').hidden = mode !== 'explore';
    this.intro = mode === 'explore'
      ? 'Screen reader on. The page is blurred: Jérôme sees light and some colour, but no detail. Use the arrows or swipe to move.'
      : 'Our phone page, read by TalkBack. Each control is played twice: before and after our changes.';
    this.caption(this.intro, '');
    this.speak(this.intro, 'en-CA').then(() => { if (this.mode && this.i < 0) this.move(1); });
  }

  stop() {
    if (!this.mode) return;
    this.mode = null; this.token++;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    document.documentElement.classList.remove('jm-blur');
    this.$('layer').classList.remove('on');
    this.root.querySelector('.card').style.filter = '';
    this.$('focus').style.display = 'none';
    document.removeEventListener('keydown', this.onKey);
    removeEventListener('scroll', this.onScroll);
    removeEventListener('resize', this.onScroll);
    this.$(this.lastMode === 'changes' ? 'changes' : 'explore').focus();
  }

  ensureStyle() {
    if (document.getElementById('jm-style')) return;
    const s = document.createElement('style');
    s.id = 'jm-style';
    // Blur everything except this component; keep the colours Jérôme can perceive.
    s.textContent = `html.jm-blur body > :not(jerome-mode){filter:blur(14px) saturate(1.3);transition:filter .4s}
      @media (prefers-reduced-motion:reduce){html.jm-blur body > *{transition:none}}`;
    document.head.append(s);
  }

  caption(text, sub, tag) {
    const cap = this.$('cap');
    cap.textContent = '';
    if (tag) { const t = document.createElement('span'); t.className = 'tag ' + tag; t.textContent = tag === 'before' ? 'Before' : 'After'; cap.append(t); }
    cap.append(text || '(silence)');
    this.$('sub').textContent = sub;
  }

  rate(extra) { return extra ?? RATES[this.$('rate').value]; }

  /** Pick a voice for the language: same region first, then any; prefer voices installed on the device. */
  voiceFor(lang) {
    const all = speechSynthesis.getVoices();
    const norm = v => v.lang.replace('_', '-').toLowerCase();
    const want = lang.toLowerCase(), base = want.slice(0, 2);
    const pool = all.filter(v => norm(v) === want).concat(all.filter(v => norm(v).startsWith(base) && norm(v) !== want));
    return pool.find(v => v.localService) || pool[0] || null;
  }

  /** Split long text into sentences: long utterances are cut off in Chrome (~15 s). */
  chunks(text) {
    const parts = text.match(/[^.!?:;]+[.!?:;]*\s*/g) || [text];
    const out = [];
    for (const part of parts) {
      const last = out[out.length - 1];
      if (last && (last + part).length < 160) out[out.length - 1] = last + part; else out.push(part);
    }
    return out.map(c => c.trim()).filter(Boolean);
  }

  /**
   * Speak text; resolves when finished, interrupted, or (as a safety net) after
   * the expected duration. Fixes the usual causes of silent speech:
   *  - Chrome drops an utterance spoken right after cancel(): wait briefly.
   *  - Chrome can be left "paused" (e.g. after a hidden tab): resume() first.
   *  - Network (non-local) voices go silent above ~2×: cap their rate.
   *  - Chrome may garbage-collect a playing utterance: keep a reference.
   *  - Long utterances stop after ~15 s: speak sentence by sentence.
   *  - onend sometimes never fires: a watchdog keeps the sequence moving.
   */
  async speak(text, lang, rate) {
    const token = ++this.token;
    if (!('speechSynthesis' in window) || !text) { await new Promise(r => setTimeout(r, text ? 0 : 900)); return; }
    const synth = speechSynthesis;
    if (synth.speaking || synth.pending) { synth.cancel(); await new Promise(r => setTimeout(r, 120)); }
    if (synth.paused) synth.resume();
    const voice = this.voiceFor(lang);
    let r = Math.min(10, rate ?? this.rate());
    if (voice && !voice.localService) r = Math.min(r, 2);
    for (const piece of this.chunks(text)) {
      if (token !== this.token) return;
      await new Promise(resolve => {
        const u = new SpeechSynthesisUtterance(piece);
        this.utterance = u;                                  // keep alive (Chrome GC bug)
        u.lang = voice ? voice.lang : lang;
        if (voice) u.voice = voice;
        u.rate = r;
        const done = () => { clearTimeout(watch); resolve(); };
        const watch = setTimeout(done, 2500 + piece.length * 120 / r);
        u.onend = done;
        u.onerror = done;
        synth.speak(u);
        if (synth.paused) synth.resume();
      });
    }
  }

  /** Must run inside the click/key handler: unlocks speech on iOS Safari and others. */
  unlock() {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    speechSynthesis.speak(u);
  }

  move(d) {
    if (!this.mode) return;
    this.reading = false;
    this.i = Math.max(0, Math.min(this.items.length - 1, this.i + d));
    return this.mode === 'explore' ? this.announce(this.items[this.i]) : this.playChange(this.items[this.i]);
  }

  // ---------- 1. explore the page ----------
  collect() {
    const sel = 'nav a, h1, h2, h3, p, img, video, signal-flow, forecast-demo, a';
    const seen = new Set();
    return [...document.querySelectorAll(sel)].filter(el => {
      if (seen.has(el) || el.closest('jerome-mode') || el.closest('signal-flow, forecast-demo') !== null && el.closest('signal-flow, forecast-demo') !== el) return false;
      if (el.tagName === 'A' && el.closest('p')) return false;      // read as part of its paragraph
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return false;
      seen.add(el); return true;
    });
  }

  label(el) {
    const text = s => s.replace(/\s+/g, ' ').trim();
    switch (el.tagName) {
      case 'H1': case 'H2': case 'H3':
        return `${text(el.textContent).replace(/^-\s*/, '')}, heading ${el.tagName[1]}`;
      case 'A': return `${text(el.textContent)}, link${el.getAttribute('aria-current') === 'page' ? ', current page' : ''}`;
      case 'IMG': return el.alt ? `${text(el.alt)}, image` : 'Unlabelled image';
      case 'VIDEO': return 'Video, double tap to play';
      case 'SIGNAL-FLOW': return 'Interactive diagram: five steps from the phone to the station speaker, with the code for each step';
      case 'FORECAST-DEMO': return 'Interactive forecast comparison: AI model, formula, and what actually happened';
      default: {
        const links = el.querySelectorAll('a').length;
        return text(el.textContent) + (links ? `. Contains ${links} link${links > 1 ? 's' : ''}` : '');
      }
    }
  }

  async announce(el) {
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    this.current = el; this.place();
    const words = this.label(el);
    this.caption(words, `${this.i + 1} of ${this.items.length}`);
    await this.speak(words, 'en-CA');
  }

  async readAll() {
    this.reading = true;
    while (this.mode === 'explore' && this.reading && this.i < this.items.length - 1) {
      this.i++;
      await this.announce(this.items[this.i]);
    }
  }

  place() {
    const f = this.$('focus');
    if (this.mode !== 'explore' || !this.current) { f.style.display = 'none'; return; }
    const r = this.current.getBoundingClientRect(), pad = 6;
    Object.assign(f.style, { display: 'block', left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + 2 * pad + 'px', height: r.height + 2 * pad + 'px' });
  }

  // ---------- 2. before / after ----------
  async playChange(item) {
    if (!item) return;
    const side = item.c[item.kind];
    this.caption(side.say ? `“${side.say}”` : '', `${item.c.what} · ${side.note}`, item.kind);
    await this.speak(side.say, 'fr-CA', side.rate);
  }
}

customElements.define('jerome-mode', JeromeMode);
