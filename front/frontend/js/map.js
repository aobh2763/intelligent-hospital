// The hospital floor plan: rooms, furniture, characters, and the animations
// that show what the agent decides. Everything is SVG in one viewBox; the
// positions of characters are derived from the API state on every render,
// and characters walk (through the corridor) when their position changes.

const NS = 'http://www.w3.org/2000/svg';
export const W = 1240, H = 880;
const CORRIDOR_Y = 446;

export const RISK = { Critical: '#d93b3b', High: '#ef7d2b', Medium: '#e2a90f', Low: '#3ba56a' };
const NO_RISK = '#9aa8b3';

// Rooms: x, y, w, h, floor colour, label
const ROOMS = {
  bay:      { x: 0,   y: 0,   w: 150, h: H,   floor: 'url(#asphalt)', label: 'Ambulance bay' },
  er:       { x: 168, y: 18,  w: 540, h: 400, floor: '#ffeedd', label: 'Emergency ward' },
  icu:      { x: 726, y: 18,  w: 496, h: 400, floor: '#fde4e1', label: 'Intensive care' },
  waiting:  { x: 168, y: 474, w: 430, h: 388, floor: 'url(#wood)', label: 'Waiting room' },
  exam:     { x: 616, y: 474, w: 250, h: 388, floor: '#ece6f8', label: 'Exam rooms' },
  staff:    { x: 884, y: 474, w: 338, h: 210, floor: '#dff3e6', label: 'Staff room' },
  storage:  { x: 884, y: 702, w: 338, h: 160, floor: '#e5e9f0', label: 'Equipment store' },
};
const BED_ROOM = { icu: 'icu', emergency: 'er', exam_room: 'exam' };
const AMBULANCE = { x: 75, y: 640 };

const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
};
const text = (parent, x, y, s, attrs = {}) => { const t = el('text', { x, y, ...attrs }, parent); t.textContent = s; return t; };

export class HospitalMap {
  constructor(svg, { onSelectPatient, onResourceClick }) {
    this.svg = svg;
    this.onSelectPatient = onSelectPatient;
    this.onResourceClick = onResourceClick;
    this.pos = new Map();          // token id -> {x, y, room}
    this.selected = null;
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    this.defs();
    this.gStatic = el('g', { class: 'static' }, svg);
    this.gBeds = el('g', { class: 'beds' }, svg);
    this.gLines = el('g', { class: 'plan-lines' }, svg);
    this.gTokens = el('g', { class: 'tokens' }, svg);
    this.gFx = el('g', { class: 'fx' }, svg);
    this.drawStatic();
  }

  // ------------------------------------------------------------------ static scenery
  defs() {
    const d = el('defs', {}, this.svg);
    const tiles = el('pattern', { id: 'tiles', width: 28, height: 28, patternUnits: 'userSpaceOnUse' }, d);
    el('rect', { width: 28, height: 28, fill: '#d6e9e4' }, tiles);
    el('path', { d: 'M28 0H0V28', fill: 'none', stroke: '#c4ddd6', 'stroke-width': 1 }, tiles);
    const wood = el('pattern', { id: 'wood', width: 120, height: 18, patternUnits: 'userSpaceOnUse' }, d);
    el('rect', { width: 120, height: 18, fill: '#f3e3c8' }, wood);
    el('path', { d: 'M0 17.5H120M60 0V18', stroke: '#e5cfa9', 'stroke-width': 1 }, wood);
    const asph = el('pattern', { id: 'asphalt', width: 150, height: 80, patternUnits: 'userSpaceOnUse' }, d);
    el('rect', { width: 150, height: 80, fill: '#5b6670' }, asph);
    el('rect', { x: 72, y: 10, width: 6, height: 34, fill: '#f2f2f2', opacity: .8 }, asph);
    const hatch = el('pattern', { id: 'hatch', width: 12, height: 12, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, d);
    el('rect', { width: 12, height: 12, fill: '#f4d03f' }, hatch);
    el('rect', { width: 6, height: 12, fill: '#2b2f33' }, hatch);
    const glow = el('filter', { id: 'soft', x: '-50%', y: '-50%', width: '200%', height: '200%' }, d);
    el('feDropShadow', { dx: 0, dy: 2, stdDeviation: 2, 'flood-color': '#23394d', 'flood-opacity': .25 }, glow);
  }

  drawStatic() {
    const g = this.gStatic;
    el('rect', { x: 0, y: 0, width: W, height: H, fill: 'url(#tiles)' }, g);   // corridors
    for (const [key, r] of Object.entries(ROOMS)) {
      el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: r.floor, class: `room room-${key}` }, g);
      if (key !== 'bay') {
        el('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: 'none', stroke: '#2e4a62', 'stroke-width': 6, rx: 3 }, g);
        // door gap towards the corridor
        const doorY = r.y < CORRIDOR_Y ? r.y + r.h : r.y;
        el('rect', { x: r.x + r.w / 2 - 34, y: doorY - 4, width: 68, height: 8, fill: '#d6e9e4' }, g);
        const sign = el('g', { class: 'sign' }, g);
        const labelW = r.label.length * 8.6 + 26;
        el('rect', { x: r.x + 14, y: r.y + 12, width: labelW, height: 26, rx: 5, fill: '#2e4a62' }, sign);
        text(sign, r.x + 27, r.y + 30, r.label, { class: 'sign-text' });
      }
    }
    // ambulance bay: road markings, entrance sign
    const bay = ROOMS.bay;
    el('rect', { x: bay.w - 10, y: 0, width: 10, height: H, fill: '#f4d03f' }, g);
    const sign = el('g', {}, g);
    el('rect', { x: 14, y: 14, width: 122, height: 44, rx: 6, fill: '#c62828' }, sign);
    text(sign, 75, 34, 'Emergency', { class: 'sign-text', 'text-anchor': 'middle' });
    text(sign, 75, 50, 'entrance', { class: 'sign-sub', 'text-anchor': 'middle' });
    // reception desk in the waiting room
    const w = ROOMS.waiting;
    el('rect', { x: w.x + 300, y: w.y + 60, width: 110, height: 40, rx: 8, fill: '#b98b58', stroke: '#8a6238', 'stroke-width': 2 }, g);
    text(g, w.x + 355, w.y + 85, 'Triage desk', { class: 'furniture-text', 'text-anchor': 'middle' });
    // plants for life
    for (const [x, y] of [[w.x + 22, w.y + 360], [ROOMS.staff.x + 312, ROOMS.staff.y + 30], [ROOMS.er.x + 515, ROOMS.er.y + 30]]) {
      el('circle', { cx: x, cy: y, r: 13, fill: '#4f9d6a' }, g);
      el('circle', { cx: x - 5, cy: y - 4, r: 7, fill: '#6dbb84' }, g);
    }
    // staff room table and coffee
    const s = ROOMS.staff;
    el('ellipse', { cx: s.x + 180, cy: s.y + 130, rx: 62, ry: 32, fill: '#c9a477', stroke: '#9c7a4e', 'stroke-width': 2 }, g);
    text(g, s.x + 180, s.y + 134, 'Coffee', { class: 'furniture-text', 'text-anchor': 'middle' });
    // storage shelves
    const st = ROOMS.storage;
    for (let i = 0; i < 3; i++) el('rect', { x: st.x + 16, y: st.y + 76 + i * 40, width: st.w - 32, height: 6, rx: 3, fill: '#9aa7b6' }, g);
    // ambulance
    this.ambulance = this.drawAmbulance(g);
  }

  drawAmbulance(parent) {
    const a = el('g', { class: 'ambulance', style: `transform: translate(${AMBULANCE.x - 32}px, ${AMBULANCE.y + 60}px)` }, parent);
    el('rect', { width: 64, height: 118, rx: 10, fill: '#ffffff', stroke: '#c62828', 'stroke-width': 3 }, a);
    el('rect', { x: 6, y: 6, width: 52, height: 26, rx: 5, fill: '#9fd3ff' }, a);
    el('rect', { x: 27, y: 56, width: 10, height: 30, fill: '#c62828' }, a);
    el('rect', { x: 17, y: 66, width: 30, height: 10, fill: '#c62828' }, a);
    this.sirens = [el('circle', { cx: 18, cy: 40, r: 5, fill: '#e53935', class: 'siren' }, a),
                   el('circle', { cx: 46, cy: 40, r: 5, fill: '#1e88e5', class: 'siren siren-b' }, a)];
    return a;
  }

  // ------------------------------------------------------------------ layout from state
  layoutBeds(resources) {
    const beds = resources.filter(r => r.kind === 'bed');
    const out = {};
    for (const [type, roomKey] of Object.entries(BED_ROOM)) {
      const list = beds.filter(b => b.type === type);
      const r = ROOMS[roomKey];
      const cols = roomKey === 'exam' ? 1 : Math.min(Math.max(list.length, 1), 3);
      const rows = Math.max(1, Math.ceil(list.length / cols));
      const cw = (r.w - 40) / cols, ch = Math.min(170, (r.h - 70) / rows);
      list.forEach((b, i) => {
        const c = i % cols, row = Math.floor(i / cols);
        out[b.id] = { x: r.x + 20 + cw * (c + .5), y: r.y + 70 + ch * row + ch / 2, room: roomKey, type };
      });
    }
    return out;
  }

  // Chairs fill the waiting room: 4 per row up to 12 patients, then 5 per row with tighter rows.
  chairSpot(i, n) {
    const w = ROOMS.waiting, cols = n > 12 ? 5 : 4, rows = Math.max(1, Math.ceil(n / cols));
    const dx = (w.w - 100) / (cols - 1) * (cols === 4 ? 0.85 : 1);
    const dy = rows > 1 ? Math.min(84, (w.h - 190) / (rows - 1)) : 84;
    return { x: w.x + 50 + (i % cols) * dx, y: w.y + 150 + Math.floor(i / cols) * dy, room: 'waiting' };
  }

  computePositions(state) {
    const beds = this.layoutBeds(state.resources);
    const byId = Object.fromEntries(state.resources.map(r => [r.id, r]));
    const patients = state.patients;
    const pos = {};
    const patientBed = {}, reservedBed = {};
    for (const p of patients) {
      for (const rid of p.holds) {
        if (byId[rid]?.kind === 'bed') (p.status === 'under_treatment' ? patientBed : reservedBed)[p.pid] = rid;
      }
    }
    // patients: in their bed, or on a chair in the waiting room
    const waiting = patients.filter(p => !patientBed[p.pid]).map(p => p.pid).sort(byNum);
    for (const p of patients) {
      if (patientBed[p.pid]) {
        const b = beds[patientBed[p.pid]];
        pos[`P:${p.pid}`] = { x: b.x, y: b.y - 6, room: b.room, inBed: true };
      } else {
        pos[`P:${p.pid}`] = this.chairSpot(waiting.indexOf(p.pid), waiting.length);
      }
    }
    // staff and equipment: next to their patient, or in their room
    let staffI = 0, storeI = 0;
    const equipAround = {};
    for (const r of state.resources) {
      if (r.kind === 'bed') continue;
      const holder = r.held_by && pos[`P:${r.held_by}`];
      if (r.kind === 'doctor' || r.kind === 'nurse') {
        if (holder) {
          const side = r.kind === 'doctor' ? -1 : 1;
          pos[`R:${r.id}`] = holder.inBed
            ? { x: holder.x + side * 62, y: holder.y + 52, room: holder.room }
            : { x: holder.x + side * 26, y: holder.y + 34, room: holder.room };
        } else {
          const s = ROOMS.staff;
          pos[`R:${r.id}`] = { x: s.x + 60 + (staffI % 5) * 58, y: s.y + 72 + Math.floor(staffI / 5) * 70 + (staffI % 2) * 10, room: 'staff' };
          staffI++;
        }
      } else {
        const anchorBed = r.held_by && (patientBed[r.held_by] || reservedBed[r.held_by]);
        if (anchorBed) {
          const b = beds[anchorBed], k = (equipAround[anchorBed] = (equipAround[anchorBed] || 0) + 1) - 1;
          const slots = [[-52, -48], [52, -48], [-58, 0], [58, 0], [-52, 42], [52, 42]];
          const [dx, dy] = slots[k % slots.length];
          pos[`R:${r.id}`] = { x: b.x + dx, y: b.y + dy, room: b.room };
        } else if (holder) {
          const k = (equipAround[r.held_by] = (equipAround[r.held_by] || 0) + 1) - 1;
          pos[`R:${r.id}`] = { x: holder.x - 26 + k * 18, y: holder.y - 34, room: holder.room };
        } else {
          const st = ROOMS.storage, per = 9;
          pos[`R:${r.id}`] = { x: st.x + 32 + (storeI % per) * 34, y: st.y + 64 + Math.floor(storeI / per) * 40, room: 'storage' };
          storeI++;
        }
      }
    }
    return { pos, beds, patientBed, reservedBed };
  }

  // ------------------------------------------------------------------ render
  render(state, { arrivals = [], highlight = [], showLines = true } = {}) {
    this.state = state;
    const { pos, beds } = this.computePositions(state);
    this.layout = { pos, beds };
    const risk = Object.fromEntries(state.patients.map(p => [p.pid, p.risk]));
    this.drawBeds(state, beds, risk);
    this.drawLines(state, pos, beds, showLines);

    const seen = new Set();
    const byId = Object.fromEntries(state.resources.map(r => [r.id, r]));
    for (const p of state.patients) this.place(`P:${p.pid}`, pos[`P:${p.pid}`], () => this.patientToken(p), arrivals.includes(p.pid), seen, t => this.updatePatient(t, p));
    for (const r of state.resources) {
      if (r.kind === 'bed') continue;
      this.place(`R:${r.id}`, pos[`R:${r.id}`], () => (r.kind === 'equipment' ? this.equipmentToken(r) : this.staffToken(r)), false, seen,
        t => t.classList.toggle('off', r.status === 'out_of_service'));
    }
    for (const t of [...this.gTokens.children]) if (!seen.has(t.dataset.id)) this.leave(t);
    this.setHighlight(highlight);
    this.drawBubble();
    void byId;
  }

  place(id, target, make, arriving, seen, update) {
    seen.add(id);
    let t = this.gTokens.querySelector(`[data-id="${id}"]`);
    if (!t) {
      t = make();
      t.dataset.id = id;
      this.gTokens.appendChild(t);
      const start = arriving ? { x: AMBULANCE.x, y: AMBULANCE.y + 40, room: 'bay' } : target;
      setXY(t, start);
      this.pos.set(id, start);
      if (arriving) { this.driveAmbulance(); setTimeout(() => this.walk(t, start, target), this.reduced ? 0 : 900); this.pos.set(id, target); }
    } else {
      const prev = this.pos.get(id);
      if (prev && (Math.abs(prev.x - target.x) > .5 || Math.abs(prev.y - target.y) > .5)) this.walk(t, prev, target);
    }
    this.pos.set(id, target);
    update?.(t);
  }

  walk(t, from, to) {
    if (this.reduced) { setXY(t, to); return; }
    const pts = [from];
    if (from.room !== to.room) {
      const corridor = from.room === 'bay' ? from.y : CORRIDOR_Y;
      pts.push({ x: from.x, y: from.room === 'bay' ? from.y : corridor });
      if (from.room === 'bay') pts.push({ x: 160, y: from.y }, { x: 160, y: CORRIDOR_Y });
      pts.push({ x: to.x, y: CORRIDOR_Y });
    }
    pts.push(to);
    let dist = 0;
    for (let i = 1; i < pts.length; i++) dist += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    const frames = pts.map(p => ({ transform: `translate(${p.x}px, ${p.y}px)` }));
    t.getAnimations().forEach(a => a.cancel());
    t.classList.add('walking');
    const anim = t.animate(frames, { duration: Math.max(450, dist / 0.55), easing: 'ease-in-out', fill: 'forwards' });
    anim.onfinish = () => { setXY(t, to); anim.cancel(); t.classList.remove('walking'); };
  }

  leave(t) {
    const from = this.pos.get(t.dataset.id);
    this.pos.delete(t.dataset.id);
    if (this.reduced || !from) { t.remove(); return; }
    this.walk(t, from, { x: AMBULANCE.x, y: AMBULANCE.y, room: 'bay' });
    setTimeout(() => t.remove(), 2600);
  }

  driveAmbulance() {
    if (this.reduced) return;
    this.ambulance.animate([
      { transform: `translate(${AMBULANCE.x - 32}px, ${H + 40}px)` },
      { transform: `translate(${AMBULANCE.x - 32}px, ${AMBULANCE.y + 60}px)` },
    ], { duration: 800, easing: 'cubic-bezier(.2,.8,.3,1)' });
    this.ambulance.classList.add('siren-on');
    setTimeout(() => this.ambulance.classList.remove('siren-on'), 2600);
  }

  // ------------------------------------------------------------------ tokens
  patientToken(p) {
    const g = el('g', { class: 'token patient', tabindex: 0, role: 'button', 'aria-label': `Patient ${p.pid}` });
    el('ellipse', { cx: 0, cy: 16, rx: 22, ry: 8, class: 'risk-pad' }, g);
    el('rect', { x: -12, y: -2, width: 24, height: 24, rx: 10, fill: '#cfe6f5', stroke: '#2e4a62', 'stroke-width': 2 }, g);   // gown
    el('circle', { cx: 0, cy: -12, r: 11, fill: '#f2c9a0', stroke: '#2e4a62', 'stroke-width': 2 }, g);                         // head
    el('circle', { cx: 0, cy: -12, r: 17, class: 'select-ring' }, g);
    el('circle', { cx: 0, cy: 0, r: 30, class: 'next-ring' }, g);
    const tag = el('g', { class: 'name-tag' }, g);
    el('rect', { x: -19, y: 26, width: 38, height: 18, rx: 9, class: 'tag-bg' }, tag);
    text(tag, 0, 39.5, p.pid, { 'text-anchor': 'middle', class: 'tag-text' });
    const alert = el('g', { class: 'urgent-mark' }, g);
    el('circle', { cx: 15, cy: -24, r: 8, fill: '#c62828' }, alert);
    text(alert, 15, -20, '!', { 'text-anchor': 'middle', class: 'alert-text' });
    g.addEventListener('click', () => this.onSelectPatient(p.pid));
    g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onSelectPatient(p.pid); } });
    return g;
  }

  updatePatient(t, p) {
    t.querySelector('.risk-pad').setAttribute('fill', RISK[p.risk] || NO_RISK);
    t.querySelector('.tag-bg').setAttribute('fill', RISK[p.risk] || NO_RISK);
    t.querySelector('.urgent-mark').style.display = p.flags.urgent_evaluation && p.status === 'waiting' ? '' : 'none';
    t.classList.toggle('in-bed', p.status === 'under_treatment');
    t.classList.toggle('selected', this.selected === p.pid);
  }

  staffToken(r) {
    const doctor = r.kind === 'doctor';
    const g = el('g', { class: `token staff ${r.kind}`, tabindex: 0, role: 'button', 'aria-label': `${r.kind} ${r.id}` });
    el('ellipse', { cx: 0, cy: 15, rx: 15, ry: 5, fill: '#23394d', opacity: .18 }, g);
    el('rect', { x: -11, y: -2, width: 22, height: 22, rx: 8, fill: doctor ? '#ffffff' : '#4a8fe0', stroke: '#2e4a62', 'stroke-width': 2 }, g);
    if (doctor) el('path', { d: 'M-6 2 Q0 12 6 2', fill: 'none', stroke: '#1f8a7a', 'stroke-width': 2.5 }, g);   // stethoscope
    el('circle', { cx: 0, cy: -11, r: 9.5, fill: '#d9a77a', stroke: '#2e4a62', 'stroke-width': 2 }, g);
    if (!doctor) el('rect', { x: -9, y: -21, width: 18, height: 6, rx: 3, fill: '#4a8fe0' }, g);                   // cap
    el('circle', { cx: 0, cy: 0, r: 26, class: 'next-ring' }, g);
    const tag = el('g', { class: 'name-tag' }, g);
    const label = doctor && r.type_label && r.type_label !== 'General' ? `${r.id} ${abbrev(r.type_label)}` : r.id;
    const w = label.length * 7 + 12;
    el('rect', { x: -w / 2, y: 23, width: w, height: 16, rx: 8, fill: doctor ? '#1f8a7a' : '#2f6fc0' }, tag);
    text(tag, 0, 34.5, label, { 'text-anchor': 'middle', class: 'tag-text small' });
    g.addEventListener('click', e => this.onResourceClick(r.id, e));
    return g;
  }

  equipmentToken(r) {
    const g = el('g', { class: 'token equipment', tabindex: 0, role: 'button', 'aria-label': `${r.type_label} ${r.id}` });
    el('rect', { x: -13, y: -13, width: 26, height: 26, rx: 6, fill: '#ffffff', stroke: '#2e4a62', 'stroke-width': 1.8 }, g);
    const icon = { patient_monitor: 'M-8 2 L-4 2 L-2 -5 L2 7 L4 0 L8 0', infusion_pump: 'M-5 -8 H5 V2 Q0 9 -5 2 Z M0 6 V10',
      defibrillator: 'M1 -9 L-5 1 H0 L-2 9 L5 -2 H0 Z', ventilator: 'M0 -8 A8 8 0 1 1 -0.1 -8 M0 -8 V8 M-8 0 H8' }[r.type];
    if (icon) el('path', { d: icon, fill: r.type === 'infusion_pump' || r.type === 'defibrillator' ? '#3d9be9' : 'none', stroke: '#c62828', 'stroke-width': 1.8, 'stroke-linejoin': 'round' }, g);
    else text(g, 0, 4, (r.type_label || '?')[0], { 'text-anchor': 'middle', class: 'tag-text', fill: '#2e4a62' });
    el('circle', { cx: 0, cy: 0, r: 20, class: 'next-ring' }, g);
    text(g, 0, 25, r.id, { 'text-anchor': 'middle', class: 'equip-id' });
    g.addEventListener('click', e => this.onResourceClick(r.id, e));
    return g;
  }

  // ------------------------------------------------------------------ beds, plan lines, bubbles
  drawBeds(state, beds, risk) {
    this.gBeds.replaceChildren();
    for (const r of state.resources.filter(x => x.kind === 'bed')) {
      const b = beds[r.id];
      const g = el('g', { class: `bed bed-${r.status}`, tabindex: 0, role: 'button', 'aria-label': `Bed ${r.id}, ${r.status.replace('_', ' ')}` }, this.gBeds);
      const icu = r.type === 'icu';
      el('rect', { x: b.x - 36, y: b.y - 58, width: 72, height: 116, rx: 10, fill: '#ffffff', stroke: icu ? '#c0392b' : '#2e4a62', 'stroke-width': icu ? 3 : 2 }, g);
      el('rect', { x: b.x - 26, y: b.y - 50, width: 52, height: 22, rx: 8, fill: '#eef3f7', stroke: '#b9c7d3' }, g);   // pillow
      const blanketColour = r.status === 'in_use' ? (RISK[risk[r.held_by]] || '#8fb3d9') : '#bcd6ee';
      el('rect', { x: b.x - 30, y: b.y - 18, width: 60, height: 66, rx: 8, fill: blanketColour, opacity: r.status === 'in_use' ? .35 : 1 }, g);
      if (icu) { // bedside monitor
        el('rect', { x: b.x + 40, y: b.y - 58, width: 22, height: 18, rx: 3, fill: '#23394d' }, g);
        el('path', { d: `M${b.x + 42} ${b.y - 49} l4 0 l2 -5 l3 9 l2 -4 l7 0`, stroke: '#5ef08b', fill: 'none', 'stroke-width': 1.4 }, g);
      }
      if (r.status === 'out_of_service') {
        el('rect', { x: b.x - 36, y: b.y - 58, width: 72, height: 116, rx: 10, fill: 'url(#hatch)', opacity: .85 }, g);
        el('path', { d: `M${b.x - 10} ${b.y + 14} L${b.x} ${b.y - 12} L${b.x + 10} ${b.y + 14} Z`, fill: '#ef6c00', stroke: '#fff', 'stroke-width': 2 }, g);
      }
      if (r.status === 'reserved') {
        el('rect', { x: b.x - 42, y: b.y - 64, width: 84, height: 128, rx: 13, class: 'reserved-ring', stroke: RISK[risk[r.held_by]] || '#f4b400' }, g);
        const tag = el('g', {}, g);
        el('rect', { x: b.x - 40, y: b.y - 84, width: 80, height: 18, rx: 9, fill: '#fff6d6', stroke: '#e0b100' }, tag);
        text(tag, b.x, b.y - 71, `for ${r.held_by}`, { 'text-anchor': 'middle', class: 'tag-text small', fill: '#6b5300' });
      }
      const lbl = el('g', {}, g);
      el('rect', { x: b.x - 26, y: b.y + 62, width: 52, height: 18, rx: 4, fill: icu ? '#c0392b' : '#2e4a62' }, lbl);
      text(lbl, b.x, b.y + 75, r.id, { 'text-anchor': 'middle', class: 'tag-text small' });
      g.addEventListener('click', e => this.onResourceClick(r.id, e));
      g.addEventListener('keydown', e => { if (e.key === 'Enter') this.onResourceClick(r.id, e); });
    }
  }

  // Block 4 on the map: dotted line from each waiting patient to the bed Search chose
  drawLines(state, pos, beds, show) {
    this.gLines.replaceChildren();
    if (!show || !state.allocation) return;
    const byPid = Object.fromEntries(state.patients.map(p => [p.pid, p]));
    for (const [pid, a] of Object.entries(state.allocation.patients || {})) {
      const p = byPid[pid];
      if (!p || p.status !== 'waiting' || !a.bed || !beds[a.bed] || !pos[`P:${pid}`]) continue;
      const from = pos[`P:${pid}`], to = beds[a.bed];
      const d = `M${from.x} ${from.y} L${from.x} ${CORRIDOR_Y} L${to.x} ${CORRIDOR_Y} L${to.x} ${to.y + 50}`;
      el('path', { d, class: 'plan-line', stroke: RISK[p.risk] || NO_RISK }, this.gLines);
      el('circle', { cx: to.x, cy: to.y + 50, r: 6, fill: RISK[p.risk] || NO_RISK }, this.gLines);
    }
    for (const m of state.allocation.relocations || []) {
      const from = beds[m.from], to = beds[m.to];
      if (from && to) el('path', { d: `M${from.x} ${from.y} L${from.x} ${CORRIDOR_Y} L${to.x} ${CORRIDOR_Y} L${to.x} ${to.y}`, class: 'plan-line relocate' }, this.gLines);
    }
  }

  setHighlight(ids) {
    for (const t of this.gTokens.children) t.classList.toggle('next', ids.includes(t.dataset.id.slice(2)));
    for (const b of this.gBeds.children) b.classList.toggle('next', ids.some(id => b.getAttribute('aria-label').startsWith(`Bed ${id},`)));
  }

  select(pid, info) {
    this.selected = pid;
    this.bubbleInfo = info;
    for (const t of this.gTokens.querySelectorAll('.patient')) t.classList.toggle('selected', t.dataset.id === `P:${pid}`);
    this.drawBubble();
  }

  // Block 2 + 3 on the map: what the models and the rules say about the selected patient
  drawBubble() {
    this.gFx.querySelector('.bubble')?.remove();
    const pid = this.selected, info = this.bubbleInfo;
    if (!pid || !info || !this.layout) return;
    const p = this.pos.get(`P:${pid}`) || this.layout.pos[`P:${pid}`];
    if (!p) return;
    const lines = info.slice(0, 6);
    const w = Math.max(...lines.map(l => l.text.length)) * 7.2 + 26, h = lines.length * 19 + 14;
    let x = p.x + 30, y = p.y - h - 30;
    if (x + w > W - 8) x = p.x - w - 30;
    if (y < 8) y = p.y + 40;
    const g = el('g', { class: 'bubble' }, this.gFx);
    el('rect', { x, y, width: w, height: h, rx: 10, fill: '#ffffff', stroke: '#2e4a62', 'stroke-width': 2, filter: 'url(#soft)' }, g);
    lines.forEach((l, i) => {
      el('circle', { cx: x + 13, cy: y + 18 + i * 19, r: 4, fill: l.color }, g);
      text(g, x + 23, y + 22 + i * 19, l.text, { class: 'bubble-text' });
    });
  }

  // ------------------------------------------------------------------ effects
  pop(id, label, color = '#2e4a62') {
    const p = this.pos.get(id) || this.layout?.beds[id.slice(2)];
    if (!p) return;
    const g = el('g', { class: 'pop' }, this.gFx);
    const w = label.length * 7.4 + 18;
    el('rect', { x: p.x - w / 2, y: p.y - 70, width: w, height: 22, rx: 11, fill: color }, g);
    text(g, p.x, p.y - 54.5, label, { 'text-anchor': 'middle', class: 'tag-text' });
    if (this.reduced) { setTimeout(() => g.remove(), 1600); return; }
    g.animate([{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'translateY(0)', opacity: 1, offset: .2 },
      { transform: 'translateY(-14px)', opacity: 1, offset: .8 }, { transform: 'translateY(-22px)', opacity: 0 }], { duration: 1900, easing: 'ease-out' });
    setTimeout(() => g.remove(), 1900);
  }

  pulse(id, color = '#f4b400') {
    const p = this.pos.get(id) || this.layout?.beds[id.slice(2)];
    if (!p || this.reduced) return;
    const c = el('circle', { cx: p.x, cy: p.y, r: 10, fill: 'none', stroke: color, 'stroke-width': 4 }, this.gFx);
    c.animate([{ r: 10, opacity: 1 }, { r: 70, opacity: 0 }], { duration: 1100, easing: 'ease-out' });
    setTimeout(() => c.remove(), 1100);
  }

  shake(id) {
    const t = this.gTokens.querySelector(`[data-id="${id}"]`);
    if (!t || this.reduced) return;
    t.classList.add('shaking');
    setTimeout(() => t.classList.remove('shaking'), 900);
  }
}

function setXY(t, p) { t.style.transform = `translate(${p.x}px, ${p.y}px)`; }
function byNum(a, b) { return parseInt(a.slice(1), 10) - parseInt(b.slice(1), 10); }
function abbrev(s) { return { Cardiology: 'cardio', Neurology: 'neuro', Pulmonology: 'pulmo', GeneralSurgery: 'surg', Anesthesiology: 'anest' }[s] || s.slice(0, 5).toLowerCase(); }
