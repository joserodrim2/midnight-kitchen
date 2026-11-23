// Genera una página HTML (un solo archivo, sin internet) para ver un partido en el
// navegador. Los datos del partido van incrustados como JSON dentro de la página y
// un poco de JavaScript los dibuja en un <canvas>.

function buildHtml(match, nameA, nameB) {
  const data = {
    seed: match.seed,
    map: match.map,
    params: match.params,
    legs: [
      { cat: nameA, mouse: nameB, score: match.legs[0].score, frames: match.legs[0].frames },
      { cat: nameB, mouse: nameA, score: match.legs[1].score, frames: match.legs[1].frames },
    ],
    scoreA: match.scoreA,
    scoreB: match.scoreB,
    nameA,
    nameB,
  };
  // "</" dentro de un <script> podría cerrar la etiqueta antes de tiempo; lo escapamos.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  // Usamos funciones en replace(): con un string normal, un "$" en el texto de debug
  // de un bot tendría un significado especial y rompería la página.
  return TEMPLATE.replace('__TITLE__', () => `${nameA} vs ${nameB} · seed ${match.seed}`).replace('__DATA__', () => json);
}

const TEMPLATE = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<style>
  :root {
    --bg: #1d1b22; --panel: #27242e; --line: #3a3642; --text: #ece7df; --muted: #9a93a6;
    --accent: #f5a623; --cat: #ff7a45; --mouse: #c9c3d6; --good: #7bd88f; --bad: #ff6b6b;
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 14px/1.45 system-ui, -apple-system, sans-serif; }
  .wrap { max-width: 1280px; margin: 0 auto; padding: 16px; }
  header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 16px; margin-bottom: 12px; }
  h1 { font-size: 18px; margin: 0; }
  .sub { color: var(--muted); }
  .layout { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 16px; }
  @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
  .card { background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 12px; }
  canvas { width: 100%; height: auto; display: block; border-radius: 6px; image-rendering: pixelated; }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 10px; }
  button, select { background: #34303d; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 6px 10px; font: inherit; cursor: pointer; }
  button:hover { border-color: var(--accent); }
  button.on { background: var(--accent); color: #1d1b22; border-color: var(--accent); }
  input[type=range] { flex: 1 1 200px; accent-color: var(--accent); }
  .toggles { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; color: var(--muted); }
  .toggles label { display: flex; gap: 4px; align-items: center; cursor: pointer; }
  .score { display: flex; justify-content: space-between; font-size: 22px; font-weight: 700; margin-bottom: 8px; }
  .score .c { color: var(--cat); } .score .m { color: var(--mouse); }
  .row { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; border-bottom: 1px dashed var(--line); }
  .row span:first-child { color: var(--muted); }
  h3 { margin: 14px 0 6px; font-size: 13px; text-transform: uppercase; letter-spacing: .05em; color: var(--muted); }
  .debug { font-family: ui-monospace, Menlo, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; background: #1d1b22; border-radius: 6px; padding: 6px 8px; min-height: 1.6em; }
  .err { color: var(--bad); }
  .events { max-height: 220px; overflow: auto; font-size: 13px; }
  .events div { cursor: pointer; padding: 2px 4px; border-radius: 4px; }
  .events div:hover { background: #34303d; }
  .events .now { background: #3d3422; }
  details { margin-top: 12px; color: var(--muted); }
  details pre { font-size: 12px; white-space: pre-wrap; }
  .legend { display: flex; flex-wrap: wrap; gap: 10px; font-size: 12px; color: var(--muted); margin-top: 8px; }
  .sw { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 4px; vertical-align: -1px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1 id="title"></h1>
    <span class="sub" id="subtitle"></span>
  </header>
  <div class="layout">
    <div class="card">
      <canvas id="board"></canvas>
      <div class="controls">
        <button id="leg1">Pierna 1</button>
        <button id="leg2">Pierna 2</button>
        <button id="first" title="Inicio">⏮</button>
        <button id="prev" title="Turno anterior (←)">◀</button>
        <button id="play" title="Play / pausa (espacio)">▶</button>
        <button id="next" title="Turno siguiente (→)">▶|</button>
        <input type="range" id="slider" min="0" value="0">
        <select id="speed">
          <option value="400">lento</option>
          <option value="150" selected>normal</option>
          <option value="60">rápido</option>
          <option value="15">muy rápido</option>
        </select>
      </div>
      <div class="toggles">
        <label><input type="checkbox" id="showVision" checked> visión del gato</label>
        <label><input type="checkbox" id="showScent" checked> olor (lo que huele el gato)</label>
        <label><input type="checkbox" id="showDebug" checked> debugTiles</label>
        <label><input type="checkbox" id="showTrail" checked> rastro</label>
      </div>
      <div class="legend">
        <span><i class="sw" style="background:#ff7a45"></i>gato</span>
        <span><i class="sw" style="background:#c9c3d6"></i>ratón</span>
        <span><i class="sw" style="background:#ffd54a"></i>queso</span>
        <span><i class="sw" style="background:#5b8cff"></i>visión gato</span>
        <span><i class="sw" style="background:#ff9a3c"></i>olor</span>
        <span><i class="sw" style="background:#b06bff"></i>debug gato</span>
        <span><i class="sw" style="background:#4fd1a5"></i>debug ratón</span>
      </div>
    </div>
    <div class="card">
      <div class="score"><span class="c" id="scCat"></span><span class="m" id="scMouse"></span></div>
      <div class="row"><span>Turno</span><span id="turn"></span></div>
      <div class="row"><span>Stamina del gato</span><span id="stamina"></span></div>
      <div class="row"><span>Campana (lo que oye el ratón)</span><span id="bell"></span></div>
      <div class="row"><span>Ratón</span><span id="mouseState"></span></div>
      <h3>Gato: acción y debug</h3>
      <div class="debug" id="catDebug"></div>
      <h3>Ratón: acción y debug</h3>
      <div class="debug" id="mouseDebug"></div>
      <h3>Eventos de la pierna (clic para saltar)</h3>
      <div class="events" id="events"></div>
      <details>
        <summary>Números ocultos de esta casa (inventados por el simulador)</summary>
        <pre id="params"></pre>
      </details>
    </div>
  </div>
</div>
<script>
const DATA = __DATA__;
const map = DATA.map;
const $ = (id) => document.getElementById(id);
const canvas = $('board');
const ctx = canvas.getContext('2d');
const TS = 28; // píxeles por casilla
canvas.width = map.width * TS;
canvas.height = map.height * TS;

let legIdx = 0;
let idx = 0;
let timer = null;

const EVENT_TEXT = {
  caught: (e) => 'Captura en ' + e.x + ',' + e.y + ' (reaparece en agujero ' + e.respawnHole + ')',
  pickup: (e) => 'Recoge queso en ' + e.x + ',' + e.y,
  dropped: (e) => 'Suelta queso en ' + e.x + ',' + e.y,
  delivered: (e) => 'Entrega queso en agujero ' + e.hole,
  cheeseSpawned: () => 'Aparece queso nuevo',
  hidingTax: () => 'Impuesto por esconderse (+1 gato)',
};

$('title').textContent = DATA.nameA + ' ' + DATA.scoreA + ' – ' + DATA.scoreB + ' ' + DATA.nameB;
$('subtitle').textContent = 'seed ' + DATA.seed + ' · ' + map.theme + ' ' + map.width + '×' + map.height + ' · ' + map.holes.length + ' agujeros';
$('params').textContent = JSON.stringify(DATA.params, null, 2);

function leg() { return DATA.legs[legIdx]; }

function drawBoard() {
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const t = map.rows[y][x];
      const px = x * TS, py = y * TS;
      ctx.fillStyle = t === '#' || t === 'H' ? '#3b3744' : (x + y) % 2 ? '#f1e9dc' : '#ebe2d3';
      ctx.fillRect(px, py, TS, TS);
      if (t === 'T') {
        ctx.fillStyle = '#b98a55';
        ctx.fillRect(px + 3, py + 3, TS - 6, TS - 6);
        ctx.fillStyle = '#a0733f';
        ctx.fillRect(px + 3, py + TS - 8, TS - 6, 5);
      }
    }
  }
  map.holes.forEach((h, i) => {
    const cx = h.x * TS + TS / 2, cy = h.y * TS + TS / 2;
    ctx.fillStyle = '#111';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 3, TS * 0.32, TS * 0.38, 0, Math.PI, 0);
    ctx.lineTo(cx + TS * 0.32, cy + TS * 0.4);
    ctx.lineTo(cx - TS * 0.32, cy + TS * 0.4);
    ctx.fill();
    ctx.fillStyle = '#ffd54a';
    ctx.font = 'bold 10px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(String(i), cx, cy + 6);
  });
}

function tileFill(x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x * TS, y * TS, TS, TS);
}

function drawCat(c) {
  const cx = c.x * TS + TS / 2, cy = c.y * TS + TS / 2;
  ctx.fillStyle = '#ff7a45';
  ctx.beginPath(); ctx.arc(cx, cy, TS * 0.38, 0, Math.PI * 2); ctx.fill();
  // orejas
  ctx.beginPath();
  ctx.moveTo(cx - 9, cy - 5); ctx.lineTo(cx - 6, cy - 14); ctx.lineTo(cx - 1, cy - 8);
  ctx.moveTo(cx + 9, cy - 5); ctx.lineTo(cx + 6, cy - 14); ctx.lineTo(cx + 1, cy - 8);
  ctx.fill();
  // flecha hacia donde mira
  const d = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[c.facing];
  ctx.fillStyle = '#1d1b22';
  ctx.beginPath();
  ctx.moveTo(cx + d[0] * 9, cy + d[1] * 9);
  ctx.lineTo(cx - d[1] * 5 + d[0] * 2, cy + d[0] * 5 + d[1] * 2);
  ctx.lineTo(cx + d[1] * 5 + d[0] * 2, cy - d[0] * 5 + d[1] * 2);
  ctx.fill();
}

function drawMouse(m) {
  if (m.tunneling) return;
  const cx = m.x * TS + TS / 2, cy = m.y * TS + TS / 2;
  ctx.globalAlpha = m.inHole !== null ? 0.55 : 1;
  ctx.fillStyle = '#c9c3d6';
  ctx.beginPath(); ctx.arc(cx, cy + 1, TS * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx - 6, cy - 6, 4, 0, Math.PI * 2); ctx.arc(cx + 6, cy - 6, 4, 0, Math.PI * 2); ctx.fill();
  if (m.carrying) {
    ctx.fillStyle = '#ffd54a';
    ctx.beginPath(); ctx.arc(cx, cy + 2, 4.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawCheese(x, y) {
  const px = x * TS, py = y * TS;
  ctx.fillStyle = '#ffd54a';
  ctx.beginPath();
  ctx.moveTo(px + 5, py + TS - 7); ctx.lineTo(px + TS - 5, py + TS - 7); ctx.lineTo(px + TS - 5, py + 8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#e0b52a';
  ctx.beginPath(); ctx.arc(px + TS - 10, py + TS - 12, 2, 0, Math.PI * 2); ctx.fill();
}

function render() {
  const frames = leg().frames;
  const f = frames[idx];
  drawBoard();

  if ($('showScent').checked) for (const [x, y, s] of f.scent || []) tileFill(x, y, 'rgba(255,154,60,' + (s * 0.55) + ')');
  if ($('showVision').checked) for (const [x, y] of f.catVisible) tileFill(x, y, 'rgba(91,140,255,0.22)');
  if ($('showDebug').checked) {
    for (const [x, y, w] of f.catAction.debugTiles || []) tileFill(x, y, 'rgba(176,107,255,' + (0.15 + 0.5 * Math.min(1, Math.abs(w ?? 1))) + ')');
    for (const [x, y, w] of f.mouseAction.debugTiles || []) tileFill(x, y, 'rgba(79,209,165,' + (0.15 + 0.5 * Math.min(1, Math.abs(w ?? 1))) + ')');
  }
  if ($('showTrail').checked) {
    for (let k = Math.max(0, idx - 8); k < idx; k++) {
      const a = 0.08 + 0.04 * (k - idx + 8);
      const p = frames[k];
      ctx.fillStyle = 'rgba(255,122,69,' + a + ')';
      ctx.beginPath(); ctx.arc(p.cat.x * TS + TS / 2, p.cat.y * TS + TS / 2, 5, 0, Math.PI * 2); ctx.fill();
      if (!p.mouse.tunneling) {
        ctx.fillStyle = 'rgba(120,110,140,' + (a + 0.1) + ')';
        ctx.beginPath(); ctx.arc(p.mouse.x * TS + TS / 2, p.mouse.y * TS + TS / 2, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  for (const [x, y] of f.cheese) drawCheese(x, y);
  drawMouse(f.mouse);
  drawCat(f.cat);
  for (const e of f.events) {
    if (e.type !== 'caught') continue;
    ctx.strokeStyle = '#ff3b3b'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(e.x * TS + TS / 2, e.y * TS + TS / 2, TS * 0.6, 0, Math.PI * 2); ctx.stroke();
  }

  const L = leg();
  $('scCat').textContent = '🐱 ' + L.cat + ' ' + f.score.cat;
  $('scMouse').textContent = f.score.mouse + ' ' + L.mouse + ' 🐭';
  $('turn').textContent = f.turn + ' / ' + frames.length;
  $('stamina').textContent = Math.round(f.cat.stamina * 10) / 10 + ' / ' + DATA.params.staminaMax;
  $('bell').textContent = f.bell ?? '— (no se oye)';
  $('mouseState').textContent = f.mouse.tunneling ? 'en túnel → agujero ' + f.mouse.tunneling.to + ' (' + f.mouse.tunneling.turnsLeft + ' turnos)'
    : f.mouse.inHole !== null ? 'escondido en agujero ' + f.mouse.inHole
    : f.mouse.carrying ? 'lleva queso' : 'en el piso';
  $('catDebug').innerHTML = describe(f.catAction, f.catLogs, f.catError);
  $('mouseDebug').innerHTML = describe(f.mouseAction, f.mouseLogs, f.mouseError);
  $('slider').value = idx;
  document.querySelectorAll('#events div').forEach((d) => d.classList.toggle('now', Number(d.dataset.i) === idx));
}

function esc(s) { return String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]); }

function describe(a, logs, error) {
  const parts = [a.move];
  if (a.sprint) parts.push('sprint');
  if (a.look) parts.push('look ' + a.look);
  if (a.tunnel !== null && a.tunnel !== undefined) parts.push('tunnel ' + a.tunnel);
  if (a.drop) parts.push('drop');
  let html = '<b>' + esc(parts.join(' ')) + '</b>';
  if (a.debug) html += '\\n' + esc(a.debug);
  for (const l of logs || []) html += '\\nlog: ' + esc(l);
  if (error) html += '\\n<span class="err">ERROR: ' + esc(error) + '</span>';
  return html;
}

function buildEvents() {
  const box = $('events');
  box.innerHTML = '';
  leg().frames.forEach((f, i) => {
    for (const e of f.events) {
      if (e.type === 'cheeseSpawned') continue;
      const div = document.createElement('div');
      div.dataset.i = i;
      div.textContent = 'T' + f.turn + ' · ' + EVENT_TEXT[e.type](e);
      div.onclick = () => { stop(); idx = i; render(); };
      box.appendChild(div);
    }
  });
  if (!box.children.length) box.textContent = 'Sin eventos.';
}

function selectLeg(i) {
  stop();
  legIdx = i;
  idx = 0;
  $('slider').max = leg().frames.length - 1;
  $('leg1').classList.toggle('on', i === 0);
  $('leg2').classList.toggle('on', i === 1);
  $('leg1').textContent = 'Pierna 1: 🐱 ' + DATA.legs[0].cat;
  $('leg2').textContent = 'Pierna 2: 🐱 ' + DATA.legs[1].cat;
  buildEvents();
  render();
}

function step(d) { idx = Math.max(0, Math.min(leg().frames.length - 1, idx + d)); render(); }
function stop() { clearInterval(timer); timer = null; $('play').textContent = '▶'; }
function play() {
  if (timer) return stop();
  if (idx >= leg().frames.length - 1) idx = 0;
  $('play').textContent = '⏸';
  timer = setInterval(() => { if (idx >= leg().frames.length - 1) return stop(); step(1); }, Number($('speed').value));
}

$('leg1').onclick = () => selectLeg(0);
$('leg2').onclick = () => selectLeg(1);
$('first').onclick = () => { stop(); idx = 0; render(); };
$('prev').onclick = () => { stop(); step(-1); };
$('next').onclick = () => { stop(); step(1); };
$('play').onclick = play;
$('slider').oninput = (e) => { stop(); idx = Number(e.target.value); render(); };
$('speed').onchange = () => { if (timer) { stop(); play(); } };
for (const id of ['showVision', 'showScent', 'showDebug', 'showTrail']) $(id).onchange = render;
document.addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); play(); }
  else if (e.key === 'ArrowRight') { stop(); step(1); }
  else if (e.key === 'ArrowLeft') { stop(); step(-1); }
});

selectLeg(0);
</script>
</body>
</html>
`;

module.exports = { buildHtml };
