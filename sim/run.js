#!/usr/bin/env node
// Punto de entrada del simulador.
//
//   node sim/run.js <botA.js> <botB.js> [opciones]
//
//   --games N     cuántos partidos jugar (por defecto 10)
//   --seed S      semilla del primer partido (por defecto 1). Misma semilla = mismo partido.
//   --theme T     forzar tipo de casa: cottage | mansion | ranch | pantry
//   --watch       ver UN partido turno a turno en la terminal
//   --delay MS    velocidad del --watch (por defecto 120 ms por turno)
//   --leg 1|2     en --watch, mostrar solo esa pierna (1 = gato A vs ratón B)
//   --html        ver UN partido en el navegador (crea replays/seed-S.html y lo abre)
//   --real        jugar en las casas REALES guardadas en logs/ (en vez de casas al azar)

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { readBot, SERVER_SLOWDOWN } = require('./loadBot');
const { runMatch } = require('./engine');
const { renderFrame } = require('./render');
const { buildHtml } = require('./viewer');
const { loadRealMaps } = require('./maps');

function parseArgs(argv) {
  const opts = { games: 10, seed: 1, theme: null, watch: false, delay: 120, leg: null, html: false };
  const files = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--games') opts.games = Number(argv[++i]);
    else if (a === '--seed') opts.seed = Number(argv[++i]);
    else if (a === '--theme') opts.theme = argv[++i];
    else if (a === '--watch') opts.watch = true;
    else if (a === '--delay') opts.delay = Number(argv[++i]);
    else if (a === '--leg') opts.leg = Number(argv[++i]);
    else if (a === '--html') opts.html = true;
    else if (a === '--real') opts.realMaps = loadRealMaps(path.join(__dirname, '..', 'logs'));
    else files.push(a);
  }
  return { opts, files };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function watch(botA, botB, opts) {
  const match = runMatch(botA, botB, opts.seed, { theme: opts.theme, realMaps: opts.realMaps, record: true });
  const legs = [
    { leg: match.legs[0], cat: botA.name, mouse: botB.name },
    { leg: match.legs[1], cat: botB.name, mouse: botA.name },
  ];
  console.log(`Casa: ${match.map.theme} ${match.map.width}x${match.map.height}, ${match.map.holes.length} agujeros`);
  console.log('Números ocultos de esta casa:', match.params);
  await sleep(1500);
  for (let i = 0; i < legs.length; i++) {
    if (opts.leg && opts.leg !== i + 1) continue;
    const { leg, cat, mouse } = legs[i];
    for (const frame of leg.frames) {
      process.stdout.write('\x1b[2J\x1b[H'); // limpia la pantalla
      console.log(`Pierna ${i + 1}: gato ${cat} vs ratón ${mouse}`);
      console.log(renderFrame(match.map, frame, cat, mouse));
      await sleep(opts.delay);
    }
    console.log(`\nFin de la pierna ${i + 1}: gato ${leg.score.cat} - ratón ${leg.score.mouse}`);
    await sleep(1500);
  }
  console.log(`\nResultado: ${botA.name} ${match.scoreA} - ${match.scoreB} ${botB.name}`);
}

function html(botA, botB, opts) {
  const match = runMatch(botA, botB, opts.seed, { theme: opts.theme, realMaps: opts.realMaps, record: true });
  const dir = path.join(__dirname, '..', 'replays');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `seed-${opts.seed}.html`);
  fs.writeFileSync(file, buildHtml(match, botA.name, botB.name));
  console.log(`Resultado: ${botA.name} ${match.scoreA} - ${match.scoreB} ${botB.name}`);
  console.log(`Repetición guardada en ${file}`);
  execFile('open', [file]); // "open" abre el archivo con el navegador por defecto (macOS)
}

function tournament(botA, botB, opts) {
  const total = { wins: 0, draws: 0, losses: 0, catPts: 0, mousePts: 0, oppCatPts: 0, oppMousePts: 0 };
  const health = { timeouts: 0, errors: 0, maxMs: 0, maxInitMs: 0, maxGameMs: 0, slowTurns: 0, outOfTime: 0, problems: [] };

  for (let g = 0; g < opts.games; g++) {
    const seed = opts.seed + g;
    const m = runMatch(botA, botB, seed, { theme: opts.theme, realMaps: opts.realMaps });
    const [leg1, leg2] = m.legs; // leg1: A es gato. leg2: A es ratón.

    total.catPts += leg1.score.cat;
    total.mousePts += leg2.score.mouse;
    total.oppCatPts += leg2.score.cat;
    total.oppMousePts += leg1.score.mouse;
    if (m.scoreA > m.scoreB) total.wins++;
    else if (m.scoreA < m.scoreB) total.losses++;
    else total.draws++;

    for (const s of [leg1.catStats, leg2.mouseStats]) {
      health.timeouts += s.timeouts;
      health.errors += s.errors;
      health.maxMs = Math.max(health.maxMs, s.maxMs);
      health.maxInitMs = Math.max(health.maxInitMs, s.initMs);
      health.maxGameMs = Math.max(health.maxGameMs, s.usedMs);
      health.slowTurns += s.slowTurns;
      if (s.outOfTime) health.outOfTime++;
      if (s.initError) health.problems.push(`seed ${seed}: createBot falló: ${s.initError}`);
      if (s.firstError) health.problems.push(`seed ${seed}: ${s.firstError}`);
    }

    const result = m.scoreA > m.scoreB ? 'GANA' : m.scoreA < m.scoreB ? 'pierde' : 'empate';
    console.log(
      `seed ${String(seed).padStart(3)}  ${m.map.theme.padEnd(8)} ${m.map.width}x${m.map.height}` +
        `  ${botA.name} ${m.scoreA} (gato ${leg1.score.cat} + ratón ${leg2.score.mouse})` +
        `  vs  ${botB.name} ${m.scoreB} (gato ${leg2.score.cat} + ratón ${leg1.score.mouse})  ${result}`,
    );
  }

  const n = opts.games;
  console.log('\n================ RESUMEN ================');
  console.log(`${botA.name} vs ${botB.name}: ${total.wins} ganados, ${total.draws} empates, ${total.losses} perdidos`);
  console.log(`Promedio por partido de ${botA.name}: gato ${(total.catPts / n).toFixed(2)}, ratón ${(total.mousePts / n).toFixed(2)}`);
  console.log(`Promedio por partido de ${botB.name}: gato ${(total.oppCatPts / n).toFixed(2)}, ratón ${(total.oppMousePts / n).toFixed(2)}`);
  console.log(`Salud de ${botA.name}: ${health.errors} errores, ${health.timeouts} timeouts`);
  console.log(
    `Tiempos ESTIMADOS en el servidor (×${SERVER_SLOWDOWN}): createBot ${health.maxInitMs.toFixed(0)} ms (límite 500), ` +
      `turno más lento ${health.maxMs.toFixed(0)} ms (límite 50), partida más larga ${health.maxGameMs.toFixed(0)} ms (límite 5000)`,
  );
  if (health.slowTurns) console.log(`  ! ${health.slowTurns} turnos pasarían de 50 ms en el servidor`);
  if (health.outOfTime) console.log(`  ! ${health.outOfTime} piernas se quedarían sin tiempo total en el servidor`);
  for (const p of health.problems.slice(0, 10)) console.log(`  ! ${p}`);
  console.log(`(Con ${n} partidos hay mucho azar: para comparar versiones usa --games 100 o más.)`);
}

function main() {
  const { opts, files } = parseArgs(process.argv.slice(2));
  if (files.length !== 2) {
    console.log('Uso: node sim/run.js <botA.js> <botB.js> [--games N] [--seed S] [--theme T] [--watch]');
    process.exit(1);
  }
  const botA = readBot(files[0]);
  const botB = readBot(files[1]);
  if (botA.name === botB.name) botB.name += '2';
  if (opts.html) html(botA, botB, opts);
  else if (opts.watch) watch(botA, botB, opts);
  else tournament(botA, botB, opts);
}

main();
