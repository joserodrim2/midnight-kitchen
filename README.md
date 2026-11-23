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

_(vacío por ahora)_

## Historial de versiones subidas

| Versión | Fecha | Cambio | Resultado |
|---|---|---|---|
| v0 | | starter (no hace nada) | |
