// Números aleatorios con semilla (algoritmo mulberry32).
// Misma semilla => misma secuencia de números => la misma partida se puede repetir
// exactamente. Es lo mismo que hace el juego real con Math.random().

function makeRng(seed) {
  let a = seed >>> 0; // ">>> 0" convierte el número a entero positivo de 32 bits
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296; // número entre 0 (incluido) y 1 (excluido)
  };
}

// Entero al azar entre min y max, ambos incluidos.
function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

// Un elemento al azar de un array.
function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// Mezcla un array en su lugar (algoritmo Fisher-Yates).
function shuffle(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

module.exports = { makeRng, randInt, pick, shuffle };
