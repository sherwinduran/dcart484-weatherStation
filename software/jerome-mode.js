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

const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const RATES = { Normal: 1, Fast: 1.8, 'Jérôme': 3 };   // Jérôme listens at about 3× speed

// Every browser on iPhone and iPad is WebKit underneath (iPadOS reports itself as a Mac with touch).
const UA = navigator.userAgent;
const IOS = /iP(hone|ad|od)/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
// Safari only lets speech start inside the tap or key press itself, so speech must not wait first.
const WEBKIT_SPEECH = IOS || (/AppleWebKit/.test(UA) && !/Chrome|Chromium|Edg|OPR/.test(UA));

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

// The card follows the host page's theme through custom properties:
// --jm-ink, --jm-bg, --jm-muted, --jm-accent (defaults: black on white).
const CARD_CSS = `
:host{display:block;max-width:640px;margin:20px auto 40px;font:inherit;text-align:left;
  --_ink:var(--jm-ink,#000);--_bg:var(--jm-bg,#fff);--_muted:var(--jm-muted,#444);--_accent:var(--jm-accent,#0a8f3c);color:var(--_ink)}
*{box-sizing:border-box}
.card{border:1px solid var(--_ink);border-radius:8px;padding:16px;background:var(--_bg)}
.tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.tile{font:inherit;text-align:left;display:flex;flex-direction:column;gap:4px;min-height:96px;padding:14px 16px;border:2px solid var(--_ink);border-radius:8px;background:var(--_bg);color:var(--_ink);cursor:pointer;transition:transform .12s ease}
.tile strong{font-size:18px;line-height:1.25}
.tile span{font-size:14px;line-height:1.35;opacity:.85}
.tile.primary{background:var(--_ink);color:var(--_bg)}
.tile:hover{transform:translateY(-2px)}
.tile .icon{width:26px;height:26px;margin-bottom:2px}
.speed{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:14px}
.speed .lab{font-weight:700;font-size:15px}
.seg{display:inline-flex;border:2px solid var(--_ink);border-radius:999px;overflow:hidden}
.seg button{font:inherit;font-size:15px;min-height:40px;padding:0 14px;border:0;background:transparent;color:var(--_ink);cursor:pointer}
.seg button+button{border-left:1px solid var(--_ink)}
.seg button[aria-checked="true"]{background:var(--_ink);color:var(--_bg);font-weight:700}
.keys{font-size:14px;color:var(--_muted);margin:12px 0 0}
.note{font-size:12px;color:var(--_muted);margin:6px 0 0}
.how{margin-top:14px;border-top:1px solid var(--_ink);padding-top:12px}
.how h3{margin:0 0 4px;font-size:18px;line-height:1.3}
.how p{margin:8px 0;font-size:15px;line-height:1.5}
pre{margin:6px 0;padding:10px 12px;background:#111;color:#f5f5f5;border:1px solid #555;border-radius:6px;overflow-x:auto;font:13px/1.5 ui-monospace,Consolas,monospace}
.said{font-style:italic}
:focus-visible{outline:3px solid var(--_accent);outline-offset:3px}
@media (max-width:560px){.tiles{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){.tile{transition:none}.tile:hover{transform:none}}
`;
// The overlay lives in its own host directly under <body>, outside the
// blurred content, so it works wherever the card is placed in the page.
const LAYER_CSS = `
*{box-sizing:border-box}
.layer{position:fixed;inset:0;z-index:2147483646;display:none;font:16px/1.4 system-ui,Arial,sans-serif}
.layer.on{display:block}
.catch{position:absolute;inset:0;background:transparent;touch-action:pan-y}
.focus{position:fixed;border:4px solid #0a8f3c;border-radius:6px;box-shadow:0 0 0 3px rgba(255,255,255,.7);pointer-events:none;transition:all .18s ease;display:none}
.bar{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);width:min(680px,calc(100% - 24px));background:#111;color:#fff;padding:14px 16px;border-radius:10px;box-shadow:0 6px 30px rgba(0,0,0,.45)}
.cap{font-size:20px;line-height:1.35;min-height:2.7em}
.sub{font-size:14px;color:#cfcfcf;margin-top:6px;min-height:1.4em}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:10px}
button{font:inherit;background:#222;color:#fff;border:1px solid #888;min-height:40px;font-size:15px;padding:0 14px;cursor:pointer}
button:hover{background:#fff;color:#000}
:focus-visible{outline:3px solid #0a8f3c;outline-offset:2px}
.tag{display:inline-block;font-size:13px;font-weight:700;padding:2px 8px;border-radius:4px;margin-right:8px;vertical-align:2px}
.tag.before{background:#5a5a5a}.tag.after{background:#0a8f3c}
@media (prefers-reduced-motion:reduce){.focus{transition:none}}
`;

class JeromeMode extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${CARD_CSS}</style>
      <div class="card">
        <div class="tiles">
          <button type="button" class="tile primary" id="explore">
            <svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/></svg>
            <strong>Explore this page like Jérôme</strong>
            <span>Blurred view, green focus box, fast speech</span>
          </button>
          <button type="button" class="tile" id="changes">
            <svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/></svg>
            <strong>Hear what we changed for TalkBack</strong>
            <span>Five controls, before and after</span>
          </button>
        </div>
        <div class="speed">
          <span class="lab" id="speed-label">Speech speed</span>
          <div class="seg" role="radiogroup" aria-labelledby="speed-label">
            ${Object.entries(RATES).map(([k, v]) => `<button type="button" role="radio" data-speed="${k}" aria-checked="${k === 'Jérôme'}">${k} ${v}×</button>`).join('')}
          </div>
        </div>
        <p class="keys">Turn your sound on. Move with the left and right arrow keys or by swiping; press Esc to leave. If you already use a screen reader, keep yours: this demo speaks on its own.</p>
        <p class="note">Chrome’s built-in voices top out at about 2× and quietly cap anything faster, so in Chrome “Fast” and “Jérôme” may sound the same; Safari on iPhone, iPad and Mac also stops at about 2×. Edge’s voices can usually read faster. On an iPhone, the ring/silent switch can mute the voice.</p>
        <section class="how" aria-labelledby="how-title">
          <h3 id="how-title">How does TalkBack know what to say?</h3>
          <p>It does not see the screen. It reads text written into the page’s code for screen readers. Our volume button only shows a “−” sign, so we gave it a spoken name and linked it to its value:</p>
          <pre><code>${esc('<button aria-label="Baisser le volume" aria-describedby="volume-value">−</button>\n<p id="volume-value">Volume : 9 sur 10</p>')}</code></pre>
          <p>TalkBack says: <span class="said">“Baisser le volume, bouton. Volume : 9 sur 10.”</span> Without the name, it would only say “bouton”.</p>
          <p>Photos work the same way, with <strong>alt text</strong>: a written description that replaces the image for a screen reader. That is how this demo describes every photo on the page.</p>
          <pre><code>${esc('<img src="station.jpg" alt="The finished station on a grey table, lid open, four coloured buttons and two knobs">')}</code></pre>
          <p>TalkBack says: <span class="said">“The finished station on a grey table…, image.”</span> Without alt text: just “image”, or the file name.</p>
        </section>
      </div>
`;
    this.portal = document.createElement('div');
    this.portal.className = 'jm-layer-host';
    this.layerRoot = this.portal.attachShadow({ mode: 'open' });
    this.layerRoot.innerHTML = `<style>${LAYER_CSS}</style>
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
    this.$ = id => this.root.getElementById(id) || this.layerRoot.getElementById(id);
    this.items = []; this.i = -1; this.mode = null; this.token = 0; this.speed = 'Jérôme';
  }

  connectedCallback() {
    if (!this.portal.isConnected) document.body.append(this.portal);
    const seg = [...this.root.querySelectorAll('[data-speed]')];
    const pickSpeed = b => { this.speed = b.dataset.speed; seg.forEach(x => { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; }); };
    seg.forEach((b, k) => {
      b.tabIndex = b.getAttribute('aria-checked') === 'true' ? 0 : -1;
      b.onclick = () => pickSpeed(b);
      b.onkeydown = e => {                                  // radio-group arrow keys
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault(); const n = seg[(k + d + seg.length) % seg.length]; pickSpeed(n); n.focus();
      };
    });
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

  disconnectedCallback() { this.stop(); this.portal.remove(); }

  // ---------- shared ----------
  start(mode) {
    this.unlock();
    this.mode = mode; this.lastMode = mode; this.i = -1; this.reading = false;
    this.items = mode === 'explore' ? this.collect() : CHANGES.flatMap(c => [
      { kind: 'before', c }, { kind: 'after', c }]);
    document.documentElement.classList.add('jm-blur');
    this.ensureStyle();
    this.$('layer').classList.add('on');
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
    try { if (navigator.audioSession) navigator.audioSession.type = 'auto'; } catch (e) { /* not supported */ }
    document.documentElement.classList.remove('jm-blur');
    this.$('layer').classList.remove('on');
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
    s.textContent = `html.jm-blur body > :not(.jm-layer-host){filter:blur(14px) saturate(1.3);transition:filter .4s}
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

  rate(extra) { return extra ?? RATES[this.speed]; }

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
   *  - Safari (iPhone, iPad, Mac) only speaks if speak() runs inside the tap
   *    itself: there the first sentence is spoken at once, with no waiting.
   *  - iPhones list voices that are not downloaded: there, only the language
   *    is set and iOS picks the user's own voice for it.
   *  - Safari's fastest voice speed is rate 2: higher rates are capped.
   */
  async speak(text, lang, rate) {
    const token = ++this.token;
    if (!('speechSynthesis' in window) || !text) { await new Promise(r => setTimeout(r, text ? 0 : 900)); return; }
    const synth = speechSynthesis;
    if (synth.speaking || synth.pending) {
      synth.cancel();
      if (!WEBKIT_SPEECH) await new Promise(r => setTimeout(r, 120));   // Chrome drops speech right after cancel()
    }
    if (synth.paused) synth.resume();
    const voice = IOS ? null : this.voiceFor(lang);
    let r = Math.min(10, rate ?? this.rate());
    if (voice && !voice.localService) r = Math.min(r, 2);
    // Safari maps rate 2 to the fastest speed its voices have; above that the
    // value is out of range for the system voice and can fail silently.
    if (WEBKIT_SPEECH) r = Math.min(r, 2);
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
        u.onerror = e => { if (e.error === 'not-allowed') this.blocked(); done(); };
        synth.speak(u);
        if (synth.paused) synth.resume();
      });
    }
  }

  /**
   * Runs inside the click/key handler, just before the first real sentence is
   * spoken (speaking inside the tap is what lets Safari start speech). On
   * Safari 16.4+ it also asks for a "playback" audio session, the kind of
   * page audio that ignores an iPhone's ring/silent switch.
   */
  unlock() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
  }

  /** Speech was refused by the browser: say so in the caption instead of failing silently. */
  blocked() {
    this.$('sub').textContent = IOS
      ? 'No sound? Your iPhone blocked the voice. Check that silent mode is off and the volume is up, then tap Next.'
      : 'No sound? The browser blocked speech. Click Next to try again.';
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
