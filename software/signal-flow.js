/*
 * <signal-flow> — Author: Tianshun Wu, DCART 484 Accessible Weather Station
 *
 * Interactive walk-through of what happens when Jérôme presses a reading on
 * his phone: each step shows the real code that runs. Self-contained Web
 * Component (Shadow DOM), keyboard accessible, respects reduced motion.
 */
const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const STEPS = [
  {
    short: 'Phone', title: '1 · Jérôme presses “Température” on his phone',
    text: 'His phone joins the station’s own Wi-Fi and opens the local page. TalkBack reads each button by name. The page sends one small request to the station and announces the reply in a live region.',
    file: 'static/js/main.js · Tianshun Wu',
    code: `button.onclick = async () => {
  const reply = await voiceRequest('/api/voice/say', {what});
  say(notice, !reply ? UNAVAILABLE
    : reply.busy ? 'La station parle déjà. Réessayez dans un instant.'
    : SAY_DONE[what]);
};`,
  },
  {
    short: 'Web server', title: '2 · The Flask server on the Pi checks the request',
    text: 'Only five known actions are accepted, so nothing else can reach the speaker. The server never plays sound itself: it runs as root, which cannot reach the Pi’s audio system.',
    file: 'webapp.py · Tianshun Wu',
    code: `VOICE_ACTIONS = ('temperature', 'humidity', 'pressure', 'air', 'test')

@app.post('/api/voice/say')
def voice_say():
    what = (request.get_json(silent=True) or {}).get('what')
    if what not in VOICE_ACTIONS:
        return jsonify(error='unknown action'), 400
    return voice_reply(voice.send({'cmd': 'say', 'what': what}))`,
  },
  {
    short: 'Local link', title: '3 · A local connection to the button program',
    text: 'The request crosses to the program that owns the speaker over 127.0.0.1, port 8424: it never leaves the Pi. If that program is not running, the page says the voice is unavailable instead of failing silently.',
    file: 'webapp.py · Tianshun Wu',
    code: `class StationVoice:
    def send(self, message):
        try:
            with socket.create_connection(('127.0.0.1', self.port), timeout=2) as conn:
                conn.sendall((json.dumps(message) + '\\n').encode('utf-8'))
                reply = conn.makefile('r', encoding='utf-8').readline()
            return json.loads(reply)
        except (OSError, ValueError):
            return None   # page: “Voix de la station indisponible”`,
  },
  {
    short: 'Button program', title: '4 · One program owns the speaker',
    text: 'Phone requests and physical controls end in the same function. Its lock ignores a new request while the station is talking, so two voices never overlap.',
    file: 'bme680_test.py · Jimmy Le',
    code: `def sayText(text):
    if not speech_lock.acquire(blocking=False):
        return  # Ignore extra requests while already speaking
    ...`,
  },
  {
    short: 'Speaker', title: '5 · The station speaks, at Jérôme’s speed',
    text: 'eSpeak NG reads the live sensor value in French, at the volume and speed last set from the phone or the knobs. The default is the maximum, because Jérôme listens to fast speech.',
    file: 'bme680_test.py · Jimmy Le',
    code: `espeak = subprocess.Popen(
    ["espeak-ng", "-v", "fr", "-s", str(ttsSpeed), "-a", str(volume), text, "--stdout"],
    stdout=subprocess.PIPE)
subprocess.run(["paplay"], stdin=espeak.stdout, timeout=10, check=True)`,
  },
];

const CSS = `
:host{display:block;max-width:640px;margin:20px auto 40px;font:inherit;color:#000;text-align:left}
*{box-sizing:border-box}
ol{list-style:none;margin:0 0 4px;padding:0;display:grid;grid-template-columns:repeat(${STEPS.length},minmax(0,1fr));gap:0;position:relative}
li{position:relative;text-align:center}
li:not(:last-child)::after{content:"";position:absolute;top:22px;left:calc(50% + 24px);right:calc(-50% + 24px);border-top:2px solid #000}
button.step{font:inherit;width:44px;height:44px;border-radius:50%;border:2px solid #000;background:#fff;cursor:pointer;font-weight:700}
button.step[aria-current="step"]{background:#000;color:#fff}
.lab{display:block;font-size:13px;margin-top:4px;line-height:1.2}
.track{position:relative;height:6px;margin:2px 22px 14px}
.dot{position:absolute;top:-3px;width:12px;height:12px;border-radius:50%;background:#0057b8;transform:translateX(-50%)}
@media (prefers-reduced-motion:no-preference){.dot{transition:left .5s ease}}
.panel{border:1px solid #000;padding:16px 18px}
h3{margin:0 0 6px;font-size:18px}
p{margin:0 0 10px;line-height:1.5}
.file{font-size:13px;color:#444;margin-bottom:6px}
pre{margin:0;background:#111;color:#f5f5f5;padding:12px 14px;overflow-x:auto;font:13px/1.5 ui-monospace,Consolas,monospace;tab-size:4}
.nav{display:flex;justify-content:space-between;gap:8px;margin-top:12px}
.nav button{font:inherit;min-height:44px;padding:0 14px;border:1px solid #000;background:#fff;cursor:pointer}
.nav button:hover{background:#000;color:#fff}.nav button:disabled{opacity:.35;cursor:default;background:#fff;color:#000}
:focus-visible{outline:3px solid #0057b8;outline-offset:2px}
@media (max-width:520px){.lab{font-size:11px}}
`;

class SignalFlow extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style>
      <nav aria-label="Steps of a phone request">
        <ol>${STEPS.map((s, i) => `<li><button class="step" type="button" data-i="${i}" aria-label="Step ${i + 1}: ${esc(s.short)}">${i + 1}</button><span class="lab" aria-hidden="true">${esc(s.short)}</span></li>`).join('')}</ol>
        <div class="track" aria-hidden="true"><span class="dot"></span></div>
      </nav>
      <section class="panel" aria-live="polite">
        <h3></h3><p class="text"></p><div class="file"></div><pre><code></code></pre>
        <div class="nav"><button type="button" class="prev">← Previous</button><button type="button" class="next">Next →</button></div>
      </section>`;
    this.root = root;
    root.querySelectorAll('.step').forEach(b => b.addEventListener('click', () => this.show(+b.dataset.i)));
    root.querySelector('.prev').onclick = () => this.show(this.i - 1);
    root.querySelector('.next').onclick = () => this.show(this.i + 1);
    root.querySelector('ol').addEventListener('keydown', e => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); this.show(this.i + d); root.querySelectorAll('.step')[this.i].focus(); }
    });
    this.show(0);
  }

  show(i) {
    this.i = Math.max(0, Math.min(STEPS.length - 1, i));
    const s = STEPS[this.i], r = this.root;
    r.querySelectorAll('.step').forEach((b, k) => k === this.i ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current'));
    r.querySelector('.dot').style.left = `${(this.i / (STEPS.length - 1)) * 100}%`;
    r.querySelector('h3').textContent = s.title;
    r.querySelector('.text').textContent = s.text;
    r.querySelector('.file').textContent = s.file;
    r.querySelector('code').textContent = s.code;
    r.querySelector('.prev').disabled = this.i === 0;
    r.querySelector('.next').disabled = this.i === STEPS.length - 1;
  }
}

customElements.define('signal-flow', SignalFlow);
