import type { EnvelopeSpec } from '@fm/core';
import {
  advanceEnvelope,
  createEnvelopeState,
  rateForStepsPerSecond,
  rateStepsPerSecond,
  releaseEnvelope,
  RELEASE_STAGE,
  startEnvelope,
  SUSTAIN_STAGE
} from './envelope';
import { gainToOutputLevel, scaleOutputLevel } from './level';

/**
 * Curva de envolvente para el editor gráfico (RF-27).
 *
 * No es una aproximación: es la misma envolvente que produce el motor,
 * calculada muestra a muestra por `startEnvelope`/`advanceEnvelope`/
 * `releaseEnvelope` (`./envelope`), la ruta que también recorre el
 * `AudioWorkletProcessor` en tiempo real (RT-1). Lo único que elige esta
 * función es la tasa de muestreo del trazado, no la tasa de audio: el nivel
 * avanza linealmente en la escala interna por muestra (`state.increment`),
 * así que su trayectoria en el tiempo no depende de cuántas muestras se
 * tomen para dibujarla, sólo de cuántos puntos intermedios se registran.
 */

/** Puntos que apunta el trazado antes de adaptar la tasa de muestreo a la duración real de la envolvente. */
const TARGET_POINTS = 240;

/** Con envolventes casi instantáneas, no bajar de esta resolución temporal. */
const MIN_SAMPLE_RATE = 10;

/** Con envolventes muy lentas, no exceder esta cantidad de muestras por segundo. */
const MAX_SAMPLE_RATE = 4000;

/**
 * El sostenido (etapa 2) no tiene una duración propia — dura lo que la nota
 * quede pulsada. Se muestra un tramo de esta duración fija para poder dibujar
 * la liberación sin depender de un note-off real.
 */
export const SUSTAIN_HOLD_SECONDS = 0.35;

/** Techo absoluto de muestras por curva: ninguna combinación de velocidades puede colgar el trazado. */
const HARD_SAMPLE_CAP = 20_000;

export interface EnvelopeCurvePoint {
  /** Segundos desde el note-on. */
  readonly time: number;
  /** Nivel en la escala 0–99 de `EnvelopeSpec.levels`/`Operator.outputLevel`. */
  readonly level: number;
}

export interface EnvelopeBreakpoint extends EnvelopeCurvePoint {
  /** Etapa (0–3) cuyo destino representa este punto de quiebre. */
  readonly stage: number;
}

export interface EnvelopeCurve {
  /** Trayectoria completa, ataque a liberación, en orden de tiempo creciente. */
  readonly points: readonly EnvelopeCurvePoint[];
  /** Los cuatro puntos de quiebre manipulables (RF-27), uno por etapa. */
  readonly breakpoints: readonly EnvelopeBreakpoint[];
}

function stageDurationSeconds(fromLevel: number, toLevel: number, rate: number): number {
  const distance = Math.abs(scaleOutputLevel(toLevel) - scaleOutputLevel(fromLevel));
  return distance / rateStepsPerSecond(rate);
}

/** Tasa de muestreo del trazado: adaptada a la duración total esperada para que ninguna envolvente produzca ni una curva pobre ni una con decenas de miles de puntos. */
function curveSampleRate(spec: EnvelopeSpec): number {
  const total =
    stageDurationSeconds(0, spec.levels[0], spec.rates[0]) +
    stageDurationSeconds(spec.levels[0], spec.levels[1], spec.rates[1]) +
    stageDurationSeconds(spec.levels[1], spec.levels[2], spec.rates[2]) +
    SUSTAIN_HOLD_SECONDS +
    stageDurationSeconds(spec.levels[2], spec.levels[3], spec.rates[3]);

  if (total <= 0) return MAX_SAMPLE_RATE;
  return Math.min(MAX_SAMPLE_RATE, Math.max(MIN_SAMPLE_RATE, TARGET_POINTS / total));
}

/** Traza la envolvente completa: ataque, decaimientos, un sostenido de duración fija y la liberación. */
export function computeEnvelopeCurve(spec: EnvelopeSpec): EnvelopeCurve {
  const sampleRate = curveSampleRate(spec);
  const state = createEnvelopeState();
  startEnvelope(state, spec, sampleRate);

  const points: EnvelopeCurvePoint[] = [{ time: 0, level: gainToOutputLevel(state.gain) }];
  const breakpoints: EnvelopeBreakpoint[] = [];
  let time = 0;
  let stage = state.stage;
  let samples = 0;

  function advance(): void {
    const gain = advanceEnvelope(state, spec, sampleRate);
    time += 1 / sampleRate;
    samples += 1;
    points.push({ time, level: gainToOutputLevel(gain) });
    if (state.stage !== stage) {
      breakpoints.push({ stage, time, level: gainToOutputLevel(gain) });
      stage = state.stage;
    }
  }

  // Ataque, decaimiento 1 y decaimiento 2: hasta que la envolvente se asiente
  // en la etapa de sostenido (RF-6). Registra los dos primeros puntos de
  // quiebre (fin de ataque, fin de decaimiento 1) al vuelo, por el cambio de
  // etapa dentro de `advance`.
  while (samples < HARD_SAMPLE_CAP && !(state.stage >= SUSTAIN_STAGE && state.level === state.target)) {
    advance();
  }

  // Tercer punto de quiebre: el nivel de sostenido, mostrado tras un tramo
  // fijo (no hay note-off real que lo dispare acá).
  const sustainLevel = gainToOutputLevel(state.gain);
  time += SUSTAIN_HOLD_SECONDS;
  points.push({ time, level: sustainLevel });
  breakpoints.push({ stage: SUSTAIN_STAGE, time, level: sustainLevel });

  // Liberación (RF-7): mismo camino que un note-off real (`releaseEnvelope`).
  // Resincroniza `stage` con el nuevo `state.stage`: si no, la primera
  // muestra de la liberación ve `state.stage !== stage` (2 vs. 3, el cambio
  // que acaba de hacer `releaseEnvelope`) y `advance` registra un quinto
  // punto de quiebre espurio a mitad de camino de la liberación.
  releaseEnvelope(state, spec, sampleRate);
  stage = state.stage;
  while (samples < HARD_SAMPLE_CAP && !(state.stage === RELEASE_STAGE && state.level === state.target)) {
    advance();
  }
  breakpoints.push({ stage: RELEASE_STAGE, time, level: gainToOutputLevel(state.gain) });

  return { points, breakpoints };
}

/**
 * Velocidad de etapa 0–99 cuyo tiempo hasta destino más se acerca a
 * `durationSeconds`, dado el par de niveles 0–99 (escala de usuario) que
 * delimitan la etapa. Inversa de `stageDurationSeconds`, para que arrastrar
 * horizontalmente un punto de quiebre en el editor gráfico (RF-27) pueda
 * convertir la distancia arrastrada de vuelta a `rates[stage]`.
 */
export function rateForStageDuration(fromLevel: number, toLevel: number, durationSeconds: number): number {
  const distance = Math.abs(scaleOutputLevel(toLevel) - scaleOutputLevel(fromLevel));
  if (distance === 0 || durationSeconds <= 0) return rateForStepsPerSecond(Number.POSITIVE_INFINITY);
  return rateForStepsPerSecond(distance / durationSeconds);
}
