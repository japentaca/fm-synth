import type { EnvelopeSpec } from '@fm/core';
import { MAX_SCALED_LEVEL, scaledLevelToGain, scaleOutputLevel } from './level';
import { envelopeRateScalingBonus } from './scaling';

/**
 * Envolvente de 4 etapas rate/level, una por operador (RF-6).
 *
 * El nivel corriente vive en la escala interna de `level.ts` —0 a 127, 0.75 dB
 * por paso— y avanza en ese dominio logarítmico, no en amplitud lineal (AD-12).
 * Un decaimiento lineal en amplitud no suena exponencial y pierde la monotonía
 * de los tiempos en los extremos del rango (§7.5).
 */

export const ENVELOPE_STAGES = 4;

/** Etapa que sostiene mientras la nota está pulsada (RF-7). */
export const SUSTAIN_STAGE = 2;

/** Etapa a la que el note-off transfiere el control (RF-7). */
export const RELEASE_STAGE = 3;

/**
 * Etapa transitoria del robo de voz (RF-21): apaga hacia cero a la velocidad
 * más rápida de la tabla, sin encadenar a ninguna otra etapa. `advanceEnvelope`
 * sólo encadena por debajo de `SUSTAIN_STAGE`, así que el nivel se queda
 * exactamente en cero hasta que la voz dispara la nota que la robó.
 */
export const STEAL_STAGE = 4;

/** Barrido completo de la escala a la velocidad más lenta, en segundos. */
const SLOWEST_SWEEP_SECONDS = 40;

/** Barrido completo de la escala a la velocidad más rápida, en segundos. */
const FASTEST_SWEEP_SECONDS = 0.006;

export const MAX_RATE = 99;

/**
 * Pasos de la escala interna por segundo para cada velocidad 0–99 (AD-14).
 *
 * Se construye una sola vez, en la carga del módulo: el camino de audio la lee
 * y no la calcula (RNF-4). El reparto es geométrico, de modo que cada paso de
 * velocidad multiplica la rapidez por un factor constante — así la tabla es
 * estrictamente creciente y los tiempos de ataque quedan monótonos (§7.5).
 */
const RATE_STEPS_PER_SECOND = createRateTable();

function createRateTable(): Float64Array {
  const slowest = MAX_SCALED_LEVEL / SLOWEST_SWEEP_SECONDS;
  const fastest = MAX_SCALED_LEVEL / FASTEST_SWEEP_SECONDS;
  const octavesPerStep = Math.log2(fastest / slowest) / MAX_RATE;

  const table = new Float64Array(MAX_RATE + 1);
  for (let rate = 0; rate <= MAX_RATE; rate += 1) {
    table[rate] = slowest * 2 ** (octavesPerStep * rate);
  }

  return table;
}

/** Pasos de la escala interna por segundo de una velocidad de etapa. */
export function rateStepsPerSecond(rate: number): number {
  if (!Number.isFinite(rate)) return RATE_STEPS_PER_SECOND[0];
  return RATE_STEPS_PER_SECOND[Math.min(MAX_RATE, Math.max(0, Math.round(rate)))];
}

/**
 * Inversa de `rateStepsPerSecond`: la velocidad de etapa 0–99 cuya entrada en
 * `RATE_STEPS_PER_SECOND` más se acerca a un ritmo dado (pasos de la escala
 * interna por segundo). Busca en la misma tabla que usa el motor — no
 * reimplementa la fórmula geométrica — para que el editor gráfico de
 * envolvente (RF-27) pueda convertir un arrastre horizontal de vuelta a una
 * velocidad sin que la conversión pueda divergir de lo que suena.
 */
export function rateForStepsPerSecond(stepsPerSecond: number): number {
  // `+Infinity` es una entrada válida (una distancia nula, "llegada instantánea", pide la
  // velocidad más rápida): `!Number.isFinite` la marcaría como no-finita antes de que el
  // siguiente chequeo la reconozca como "más rápida que la tabla entera", así que se resuelve
  // acá, aparte, antes de tocar la tabla.
  if (Number.isNaN(stepsPerSecond)) return 0;
  if (stepsPerSecond === Number.POSITIVE_INFINITY) return MAX_RATE;
  if (!Number.isFinite(stepsPerSecond) || stepsPerSecond <= RATE_STEPS_PER_SECOND[0]) return 0;
  if (stepsPerSecond >= RATE_STEPS_PER_SECOND[MAX_RATE]) return MAX_RATE;

  let low = 0;
  let high = MAX_RATE;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (RATE_STEPS_PER_SECOND[mid] < stepsPerSecond) low = mid + 1;
    else high = mid;
  }

  const lower = RATE_STEPS_PER_SECOND[low - 1];
  const upper = RATE_STEPS_PER_SECOND[low];
  const logTarget = Math.log(stepsPerSecond);
  return Math.abs(logTarget - Math.log(lower)) <= Math.abs(Math.log(upper) - logTarget) ? low - 1 : low;
}

export interface EnvelopeState {
  /** Etapa activa, 0–3. */
  stage: number;
  /** Nivel corriente en la escala interna. Continuo, no entero. */
  level: number;
  /** Nivel objetivo de la etapa activa. */
  target: number;
  /** Avance por muestra hacia el objetivo. Siempre positivo: el sentido lo da la distancia. */
  increment: number;
  /** Ganancia lineal del nivel corriente, recalculada sólo cuando el nivel cambia. */
  gain: number;
}

/**
 * Envolvente en reposo: en la etapa de liberación y en silencio, es decir,
 * terminada. Una voz recién construida no suena hasta el primer note-on.
 */
export function createEnvelopeState(): EnvelopeState {
  return { stage: RELEASE_STAGE, level: 0, target: 0, increment: 0, gain: 0 };
}

function beginStage(
  state: EnvelopeState,
  spec: EnvelopeSpec,
  stage: number,
  sampleRate: number,
  rateBonus: number
): void {
  state.stage = stage;
  state.target = scaleOutputLevel(spec.levels[stage]);
  state.increment = rateStepsPerSecond(spec.rates[stage] + rateBonus) / sampleRate;
}

/**
 * Arranca la envolvente desde `startLevel`, ya en la escala interna: dos
 * note-on dan la misma señal. Por defecto es silencio (0), el reposo de una
 * envolvente de amplitud (RF-6). La envolvente de tono (RF-10) pasa el nivel
 * escalado de su centro en vez de 0 — mismo código, sin una segunda
 * implementación, sólo el punto de partida cambia con el dominio: silencio
 * para amplitud, centro para tono.
 */
export function startEnvelope(
  state: EnvelopeState,
  spec: EnvelopeSpec,
  sampleRate: number,
  startLevel = 0,
  rateScaling = 0,
  note = 0
): void {
  state.level = startLevel;
  state.gain = scaledLevelToGain(startLevel);
  beginStage(state, spec, 0, sampleRate, envelopeRateScalingBonus(rateScaling, note));
}

/**
 * Pasa a la etapa de liberación **sin tocar el nivel corriente** (RF-7, AD-13).
 * Recolocarlo es exactamente la discontinuidad que RF-9 prohíbe.
 */
export function releaseEnvelope(
  state: EnvelopeState,
  spec: EnvelopeSpec,
  sampleRate: number,
  rateScaling = 0,
  note = 0
): void {
  beginStage(state, spec, RELEASE_STAGE, sampleRate, envelopeRateScalingBonus(rateScaling, note));
}

/** La envolvente llegó al objetivo de la etapa de liberación. */
export function isEnvelopeFinished(state: EnvelopeState): boolean {
  return state.stage === RELEASE_STAGE && state.level === state.target;
}

/**
 * Empieza el apagado rápido del robo de voz, desde el nivel corriente hacia
 * `target` (silencio, 0, por defecto), sin tocar el nivel corriente (el mismo
 * principio que `releaseEnvelope`: recolocarlo es la discontinuidad que RF-9
 * prohíbe, y acá es además la que el robo de voz no puede producir).
 *
 * El silencio es el reposo correcto para una envolvente de amplitud, pero no
 * para la de tono (RF-10): 0 en su escala interna es una desviación de más de
 * una octava, no el centro. Una voz robada sigue sonando mientras se apaga
 * (RF-21), así que fundirla hacia 0 la desafinaría de forma audible durante
 * ese tramo; pasarle el centro como `target` la deja donde ya estaba en vez
 * de tirar de ella hacia un extremo que no pidió ningún patch.
 */
export function beginStealFade(state: EnvelopeState, sampleRate: number, target = 0): void {
  state.stage = STEAL_STAGE;
  state.target = target;
  state.increment = rateStepsPerSecond(MAX_RATE) / sampleRate;
}

/** El apagado rápido del robo de voz llegó a cero. */
export function isStealFadeFinished(state: EnvelopeState): boolean {
  return state.stage === STEAL_STAGE && state.level === state.target;
}

/**
 * Avanza una muestra y devuelve la ganancia lineal.
 *
 * El avance es una sola comparación contra el objetivo: la envolvente sube o
 * baja según de qué lado esté, sin ninguna rama que distinga ataque de
 * decaimiento. De ahí sale RF-8 —un nivel 4 por encima del 3 crece al soltar la
 * tecla— sin caso especial.
 */
export function advanceEnvelope(
  state: EnvelopeState,
  spec: EnvelopeSpec,
  sampleRate: number,
  rateScaling = 0,
  note = 0
): number {
  const distance = state.target - state.level;

  if (distance !== 0) {
    state.level =
      Math.abs(distance) <= state.increment
        ? state.target
        : state.level + (distance > 0 ? state.increment : -state.increment);
    state.gain = scaledLevelToGain(state.level);
  }

  // Alcanzado el objetivo, las dos primeras etapas encadenan con la siguiente.
  // La tercera sostiene hasta el note-off (RF-7) y la cuarta termina: en ambas,
  // quedarse en el objetivo es el comportamiento correcto.
  if (state.level === state.target && state.stage < SUSTAIN_STAGE) {
    beginStage(state, spec, state.stage + 1, sampleRate, envelopeRateScalingBonus(rateScaling, note));
  }

  return state.gain;
}
