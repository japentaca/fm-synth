<script lang="ts">
  import type { EnvelopeSpec } from '@fm/core';
  import { computeEnvelopeCurve, rateForStageDuration, SUSTAIN_STAGE } from '@fm/engine';

  /**
   * Editor gráfico de envolvente (RF-27): cuatro puntos de quiebre
   * manipulables directamente sobre un eje de tiempo logarítmico. La curva
   * que dibuja es la que devuelve `computeEnvelopeCurve` de `@fm/engine` —el
   * mismo camino sample a sample que recorre el motor (`advanceEnvelope`),
   * no una aproximación trazada a mano entre los cuatro puntos.
   *
   * No guarda copia propia de `envelope`: lee todo de la prop (una hoja del
   * store autoritativo, RF-30) y emite intención de cambio por
   * `onparamchange`, con el mismo path con puntos que espera
   * `PatchStore.setParam` y que ya usa `OperatorPanel` (AD-20).
   */
  interface Props {
    envelope: EnvelopeSpec;
    index: number;
    onparamchange: (path: string, value: number) => void;
  }

  let { envelope, index, onparamchange }: Props = $props();

  const VIEW_WIDTH = 300;
  const VIEW_HEIGHT = 110;
  const PAD_X = 14;
  const PAD_Y = 10;
  const PLOT_WIDTH = VIEW_WIDTH - PAD_X * 2;
  const PLOT_HEIGHT = VIEW_HEIGHT - PAD_Y * 2;

  /** Piso del eje de tiempo logarítmico: log(0) no existe, así que el instante del note-on se ancla acá. */
  const EPSILON_TIME = 0.01;

  const MAX_LEVEL = 99;
  const MAX_RATE = 99;

  let svgEl: SVGSVGElement | undefined = $state();
  /**
   * Etapa arrastrada y el `pointerId` que la está arrastrando — no sólo la
   * etapa: `pointermove`/`pointerup` llegan a un único listener en el `<svg>`
   * (la captura de puntero reenvía el evento del círculo hacia arriba por
   * burbujeo, no lo aísla), así que sin el `pointerId` un segundo puntero
   * (dos dedos, mouse+lápiz) que baja sobre otro punto de quiebre pisaría el
   * arrastre del primero, y soltar cualquiera de los dos terminaría el del
   * otro.
   */
  let dragging: { stage: number; pointerId: number } | null = $state(null);

  const curve = $derived(computeEnvelopeCurve(envelope));
  const totalTime = $derived(Math.max(curve.points[curve.points.length - 1]?.time ?? 0, EPSILON_TIME * 4));
  const logSpan = $derived(Math.log10(totalTime / EPSILON_TIME));

  function xOf(time: number): number {
    const clamped = Math.max(time, EPSILON_TIME);
    return PAD_X + (Math.log10(clamped / EPSILON_TIME) / logSpan) * PLOT_WIDTH;
  }

  function yOf(level: number): number {
    return PAD_Y + (1 - level / MAX_LEVEL) * PLOT_HEIGHT;
  }

  function timeOfX(px: number): number {
    const fraction = Math.min(1, Math.max(0, (px - PAD_X) / PLOT_WIDTH));
    return EPSILON_TIME * 10 ** (fraction * logSpan);
  }

  function levelOfY(py: number): number {
    const fraction = Math.min(1, Math.max(0, (py - PAD_Y) / PLOT_HEIGHT));
    return (1 - fraction) * MAX_LEVEL;
  }

  function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  const linePoints = $derived(curve.points.map((point) => `${xOf(point.time)},${yOf(point.level)}`).join(' '));

  function path(...segments: (string | number)[]): string {
    return ['operators', index, 'envelope', ...segments].join('.');
  }

  /** El sostenido (etapa 2) no tiene rate propia que gobierne su posición horizontal: dura lo que la nota quede pulsada. */
  function allowsHorizontalDrag(stage: number): boolean {
    return stage !== SUSTAIN_STAGE;
  }

  function previousLevel(stage: number): number {
    return stage === 0 ? 0 : envelope.levels[stage - 1];
  }

  function clientPointToView(event: { clientX: number; clientY: number }): { x: number; y: number } | null {
    if (!svgEl) return null;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * VIEW_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * VIEW_HEIGHT
    };
  }

  function applyDrag(stage: number, point: { x: number; y: number }): void {
    const level = Math.round(clamp(levelOfY(point.y), 0, MAX_LEVEL));
    onparamchange(path('levels', stage), level);

    if (!allowsHorizontalDrag(stage)) return;

    const previousTime = stage === 0 ? 0 : (curve.breakpoints[stage - 1]?.time ?? 0);
    const durationSeconds = Math.max(EPSILON_TIME, timeOfX(point.x) - previousTime);
    // Usa `level` (el que se acaba de mandar arriba), no `envelope.levels[stage]`: la prop
    // todavía no se actualizó con este cambio (`onparamchange` es asíncrono hacia el store), así
    // que leerla acá calcularía la tasa contra el nivel de ANTES del arrastre, no el nuevo.
    const rate = rateForStageDuration(previousLevel(stage), level, durationSeconds);
    onparamchange(path('rates', stage), rate);
  }

  function onPointerDown(stage: number, event: PointerEvent): void {
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    dragging = { stage, pointerId: event.pointerId };
    const point = clientPointToView(event);
    if (point) applyDrag(stage, point);
  }

  function onPointerMove(event: PointerEvent): void {
    if (dragging === null || event.pointerId !== dragging.pointerId) return;
    const point = clientPointToView(event);
    if (point) applyDrag(dragging.stage, point);
  }

  function onPointerUp(event: PointerEvent): void {
    if (dragging === null || event.pointerId !== dragging.pointerId) return;
    (event.currentTarget as Element).releasePointerCapture(event.pointerId);
    dragging = null;
  }

  function onKeyDown(stage: number, event: KeyboardEvent): void {
    switch (event.key) {
      case 'ArrowUp':
        onparamchange(path('levels', stage), clamp(envelope.levels[stage] + 1, 0, MAX_LEVEL));
        event.preventDefault();
        break;
      case 'ArrowDown':
        onparamchange(path('levels', stage), clamp(envelope.levels[stage] - 1, 0, MAX_LEVEL));
        event.preventDefault();
        break;
      case 'ArrowRight':
        if (!allowsHorizontalDrag(stage)) break;
        onparamchange(path('rates', stage), clamp(envelope.rates[stage] - 1, 0, MAX_RATE));
        event.preventDefault();
        break;
      case 'ArrowLeft':
        if (!allowsHorizontalDrag(stage)) break;
        onparamchange(path('rates', stage), clamp(envelope.rates[stage] + 1, 0, MAX_RATE));
        event.preventDefault();
        break;
    }
  }
</script>

<svg
  bind:this={svgEl}
  class="envelope-graph"
  viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
  role="img"
  aria-label="Curva de envolvente"
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={onPointerUp}
>
  <polyline points={linePoints} fill="none" stroke="#2b6cb0" stroke-width="1.5" />
  {#each curve.breakpoints as breakpoint (breakpoint.stage)}
    <circle
      cx={xOf(breakpoint.time)}
      cy={yOf(breakpoint.level)}
      r="5"
      fill={dragging?.stage === breakpoint.stage ? '#c53030' : '#1a202c'}
      stroke="white"
      stroke-width="1.5"
      tabindex="0"
      role="slider"
      aria-label={`Punto de quiebre, etapa ${breakpoint.stage + 1}`}
      aria-valuemin="0"
      aria-valuemax={MAX_LEVEL}
      aria-valuenow={envelope.levels[breakpoint.stage]}
      onpointerdown={(event) => onPointerDown(breakpoint.stage, event)}
      onkeydown={(event) => onKeyDown(breakpoint.stage, event)}
    />
  {/each}
</svg>

<style>
  .envelope-graph {
    width: 100%;
    max-width: 300px;
    height: auto;
    background: #f7fafc;
    border: 1px solid #e2e8f0;
    border-radius: 4px;
    touch-action: none;
  }

  circle {
    cursor: ns-resize;
  }

  circle:focus-visible {
    outline: 2px solid #2b6cb0;
    outline-offset: 1px;
  }
</style>
