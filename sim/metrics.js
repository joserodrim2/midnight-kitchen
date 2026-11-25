// Métricas de una tanda de logs REALES de meow.tel (los .jsonl que se descargan).
// Uso: node sim/metrics.js <carpeta con los .jsonl>
//
// Por qué existe: con ~28 partidos por versión, ganados/perdidos no alcanza para comparar
// versiones (nuestro ratón, sin cambiar una línea, varió 4.5 puntos netos por partido solo
// por azar). Estas métricas salen de cientos de turnos y persecuciones, y son más estables.
const fs = require('fs');
const path = require('path');

const dir = process.argv[2];
if (!dir) {
  console.log('Uso: node sim/metrics.js <carpeta con los .jsonl>');
  process.exit(1);
}

const games = {};
const legs = { cat: [], mouse: [] };
let errors = 0;
const times = { cat: [], mouse: [] };
const cat = { see: 0, sprint: 0, noStamina: 0, chases: 0, chaseCatches: 0 };
const mouseCatches = {};

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl'))) {
  const lines = fs.readFileSync(path.join(dir, file), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const h = lines[0];
  const me = h.you;
  const turns = lines.slice(1);
  const score = h.result.score;
  const net = me === 'cat' ? score.cat - score.mouse : score.mouse - score.cat;
  legs[me].push({ net, stats: h.result.stats });
  (games[h.house] ||= {})[me] = net;

  // Tiempos reales: el bot los anota al final de su debug ("total Xms").
  const totals = turns.map((t) => t.debug && t.debug[me]).filter(Boolean).map((d) => d.match(/total (\d+)ms/)).filter(Boolean);
  if (totals.length) times[me].push(+totals[totals.length - 1][1]);
  errors += turns.filter((t) => t.errors && t.errors[me]).length;

  if (me === 'cat') {
    let chasing = false;
    for (let i = 1; i < turns.length; i++) {
      const debug = (turns[i].debug && turns[i].debug.cat) || '';
      const sees = debug !== '' && !/^busco/.test(debug);
      if (!sees) {
        chasing = false;
        continue;
      }
      cat.see++;
      if (!chasing) cat.chases++;
      chasing = true;
      const action = turns[i].actions.cat || {};
      const cost = +((debug.match(/sprint (?:cuesta )?(\d+)/) || [])[1] || 5);
      if (action.sprint) cat.sprint++;
      else if (turns[i - 1].cat.stamina < cost) cat.noStamina++;
      if ((turns[i].events || []).some((e) => e.type === 'caught')) cat.chaseCatches++;
    }
  } else {
    for (const t of turns) {
      if (!(t.events || []).some((e) => e.type === 'caught')) continue;
      const kind = ((t.debug && t.debug.mouse) || '?').split(/ en |:|\./)[0].replace(/\d+/g, 'N');
      mouseCatches[kind] = (mouseCatches[kind] || 0) + 1;
    }
  }
}

let won = 0, drawn = 0, lost = 0;
for (const g of Object.values(games)) {
  if (g.cat === undefined || g.mouse === undefined) continue;
  const total = g.cat + g.mouse;
  if (total > 0) won++;
  else if (total < 0) lost++;
  else drawn++;
}
const avg = (arr, f) => (arr.reduce((s, x) => s + f(x), 0) / Math.max(1, arr.length)).toFixed(2);
const pct = (a, b) => `${(100 * a / Math.max(1, b)).toFixed(0)}%`;
const max = (arr) => (arr.length ? Math.max(...arr) : 0);

console.log(`Partidos completos: ${won + drawn + lost} -> ${won} ganados, ${drawn} empates, ${lost} perdidos (¡mucho azar!)`);
console.log('\nGATO');
console.log(`  neto por partido ${avg(legs.cat, (l) => l.net)} | capturas ${avg(legs.cat, (l) => l.stats.catches)} | el ratón rival entrega ${avg(legs.cat, (l) => l.stats.delivered)} y suelta ${avg(legs.cat, (l) => l.stats.dropped)} (la presión del gato)`);
console.log(`  persecuciones que terminan en captura: ${pct(cat.chaseCatches, cat.chases)} (${cat.chaseCatches} de ${cat.chases})`);
console.log(`  viendo al ratón: esprinta ${pct(cat.sprint, cat.see)}, sin stamina ${pct(cat.noStamina, cat.see)}`);
console.log('\nRATÓN');
console.log(`  neto por partido ${avg(legs.mouse, (l) => l.net)} | nos atrapan ${avg(legs.mouse, (l) => l.stats.catches)} | entregamos ${avg(legs.mouse, (l) => l.stats.delivered)}`);
console.log('  qué hacía cuando lo atraparon:', mouseCatches);
console.log('\nSALUD');
console.log(`  errores ${errors} | partida más larga: gato ${max(times.cat)} ms, ratón ${max(times.mouse)} ms (límite 5000)`);
