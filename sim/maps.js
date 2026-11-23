// Generador de casas al azar.
// Las reglas dicen que hay casitas chicas, mansiones con pocos agujeros, ranchos con
// muchos y despensas llenas de mesas. Los rangos de abajo son SUPOSICIONES nuestras:
// el juego real no los publica. Si en las repeticiones vemos otras medidas, se ajustan acá.

const { randInt, pick, shuffle } = require('./rng');

const THEMES = {
  cottage: { width: [13, 17], height: [9, 13], holes: [3, 5], tables: [2, 5], walls: [2, 4] },
  mansion: { width: [27, 35], height: [17, 23], holes: [2, 4], tables: [4, 8], walls: [8, 14] },
  ranch: { width: [21, 29], height: [13, 19], holes: [7, 11], tables: [2, 6], walls: [4, 8] },
  pantry: { width: [17, 25], height: [11, 17], holes: [3, 6], tables: [15, 30], walls: [3, 6] },
};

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

module.exports = { generateMap, THEMES };
