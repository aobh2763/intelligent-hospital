import { HospitalMap, RISK } from './map.js';
import { Sound } from './sound.js';

const sfx = new Sound();

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pct = p => `${Math.round(p * 100)} %`;
const years = a => (a == null ? '?' : Math.floor(a));   // dataset ages can be fractional
const LAYER_CLASS = { 'L1 findings': 'l1', 'L2 evidence': 'l2', 'L3 risk': 'l3', 'L4 needs': 'l4', 'L4 matching': 'l4' };
const LAYER_NAME = { 'L1 findings': 'Findings', 'L2 evidence': 'Evidence', 'L3 risk': 'Risk', 'L4 needs': 'Needs', 'L4 matching': 'Possible resources' };
const EXAMPLE = {
  age: 78, sex: 'f', symptoms: ['shortness_of_breath', 'confusion'], conditions: ['copd', 'diabetes'],
  vitals: { hr: 124, sbp: 92, dbp: 54, spo2: 89, temp: 38.9, rr: 28, lactate: 3.4 },
  history: [[98, 88, 95, 37.9, 20, 1.6], [104, 84, 94, 38.2, 22, 1.9], [110, 80, 92, 38.4, 24, 2.3], [116, 76, 91, 38.6, 25, 2.7], [120, 72, 90, 38.8, 27, 3.0]],
};
const HISTORY_KEYS = ['hr', 'map', 'spo2', 'temp', 'rr', 'lactate'];

const app = { state: null, meta: null, cycle: null, viewedCycle: null, demo: null, selected: null, details: {}, playing: false, busy: false, lastNotes: [] };

// ====================================================================== API
async function api(method, path, body) {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({ error: `The server answered ${res.status}` }));
  if (!res.ok) throw new Error(data.error || `The server answered ${res.status}`);
  return data;
}

async function busy(fn) {
  if (app.busy) return;
  app.busy = true;
  document.body.classList.add('busy');
  $$('.controls button, .track-controls button:not(#play-btn), #next-event-btn').forEach(b => (b.disabled = true));
  try { return await fn(); }
  catch (e) { toast(e.message, 'alarm'); }
  finally {
    app.busy = false;
    document.body.classList.remove('busy');
    $$('.controls button, .track-controls button, #next-event-btn').forEach(b => (b.disabled = false));
    updateEventButton();
  }
}

// ====================================================================== map
const map = new HospitalMap($('#map'), {
  onSelectPatient: pid => selectPatient(pid),
  onResourceClick: (rid, e) => openResourceMenu(rid, e),
});
map.onViewChange = zoomed => $('.zoom-tools').classList.toggle('zoomed', zoomed);
$('#zoom-in').onclick = () => map.zoomBy(1 / 1.3);
$('#zoom-out').onclick = () => map.zoomBy(1.3);
$('#zoom-fit').onclick = () => map.fit();

function risky(level) { return RISK[level] || '#9aa8b3'; }

function abnormal(key, value) {
  const t = app.meta?.thresholds || {};
  const rule = { hr: ['hr_high', '>'], sbp: ['sbp_low', '<'], map: ['map_low', '<'], spo2: ['spo2_low', '<'], temp: ['temp_fever', '>='], rr: ['rr_high', '>='], lactate: ['lactate_high', '>='] }[key];
  if (!rule || value == null || t[rule[0]] == null) return false;
  const lim = t[rule[0]];
  return rule[1] === '>' ? value > lim : rule[1] === '<' ? value < lim : value >= lim;
}

// ====================================================================== render everything
function render(opts = {}) {
  const s = app.state;
  if (!s) return;
  const next = s.plan[0];
  if (opts.arrivals?.length) sfx.play('siren');
  $('.stage').dataset.size = s.scenario?.hospital || 'small';
  map.render(s, { arrivals: opts.arrivals || [], highlight: next ? next.args : [], showLines: $('#lines-toggle').checked });
  $('#scenario-name').textContent = s.use_models ? s.scenario.name : `${s.scenario.name}, with the scenario's written predictions`;
  $('#stat-step').textContent = s.step;
  $('#stat-waiting').textContent = s.patients.filter(p => p.status === 'waiting').length;
  $('#stat-care').textContent = s.patients.filter(p => p.status === 'under_treatment').length;
  const badge = $('#valid-badge');
  badge.textContent = s.valid === false ? 'Urgent patients left waiting' : 'Every urgent patient covered';
  badge.classList.toggle('bad', s.valid === false);
  $('#models-toggle').checked = !!s.use_models;
  renderRoster();
  renderTrack();
  renderEvents();
  renderHistory();
  if (app.selected) refreshChart();
}

function renderRoster() {
  const s = app.state;
  const waitingList = s.allocation?.waiting || [];
  $('#patient-count').textContent = s.patients.length;
  $('#rail-dots').innerHTML = s.patients.map(p => `<i style="--c:${risky(p.risk)}" title="${p.pid}"></i>`).join('');
  const byId = Object.fromEntries(s.resources.map(r => [r.id, r]));
  $('#patient-list').innerHTML = s.patients.map(p => {
    const bed = p.holds.find(id => byId[id]?.kind === 'bed');
    const status = p.status === 'under_treatment' ? `In bed ${bed || ''}` : bed ? `Bed ${bed} reserved` : waitingList.includes(p.pid) ? 'Waiting: no free resource' : 'Waiting';
    const vit = [['hr', 'HR', ''], ['spo2', 'SpO₂', '%'], ['map', 'MAP', ''], ['temp', 'T', '°'], ['rr', 'RR', ''], ['lactate', 'Lact', '']]
      .filter(([k]) => p.vitals[k] != null)
      .map(([k, l, u]) => `<span class="vital ${abnormal(k, p.vitals[k]) ? 'bad' : ''}">${l} ${round(p.vitals[k])}${u}</span>`).join('');
    const conf = app.meta?.thresholds?.model_confidence ?? 0.6;
    const models = ['ml', 'dl'].map(k => {
      const v = p.predictions[k];
      if (!v) return `<span>${k.toUpperCase()}</span><span class="bar"></span><span class="low-conf">no data</span>`;
      return `<span>${k.toUpperCase()}</span><span class="bar"><i style="width:${v[1] * 100}%;--c:${risky(v[0])}"></i></span><span class="${v[1] < conf ? 'low-conf' : ''}">${v[0]} ${v[1].toFixed(2)}</span>`;
    }).join('');
    return `<button class="pcard ${app.selected === p.pid ? 'selected' : ''}" style="--c:${risky(p.risk)}" data-pid="${p.pid}">
      <div class="pcard-top"><span class="pcard-id">${p.pid}</span><span class="pcard-who">${years(p.age)} y${p.sex ? `, ${p.sex === 'f' ? 'F' : 'M'}` : ''}</span>
      <span class="risk-chip" style="--c:${risky(p.risk)}">${p.risk || 'Unrated'}</span></div>
      <div class="pcard-status">${esc(status)}${p.flags.urgent_evaluation && p.status === 'waiting' ? ', urgent evaluation' : ''}</div>
      <div class="pcard-vitals">${vit}</div>
      <div class="models-mini">${models}</div></button>`;
  }).join('') || '<p class="empty">No patients yet. Admit one at the triage desk.</p>';
  $$('.pcard').forEach(b => b.addEventListener('click', () => selectPatient(b.dataset.pid)));
}

function renderTrack() {
  const s = app.state;
  const risk = Object.fromEntries(s.patients.map(p => [p.pid, p.risk]));
  const recent = s.executed.slice(-4).map(a => `<li class="done"><span class="who">${a.patient}</span><span class="act">${esc(a.label)}</span></li>`);
  const upcoming = s.plan.map((a, i) => `<li class="${i === 0 ? 'next' : ''}" style="--c:${risky(risk[a.patient])}"><span class="who">${i === 0 ? 'Next, ' : ''}for ${a.patient}</span><span class="act">${esc(a.label)}</span></li>`);
  $('#plan-track').innerHTML = [...recent, recent.length && upcoming.length ? '<li class="divider" aria-hidden="true"></li>' : '',
    ...(upcoming.length ? upcoming : ['<li class="empty-plan">The plan is complete. Play an event or admit a patient to give the agent something new.</li>'])].join('');
  const next = s.plan[0];
  $('#next-inline').innerHTML = next ? `Next, for ${next.patient}: <b>${esc(next.label)}</b> <span>(${s.plan.length} left)</span>` : 'The plan is complete.';
  if (!document.body.classList.contains('hide-plan')) ($('#plan-track .next') || $('#plan-track .empty-plan'))?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
}

function renderEvents() {
  const d = app.demo;
  const section = $('#events-section');
  if (!d || !d.events.length) { section.hidden = true; return; }
  section.hidden = false;
  $('#event-list').innerHTML = d.events.map(e => `<li class="${e.played ? 'played' : e.index === d.next_index ? 'next' : ''}"><span class="n">${e.index + 1}</span><span>${esc(e.description)}</span></li>`).join('');
  updateEventButton();
}
function updateEventButton() {
  const d = app.demo, b = $('#next-event-btn');
  if (b) b.disabled = app.busy || !d || d.next_index >= d.events.length;
}

function renderHistory() {
  const s = app.state;
  $('#tab-history').innerHTML = `<div class="history">${[...s.cycles].reverse().map(c => `<button data-n="${c.number}" class="${app.viewedCycle?.number === c.number ? 'active' : ''}">
    <span class="h-num">${c.number}</span>${esc(c.reasons.join('; '))}
    <span class="h-meta">${c.valid ? 'Every urgent patient covered' : 'Not enough resources'}, cost ${c.cost}, A* ${c.astar_expanded} states vs UCS ${c.ucs_expanded}, ${c.plan_length} actions planned</span></button>`).join('')}</div>`;
  $$('#tab-history button').forEach(b => b.addEventListener('click', async () => {
    const c = await api('GET', `/api/cycles/${b.dataset.n}`);
    app.viewedCycle = c;
    renderDecision(c);
    showTab('decision');
  }));
}

// ====================================================================== the agent's decision (Blocks 2-5)
function renderDecision(c) {
  if (!c) return;
  app.viewedCycle = c;
  const latest = c.number === app.state.cycles.at(-1)?.number;
  const changes = Object.entries(c.changes || {});
  const why = c.invalid_step
    ? `<div class="why broken"><b>The old plan broke.</b> <code>${esc(c.invalid_step.action)}</code> can no longer run: ${c.invalid_step.missing.map(m => `<code>${esc(m)}</code>`).join(', ')} is no longer true.</div>`
    : `<div class="why">${c.number === 1 ? 'First look at the department.' : 'The situation changed, so the agent decided again.'}</div>`;
  const changeLines = changes.map(([pid, ch]) => {
    const r = ch.risk ? (ch.risk[0] ? `risk ${ch.risk[0]} to ${ch.risk[1]}` : `new patient, rated ${ch.risk[1]}`) : '';
    const needs = ch.added.filter(f => f.startsWith('Requires')).map(f => `<code>${esc(f)}</code>`).join(' ');
    return r || needs ? `<p class="line-item"><b>${pid}</b> ${r}${r && needs ? ', ' : ''}${needs}</p>` : '';
  }).join('');

  const preds = Object.entries(c.new_predictions || {}).map(([pid, by]) =>
    `<p class="line-item"><b>${pid}</b> ${Object.entries(by).map(([src, v]) => `${src.toUpperCase()} says <b style="color:${risky(v[0])}">${v[0]}</b> (${v[1].toFixed(2)})`).join(', ')}</p>`).join('')
    || '<p class="line-item empty">No new measurements, so the earlier predictions still hold.</p>';

  const reqs = Object.entries(c.requirements?.patients || {}).map(([pid, r]) => {
    const needs = [r.bed && `${r.bed} bed`, r.specialist || r.doctor, r.nurse && 'nurse', ...(r.equipment || [])].filter(Boolean).join(', ');
    return `<p class="line-item"><b style="color:${risky(r.risk)}">${pid} ${r.risk || ''}</b>, ${r.waiting ? 'waiting' : 'in care'}: needs ${esc(needs || 'nothing')}${r.urgent_evaluation ? '; urgent evaluation' : ''}${r.reassess ? '; reassess' : ''}</p>`;
  }).join('');

  const a = c.search?.astar || {}, u = c.search?.ucs || {};
  const top = Math.max(a.expanded || 0, u.expanded || 0, 1);
  const alloc = Object.entries(c.allocation?.patients || {}).map(([pid, x]) =>
    `<div><span class="who" style="color:${risky(x.risk)}">${pid}</span> bed ${x.bed}, doctor ${x.doctor}${x.nurse ? `, nurse ${x.nurse}` : ''}${Object.values(x.equipment).length ? `, ${Object.values(x.equipment).join(', ')}` : ''}</div>`).join('');
  const moves = (c.allocation?.relocations || []).map(m => `<div>Move ${m.patient} from ${m.from} to ${m.to}</div>`).join('');
  const waits = (c.allocation?.waiting || []).length ? `<div>Left waiting: ${c.allocation.waiting.join(', ')}</div>` : '';
  const notes = (a.announcements || []).map(n => `<div class="note ${noteKind(n)}">${esc(n)}</div>`).join('');
  const breakdown = Object.entries(a.breakdown || {}).map(([k, v]) => `${v} for ${k}`).join(', ');

  const steps = (c.plan?.steps || []).map((s, i) => `<li><details><summary>${i + 1}. ${esc(s.label)}</summary>
    <p class="prec">needs:   ${esc(s.pre.join(', '))}\nadds:    ${esc(s.add.join(', ') || 'nothing')}\nremoves: ${esc(s.delete.join(', ') || 'nothing')}</p></details></li>`).join('');

  $('#tab-decision').innerHTML = `
    <div class="block"><div class="block-head"><h3>Decision ${c.number}${latest ? '' : ' (from history)'}</h3></div>
      <p class="line-item"><b>Trigger:</b> ${esc(c.reasons.join('; '))}</p>${why}${changeLines}</div>
    <div class="block"><div class="block-head"><span class="block-tag">Block 3</span><h3>What the models predict</h3></div>${preds}</div>
    <div class="block"><div class="block-head"><span class="block-tag">Block 2</span><h3>What the rules conclude</h3></div>${reqs}</div>
    <div class="block"><div class="block-head"><span class="block-tag">Block 4</span><h3>Who gets what</h3></div>
      <div class="duel"><span>A*</span><span class="bar"><i style="width:${(a.expanded || 0) / top * 100}%;--c:#ef7d2b"></i></span><span>${a.expanded} states</span>
        <span>UCS</span><span class="bar"><i style="width:${(u.expanded || 0) / top * 100}%;--c:#2f6fc0"></i></span><span>${u.expanded} states</span></div>
      <p class="line-item">Both find cost <b>${a.cost}</b>${breakdown ? ` (${breakdown})` : ''}. A* in ${a.ms} ms, UCS in ${u.ms} ms.</p>
      ${c.valid ? '' : `<div class="note alarm">Not every High or Critical patient can be served. ${esc((a.diagnosis || []).join('; '))}</div>`}
      <div class="alloc">${alloc}${moves}${waits}</div>${notes}
      ${c.allocation_changes?.length ? `<p class="line-item"><b>Changed:</b> ${esc(c.allocation_changes.join('; '))}</p>` : ''}</div>
    <div class="block"><div class="block-head"><span class="block-tag">Block 5</span><h3>The plan</h3></div>
      <ol class="steps">${steps || '<li class="empty">Nothing to do.</li>'}</ol>
      <p class="verdict ${c.plan?.errors?.length ? 'bad' : ''}">${c.plan?.errors?.length ? `The plan failed its check: ${esc(c.plan.errors.join('; '))}` : 'Checked: every action\'s needs hold when its turn comes.'}</p>
      <p class="timings">Reasoning ${c.timings_ms?.reasoning} ms, search ${c.timings_ms?.search} ms, planning ${c.timings_ms?.planning} ms.</p></div>`;
}

function noteKind(n) { return /CANNOT/.test(n) ? 'alarm' : /instead|stays in/.test(n) ? 'warn' : ''; }

// ====================================================================== pipeline animation (Block 6)
async function showPipeline(c, title) {
  const box = $('#pipeline');
  const nPred = Object.keys(c.new_predictions || {}).length;
  const riskChanges = Object.entries(c.changes || {}).filter(([, ch]) => ch.risk);
  const a = c.search?.astar || {};
  $('#pipeline-title').textContent = title || c.reasons.join('; ');
  const text = {
    learn: nPred ? `${nPred} new prediction${nPred > 1 ? 's' : ''}` : 'Nothing new to predict',
    reason: riskChanges.length ? riskChanges.map(([p, ch]) => `${p} now ${ch.risk[1]}`).join(', ') : 'Same risks, needs re-derived',
    search: `A* ${a.expanded} states vs UCS ${c.search?.ucs?.expanded}, cost ${a.cost}`,
    plan: `${c.plan?.steps?.length ?? 0} actions, checked`,
  };
  for (const li of box.querySelectorAll('li')) { li.classList.remove('on'); li.querySelector('span').textContent = text[li.dataset.stage]; }
  box.hidden = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const [i, li] of [...box.querySelectorAll('li')].entries()) { li.classList.add('on'); sfx.play('think', { rate: 1 + i * 0.12 }); await sleep(reduced ? 0 : 420); }
  await sleep(reduced ? 2500 : 1700);
  box.hidden = true;
}

function announce(cycle) {
  const notes = cycle.search?.astar?.announcements || [];
  for (const n of notes) if (!app.lastNotes.includes(n)) { const kind = noteKind(n); toast(n, kind || 'plain'); if (kind === 'alarm') sfx.play('warning'); }
  app.lastNotes = notes;
}

function toast(msg, kind = 'plain') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), kind === 'alarm' ? 7000 : 4500);
  while ($('#toasts').children.length > 2) $('#toasts').firstChild.remove();
}

async function afterDecision(cycle, title) {
  app.cycle = cycle;
  renderDecision(cycle);
  announce(cycle);
  if (cycle.number > 1) await showPipeline(cycle, title);
}

// ====================================================================== actions on the map (Block 5 executed)
const ACTION_SOUND = {
  AssignDoctor: 'assign', AssignNurse: 'assign', ReserveICUBed: 'reserve', ReserveBed: 'reserve', AllocateEquipment: 'equipment',
  PerformUrgentEvaluation: 'evaluate', Reevaluate: 'evaluate', TransferPatient: 'transfer', Relocate: 'transfer', StartMonitoring: 'monitor',
};
const EFFECT = {
  AssignDoctor: a => map.pop(`R:${a.args[1]}`, `with ${a.args[0]}`, '#1f8a7a'),
  AssignNurse: a => map.pop(`R:${a.args[1]}`, `with ${a.args[0]}`, '#2f6fc0'),
  ReserveICUBed: a => { map.pulse(`B:${a.args[1]}`); map.pop(`B:${a.args[1]}`, `reserved for ${a.args[0]}`, '#8a6a00'); },
  ReserveBed: a => { map.pulse(`B:${a.args[1]}`); map.pop(`B:${a.args[1]}`, `reserved for ${a.args[0]}`, '#8a6a00'); },
  AllocateEquipment: a => map.pop(`R:${a.args[1]}`, `for ${a.args[0]}`, '#5d6f7e'),
  PerformUrgentEvaluation: a => { map.pulse(`P:${a.args[0]}`, '#1f8a7a'); map.pop(`P:${a.args[0]}`, 'urgent evaluation', '#1f8a7a'); },
  TransferPatient: a => map.pop(`P:${a.args[0]}`, `to ${a.args[1]}`, '#23394d'),
  StartMonitoring: a => map.pop(`P:${a.args[0]}`, 'monitoring on', '#c62828'),
  Reevaluate: a => map.pop(`P:${a.args[0]}`, 're-evaluated', '#1f8a7a'),
  Relocate: a => map.pop(`P:${a.args[0]}`, `moved to ${a.args[2]}`, '#2f6fc0'),
};

async function stepOnce() {
  const r = await api('POST', '/api/step');
  app.state = r.state;
  if (r.kind === 'replanned') {
    render();
    await afterDecision(r.cycle);
  } else if (r.kind === 'executed') {
    render();
    setTimeout(() => { EFFECT[r.action.name]?.(r.action); sfx.play(ACTION_SOUND[r.action.name]); }, 250);
  }
  return r.kind;
}

async function play() {
  if (app.playing) { app.playing = false; return; }
  app.playing = true;
  $('#play-btn').textContent = 'Pause';
  $('#play-btn').setAttribute('aria-pressed', 'true');
  try {
    while (app.playing) {
      if (!app.state.plan.length && !app.state.pending_changes.length) { toast('The plan is complete.'); sfx.play('complete'); break; }
      const kind = await stepOnce();
      if (kind === 'done') break;
      await sleep(+$('#speed-select').value);
    }
  } catch (e) { toast(e.message, 'alarm'); }
  app.playing = false;
  $('#play-btn').textContent = 'Play';
  $('#play-btn').setAttribute('aria-pressed', 'false');
}

async function runToTransfer() {
  await busy(async () => {
    let n = 0;
    while (app.state.plan.length) {
      if (n > 0 && app.state.plan[0].name === 'TransferPatient') break;
      await stepOnce();
      n++;
      await sleep(+$('#speed-select').value / 2);
    }
    if (!app.state.plan.length) { toast('The plan is complete.'); sfx.play('complete'); }
    else toast(`Stopped before ${app.state.plan[0].label}.`);
  });
}

// ====================================================================== events and changes (Block 6)
async function nextEvent() {
  await busy(async () => {
    const ev = app.demo.events[app.demo.next_index];
    const before = new Set(app.state.patients.map(p => p.pid));
    const r = await api('POST', '/api/demo/next');
    toast(`Event: ${r.event.description}`, 'event');
    sfx.play('event');
    app.state = r.state;
    const arrivals = r.state.patients.map(p => p.pid).filter(p => !before.has(p));
    render({ arrivals });
    if (ev?.type === 'resource_unavailable') {
      const rid = (r.event.description.match(/\b[A-Z]+\d+\b/) || [])[0];
      if (rid) { sfx.play('powerDown', { delay: 500 }); map.pulse(`B:${rid}`, '#c62828'); map.pulse(`R:${rid}`, '#c62828'); map.pop(`B:${rid}`, 'out of service', '#c62828'); }
    }
    if (ev?.type === 'new_measurement') {
      const pid = ev.pid || Object.keys(r.changes)[0];
      const [before, after] = r.changes[pid]?.risk || [];
      const rank = l => ['Low', 'Medium', 'High', 'Critical'].indexOf(l);
      if (pid && before && after && rank(after) < rank(before)) {   // better: no alarm
        sfx.play('powerUp', { delay: 500 }); map.pulse(`P:${pid}`, '#3ba56a'); map.pop(`P:${pid}`, `better: ${after}`, '#3ba56a');
      } else if (pid) {
        sfx.play('alarm', { delay: 500 }); map.shake(`P:${pid}`); map.pop(`P:${pid}`, 'vitals worsening', '#c62828');
      }
    }
    if (ev?.type === 'discharge') sfx.play('discharge', { delay: 300 });
    app.demo = await api('GET', '/api/demo');
    renderEvents();
    await sleep(arrivals.length ? 1400 : 300);
    await afterDecision(r.cycle, `Event: ${r.event.description}`);
  });
}

async function applyChange(path, body, title, fx) {
  await busy(async () => {
    const r = await api('POST', path, body);
    app.state = r.state;
    render();
    fx?.(r);
    await afterDecision(r.cycle, title);
  });
}

// resource menu: take it out of service or bring it back
function openResourceMenu(rid, e) {
  const r = app.state.resources.find(x => x.id === rid);
  if (!r) return;
  const menu = $('#resource-menu');
  const kind = r.kind === 'bed' ? `${r.type_label} bed` : r.kind === 'equipment' ? r.type_label : `${r.kind}${r.type_label ? `, ${r.type_label}` : ''}`;
  const state = { free: 'Free', reserved: `Reserved for ${r.held_by}`, in_use: `With ${r.held_by}`, out_of_service: 'Out of service' }[r.status];
  const out = r.status !== 'out_of_service';
  menu.innerHTML = `<h3>${r.id}</h3><p>${esc(kind)}. ${esc(state)}.</p>
    <button class="btn small ${out ? '' : 'primary'}" id="toggle-res">${out ? 'Take out of service' : 'Put back in service'}</button>
    <button class="btn small ghost" id="close-res" style="border-color:var(--line);color:var(--muted)">Close</button>`;
  const stage = $('.stage').getBoundingClientRect();
  menu.style.left = `${Math.min(e.clientX - stage.left + 10, stage.width - 230)}px`;
  menu.style.top = `${Math.min(e.clientY - stage.top + 10, stage.height - 140)}px`;
  menu.hidden = false;
  $('#close-res').onclick = () => (menu.hidden = true);
  $('#toggle-res').onclick = () => {
    menu.hidden = true;
    applyChange(`/api/resources/${rid}/${out ? 'out' : 'in'}`, {}, `${rid} is ${out ? 'out of service' : 'back in service'}`, () => {
      sfx.play(out ? 'powerDown' : 'powerUp');
      map.pulse(`B:${rid}`, out ? '#c62828' : '#3ba56a');
      map.pulse(`R:${rid}`, out ? '#c62828' : '#3ba56a');
    });
  };
  $('#toggle-res').focus();
}

// ====================================================================== patient chart
async function selectPatient(pid) {
  app.selected = pid;
  if (layout.right) { layout.right = false; applyLayout(); }
  showTab('chart');
  renderRoster();
  await refreshChart();
}

async function refreshChart() {
  const pid = app.selected;
  if (!pid) return;
  if (!app.state.patients.some(p => p.pid === pid)) { app.selected = null; map.select(null); $('#tab-chart').innerHTML = '<p class="empty">This patient has left the department.</p>'; return; }
  let d;
  try { d = await api('GET', `/api/patients/${pid}`); } catch { return; }
  if (app.selected !== pid) return;
  app.details[pid] = d;
  map.select(pid, bubbleLines(d));
  const vitals = [...(app.meta.vitals || []).map(v => [v.key, v.label, v.unit]), ['map', 'Mean arterial pressure', 'mmHg']]
    .filter(([k]) => d.vitals[k] != null)
    .map(([k, label, unit]) => `<div class="vbox ${abnormal(k, d.vitals[k]) ? 'bad' : ''}"><div class="v-label">${esc(label)}</div>
      <span class="v-val">${round(d.vitals[k])}</span><span class="v-unit">${esc(unit)}</span>${spark(d.history.map(h => h[k]).filter(v => v != null))}</div>`).join('');
  const probs = ['ml', 'dl'].map(src => d.probabilities?.[src] ? `<p class="line-item"><b>${src === 'ml' ? 'ML, current snapshot' : 'DL, evolution over the hours'}</b></p>
    <div class="prob-grid">${Object.entries(d.probabilities[src]).map(([l, p]) => `<span>${l}</span><span class="bar"><i style="width:${p * 100}%;--c:${risky(l)}"></i></span><span>${pct(p)}</span>`).join('')}</div>`
    : `<p class="line-item empty">${src === 'ml' ? 'ML model off.' : 'No earlier hours, so no DL estimate.'}</p>`).join('');
  const layers = {};
  for (const f of d.deductions) (layers[f.layer] = layers[f.layer] || []).push(f.fact_pdf);
  const facts = Object.entries(layers).map(([l, fs]) => `<p class="line-item"><b>${LAYER_NAME[l] || l}</b></p><div class="facts">${fs.map(f => `<span class="fact ${LAYER_CLASS[l] || ''}">${esc(f)}</span>`).join('')}</div>`).join('');
  const a = d.allocation;
  const plan = a ? `Bed ${a.bed}, doctor ${a.doctor}${a.nurse ? `, nurse ${a.nurse}` : ''}${Object.values(a.equipment).length ? `, ${Object.values(a.equipment).join(', ')}` : ''}` : d.left_waiting ? 'Left waiting this round: not enough free resources.' : 'Already in care.';
  $('#tab-chart').innerHTML = `
    <div class="chart-head"><h3>${pid}</h3><span class="risk-chip" style="--c:${risky(d.risk)};margin-left:0">${d.risk || 'Unrated'}</span>
      <span class="pcard-who">${years(d.age)} years${d.sex ? `, ${d.sex === 'f' ? 'female' : 'male'}` : ''}, ${d.status === 'waiting' ? 'waiting' : 'in care'}</span></div>
    <p class="line-item">${esc([...d.symptoms, ...d.conditions].map(s => s.replace(/_/g, ' ')).join(', ') || 'No symptoms or history recorded')}</p>
    <div class="block"><div class="block-head"><span class="block-tag">Block 1</span><h3>Vital signs</h3></div><div class="vitals-grid">${vitals || '<p class="empty">No vitals recorded.</p>'}</div></div>
    <div class="block"><div class="block-head"><span class="block-tag">Block 3</span><h3>Risk estimates</h3></div>${probs}</div>
    <div class="block"><div class="block-head"><span class="block-tag">Block 2</span><h3>What the rules derived</h3></div>${facts}
      <details><summary>Why ${d.risk}Risk(${pid}): deduction tree</summary><pre class="trace">${esc(d.explanation)}</pre></details>
      <details><summary>Resolution proof</summary><pre class="trace">${esc(d.proof)}</pre></details></div>
    <div class="block"><div class="block-head"><span class="block-tag">Block 4</span><h3>Allocation</h3></div><p class="line-item">${esc(plan)}</p>
      <p class="line-item">Holds now: ${d.holds.length ? d.holds.join(', ') : 'nothing'}</p></div>
    <div class="chart-actions"><button class="btn small" id="vitals-btn">Record new vital signs</button><button class="btn small" id="discharge-btn">Discharge</button></div>
    <form class="mini-form" id="vitals-form" hidden>${HISTORY_KEYS.map(k => `<input name="${k}" type="number" step="any" placeholder="${{ hr: 'HR', map: 'MAP', spo2: 'SpO₂', temp: 'Temp', rr: 'RR', lactate: 'Lactate' }[k]}" aria-label="${k}">`).join('')}
      <button class="btn small primary" type="submit" style="grid-column:1/-1">Record and let the agent re-decide</button><p class="form-error" id="vitals-error" style="grid-column:1/-1"></p></form>`;
  $('#vitals-btn').onclick = () => { $('#vitals-form').hidden = !$('#vitals-form').hidden; };
  $('#vitals-form').onsubmit = e => {
    e.preventDefault();
    const body = Object.fromEntries([...new FormData(e.target)].filter(([, v]) => v !== '').map(([k, v]) => [k, +v]));
    if (!Object.keys(body).length) { $('#vitals-error').textContent = 'Enter at least one value.'; return; }
    applyChange(`/api/patients/${pid}/vitals`, body, `New vital signs for ${pid}`, () => { sfx.play('alarm'); map.shake(`P:${pid}`); map.pulse(`P:${pid}`, '#c62828'); });
  };
  $('#discharge-btn').onclick = () => {
    if (!confirm(`Discharge ${pid}? Their bed, staff and equipment become free.`)) return;
    applyChange(`/api/patients/${pid}/discharge`, {}, `${pid} is discharged`, () => sfx.play('discharge'));
  };
}

function bubbleLines(d) {
  const lines = [{ text: `${d.risk || 'Unrated'} risk`, color: risky(d.risk) }];
  for (const src of ['ml', 'dl']) {
    const v = d.predictions?.[src];
    if (v) lines.push({ text: `${src.toUpperCase()} says ${v[0]} (${v[1].toFixed(2)})`, color: risky(v[0]) });
  }
  const findings = d.deductions.filter(f => f.layer === 'L1 findings').map(f => f.fact_pdf.replace(/\(.*\)/, ''));
  if (findings.length) lines.push({ text: findings.slice(0, 3).join(', '), color: '#2e4a62' });
  if (d.needs?.bed) lines.push({ text: `Needs ${d.needs.bed} bed, ${d.needs.doctor}`, color: '#2e4a62' });
  return lines;
}

function spark(vals) {
  if (vals.length < 2) return '';
  const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 100},${20 - ((v - lo) / span) * 18}`).join(' ');
  return `<svg viewBox="0 0 100 22" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="#2e4a62" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
function round(v) { return Math.round(v * 10) / 10; }

// ====================================================================== tabs and the knowledge base
function showTab(name) {
  $$('.tab').forEach(t => { const on = t.dataset.tab === name; t.classList.toggle('active', on); t.setAttribute('aria-selected', String(on)); });
  $$('.tab-body').forEach(b => (b.hidden = b.id !== `tab-${name}`));
  if (name === 'decision' && app.cycle && !app.viewedCycle) renderDecision(app.cycle);
}
$$('.tab').forEach(t => t.addEventListener('click', () => { if (t.dataset.tab === 'decision' && app.cycle) renderDecision(app.cycle); showTab(t.dataset.tab); }));

function renderAskExamples() {
  const pids = app.state.patients.map(p => p.pid);
  const p = pids[0] || 'P1';
  const ex = [`RequiresICU(${p})`, `CriticalRisk(${p})`, `RequiresEquipment(${p}, t)`, `Evidence(${p}, l, s)`, `CanTreat(d, ${pids[1] || p})`];
  $('#ask-examples').innerHTML = ex.map(q => `<button type="button">${q}</button>`).join('');
  $$('#ask-examples button').forEach(b => b.addEventListener('click', () => { $('#ask-input').value = b.textContent; $('#ask-form').requestSubmit(); }));
}
$('#ask-form').addEventListener('submit', async e => {
  e.preventDefault();
  const text = $('#ask-input').value.trim();
  if (!text) return;
  try {
    const r = await api('POST', '/api/query', { text });
    $('#ask-output').innerHTML = r.kind === 'rows'
      ? (r.rows.length ? `<table><tr>${r.variables.map(v => `<th>${v}</th>`).join('')}</tr>${r.rows.map(row => `<tr>${r.variables.map(v => `<td>${esc(row[v])}</td>`).join('')}</tr>`).join('')}</table>` : '<p class="proved no">No answers.</p>')
      : `<p class="proved ${r.proved ? '' : 'no'}">${r.proved ? 'Proved' : 'Not provable'}: ${esc(r.query)}</p><pre class="trace">${esc(r.text)}</pre>`;
  } catch (err) { $('#ask-output').innerHTML = `<p class="proved no">${esc(err.message)}</p>`; }
});

// ====================================================================== triage desk (admit a patient)
function buildAdmitForm() {
  const m = app.meta;
  const nice = s => s.replace(/_/g, ' ').replace(/\b(copd|ckd)\b/g, x => x.toUpperCase());
  $('#symptom-checks').innerHTML = m.symptoms.map(s => `<label><input type="checkbox" name="symptoms" value="${s}"><span>${nice(s)}</span></label>`).join('');
  $('#condition-checks').innerHTML = m.conditions.map(s => `<label><input type="checkbox" name="conditions" value="${s}"><span>${nice(s)}</span></label>`).join('');
  $('#vital-inputs').innerHTML = m.vitals.map(v => `<label>${esc(v.label)} (${esc(v.unit)})<input type="number" step="any" name="v_${v.key}" min="${v.min}" max="${v.max}"></label>`).join('');
  $('#history-rows').innerHTML = '';
}
function addHourRow(values = []) {
  if ($('#history-rows').children.length >= (app.meta.history_max_rows || 9)) return;
  const tr = document.createElement('tr');
  tr.innerHTML = HISTORY_KEYS.map((k, i) => `<td><input type="number" step="any" data-k="${k}" value="${values[i] ?? ''}" aria-label="${k}"></td>`).join('') + '<td><button type="button" aria-label="Remove this hour">×</button></td>';
  tr.querySelector('button').onclick = () => tr.remove();
  $('#history-rows').appendChild(tr);
}
function openAdmit() {
  $('#admit-form').hidden = false;
  $('#admit-result').hidden = true;
  $('#admit-error').textContent = '';
  $('#admit-dialog').showModal();
}
function fillExample() {
  const f = $('#admit-form');
  f.age.value = EXAMPLE.age; f.sex.value = EXAMPLE.sex;
  $$('#symptom-checks input').forEach(i => (i.checked = EXAMPLE.symptoms.includes(i.value)));
  $$('#condition-checks input').forEach(i => (i.checked = EXAMPLE.conditions.includes(i.value)));
  for (const [k, v] of Object.entries(EXAMPLE.vitals)) if (f[`v_${k}`]) f[`v_${k}`].value = v;
  $('#history-rows').innerHTML = '';
  EXAMPLE.history.forEach(h => addHourRow(h));
}
$('#admit-form').addEventListener('submit', async e => {
  if (e.submitter?.value !== 'admit') return;
  e.preventDefault();
  const f = e.target;
  if (!f.reportValidity()) return;
  const vitals = {};
  for (const v of app.meta.vitals) { const x = f[`v_${v.key}`].value; if (x !== '') vitals[v.key] = +x; }
  const history = [...$('#history-rows').children].map(tr => Object.fromEntries([...tr.querySelectorAll('input')].filter(i => i.value !== '').map(i => [i.dataset.k, +i.value]))).filter(r => Object.keys(r).length);
  const body = { age: +f.age.value, sex: f.sex.value || null, symptoms: $$('#symptom-checks input:checked').map(i => i.value),
    conditions: $$('#condition-checks input:checked').map(i => i.value), vitals, history, low_bp: f.low_bp.checked };
  try {
    $('#admit-submit').disabled = true;
    const r = await api('POST', '/api/patients', body);
    app.state = r.state;
    showAdmitResult(r);
    sfx.play('admit');
    render({ arrivals: [r.pid] });
    await sleep(1500);
    await afterDecision(r.cycle, `${r.pid} arrives`);
  } catch (err) { $('#admit-error').textContent = err.message; }
  finally { $('#admit-submit').disabled = false; }
});
function showAdmitResult(r) {
  const p = r.state.patients.find(x => x.pid === r.pid);
  const bars = ['ml', 'dl'].map(src => r.probabilities[src] ? `<p class="line-item"><b>${src === 'ml' ? 'ML model' : 'DL model'}</b></p><div class="prob-grid">${Object.entries(r.probabilities[src]).map(([l, v]) => `<span>${l}</span><span class="bar"><i style="width:${v * 100}%;--c:${risky(l)}"></i></span><span>${pct(v)}</span>`).join('')}</div>` : `<p class="line-item empty">${src === 'ml' ? 'ML model off.' : 'No earlier hours, so no DL estimate.'}</p>`).join('');
  const notes = (r.cycle.search?.astar?.announcements || []).map(n => `<div class="note ${noteKind(n)}">${esc(n)}</div>`).join('');
  $('#admit-form').hidden = true;
  const res = $('#admit-result');
  res.hidden = false;
  res.innerHTML = `<h2>${r.pid} is in the department</h2>
    <p class="line-item">The rules rate ${r.pid} <b style="color:${risky(p?.risk)}">${p?.risk}</b>.${r.probabilities.ml_features_known != null ? ` The ML model knew ${Math.round(r.probabilities.ml_features_known * 100)} % of its inputs.` : ''}</p>
    ${bars}<p class="line-item"><b>What the agent changed:</b> ${esc((r.cycle.allocation_changes || []).join('; ') || 'nothing for the other patients')}</p>${notes}
    <div class="sheet-foot"><button class="btn primary" id="admit-close">Watch it on the map</button></div>`;
  $('#admit-close').onclick = () => { $('#admit-dialog').close(); selectPatient(r.pid); };
}

// ====================================================================== startup and controls
async function reset(opts = {}) {
  await busy(async () => {
    const r = await api('POST', '/api/reset', { scenario: $('#scenario-select').value || undefined, use_models: opts.use_models ?? app.state?.use_models ?? true, empty: !!opts.empty });
    app.state = r.state; app.cycle = r.cycle; app.viewedCycle = null; app.selected = null; app.lastNotes = [];
    map.pos.clear(); map.gTokens.replaceChildren(); map.select(null);
    app.demo = await api('GET', '/api/demo');
    render();
    renderDecision(r.cycle);
    announce(r.cycle);
    renderAskExamples();
    $('#tab-chart').innerHTML = '<p class="empty">Click a patient on the map or in the list to open their chart.</p>';
  });
}

async function start() {
  try {
    [app.meta, app.state, app.demo] = await Promise.all([api('GET', '/api/meta'), api('GET', '/api/state'), api('GET', '/api/demo')]);
    const sc = await api('GET', '/api/scenarios');
    app.scenarios = sc.scenarios;
    renderHospitalPicker(app.state.scenario.hospital || 'small', sc.current);
    const last = app.state.cycles.at(-1);
    if (last) { app.cycle = await api('GET', `/api/cycles/${last.number}`); app.lastNotes = app.cycle.search?.astar?.announcements || []; }
    $('#footer').textContent = app.meta.disclaimer;
    buildAdmitForm();
    render();
    renderDecision(app.cycle);
    renderAskExamples();
  } catch (e) {
    $('#scenario-name').textContent = `Cannot reach the agent: ${e.message}. Start it with: poetry run python src/web_server.py`;
  }
}

$('#play-btn').onclick = play;
$('#step-btn').onclick = () => busy(stepOnce);
$('#transfer-btn').onclick = runToTransfer;
$('#next-event-btn').onclick = nextEvent;
$('#reset-btn').onclick = () => { setMenu(false); reset(); };
$('#models-toggle').onchange = e => { setMenu(false); reset({ use_models: e.target.checked }); };
$('#empty-dept-btn').onclick = async () => { setMenu(false); await reset({ empty: true }); toast('The department is empty. Admit your first patient.', 'event'); };
function setMenu(open) {
  $('#sim-menu').hidden = !open;
  $('#sim-btn').setAttribute('aria-expanded', String(open));
}
$('#sim-btn').onclick = () => setMenu($('#sim-menu').hidden);
document.addEventListener('click', e => { if (!$('#sim-menu').hidden && !e.target.closest('.menu-wrap')) setMenu(false); });
$('#scenario-select').onchange = () => { setMenu(false); reset(); };

// ====================================================================== hospital picker: the scenario carries the hospital
const HOSPITAL_HINT = {
  small: 'The PDF example and hand-written stories: 4 or 5 beds.',
  medium: 'A real facility from the HLT-010 dataset: 13 beds, night shift.',
  big: 'A real facility from the HLT-010 dataset: 25 beds, imaging, day shift.',
};
function renderHospitalPicker(size, current) {
  for (const b of $$('#hospital-picker button')) {
    const has = app.scenarios.some(s => s.hospital === b.dataset.size);
    b.setAttribute('aria-checked', String(b.dataset.size === size));
    b.disabled = !has;
  }
  $('#hospital-hint').textContent = HOSPITAL_HINT[size] || '';
  $('#scenario-select').innerHTML = app.scenarios.filter(s => (s.hospital || 'small') === size)
    .map(s => `<option value="${s.file}" ${s.file === current ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
}
$$('#hospital-picker button').forEach(b => b.addEventListener('click', () => {
  if (b.getAttribute('aria-checked') === 'true') return;
  renderHospitalPicker(b.dataset.size);   // the first scenario of that hospital is selected
  setMenu(false);
  reset();
}));
$('#lines-toggle').onchange = () => render();
$('#admit-btn').onclick = openAdmit;
$('#example-btn').onclick = fillExample;
$('#add-hour-btn').onclick = () => addHourRow();
$('#empty-btn').onclick = async () => { await reset({ empty: true }); $('#admit-error').textContent = 'The department is empty. Admit your first patient.'; };
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { $('#resource-menu').hidden = true; setKey(false); setMenu(false); }
  const typing = e.target.closest?.('input, select, textarea, dialog');
  if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'f' || e.key === 'F')) toggleFocus();
});

// ====================================================================== collapsible layout
const LAYOUT_KEY = 'ed-sim-layout';
const PARTS = ['top', 'left', 'right', 'plan'];
const layout = (() => {
  const none = { top: false, left: false, right: false, plan: false };
  try { return { ...none, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') }; } catch { return none; }
})();
function applyLayout() {
  for (const k of PARTS) document.body.classList.toggle(`hide-${k}`, !!layout[k]);
  const label = (btn, hidden, show, hide, open, close) => {
    btn.textContent = hidden ? open : close;
    btn.setAttribute('aria-label', hidden ? show : hide);
    btn.title = hidden ? show : hide;
    btn.setAttribute('aria-expanded', String(!hidden));
  };
  const name = (btn, text) => { btn.setAttribute('aria-label', text); btn.title = text; };
  name($('.left .collapse-btn'), 'Hide the patients panel'); $('.left .collapse-btn').textContent = '‹';
  name($('.left .rail'), 'Show the patients panel');
  name($('.right .collapse-btn'), "Hide the agent's reasoning"); $('.right .collapse-btn').textContent = '›';
  name($('.right .rail'), "Show the agent's reasoning");
  label($('#top-toggle'), layout.top, 'Show the full top bar', 'Shrink the top bar', '▾', '▴');
  const pb = $('#plan-toggle');
  pb.textContent = layout.plan ? 'Show the plan' : 'Hide the plan';
  pb.setAttribute('aria-expanded', String(!layout.plan));
  const focused = PARTS.every(k => layout[k]);
  $('#focus-btn').setAttribute('aria-pressed', String(focused));
  $('#focus-btn').textContent = focused ? 'Show the panels' : 'Focus on the map';
  try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch { /* private mode: the layout is not remembered */ }
}
function toggleFocus() {
  const hideAll = !PARTS.every(k => layout[k]);
  for (const k of PARTS) layout[k] = hideAll;
  applyLayout();
}
function setKey(open) {
  $('#map-legend').hidden = !open;
  $('#key-btn').setAttribute('aria-expanded', String(open));
}
$$('[data-toggle]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.toggle; layout[k] = !layout[k]; applyLayout(); }));
$('#focus-btn').onclick = toggleFocus;
$('#key-btn').onclick = () => setKey($('#map-legend').hidden);
document.addEventListener('click', e => { if (!$('#map-legend').hidden && !e.target.closest('#map-legend, #key-btn')) setKey(false); });
applyLayout();
document.addEventListener('click', e => { const m = $('#resource-menu'); if (!m.hidden && !m.contains(e.target) && !e.target.closest('.token, .bed')) m.hidden = true; });

// ====================================================================== sound
['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => sfx.unlock(), { capture: true }));
document.addEventListener('click', e => { if (e.target.closest('.btn, .map-tool, .tab, .collapse-btn, .rail, .chips button')) sfx.play('click'); });
function renderSound() {
  const b = $('#sound-btn');
  b.textContent = sfx.settings.on ? 'Sound on' : 'Sound off';
  b.setAttribute('aria-pressed', String(sfx.settings.on));
  $('#volume-input').value = Math.round(sfx.settings.volume * 100);
  $('#ambience-toggle').checked = !!sfx.settings.ambience;
  $('#ambience-toggle').closest('label').hidden = !sfx.has('ambience');
}
$('#sound-btn').onclick = () => { sfx.unlock(); sfx.set({ on: !sfx.settings.on }); renderSound(); };
$('#volume-input').oninput = e => sfx.set({ volume: +e.target.value / 100 });
$('#volume-input').onchange = () => sfx.play('click', { volume: 3 });
$('#ambience-toggle').onchange = e => { sfx.unlock(); sfx.set({ ambience: e.target.checked }); };
renderSound();

start();
