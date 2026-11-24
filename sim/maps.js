// Generador de casas al azar.
// Tamaño, agujeros y mesas de cada tipo salen de 36 casas reales (logs del 23/11): en el
// juego real son siempre iguales para cada tipo y lo que cambia es el plano. La cantidad
// de paredes internas ("walls") es una suposición nuestra.

const fs = require('fs');
const path = require('path');
const { randInt, pick, shuffle } = require('./rng');

const THEMES = {
  cottage: { width: [19, 19], height: [13, 13], holes: [4, 4], tables: [10, 10], walls: [4, 7] },
  kitchen: { width: [25, 25], height: [17, 17], holes: [4, 4], tables: [14, 14], walls: [6, 10] },
  pantry: { width: [25, 25], height: [17, 17], holes: [4, 4], tables: [28, 28], walls: [6, 10] },
  mansion: { width: [29, 29], height: [19, 19], holes: [3, 3], tables: [20, 20], walls: [10, 16] },
  ranch: { width: [31, 31], height: [15, 15], holes: [8, 8], tables: [10, 10], walls: [6, 10] },
};

// Casas REALES: los planos que vienen en el encabezado de cada turn log de meow.tel.
// Jugar en ellas es la prueba más fiel que tenemos.
function loadRealMaps(logsDir) {
  if (!fs.existsSync(logsDir)) return [];
  const houses = new Map();
  for (const f of fs.readdirSync(logsDir).filter((f) => f.endsWith('.jsonl'))) {
    const header = JSON.parse(fs.readFileSync(path.join(logsDir, f), 'utf8').split('\n')[0]);
    const { width, height, rows, holes } = header.map;
    houses.set(header.house, { theme: header.houseType, width, height, rows, holes });
  }
  return [...houses.values()];
}

const DIRS4 = [[0, -1], [0, 1], [1, 0], [-1, 0]];

function generateMap(rng, themeName) {
  // Rara vez una casa sale con menos de 2 agujeros; en ese caso probamos de nuevo.
  for (let attempt = 0; attempt < 20; attempt++) {
    const map = tryGenerate(rng, themeName);
    if (map.holes.length >= 2) return map;
  }
  throw new Error('No se pudo generar una casa válida');
}

function tryGenerate(rng, themeName) {
  const theme = themeName || pick(rng, Object.keys(THEMES));
  const t = THEMES[theme];
  if (!t) throw new Error(`Tema desconocido: ${theme}`);
  const width = randInt(rng, t.width[0], t.width[1]);
  const height = randInt(rng, t.height[0], t.height[1]);
  const inside = (x, y) => x >= 0 && y >= 0 && x < width && y < height;

  // 1. Grilla: pared en el borde, piso adentro. g[y][x] es un carácter.
  const g = [];
  for (let y = 0; y < height; y++) {
    const row = [];
    for (let x = 0; x < width; x++) {
      const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      row.push(border ? '#' : '.');
    }
    g.push(row);
  }

  // 2. Paredes internas: segmentos rectos al azar. Dejamos libre la fila/columna
  //    pegada al borde para que haya lugar para los agujeros.
  const segments = randInt(rng, t.walls[0], t.walls[1]);
  for (let i = 0; i < segments; i++) {
    const horizontal = rng() < 0.5;
    const len = randInt(rng, 3, Math.max(3, Math.floor((horizontal ? width : height) / 2)));
    const x0 = randInt(rng, 2, width - 3);
    const y0 = randInt(rng, 2, height - 3);
    for (let k = 0; k < len; k++) {
      const x = horizontal ? x0 + k : x0;
      const y = horizontal ? y0 : y0 + k;
      if (x > width - 3 || y > height - 3) break;
      g[y][x] = '#';
    }
  }

  // 3. Conectividad: las paredes pueden encerrar zonas. Buscamos la zona de piso
  //    conectada más grande (flood fill) y tapamos con pared todo lo demás.
  const comp = new Int32Array(width * height).fill(-1);
  let best = -1;
  let bestSize = 0;
  let id = 0;
  for (let sy = 0; sy < height; sy++) {
    for (let sx = 0; sx < width; sx++) {
      if (g[sy][sx] !== '.' || comp[sy * width + sx] !== -1) continue;
      let size = 0;
      const stack = [[sx, sy]];
      comp[sy * width + sx] = id;
      while (stack.length) {
        const [x, y] = stack.pop();
        size++;
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx;
          const ny = y + dy;
          if (inside(nx, ny) && g[ny][nx] === '.' && comp[ny * width + nx] === -1) {
            comp[ny * width + nx] = id;
            stack.push([nx, ny]);
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        best = id;
      }
      id++;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (g[y][x] === '.' && comp[y * width + x] !== best) g[y][x] = '#';
    }
  }

  // 4. Agujeros: una pared que toca exactamente UNA casilla de piso. Esa casilla es la
  //    entrada ("the one floor tile next to the hole, the only way in or out").
  const candidates = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (g[y][x] !== '#') continue;
      const open = DIRS4
        .map(([dx, dy]) => [x + dx, y + dy])
        .filter(([nx, ny]) => inside(nx, ny) && g[ny][nx] === '.');
      if (open.length === 1) candidates.push({ x, y, entrance: { x: open[0][0], y: open[0][1] } });
    }
  }
  shuffle(rng, candidates);

  // Queremos agujeros repartidos: exigimos una distancia mínima entre ellos y,
  // si no alcanzan, la vamos bajando.
  const want = randInt(rng, t.holes[0], t.holes[1]);
  const holes = [];
  let minSpacing = Math.floor((width + height) / (want + 1));
  while (holes.length < want && minSpacing >= 2) {
    for (const c of candidates) {
      if (holes.length >= want) break;
      if (holes.includes(c)) continue;
      const ok = holes.every(
        (h) =>
          Math.abs(h.x - c.x) + Math.abs(h.y - c.y) >= minSpacing &&
          !(h.entrance.x === c.entrance.x && h.entrance.y === c.entrance.y),
      );
      if (ok) holes.push(c);
    }
    minSpacing--;
  }
  for (const h of holes) g[h.y][h.x] = 'H';

  // 5. Mesas: casillas de piso al azar (nunca la entrada de un agujero).
  const entrances = new Set(holes.map((h) => `${h.entrance.x},${h.entrance.y}`));
  const free = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (g[y][x] === '.' && !entrances.has(`${x},${y}`)) free.push([x, y]);
    }
  }
  shuffle(rng, free);
  const tables = Math.min(randInt(rng, t.tables[0], t.tables[1]), Math.floor(free.length / 3));
  for (let i = 0; i < tables; i++) g[free[i][1]][free[i][0]] = 'T';

  return {
    theme,
    width,
    height,
    rows: g.map((r) => r.join('')),
    holes: holes.map((h) => ({ x: h.x, y: h.y, entrance: { x: h.entrance.x, y: h.entrance.y } })),
  };
}

module.exports = { generateMap, loadRealMaps, THEMES };
