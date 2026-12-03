# Midnight Kitchen

Mi bot para el reto de Meowtel (cierra el **4/12/2026 a las 23:59:59**, hora de Argentina).

## Plan hasta el cierre

| Fecha | Qué |
|---|---|
| 26/11 | v5.3: el ratón ya no corre riesgo de pasarse de 5 s (más rápido + seguro de tiempo) |
| 27–30/11 | una mejora por versión, medida con `sim/metrics.js` en los logs reales (no con ganados/perdidos) |
| 1/12 | última versión con cambios de estrategia |
| 2/12 | **versión final congelada** |
| 2–4/12 | preparar la entrevista: repasar el código parte por parte y practicar cambios en vivo |
Las reglas oficiales están en [RULES.md](RULES.md).

## Estructura

| Archivo | Qué es |
|---|---|
| `bot.js` | **El bot que se sube a meow.tel.** Un solo archivo, sin imports. |
| `bots/random.js` | Rival que se mueve al azar. |
| `bots/greedy.js` | Rival "codicioso": la estrategia más obvia. Sirve de referencia, parecido a Timothy. |
| `bots/statue.js`, `bots/camper.js` | Gatos que se quedan quietos / esperan en la puerta (el bug del ratón congelado). |
| `bots/ambusher.js` | Gato emboscador: quieto a 4 pasos del queso, sprints en cadena (como Agustin, Bruno, APaggiHitta). |
| `sim/run.js` | Punto de entrada del simulador (línea de comandos). |
| `sim/engine.js` | Motor: aplica las reglas turno a turno. Acá están los números ocultos inventados. |
| `sim/maps.js` | Genera casas al azar (cottage, mansion, ranch, pantry). |
| `sim/vision.js` | Qué ve el gato (cono) y qué ve el ratón (círculo). |
| `sim/loadBot.js` | Ejecuta un bot en una caja de arena con límite de tiempo, como el servidor. |
| `sim/render.js` | Dibuja el tablero en la terminal. |
| `sim/viewer.js` | Genera la repetición HTML para el navegador (`--html`). Se guarda en `replays/`. |
| `sim/rng.js` | Números aleatorios con semilla (partidas repetibles). |
| `sim/selftest.js` | Pruebas: situaciones armadas a mano que verifican cada regla del motor. |
| `sim/metrics.js` | Métricas de una tanda de logs reales: capturas por persecución, entregas permitidas, stamina, tiempos. |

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
node sim/metrics.js ~/Downloads/logs-v5.3   # métricas de los logs reales de una versión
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
  multiplica los tiempos por `SERVER_SLOWDOWN` (hoy 50, ver abajo) y el bot anota su tiempo real en el debug.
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

| v3.1 | 23/11 | gato que se adelanta: predice el camino del ratón a su agujero y lo espera en la primera casilla a la que llega antes; la sospecha fluye hacia la meta del ratón (queso o agujero) | 12–2–20 en 34 partidos (rivales nuevos). Ratón 18.3 vs gato rival 18.8 (nos atrapan 5.2). Gato 10.4 vs ratón rival 13.4 (atrapamos 2.0). Tiempos reales: turno ≤ 18 ms, partida ≤ 1226 ms |

| v4 | 24/11 | ratón que entiende el peso del queso: mide su velocidad con queso, calcula la huida con ella, cuenta el sprint del gato (ve su stamina), prefiere quesos cerca de un agujero y suelta el queso gratis (estando pesado) si el gato está cerca | |

| v4.1 | 24/11 | ratón con caminos seguros (Dijkstra: rodea al gato) en vez de mirar un paso; desde el agujero, túnel si no hay salida segura | 20–1–14 en 35 partidos. Ratón 16.6 vs 13.1 (nos atrapan 3.2). Gato 12.5 vs 12.4 (atrapamos 2.5). Ya no se congela. Tiempos reales: partida ≤ 2128 ms |

| v5 | 25/11 | ratón con **mapa del gato** (en vez de adivinar una casilla por la campana) y un poco más arriesgado (`CHEESE_DANGER` 3); gato que **esprinta siempre que lo acerca** y no se pasa de largo en el sprint pegado | 19–0–8 en 27 partidos. Ratón 19.9 vs 13.1 (nos atrapan 3.0). Gato 14.4 vs 12.0 (atrapamos 2.6; 0 contra los 4 ratones de Meowtel). Tiempos reales: ratón ≤ 3639 ms (¡73% del límite!) |

| v5.1 | 25/11 | gato: túneles con tiempo de viaje real y tasa de túnel aprendida por ratón; **acecho** junto al queso más probable; **stamina dosificada** (reserva de 2 sprints para el remate). Ratón sin cambios | 13–2–13 en 28 partidos. Gato 14.6 vs 15.8: atrapa más (3.3) pero el ratón rival entrega más (5.3 vs 3.9). Ver abajo |

| v5.2 | 26/11 | gato: **sin acecho** (se queda la stamina dosificada y los túneles con tiempo real) | 17–0–11 en 28. Gato: persecución→captura 22% (v5: 15%), sin stamina 15% (v5: 35%). Ratón llegó a **4146 ms** de 5000 en mansion |

| v5.3 | 26/11 | ratón **más rápido** (bucles con índice, sin for...of ni Math.hypot; mismas decisiones: 0 diferencias en 2400 turnos) y **seguro de tiempo**: desde 3 s mide el mapa del gato con menos casillas; desde 4.3 s se esconde sin pensar | 26–1–23 en 50. Ratón +6.3 netos (el mejor), máx 3516 ms, nunca en pánico. Gato −2.2 netos |

| v5.4 | 27/11 | **gato de la v5** (vuelta atrás) + ratón de la v5.3 | 27–1–20 en 48. Con el MISMO código que antes, gato −4.6 y ratón −2.9 netos: los rivales mejoran |

| v6 | 28/11 | gato que **se acerca en silencio**: no esprinta a más de 7 casillas del ratón (el sprint suena fuerte y lo espanta); ratón **carnada**: si el gato viene a su puerta, se va enseguida por el túnel a otra puerta lejos del gato y con queso cerca | 28–0–14 en 42. Ratón **+10.3** netos (el mejor), tras entrar perseguidos sale por otra puerta 173 de 184 veces. Gato silencioso: peor (sueltan 1.9 quesos vs 3.2) |

| v6.1 | 29/11 | ratón que **esquiva de cerca** como los de Meowtel (calcula a qué casillas llega el gato este turno y se mueve a una segura) y se compromete con un agujero al huir; vuelve el gato que esprinta desde lejos | 15–0–6 en 21. Ratón +10.9 y atrapado 0.95 por pierna (v6: 3.4); con el gato a 1–2, atrapado 0.9%. Gato +2.0. Perdemos con los fuertes por el gato (0 capturas a los de Meowtel) y por la "persecución eterna" |

| v6.2 | 30/11 | ratón: si el gato está pegado 6+ turnos, va por el camino más corto al agujero más cercano (con esquive); aprende el costo real del sprint del gato | 36–2–12 en 50. Ratón +11.0 (68 de 71 capturas cargando queso). Gato −1.5. Empate trampa: Lucas, Imanol y JCesar nos plantaron (0–0 del ratón) |

| v6.3 | 26/11 | ratón: en un empate trampa (gato quieto pegado, o dando vueltas) rodea al gato hacia otro agujero (idea de Jose: hacer lo que el gato no espera); gato: si el ratón rival resulta esquivador, lo planta en su diagonal | **37–1–9 en 47 (la mejor).** Ratón **+15.1** (atrapado 0.85; contra los 7 fuertes +8.4, antes +1.2), cero partidos 0–0. Gato **+2.8**, capturas 26% de las persecuciones (antes 18%). Bug: 2 ratones copiaban cada paso del gato y quedaron al lado ~340 turnos sin que el gato atacara |
| v6.4 | 26/11 | gato: si mientras planta el ratón queda justo al lado y le sobra stamina, ataca con sprint (cada 3 turnos como mucho) | 35–2–13 en 50. Gato **+3.7** (el mejor), contra los fuertes −4.1 (antes −11.3) y le entregan la mitad (3.1 vs 6.1); los 22 ataques desde el plantado: 0 capturas. Ratón +9.1 (atrapado 1.52) con el MISMO código que la v6.3 (+15.1): tocaron más gatos fuertes (Agustin, Lucas y APaggi: 15 de 76 capturas). 69 de 76 capturas cargando queso, casi todas el turno en que estamos pesados con el gato al lado |
| v6.5 | 26/11 | ratón **precavido**: si el gato ya nos atrapó en esta pierna y lo vemos a 4 o menos mientras llevamos queso, lo soltamos ya (pesados o no), como los ratones de Meowtel | 33–1–22 en 56 (primera ronda con las reglas nuevas: contra todos). Ratón +9.1; contra los fuertes **+4.8** (antes −0.8), atrapado 1.56 (antes 3.0); el precavido soltó 135 veces y se salvó 120. Gato **−5.4** con el mismo código (antes +3.7): los ratones rivales mejoraron (capturas por persecución 21% → 12%; 32 de 56 piernas tuvimos que plantar); el 71% de las entregas son sin que el gato vea al ratón en 12 turnos (búsqueda errada por ~11 casillas) |
| v6.6 | 27/11 | gato: con el ratón a 2 casillas o menos va **directo** a él (antes "me adelanto": lo esperaba más adelante en su camino) | 30–1–16 en 47 (64%, la v6.5: 59%). Gato −2.1 (v6.5: −5.4), capturas 2.85 (1.79); con el ratón cargando a ≤3 atrapa el **36%** (v6.5: 13%), a ≤2 el 50%. Piernas sin plantar: +2.8 y 5.2 capturas. Contra el top 11: 2–11 (rivales con versiones nuevas; su ratón entrega sin que lo veamos el 67–100%). Ratón +9.6 |
| v6.7 | 27/11 | ratón: el precavido ya no se queda a soltar el queso con el gato a 1 casilla (18 de 18 atrapados): esquiva con el queso | (no llegó a jugar: los logs del 30/11 todavía son de la **v6.6**, porque el ratón suelta con el gato a 1, cosa que la v6.7 no hace. Son las rondas contra los 20 más cercanos, después de la ronda contra todos) 21–1–28 en 50. Gato **−7.4**, capturas 1.18, 8% de las persecuciones; busca a ciegas 262 de 400 turnos y ahí pasan 3.7 de las 5.4 entregas rivales. Ratón +6.5 (entrega 4.6). Los rivales subieron muchas versiones |
| v6.8 | 30/11 | gato **experimento**: cuando el ratón levanta un queso (el juego avisa dónde), si llegamos antes, corremos esprintando a cortarle el camino a su agujero más cercano (o a la puerta) | **Ronda contra todos: 26–1–11 en 38.** Gato **+3.6** (v6.6 en su ronda contra todos: −2.1), capturas 4.00 (2.85), entregas rivales 4.39 (5.04). En las 114 carreras: 35 capturas (31%), 49 veces soltó el queso, 28 entregas. Ratón +11.9. ¡El simulador daba −0.8 a −1.9! |
| v6.9 | 30/11 | gato: corre a cortarlo con la velocidad medida del ratón cargado (1.4 turnos por casilla) y aunque llegue hasta 3 turnos tarde; sin pistas hace 8 turnos, espera quieto en el **punto de guardia** (la casilla más cerca de la puerta más lejana de cada queso) | **Ladder (contra los 20 más cercanos): 33–0–31 en 64 (52%; la v6.6 en el ladder: 42%).** Gato **−4.1** (v6.6: −7.4), capturas 1.42 (1.18), entregas rivales 4.35 (5.38). Contra los mismos 28 rivales: gato −7.6 → −5.4, ganados 43% → 48%. Ratón +6.6 (igual) |
| v7.0 | 30/11 | gato: pasa a vigilar (punto de guardia) a los **3** turnos sin pistas en vez de 8 | Ladder: 24–4–22 en 50. Gato −5.3, capturas 1.34, entregas rivales 4.58; ratón +4.7. Contra los mismos 26 rivales que la v6.9: gato −4.9 → −5.3, ratón +4.6 → +6.4, ganados 46% → 53%. Sin cambio real: el gato vigila 28% (antes 20%) pero **sigue buscando el 29%**, porque cualquier olor viejo contaba como pista |
| v7.1 | 2/12 | gato: el olor cuenta como pista solo si es reciente (antes cualquier olor viejo lo dejaba buscando); con eso va antes al punto de guardia | |

### v7.0 en el ladder y la v7.1 (2/12)

- En el ladder estamos **exactamente parejos**: nuestro ratón entrega 4.49 por partido y los
  ratones rivales nos entregan 4.46; nos atrapan 1.38 veces y atrapamos 1.39. Por eso ganamos
  ~50% y el Elo no sube.
- **Lo que más importa para el gato: estar cerca del queso cuando el ratón lo levanta.** En 1034
  levantadas rivales (v6.9 y v7.0):

  | Nuestro gato a... del queso | Viajes | Entregó | Atrapado | Soltó |
  |---|---|---|---|---|
  | 0–3 | 36 | 11% | 11% | 78% |
  | 4–5 | 73 | 5% | 14% | 81% |
  | 6–8 | 181 | 22% | 9% | 69% |
  | 9–12 | 270 | 47% | 8% | 45% |
  | 13+ | 464 | **72%** | 4% | 24% |

  Los gatos rivales que menos entregas nos dejan son los que están más cerca del queso cuando
  nuestro ratón lo levanta (YunkBlaxx a 5 casillas, 1.3 entregas; Lucas a 6, 2.5; Timothy a 8,
  2.3; el nuestro a 11–12, 4.5).
- **Por qué el gato seguía buscando:** cualquier olor, aunque fuera viejo, contaba como pista.
  Mientras buscaba, el ratón rival estaba escondido el 45% de esos turnos y a 9+ casillas otro
  41%. Si levantaba un queso mientras buscábamos, lo entregaba el 70%; mientras vigilábamos, el 42%.
- **v7.1: el olor cuenta como pista solo si es reciente** (su intensidad dice hace cuántos
  turnos pasó el ratón). Así el gato va antes a vigilar: en el simulador vigila ~50% del partido
  (antes ~28%) y busca ~12% (antes ~32%).
- Simulador, contra nuestro ratón, 3 tandas de 150 partidos (neto del gato por partido):

  | | Semillas 700 | 900 | 1100 |
  |---|---|---|---|
  | v7.0 | −19.4 | −19.3 | −18.7 |
  | **Solo el olor (v7.1)** | **−15.8** | **−15.3** | **−16.0** |
  | Solo un punto de guardia nuevo | −18.2 | −17.1 | |
  | Los dos | −16.9 | −16.3 | −16.2 |

  El punto de guardia nuevo miraba el **atraso** de cada queso (lo que tardamos a su puerta menos
  lo que tarda el ratón cargado). En las levantadas reales dejaba el queso a 5 o menos en el 24%
  (el actual, 16%), pero junto con el olor no sumó: no entró.
- **Contra los mejores gatos nuestro ratón pasa 162 turnos por partido (40%) con el gato a 2 o
  menos** (contra el resto, 72): el gato lo marca y se para al lado de la puerta del agujero
  (Lucas lo hace así), y el ratón no puede entrar. Además, el 37% de nuestras levantadas son con
  el gato rival a 8 o menos, y ahí soltamos el queso el 85–98% de las veces (entregamos 2–15%).
  Queda para la próxima versión.

### v6.9 en el ladder y la v7.0 (30/11)

- Primera vez que medimos una versión en el ladder: la v6.9 gana el 52% (la v6.6, el 42%). Pero
  con ~50% el Elo no sube: el gato todavía pierde más (−4.1) de lo que gana el ratón (+6.6) en
  los partidos que se pierden. De 31 derrotas, 20 fueron solo por el gato.
- Qué hacía nuestro gato cuando el ratón rival levantaba un queso (570 levantadas):

  | Gato | Levantadas | Atrapado | Soltó | Entregó | Llegábamos a cortarlo |
  |---|---|---|---|---|---|
  | vigilo los quesos | 235 | 14% | 43% | **43%** | 83% |
  | busco donde más sospecho | 278 | 7% | 29% | **64%** | 59% (desde el punto de guardia: 79%) |

- Y vigilar no cuesta capturas: de 92 capturas, 50 empezaron vigilando (20% de los turnos) y
  42 buscando (36% de los turnos).
- El gato todavía buscaba el 36% del partido. La v7.0 pasa a vigilar a los 3 turnos sin pistas.
- Simulador (contra nuestro ratón): −1.5 (más capturas, 1.02 vs 0.85, pero también más
  entregas). Ya falló dos veces con el gato en la misma dirección; deciden los logs.
  Respaldo: la v6.9 (commit `6b0941f`).
- El ratón empeoró contra algunos gatos que mejoraron (APaggiHitta +10 → −13, Lucas +3 → −8,
  Byte-Entropy +10 → −4, Julianabonet +12 → −2): queda para analizar.

### v6.8 en los logs y la v6.9 (30/11)

- Cortarle el camino funcionó en los partidos reales aunque el simulador decía que no: el
  simulador NO sirve para juzgar al gato. Medimos con logs.
- El ratón rival cargado tarda 1.38 turnos por casilla (mediana). Con 1.4 y 3 turnos de margen,
  reaccionamos a ~2/3 de las levantadas (antes ~1/3, por exigir llegar seguro).
- Punto de guardia: en los logs, desde donde estaba nuestro gato llegábamos a cortar el 68% de
  las levantadas; desde el punto de guardia (minimizar la puerta más lejana), el 89%.
- Simulador: margen solo +0.8 / 0; punto de guardia −1.5 / −1.7. Si el punto de guardia falla en
  los logs, la versión de respaldo es la rama `v6.9-sin-guardia`.
- El ratón rival vuelve por el mismo queso que soltó solo el 32% de las veces: no lo usamos.

### Los logs del 30/11 (v6.6 contra los 20 más cercanos) y el experimento de la v6.8

- **El gato busca a ciegas 262 de 400 turnos**, y ahí pasan 3.7 de las 5.4 entregas rivales por
  pierna. Persiguiendo (81 turnos) pasan 1.6; plantando (56 turnos), 0.
- El evento `pickup` dice **dónde** levantó el queso el ratón. Ese ratón entrega en el agujero
  más cercano a ese queso el **96%** de las veces y tarda ~10 turnos. Nuestro gato llegaba a esa
  puerta a tiempo el 2–4% (caminando); esprintando con la stamina real llegaría el 13–33%.
- **Cómo juegan los gatos que menos entregas nos dejan** (Imanol 1.8, Timothy 2.0, Jioyi 2.5 por
  pierna; el nuestro deja 5.1): se quedan quietos 16–41% de los turnos (el nuestro 6%). Jioyi
  acampa al lado de un queso (232 turnos en la misma casilla): nuestro ratón no se acerca, se
  esconde y Jioyi cobra el impuesto (9 puntos sin ninguna captura). Timothy cuida un pasillo
  angosto que une las dos mitades de la casa.
- Simulador de la v6.8 (cortar el camino; si no llegamos, la puerta): +1.0 contra greedy,
  −0.8 y −1.9 contra nuestros ratones. Otras variantes: esperar siempre en la puerta −1.3 a
  −1.7; solo cortar el camino −1.3 a −2.6. El simulador ya se equivocó con el gato (la v6.6 daba
  0 y en los logs reales la conversión subió de 13% a 36%), por eso la v6.8 es un experimento:
  si en los logs no baja el número de entregas rivales, volvemos a la v6.7.

### De cerca, directo al ratón (27/11)

Medimos cada oportunidad de captura (ratón a 3 o menos) en los logs de la v6.3–v6.5:

| Ratón | Distancia | "me adelanto" atrapa | "lo persigo" atrapa |
|---|---|---|---|
| con queso | 1 | 4% | **74%** |
| con queso | 2 | 3% | **46%** |
| sin queso | 1 | 1% | **17%** |
| sin queso | 2 | 4% | **12%** |

Con el ratón cargando queso a 3 o menos, Agustin lo atrapa el 68%, Lucas el 62%, nosotros el 28%.
Ellos van directo con sprint. Nuestro "me adelanto" de cerca lo mandaba a una casilla que el ratón
no pisa (esquiva o suelta el queso). Simulador: sin cambios (+0.1, +0.3, 0); el efecto está en
situaciones que el simulador casi no produce.

**Ratón, ideas medidas que no entraron:**
- Precavido desde el principio (sin esperar la primera captura): en los logs de la v6.5 habría
  evitado las 14 primeras capturas de gatos fuertes sin cortar entregas, pero en el simulador
  restó 1.4–4.7 (soltamos queso contra gatos que no nos iban a atrapar).
- Precavido desde el primer "susto" (gato visto a 2 o menos con queso): logs +0.9 por pierna
  contra los fuertes, ~0 contra el resto; simulador −1.2 a −2.0. No es claro: no entró.
- Escondite: el ratón pasa ~65 turnos por pierna escondido (~4 puntos de impuesto), 44 de ellos
  viajando por túneles. Los túneles son nuestra forma de escapar: no los tocamos.

### ¿Dónde busca el gato? (27/11) — no entró nada

En la v6.5 el 71% de las entregas rivales fue sin que el gato viera al ratón antes. Medimos en
los logs qué queso levanta el ratón rival (8 turnos antes, sin verlo):

| Predicción | Acierta |
|---|---|
| Nuestra búsqueda actual (sospecha / distancia al gato) | 22–31% (como al azar: 20–29%) |
| El queso más lejos del gato y cerca de un agujero | **64–68%** |

Pero **saber adónde va no alcanza**: los ratones eligen ese queso *porque* está lejos del gato.
Si el gato va hacia allá, el ratón lo ve y cambia (lo mismo que hundió el acecho de la v5.1).
Probamos 3 formas en el simulador y ninguna ayudó:
ir directo al queso predicho (−3 a −7), hacer que la sospecha fluya hacia ese queso (−1 a −3),
buscar menos pegado al gato (+0.9 / −2.0 / +0.2, ruido). Con las reglas nuevas una versión mala
juega contra todos y cuesta Elo, así que el gato queda como en la v6.5.
Lección: predecir a un rival que **reacciona** a nosotros no es lo mismo que poder explotarlo.

### El ratón precavido (26/11)

Seguimos los 965 viajes con queso de la v6.3–v6.4 y 457 de los ratones de Meowtel:

- Contra los gatos fuertes nos atrapan en el **24%** de los viajes con queso (2.3 capturas por
  partido, ~−7 puntos). A los de Meowtel, el **1%**.
- En 38 de 39 de esas capturas **vimos al gato antes** (a ~3 casillas, ~4 turnos antes).
- Nosotros soltábamos solo pesados y con el gato a 1–3. Los de Meowtel sueltan con el gato a
  **2–5** (54 de 156 veces a 4–5), pesados o no, y escapan livianos.

La regla es **adaptativa**, como el gato que planta: solo después de que este gato nos atrapó
una vez. En los logs reales, de 25 capturas de gatos fuertes después de la primera, la regla
habría soltado antes en 24 y cortado solo 2 de 40 entregas. En el simulador da −0.1 a −1.1
(sus gatos casi no atrapan, así que soltar solo cuesta entregas): es la tercera vez que
probamos soltar antes, pero la primera que es solo contra cazadores y con datos reales a favor.
También probamos no ir por quesos con el cazador cerca: costaba entregas sin evitar
capturas. No entró.

### v6.3 en los logs reales y la v6.4 (26/11)

- **Ratón:** los momentos de "gato pegado" que duraban hasta el final (195 turnos de promedio en
  la v6.2) desaparecieron. Quedó un detalle: contra un gato que pisa la casilla donde estábamos
  (LELautaro, Timothy), a veces damos vueltas en un cuadrado de 2x2 cambiando de agujero cada
  turno. Probé 4 arreglos (comprometerse con el agujero del rodeo, cambiar solo si otro está muy
  cerca, no contar el sprint del gato en los pasos lejanos) repitiendo las 12 situaciones reales
  con un gato "seguidor": la v6.3 llega al agujero en 9 de 12; los arreglos, en 5–8. **No entró
  ninguno.** Lección: un arreglo que resuelve el caso que miramos puede romper otros; probar
  siempre con todos los casos reales.
- **Gato:** contra PorrettiAaron y rromero96 el gato plantó ~340 turnos con el ratón *al lado*
  y la stamina llena: el ratón copiaba cada paso y el gato nunca llegaba a la diagonal. Igual
  les quitó quesos (Porretti: 8 entregas en la v6.2, 1 en la v6.3). La v6.4 ataca con sprint
  cuando el ratón está al lado. Repitiendo esas dos jugadas con un ratón que copia: la v6.3 no
  atrapa en 60 turnos; la v6.4 atrapa en 3. Simulador: sin cambios fuera del ruido.
- Herramientas nuevas (en el scratchpad): `replay.js` repite una jugada real y sigue con un
  rival "guionado" (gato seguidor o ratón que copia).

### El empate trampa y el gato que planta (26/11)

En la v6.2 tres gatos fuertes nos anularon: el gato se sentaba en diagonal entre nuestro ratón y
su agujero más cercano, y esperaba (Lucas: 170 turnos seguidos, los dos quietos). No nos atrapaba,
pero tampoco anotábamos, y su ratón le ganaba a nuestro gato.

- **Ratón (idea de Jose):** el gato espera que vayamos al agujero más cercano. Si detectamos el
  empate (gato pegado y quieto 2 turnos, nosotros quietos 2, o dando vueltas en 4 casillas),
  buscamos el agujero más cercano por un camino que no pase por donde llega el gato: si el
  más cercano está detrás de él, vamos al segundo. Repitiendo la situación exacta del log de
  Lucas: la v6.2 se queda quieta para siempre; la v6.3 rodea y se va al agujero 3. En las
  persecuciones normales no cambia nada (simulador: diferencias de ±0.6).
- **Gato:** hacemos lo mismo. Si no podemos atrapar al ratón, en vez de seguirlo por detrás
  nos sentamos en su diagonal del lado de su agujero. Solo contra esquivadores (15 turnos a 2
  o menos sin ninguna captura): plantar siempre restaba 5–9 puntos contra ratones comunes.
- **Soltar el queso al ver al gato** (68 de 71 capturas eran con queso): en el simulador restó
  2–7 puntos (menos capturas pero muchas menos entregas). Segunda vez que falla: no va.
- Nota: el 26/11 creí que era 30/11. Quedan 8 días hasta el cierre.

### La persecución eterna (26/11)

En la v6.1 el gato de Lucas estuvo pegado a nuestro ratón 358 de 400 turnos (distancia mediana
1): el esquive evitaba la captura, pero Dijkstra castiga las casillas junto al gato y el camino
"seguro" lo rodeaba, así que el ratón daba vueltas sin llegar a casa (0–3 puntos en el partido).
v6.2: tras 6 turnos con el gato a 2 o menos, camino más corto al agujero MÁS CERCANO, esquivando
solo lo que el gato alcanza este turno. Ir al agujero "más seguro" (que puede estar lejos) no
servía: neto 12.2 contra 14.1 de la v6.1. Al más cercano: 16.6 y 17.8 (v6.1: 14.1 y 16.4).

### Cómo juegan los bots de Meowtel (29/11)

Con 24 piernas de cada uno (Agustin, Bruno, Imanol, Lucas) contra 775 del resto:

- **Gatos** (atrapan 6.1–7.2 por pierna; el resto 2.7). Estilos distintos: Agustin vigía
  (quieto 46% girando, stamina alta), Bruno agresivo (esprinta 29% viendo al ratón, espera en la
  puerta 72%), Lucas rastreador (anda más cerca del ratón, esprinta hasta sin verlo). Todos
  empiezan a esprintar a ~5 casillas.
- **Ratones** (los atrapan 0.1–0.2 por pierna; al resto 3.5). Tras entrar perseguidos se van por
  túnel 88–99% (la carnada), y nunca esperan con el gato en la puerta.
- **El secreto: esquivan de cerca.** Con el gato a 1–2 casillas: 0% de capturas en 5800 casos.
  Se corren de costado o se quedan quietos (con el gato en diagonal no llega). **Nosotros: 12%**,
  porque huíamos alejándonos en línea recta (69%), justo donde llega el sprint de 2.

v6.1 en el simulador, con el gato a 1–2: atrapado 11–15% → 1–2%. Neto del ratón: contra un gato
cazador +6.4 y +9.1 (capturas 5 → 1.1 por pierna); contra el emboscador +1.5 y −1.0; contra
greedy −1.8 y −2.8 (esquivar cuesta turnos). Primero se quedaba dando vueltas en un cuadrado de
2x2 con el gato pegado: cambiaba de agujero destino a cada turno. Se arregló comprometiéndose con
el agujero (`FLEE_STICKY`).

### La carnada (idea de Jose, 28/11)

En los logs reales, después de entrar a un agujero perseguidos por un gato fuerte:

| Salimos por… | Veces | Gato a… | Entregamos | Nos atrapan |
|---|---|---|---|---|
| otra puerta (túnel) | 134 | 22.7 casillas | 37% | 23% |
| la misma puerta | 171 | 5.2 casillas | **1%** | 18% |

El ratón esperaba 3 turnos y solo tomaba el túnel si "no había salida segura". Ahora, si el gato
está a 6 o menos de su puerta, se va enseguida por el túnel al agujero con la puerta más lejos del
gato (descontando el viaje: 1.8 + 0.24 × distancia turnos) y con un queso cerca.

Simulador, neto del ratón (dos tandas de semillas): contra nuestro gato cazador 2.6 → 7.7 y
3.7 → 7.7; contra el campero 28.8 → 32.7 y 31.5 → 35.3; contra el emboscador 30.0 → 29.2 y
27.5 → 28.8. Reforzar la preferencia por quesos cerca de agujeros (`CARRY_WEIGHT` 2.5) no sumó.

Lección: medir también las DECISIONES (por qué puerta salimos), no solo los resultados.

### Los 7 rivales fuertes (28/11)

Ganamos a veces y perdemos mucho otras: depende del rival. Contra la mayoría ganamos; contra
Lucas, Bruno, Imanol y Agustin (los bots de Meowtel), APaggiHitta, Julianabonet15 y GianGrav
perdemos 14–52 puntos por partido.

- **Sus gatos** nos atrapan 5.7–9 veces por pierna (el resto 2.5). Esprintan 3+ veces seguidas
  el doble que el resto. Los vemos venir (66–91%) y nos atrapan huyendo.
- **Sus ratones**: los atrapamos 0–1.3 veces (al resto 3.6). Huyen apenas nos ven y llegan a
  casa el 48–78% de las persecuciones. Usan más túneles (8–12 por pierna).
- Si nuestro gato esprinta a 8–13 casillas, el ratón corre a su agujero el 46% de las veces
  (34% si caminamos): la campana fuerte nos delata. → v6.

Probamos también en el ratón (rama `ideas-raton-v6`): contar los sprints en cadena al elegir
agujero, soltar el queso antes si sin queso llegamos, y alarma por la campana fuerte. Contra el
emboscador (que esprinta en cadena) ninguna ayudó; soltar antes restó ~5 puntos (perdía el queso
y lo atrapaban igual). No entraron.

**Ojo al comparar versiones:** con el mismo código, el gato sacó 4.6 netos menos por partido el
27/11 que el 24/11 contra los mismos rivales. Los rivales mejoran día a día: no comparar
versiones de días distintos.

### v5.1–v5.3: el gato empeoró, volvemos al de la v5 (27/11)

Contra los mismos rivales, el gato de la v5 fue el mejor en las tres comparaciones (106 piernas):
v5.1 −3.4, v5.2 −2.8, v5.3 −5.8 netos por partido. La diferencia está en los quesos que el ratón
rival **suelta**: 4.5 por partido con el gato de la v5, 1.8 con la stamina dosificada. El gato de la
v5 esprinta siempre hacia el ratón y esa presión lo obliga a soltar el queso para escapar.
Nosotros mirábamos "capturas por persecución" (que sí mejoró, 15% → 22%), pero era la métrica
equivocada: la presión gana más puntos que las capturas.

### v5.1 en partidas reales: el acecho falló (26/11)

Contra los mismos 27 rivales, el gato de la v5.1 rindió **3.4 puntos netos menos** por partido
que el de la v5: atrapó más (+0.5) pero el ratón rival entregó mucho más (+1.4 quesos).

- El 57% de los quesos que agarraron los rivales fue mientras nuestro gato acechaba (28% del tiempo).
- En el 69% de esos casos agarraron **otro** queso: los ratones buenos ven al gato y cambian de plan.
- Aun con el queso vigilado, entregaron el 68% (atrapamos el 20%).
- Los ratones que se escondían (Timothy, Guido, NDaniel) dejaron de hacerlo.

Errores nuestros al diseñarlo: el "76% va al queso más cercano a su agujero" se midió cuando
nadie vigilaba ese queso, y el "lado contrario" salió de contar solo emboscadas exitosas, sin
compararlas con las que fallaron.

Lo que sí funcionó: la **stamina dosificada**. Viendo al ratón sin stamina: 35% → 19%.
Persecuciones que terminan en captura: 15% → 20%.

Ojo: **nuestro ratón, sin cambiar una línea, perdió 4.5 netos por partido** contra los mismos
gatos (Agustin pasó de 7 a 13 capturas). Los rivales están mejorando sus bots.

### v5 en partidas reales y la v5.1: el gato (25/11)

Desde acá **el simulador ya no decide**: con el gato se equivocó (prometía +5 a +6 netos y en
los logs reales el gato atrapó igual que antes). Solo lo usamos para ver errores y tiempos.

Lo que dicen los logs (436 logs reales, ratones rivales):

- **Túneles:** todos los agujeros se conectan. 1154 viajes: tardan ≈ 1.8 + 0.24 × distancia
  turnos (10 casillas ≈ 4, 30 ≈ 9). La velocidad es fija dentro de cada casa.
- El 33% de las veces que un ratón entra a un agujero, se va por túnel (casi siempre el primer
  turno). El destino es casi al azar. Los ratones que nos ganan usan muchos túneles (Bruno 15 por
  partido, Lucas 10).
- **Al salir, el 76% va al queso más cercano a su agujero** (9% al segundo).
- **Stamina:** el 81% de las capturas usa 1–2 sprints en los últimos 3 turnos. Con 2+ sprints
  disponibles al empezar la persecución, el gato atrapa el 38–41%; con menos, el 24–25%. Nuestro
  gato de la v5 no tenía stamina en el 36% de los turnos en que veía al ratón.
- **Emboscadas exitosas:** 131 de 212 con el gato del lado del queso contrario al agujero.

### v4.1 en partidas reales y la v5 (25/11)

**Por qué atrapan a nuestro ratón (109 capturas reales de la v4.1):** en todas veía al gato ese
turno, pero ya a 2–3 casillas; 70 con sprint. La causa principal: el estimado por la campana se
equivocaba **5 casillas en promedio** (13+ en 1 de cada 10). Ejemplo: el gato de APaggiHitta
quieto en 6,10 junto a un queso, nuestro ratón lo "estimaba" en 11,5 y caminaba hacia él (3 veces
en el mismo partido).

**Qué hacen los gatos que más atrapan** (Agustin, Bruno, APaggiHitta, 5–8 capturas por partido):
pasan 30–45% del tiempo quietos a ~4 del queso, con la stamina alta, y esprintan en cadena.
Nuestro gato: 3% quieto, 2.5 capturas.

**Simulador más realista:** la campana real se oye a 9–14 casillas (no 5–12) y es más imprecisa
(`bellNoise` 0.45: así el estimado del ratón se equivoca lo mismo que en los logs). Nuevo rival
`bots/ambusher.js`. Comprobamos que la visión del ratón del simulador coincide 100% con la real y la
del gato ~96%.

**Lo que probamos** (contra los gatos v4.1, emboscador, greedy y campero; 120 partidos cada uno):

| Idea | Resultado | ¿Se queda? |
|---|---|---|
| ratón: mapa de dónde puede estar el gato | neto +1.1 vs gato v4.1, +0.5 vs emboscador, menos capturas | sí |
| ratón: `CHEESE_DANGER` 4 → 3 (arriesgarse un poco) | +0.8 / +1.3 / +0.5 / +1.5 sobre v4.1 | sí |
| ratón: huir antes (`FLEE_DISTANCE` 4) | +3 vs gato v4.1 pero −5 vs emboscador y campero | no |
| ratón: contar los sprints en cadena al elegir agujero | peor en los 3 rivales | no |
| ratón: no ir por quesos sin escape seguro | mucho peor: demasiado miedoso | no |
| gato: emboscada junto al queso | empate (dos veces) | no |
| gato: esprintar siempre que acerque (antes no a distancia 3) | **+4 a +6 netos** vs ratones v4 y v4.1 | sí |
| gato: sprint pegado solo si el objetivo es el ratón (de la "v5 externa") | empate, pero es un bug real | sí |

Revisamos también una "v5 externa" hecha desde la v4: perdía contra la v4.1 (123–263). De ahí
tomamos dos arreglos chicos (el del sprint y no romperse si no hay agujero alcanzable).

**v5 contra v4.1: 389–192** (19 empates) en 600 partidos. Gato 19.5 vs 12.8 puntos por partido.

Ojo con las pruebas en paralelo: el simulador corta al bot que se pasa de 5 s por partida, y con
muchos procesos a la vez la compu va más lenta y los bots "se quedan sin tiempo". Máximo 4 a la vez.

### v4 en partidas reales y el bug del ratón congelado (v4.1)

Logs de la v4 (37 partidos): **19–1–17**, la primera versión con balance positivo. Nos atrapan
2.9 veces por partido (antes 5.2). Pero en varias piernas el ratón **se quedó quieto cientos de
turnos**: contra un gato quieto en su camino, todos los pasos útiles tenían castigo y quedarse
ganaba (contra Bruno, 371 turnos adentro del agujero = ~24 puntos de impuesto regalados).

Para reproducirlo escribimos `bots/statue.js` (gato que no se mueve) y `bots/camper.js` (espera
a 3 pasos de la puerta). Arreglo: planear el camino completo con **Dijkstra** (BFS con costos:
las casillas cerca del gato cuestan más), así el ratón rodea al gato y quedarse quieto nunca
le gana a seguir la mejor ruta.

| Ratón | vs estatua | vs campero | Piernas congeladas (de 60) |
|---|---|---|---|
| v4 | 19.4 pts | 14.8 pts | 43 / 30 |
| v4.1 | 40.9 pts | 31.4 pts | 0 / 1 |

v4.1 contra v4: 382–200 y 338–245 (dos tandas de 600 con semillas distintas).

### Ratón v4 (600 partidos contra v3.1, casas reales, semillas nuevas)

Los dos tienen el mismo gato, así que la diferencia es el ratón. Neto = lo que saca el ratón
menos lo que le saca el gato v3.1.

| Ratón | Neto por partido | Partidos |
|---|---|---|
| v3.1 | +0.5 | — |
| v4, soltar queso también si "no llego a casa" | +2.5 | 355–227 |
| v4 sin soltar queso | +3.2 | 356–222 |
| **v4, soltar solo si estoy pesado (gratis)** | **+4.0** | **375–207** |

Sin "el gato puede esprintar", el neto bajaba 1.6 puntos. Soltar el queso cuando el ratón sí
podía moverse le costaba un turno de huida: lo atrapaban igual el 36% de las veces.
El perfilador mostró que `debugTiles` del gato se llevaba el 27% del tiempo; arreglado, la
partida más larga estimada bajó de 4.2 s a 1.8 s (×50).

### Cómo atrapan a nuestro ratón (387 capturas, logs hasta el 24/11)

- 77% mientras **llevaba queso** a casa.
- 98% de las veces **ya veía al gato** el turno anterior (casi siempre desde 3 turnos antes).
- 62% con sprint del gato.
- Con queso, el ratón **no puede moverse el 22–36% de los turnos** (en algunas casas, 0%).
  Nuestro ratón calculaba su huida como si fuera igual de rápido con queso que sin queso.

### v3 en partidas reales y v3.1

Logs de la v3 (24 partidos): 11 ganados, 2 empates, 11 perdidos. El gato aprende **exactamente**
la vista y el costo del sprint reales. Ve al ratón el 32% de los turnos, pero de 393
persecuciones solo 47 terminaron en captura: seguirlo por detrás no sirve (los dos van a
1 casilla por turno).

Pruebas para la v3.1 (casas reales, contra el ratón v2):

| Idea | Puntos del gato | ¿Se queda? |
|---|---|---|
| v3 | 19.5 | — |
| cortar en la puerta siempre (no solo con queso) | 17.4 | no |
| esprintar solo si al ratón le queda recorrido | 18.2 | no |
| **adelantarse: esperarlo en su camino** | 22.8 | sí |
| + la sospecha fluye hacia su meta (400 partidos, semillas nuevas) | 21.1 → 21.9; contra v3: 222–161 → **269–123** | sí |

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
