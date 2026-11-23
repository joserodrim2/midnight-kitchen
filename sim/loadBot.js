// Carga un bot (.js) y lo ejecuta en una "caja de arena" (módulo vm de Node), igual
// que el servidor real: sin require, sin red, sin archivos, con Math.random con
// semilla y con límite de tiempo por turno.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { makeRng } = require('./rng');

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
  });

  const stats = { usedMs: 0, maxMs: 0, timeouts: 0, errors: 0, outOfTime: false, initError: null, firstError: null };

  try {
    vm.runInContext('Math.random = __rng;', context);
    new vm.Script(bot.code, { filename: bot.file }).runInContext(context, { timeout: rules.initTimeMs });
    // Pasamos los datos como texto JSON: así el bot recibe una copia y no puede
    // modificar el estado interno del simulador.
    context.__setupJson = JSON.stringify(setup);
    vm.runInContext('globalThis.__act = createBot(JSON.parse(__setupJson));', context, {
      timeout: rules.initTimeMs,
    });
  } catch (err) {
    stats.initError = errorText(err);
  }

  const actScript = new vm.Script('__act(JSON.parse(__obsJson))');

  function act(obs) {
    logs.length = 0;
    if (stats.initError || stats.outOfTime) return { action: { move: 'STAY' }, logs: [], error: null, ms: 0 };

    context.__obsJson = JSON.stringify(obs);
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
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (!error && ms > rules.botTimeMs) {
      error = `timeout: ${ms.toFixed(1)} ms`;
      timedOut = true;
    }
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

module.exports = { readBot, startBot };
