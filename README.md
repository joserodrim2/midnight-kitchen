# Midnight Kitchen

Mi bot para el reto de Meowtel (cierra el 30/11/2026 a las 23:59, hora de Argentina).
Las reglas oficiales están en [RULES.md](RULES.md).

## Estructura

| Archivo | Qué es |
|---|---|
| `bot.js` | **El bot que se sube a meow.tel.** Un solo archivo, sin imports. |
| `bots/random.js` | Rival que se mueve al azar. |
| `bots/greedy.js` | Rival "codicioso": la estrategia más obvia. Sirve de referencia, parecido a Timothy. |
| `sim/run.js` | Punto de entrada del simulador (línea de comandos). |
| `sim/engine.js` | Motor: aplica las reglas turno a turno. Acá están los números ocultos inventados. |
| `sim/maps.js` | Genera casas al azar (cottage, mansion, ranch, pantry). |
| `sim/vision.js` | Qué ve el gato (cono) y qué ve el ratón (círculo). |
| `sim/loadBot.js` | Ejecuta un bot en una caja de arena con límite de tiempo, como el servidor. |
| `sim/render.js` | Dibuja el tablero en la terminal. |
| `sim/viewer.js` | Genera la repetición HTML para el navegador (`--html`). Se guarda en `replays/`. |
| `sim/rng.js` | Números aleatorios con semilla (partidas repetibles). |
| `sim/selftest.js` | Pruebas: situaciones armadas a mano que verifican cada regla del motor. |

## Comandos

```bash
npm test             # pruebas del simulador (correr después de tocar sim/)
npm run sim          # 20 partidos: bot.js vs greedy
npm run sim:random   # 20 partidos: bot.js vs random
npm run watch        # ver un partido turno a turno en la terminal
npm run replay       # ver un partido en el navegador (reproductor con play, barra y paneles)

node sim/run.js bot.js bots/greedy.js --html --seed 7   # repetición del partido con seed 7
node sim/run.js bot.js bots/greedy.js --games 72 --real    # en las casas REALES de logs/
node sim/run.js bot.js bots/greedy.js --games 50 --seed 100
node sim/run.js bot.js bots/greedy.js --watch --seed 7 --leg 2 --delay 60
node sim/run.js bot.js bots/greedy.js --theme mansion
```

## Ojo: el simulador NO es el juego real

Las reglas no publican los números ocultos ni la forma exacta de la visión. En
`sim/engine.js` (`randomParams`) y `sim/maps.js` (`THEMES`) hay **suposiciones**. Sirve
para detectar bugs y comparar versiones, pero la verdad son las repeticiones de meow.tel.
Lo que aprendamos de ellas, lo anotamos abajo y ajustamos el simulador.

## Lo aprendido de las repeticiones reales

De 36 casas reales (72 logs, 23/11):

- **El servidor es ~200 veces más lento que una compu normal.** La v1 calculaba todas las
  distancias en `createBot` (~2 ms local) y en mansion y ranch el servidor cortaba con
  `init failed: timeout`: el bot se quedaba quieto los 400 turnos. Por eso el simulador
  multiplica los tiempos por `SERVER_SLOWDOWN = 200` y el bot anota su tiempo real en el debug.
- Cada tipo de casa tiene siempre el mismo tamaño, agujeros y mesas; el plano cambia:

  | Tipo | Tamaño | Agujeros | Mesas |
  |---|---|---|---|
  | cottage | 19×13 | 4 | 10 |
  | kitchen | 25×17 | 4 | 14 |
  | pantry | 25×17 | 4 | 28 |
  | mansion | 29×19 | 3 | 20 |
  | ranch | 31×15 | 8 | 10 |

- Quesos a la vez: 3–6. Visión del gato: 5–9. Visión del ratón: 4–6.
- Stamina máxima: 20–40. Costo del sprint: 4, 5, 7 u 8. Recupera 1 por turno.
- `debugMaxTiles` es 400.

## Historial de versiones subidas

| Versión | Fecha | Cambio | Resultado |
|---|---|---|---|
| v0 | 23/11 | starter (no hace nada) | 0 victorias: el ratón regala 26 por esconderse |
| v1 | 23/11 | BFS con tabla completa; ratón a queso/agujero; gato vigila queso | 1 de 18: en mansion y ranch `createBot` se pasa de 500 ms |
| v1.1 | 23/11 | distancias a pedido (sin tabla completa); tiempos en el debug | 4 de 19. Sin errores. Tiempos reales: init ≤ 11 ms, turno ≤ 5 ms, partida ≤ 159 ms. Nos atrapan 3–23 veces por partido |
| v2 | 23/11 | Fase 3: ratón con miedo (recuerda al gato, lo estima por la campana, evita casillas peligrosas, túnel si lo esperan en la puerta) | 10 de 24. Ratón 20.1 vs gato rival 14.8 (antes ~18 vs ~40). Nuestro gato 3.4 vs ratón rival 17.3. Tiempos reales: turno ≤ 11 ms, partida ≤ 284 ms |

| v3 | 23/11 | Fase 4: gato con mapa de sospecha (se esparce, se borra con lo visto/olido, se concentra con pistas), `look` hacia la zona más sospechosa, corta el paso a la puerta, sprint; aprende costo de sprint, vista, olfato y olor | |

### Gato de la v3 (128 casas reales)

| Rival | v2 (gato viejo) | v3 |
|---|---|---|
| greedy | 98–24, gato 2.3 pts | 127–1, gato 26.3 pts |
| v2 | — | 117–9, gato 20.3 pts (el gato viejo le sacaba 0.8) |

En el camino: el sprint a distancia 1 nunca se activaba (pedía que la segunda casilla
"acercara más", imposible estando pegado). Corregido, el gato pasó de 19 a 26 puntos
contra greedy. `SERVER_SLOWDOWN` bajó de 200 a 50 con los tiempos reales de v1.1 y v2.

### Cómo se calibró el ratón de la v2 (128 casas reales vs greedy)

| Versión del ratón | Puntos del ratón | Puntos del gato rival | Turnos escondido |
|---|---|---|---|
| v1.1 (sin miedo) | 34.9 | 23.7 | — |
| v2 primer intento: "llegar al queso antes que el gato" | 15.5 | 11.5 | 160 |
| v2 final: "el queso no tiene al gato cerca" | 26.4 | 6.7 | 45 |

El primer intento era demasiado miedoso: casi siempre había un queso más cerca del gato y el
ratón se quedaba escondido (cada 15 turnos escondido = +1 para el gato).
