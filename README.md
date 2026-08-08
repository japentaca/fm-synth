# fm-synth

Sintetizador FM de 6 operadores, compatible en arquitectura y sonido con la familia
Yamaha DX7, ejecutable íntegramente en el navegador. Incluye editor gráfico de patches
y biblioteca de presets con persistencia en servidor.

La especificación completa del producto está en [`SPEC-fm-synth.md`](SPEC-fm-synth.md):
es la fuente de verdad. Las reglas de trabajo para agentes están en [`AGENTS.md`](AGENTS.md).

## Arquitectura

El sistema tiene tres partes separables, y esa separación es un requisito (RT-1 a RT-6):

| Parte | Qué es | Restricción dura |
|---|---|---|
| **Motor** | DSP puro (`packages/fm-engine`) | Sin dependencias de Svelte, del DOM ni del framework. Ejecutable en Node sin adaptadores. Corre en un único `AudioWorkletProcessor` con asignación interna de voces. |
| **Core** | Datos y validación (`packages/fm-core`) | Las 32 topologías del DX7 como datos, esquema de patch, validación e importación SysEx. Compartido entre cliente y servidor. |
| **Editor + Biblioteca** | App SvelteKit (`apps/web`) | El editor es solo cliente (depende de Web Audio); la biblioteca tiene render de servidor y funciona sin JavaScript en el cliente. Persistencia en SQLite (WAL, FTS5). |

Decisiones técnicas no negociables (ver SPEC y AGENTS.md):

- **Modulación de fase**, no de frecuencia lineal (RF-2).
- Realimentación de una muestra con promediado de las dos últimas salidas (RF-13).
- El camino de audio no reserva memoria en tiempo de ejecución (RNF-4): todo se preasigna.
- Una única representación autoritativa del patch (RF-30).
- Validación del patch obligatoria en el límite del servidor (§4.1 del SPEC).

## Estructura del repo

Monorepo con workspaces de npm:

```
packages/fm-core/      @fm/core — topologías, patch, validación, SysEx
packages/fm-engine/    @fm/engine — motor DSP puro (voces, operadores, envolventes)
apps/web/              @fm/web — editor y biblioteca (SvelteKit + better-sqlite3)
scripts/               utilidades (lanzador con .env, chequeo de aislamiento RNF-6)
docs/reviews/          revisiones
SPEC-fm-synth.md       especificación del producto
```

## Requisitos

- Node.js >= 22.18
- Navegador con soporte de AudioWorklet (la entrada MIDI por Web MIDI API es opcional)

## Puesta en marcha

```sh
npm install
npm run dev -w @fm/web     # servidor de desarrollo (editor + biblioteca)
```

## Verificación

```sh
npm test                   # suite completa (vitest)
npm run typecheck          # tipos en todos los workspaces
npm run check:isolation    # RNF-6: el motor no depende del navegador/framework
npm run check              # typecheck + aislamiento + tests
npm run bench:update       # actualiza el baseline de rendimiento (RNF-5)
```

Los criterios de aceptación están en el SPEC §7: corrección espectral (Bessel, RNF-1),
estabilidad numérica de las 32 topologías (RNF-2), importación completa de bancos SysEx,
continuidad de envolventes ante note-off, y rechazo de patches inválidos en el servidor.

## Funcionalidad

- 6 operadores con modulación de fase, modos `ratio`/`fixed` y detune.
- Envolventes de 4 etapas rate/level por operador, más envolvente de tono global bipolar.
- Las 32 topologías del DX7, con realimentación de profundidad 0–7.
- Escalado de nivel y velocidad por tecla, sensibilidad a velocity y a modulación de amplitud.
- LFO por voz con 6 formas de onda, sincronizable al inicio de nota.
- Polifonía de 16 voces con robo y disparo con precisión de muestra.
- Entrada por Web MIDI API, teclado en pantalla y teclado físico.
- Importación de bancos SysEx del DX7 (32 voces, formato empaquetado de 128 bytes).
- Biblioteca de presets: guardar, renombrar, duplicar, eliminar, filtrar por topología,
  búsqueda de texto (FTS5) y URL estable por preset con diagrama SVG de la topología.
