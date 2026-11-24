// Carga un bot (.js) y lo ejecuta en una "caja de arena" (módulo vm de Node), igual
// que el servidor real: sin require, sin red, sin archivos, con Math.random con
// semilla y con límite de tiempo por turno.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeRng } = require('./rng');

// El servidor de meow.tel ejecuta los bots más lento que una compu normal, y cuánto
// depende del estilo del código. Medido con logs reales (el bot anota su tiempo en el debug):
//   - v1 (iteradores, destructuring en bucles): ~200 veces más lento.
//   - v1.1: estimado local ×200 = 738 ms, real 159 ms  => factor ~46.
//   - v2:   estimado local ×200 = 2758 ms, real 284 ms => factor ~20.
// Usamos 50: conservador para el estilo actual (arrays tipados, bucles simples).
// Si se vuelve a escribir código "pesado" (for...of con destructuring en bucles grandes),
// el factor real puede volver a ~200: revisar los tiempos reales en el debug.
const SERVER_SLOWDOWN = 50;

const MOVES = ['N', 'S', 'E', 'W', 'STAY'];
const DIRS = ['N', 'S', 'E', 'W'];

function readBot(file) {
  return { name: path.basename(file, '.js'), file, code: fs.readFileSync(file, 'utf8') };
}

// Convierte lo que devolvió el bot en una acción limpia.
// "Anything else counts as STAY": cualquier cosa rara se vuelve STAY.
function normalizeAction(raw, rules) {
  if (typeof raw === 'string') raw = { move: raw };
  if (!raw || typeof raw !== 'object' || !MOVES.includes(raw.move)) return { move: 'STAY' };
  return {
    move: raw.move,
    sprint: raw.sprint === true,
    look: DIRS.includes(raw.look) ? raw.look : null,
    tunnel: Number.isInteger(raw.tunnel) ? raw.tunnel : null,
    drop: raw.drop === true,
    debug: typeof raw.debug === 'string' ? raw.debug.slice(0, rules.debugMaxChars) : '',
    debugTiles: Array.isArray(raw.debugTiles) ? raw.debugTiles.slice(0, rules.debugMaxTiles) : [],
  };
}

function errorText(err) {
  return String((err && err.message) || err);
}

// Crea una instancia del bot para una pierna (leg). Devuelve { act, stats }.
function startBot(bot, setup, seed, rules) {
  const logs = [];
  const context = vm.createContext({
    console: {
      log: (...args) => {
        logs.push(args.map((a) => (typeof a === 'string' ? a : safeJson(a))).join(' '));
      },
    },
    __rng: makeRng(seed),
    // Reloj de alta precisión para medir el tiempo del bot DESDE ADENTRO de la caja
    // de arena. Medir desde afuera incluye el costo fijo de vm (~0.02 ms por llamada),
    // que multiplicado por SERVER_SLOWDOWN daría tiempos falsos.
    __now: () => Number(process.hrtime.bigint()) / 1e6,
  });

  // Todos los tiempos de `stats` son estimaciones del servidor (local × SERVER_SLOWDOWN).
  const stats = {
    initMs: 0, usedMs: 0, maxMs: 0, slowTurns: 0, timeouts: 0, errors: 0,
    outOfTime: false, initError: null, firstError: null,
  };

  try {
    vm.runInContext('Math.random = __rng;', context);
    new vm.Script(bot.code, { filename: bot.file }).runInContext(context, { timeout: rules.initTimeMs });
    // Pasamos los datos como texto JSON: así el bot recibe una copia y no puede
    // modificar el estado interno del simulador. Lo convertimos antes de medir el tiempo.
    context.__setupJson = JSON.stringify(setup);
    vm.runInContext('globalThis.__setup = JSON.parse(__setupJson);', context);
    vm.runInContext(
      'const __t = __now(); globalThis.__act = createBot(__setup); globalThis.__elapsed = __now() - __t;',
      context,
      { timeout: rules.initTimeMs },
    );
    stats.initMs = context.__elapsed * SERVER_SLOWDOWN;
    if (stats.initMs > rules.initTimeMs) {
      stats.initError = `init failed: timeout (servidor estimado ${stats.initMs.toFixed(0)} ms)`;
    }
  } catch (err) {
    stats.initError = errorText(err);
  }

  const parseScript = new vm.Script('globalThis.__obs = JSON.parse(__obsJson);');
  const actScript = new vm.Script(
    '(() => { const t = __now(); const r = __act(__obs); globalThis.__elapsed = __now() - t; return r; })()',
  );

  function act(obs) {
    logs.length = 0;
    if (stats.initError || stats.outOfTime) return { action: { move: 'STAY' }, logs: [], error: null, ms: 0 };

    context.__obsJson = JSON.stringify(obs);
    parseScript.runInContext(context);
    const t0 = process.hrtime.bigint();
    let raw;
    let error = null;
    let timedOut = false;
    try {
      raw = actScript.runInContext(context, { timeout: rules.botTimeMs });
    } catch (err) {
      error = errorText(err);
      timedOut = err && err.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT';
    }
    const localMs = Number(process.hrtime.bigint() - t0) / 1e6;
    if (!error && localMs > rules.botTimeMs) {
      error = `timeout: ${localMs.toFixed(1)} ms`;
      timedOut = true;
    }
    // Un turno suelto lento puede ser ruido de la compu (por ejemplo, el recolector de
    // basura), así que no lo cortamos: lo contamos. El total de la partida sí se corta.
    const ms = error ? localMs * SERVER_SLOWDOWN : context.__elapsed * SERVER_SLOWDOWN;
    if (ms > rules.botTimeMs) stats.slowTurns++;
    if (error) {
      if (timedOut) stats.timeouts++;
      else stats.errors++;
      // Guardamos el PRIMER error: suele ser la causa; los siguientes, consecuencias.
      if (!stats.firstError) stats.firstError = `turno ${obs.turn}: ${error}`;
    }

    stats.usedMs += ms;
    stats.maxMs = Math.max(stats.maxMs, ms);
    if (stats.usedMs > rules.gameTimeMs) stats.outOfTime = true;

    const action = error ? { move: 'STAY' } : normalizeAction(raw, rules);
    return { action, logs: logs.slice(0, 20), error, ms };
  }

  return { act, stats };
}

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

module.exports = { readBot, startBot, SERVER_SLOWDOWN };
