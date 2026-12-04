// Sound effects for the hospital map.
// Each cue plays a recorded file from ../sounds/ (see sounds/README.md for the files and their credits).
// Nothing is synthesised here. A cue whose file is null stays silent: drop the file into sounds/ and put
// its name in the cue to turn it on.

const CUES = {
  // arrivals and departures
  siren:     { file: 'siren.ogg',         volume: 2.2,  gap: 3000 },                       // an ambulance brings a patient (a quiet recording, hence > 1)
  admit:     { file: 'desk-bell.ogg',     volume: 0.6,  gap: 400 },                        // the triage desk admits someone
  discharge: { file: 'door.ogg',          volume: 0.5,  gap: 400 },                        // a patient goes home
  // the plan's actions (Block 5)
  assign:    { file: 'pager.ogg',         volume: 0.4,  gap: 150 },                        // a doctor or nurse is assigned
  reserve:   { file: 'stamp.ogg',         volume: 0.4,  gap: 150 },                        // a bed is reserved
  equipment: { file: 'rolling.ogg',       volume: 0.45, gap: 150, rate: 1.25, duration: 0.7 },  // equipment is wheeled to the bed (light cart)
  transfer:  { file: 'rolling.ogg',       volume: 0.6,  gap: 300, rate: 0.8 },             // a patient is wheeled to a bed (heavier, slower)
  monitor:   { file: 'monitor-beep.ogg',  volume: 0.5,  gap: 300, pattern: [[0, 1], [450, 1], [900, 1]] },  // monitoring starts: three heartbeats
  evaluate:  { file: 'evaluate.ogg',      volume: 0.4,  gap: 300 },                        // urgent evaluation or re-evaluation
  // events and the agent's decisions (Block 6)
  event:     { file: 'desk-bell.ogg',     volume: 0.55, gap: 800, pattern: [[0, 1.26], [260, 1]] },        // ding-dong before an announcement
  think:     { file: 'tick.ogg',          volume: 0.35, gap: 80 },                         // one pipeline stage lights up
  alarm:     { file: 'monitor-alarm.ogg', volume: 0.3,  gap: 1500, duration: 1.8 },        // a patient deteriorates
  warning:   { file: 'buzzer.ogg',        volume: 0.35, gap: 1200 },                       // an urgent patient cannot be served
  powerDown: { file: 'power-down.ogg',    volume: 0.5,  gap: 400 },                        // a resource goes out of service
  powerUp:   { file: 'power-up.ogg',      volume: 0.5,  gap: 400 },                        // a resource is back in service
  complete:  { file: 'success.ogg',       volume: 0.5,  gap: 1500 },                       // the plan is complete
  click:     { file: 'tick.ogg',          volume: 0.15, gap: 40,  rate: 0.8 },             // buttons
  ambience:  { file: 'ambience.ogg',      volume: 0.3,  gap: 0 },                          // optional background loop
};

const KEY = 'ed-sim-sound';
const LATE_MS = 400;   // a cue asked for while the files are still decoding still plays if they are ready within this

export class Sound {
  constructor(base = './sounds/') {
    this.base = base;
    this.buffers = new Map();
    this.last = new Map();
    this.ctx = null;
    this.loop = null;
    this.settings = { on: true, volume: 0.6, ambience: false };
    try { Object.assign(this.settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { /* defaults */ }
    // Download the files right away (allowed without a click); they are decoded once audio is unlocked.
    const files = [...new Set(Object.values(CUES).map(c => c.file).filter(Boolean))];
    this.raw = new Map(files.map(f => [f, fetch(base + f).then(r => (r.ok ? r.arrayBuffer() : null)).catch(() => null)]));
  }

  // Browsers only allow audio after a user gesture: call this from the first click or key press.
  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.connect(this.ctx.destination);
      this.applyVolume();
      this.ready = this.decodeAll().then(() => this.syncAmbience());
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  async decodeAll() {
    const decoded = new Map();
    await Promise.all([...this.raw].map(async ([file, data]) => {
      const buf = await data;
      if (buf) decoded.set(file, await this.ctx.decodeAudioData(buf).catch(() => null));
    }));
    for (const [name, cue] of Object.entries(CUES)) if (decoded.get(cue.file)) this.buffers.set(name, decoded.get(cue.file));
    this.decoded = true;
  }

  play(name, opts = {}) {
    const cue = CUES[name];
    if (!this.settings.on || !this.ctx || !cue?.file) return;
    if (!this.decoded) {   // the first click of the session: wait for the files, but drop the cue if it would come late
      const asked = performance.now();
      this.ready?.then(() => { if (performance.now() - asked < LATE_MS) this.play(name, opts); });
      return;
    }
    const buf = this.buffers.get(name);
    if (!buf) return;
    const now = performance.now();
    if (now - (this.last.get(name) || 0) < cue.gap) return;
    this.last.set(name, now);
    const { rate = 1, volume = 1, delay = 0 } = opts;
    const vary = 0.96 + Math.random() * 0.08;   // a little variation so repeats don't sound copied
    for (const [at, r] of cue.pattern || [[0, 1]]) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = rate * (cue.rate || 1) * r * vary;
      const gain = this.ctx.createGain();
      gain.gain.value = cue.volume * volume;
      src.connect(gain).connect(this.master);
      src.start(this.ctx.currentTime + (delay + at) / 1000, 0, cue.duration);
    }
  }

  syncAmbience() {
    const want = this.settings.on && this.settings.ambience && this.buffers.has('ambience');
    if (want && !this.loop) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.get('ambience');
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = CUES.ambience.volume;
      src.connect(gain).connect(this.master);
      src.start();
      this.loop = src;
    } else if (!want && this.loop) {
      this.loop.stop();
      this.loop = null;
    }
  }

  has(name) { return !!CUES[name]?.file; }

  applyVolume() { if (this.master) this.master.gain.value = this.settings.volume; }

  set(changes) {
    Object.assign(this.settings, changes);
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* private mode */ }
    this.applyVolume();
    if (this.ctx) this.syncAmbience();
  }
}
