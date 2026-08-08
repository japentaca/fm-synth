import type { LfoSpec, LfoWave } from '@fm/core';
import { CENTS_PER_OCTAVE, frequencyToIncrement } from './frequency';
import { readWavetable, SINE_TABLE } from './wavetable';

/**
 * LFO por voz — RF-18, RF-19, RF-20.
 *
 * Reusa el mismo acumulador de fase Q32 que los operadores (`operator.ts`,
 * `frequency.ts`): la velocidad 0–99 se convierte a Hz y de ahí a incremento
 * de fase con `frequencyToIncrement`, sin una segunda representación de fase.
 * La onda senoidal reusa `SINE_TABLE`; las demás se calculan directo desde la
 * fase, sin tabla propia, porque son formas cerradas simples (AD-6).
 */

export const MAX_LFO_SPEED = 99;
export const MAX_LFO_DELAY = 99;
export const MAX_LFO_DEPTH = 99;
export const MAX_PITCH_MOD_SENS = 7;
export const MAX_AMPLITUDE_MOD_SENS = 3;

/**
 * Rango de velocidad del LFO en Hz. Calibración deferida contra el instrumento
 * de referencia, mismo criterio que `DETUNE_CENTS_PER_STEP` (frequency.ts): el
 * orden de magnitud —de un ciclo cada quince segundos a un vibrato rápido— es
 * el que importa, no la cifra exacta.
 */
const LFO_MIN_HZ = 0.06;
const LFO_MAX_HZ = 47;

/** Tiempo máximo de retardo antes de que el LFO entre en juego (RF-18). Calibración deferida. */
const LFO_MAX_DELAY_SECONDS = 8;

/**
 * Duración de la rampa de entrada tras el retardo, fija e independiente de
 * `delay`: sólo evita el click de encender la modulación de golpe (RF-24); no
 * es un parámetro del patch ni altera la velocidad del LFO (criterio de
 * aceptación de RF-18/19).
 */
const LFO_FADE_IN_SECONDS = 0.25;

/** Máxima desviación de tono a profundidad y sensibilidad máximas (RF-20). Calibración deferida. */
const LFO_PITCH_MOD_MAX_CENTS = 100;

/** Semilla del generador de sample & hold: no nula, fija para determinismo (RNF-3). */
const LFO_RNG_SEED = 0x2545f491;

const PHASE_TO_UNIT = 1 / 0x1_0000_0000;

function clampToRange(value: number, max: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(0, value));
}

/** Frecuencia del LFO en Hz para una velocidad 0–99 (RF-18). */
export function lfoFrequencyHz(speed: number): number {
  const clamped = clampToRange(speed, MAX_LFO_SPEED);
  const octaves = Math.log2(LFO_MAX_HZ / LFO_MIN_HZ);
  return LFO_MIN_HZ * 2 ** (octaves * (clamped / MAX_LFO_SPEED));
}

/** Retardo antes de que el LFO entre en juego, en segundos, para 0–99 (RF-18). */
export function lfoDelaySeconds(delay: number): number {
  const clamped = clampToRange(delay, MAX_LFO_DELAY);
  return LFO_MAX_DELAY_SECONDS * (clamped / MAX_LFO_DELAY);
}

export interface LfoState {
  /** Fase en Q32, igual que `OperatorState.phase`. */
  phase: number;
  /** Incremento de fase por muestra, en Q32, derivado de `speed`. */
  increment: number;
  /** Muestras restantes de silencio antes de que la rampa de entrada empiece. */
  delayFramesRemaining: number;
  /** Ganancia de la rampa de entrada, 0–1. En 1 el LFO suena a su profundidad plena. */
  fadeIn: number;
  /** Avance por muestra de `fadeIn` mientras rampa. */
  fadeInIncrement: number;
  /** Valor sostenido de la forma sample & hold hasta el próximo ciclo. */
  holdValue: number;
  /** Estado del generador xorshift32 que alimenta sample & hold (RNF-3: determinista). */
  rngState: number;
}

export function createLfoState(): LfoState {
  const state: LfoState = {
    phase: 0,
    increment: 0,
    delayFramesRemaining: 0,
    fadeIn: 1,
    fadeInIncrement: 0,
    holdValue: 0,
    rngState: LFO_RNG_SEED
  };
  reseedHoldValue(state);
  return state;
}

/**
 * Recalcula sólo el incremento de fase desde `speed`, sin tocar la fase, el
 * retardo ni la rampa en curso: un cambio de patch a mitad de nota retunea la
 * velocidad sin discontinuidad (RF-24), igual que `setOperatorFrequency` en
 * `tuneVoice`.
 */
export function tuneLfoRate(state: LfoState, spec: LfoSpec, sampleRate: number): void {
  state.increment = frequencyToIncrement(lfoFrequencyHz(spec.speed), sampleRate);
}

/**
 * Arranca el LFO para una nota nueva. El retardo y la rampa de entrada
 * siempre se reinician —cada nota vuelve a esperar su propio retardo (RF-18)—,
 * pero la fase sólo se reinicia si `spec.sync` está activo (RF-19): dos notas
 * disparadas en instantes distintos arrancan en la misma fase con sync, y en
 * fases distintas sin él, porque entonces la fase sigue corriendo libre desde
 * donde estaba. La semilla de sample & hold viaja con la fase: reiniciarla
 * junto con ella es lo que hace que, con sync, dos notas también repitan la
 * misma secuencia de valores sostenidos; sin sync, sigue la que ya traía.
 */
export function startLfo(state: LfoState, spec: LfoSpec, sampleRate: number): void {
  tuneLfoRate(state, spec, sampleRate);

  if (spec.sync) {
    state.phase = 0;
    state.rngState = LFO_RNG_SEED;
    reseedHoldValue(state);
  }

  const delaySeconds = lfoDelaySeconds(spec.delay);
  state.delayFramesRemaining = delaySeconds * sampleRate;
  state.fadeIn = state.delayFramesRemaining > 0 ? 0 : 1;
  state.fadeInIncrement = 1 / (LFO_FADE_IN_SECONDS * sampleRate);
}

function unitPhase(phase: number): number {
  return (phase >>> 0) * PHASE_TO_UNIT;
}

/** Triangular: -1 en t=0, +1 en t=0.5, de vuelta a -1 en t=1 (RF-18). */
function triangleValue(t: number): number {
  return t < 0.5 ? 4 * t - 1 : 3 - 4 * t;
}

/** Diente ascendente: rampa de -1 a 1 y salto de vuelta a -1 (RF-18). */
function sawUpValue(t: number): number {
  return 2 * t - 1;
}

/** Diente descendente: rampa de 1 a -1 y salto de vuelta a 1 (RF-18). */
function sawDownValue(t: number): number {
  return 1 - 2 * t;
}

/** Cuadrada, ciclo de trabajo 50% (RF-18). */
function squareValue(t: number): number {
  return t < 0.5 ? 1 : -1;
}

/** xorshift32: un paso del generador, siempre distinto de cero (RNF-3). */
function nextRandomState(state: number): number {
  let x = state | 0;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x | 0;
}

/** Estado del generador a valor bipolar en [-1, 1). */
function randomBipolar(state: number): number {
  return state / 0x8000_0000;
}

/**
 * Sortea el valor sostenido inicial de sample & hold desde `rngState`. Sin
 * esto, el primer ciclo de cada voz (o el primero tras un reinicio por sync)
 * sostendría el `holdValue` de fábrica, 0, en lugar de un valor sorteado como
 * cualquier otro ciclo (RNF-3): el criterio de aceptación "las seis formas
 * producen la señal esperada" no distingue un primer ciclo especial.
 */
function reseedHoldValue(state: LfoState): void {
  state.rngState = nextRandomState(state.rngState);
  state.holdValue = randomBipolar(state.rngState);
}

/**
 * Avanza el LFO una muestra y devuelve su valor bipolar, ya escalado por la
 * rampa de entrada (RF-18). El valor de la forma se lee en la fase vigente
 * antes de avanzarla, igual que `advanceOperator`.
 *
 * Sample & hold sortea un valor nuevo cada vez que la fase da la vuelta —el
 * mismo criterio de "un ciclo, un valor" que las demás formas recorren en un
 * ciclo— y lo sostiene mientras tanto; el generador es determinista (RNF-3),
 * no `Math.random()`.
 */
export function advanceLfo(state: LfoState, wave: LfoWave): number {
  let value: number;
  if (wave === 'sine') {
    value = readWavetable(SINE_TABLE, state.phase);
  } else if (wave === 'triangle') {
    value = triangleValue(unitPhase(state.phase));
  } else if (wave === 'saw-up') {
    value = sawUpValue(unitPhase(state.phase));
  } else if (wave === 'saw-down') {
    value = sawDownValue(unitPhase(state.phase));
  } else if (wave === 'square') {
    value = squareValue(unitPhase(state.phase));
  } else if (wave === 'sample-hold') {
    value = state.holdValue;
  } else {
    // Cualquier valor que no sea una de las seis formas válidas sólo puede
    // llegar sorteando la validación del patch en el límite del servidor
    // (AGENTS.md): cae a senoidal, la forma neutra, en lugar de heredar en
    // silencio el comportamiento de sample & hold, el más distinto de los
    // seis y el que menos se parece a "no hacer nada".
    value = readWavetable(SINE_TABLE, state.phase);
  }

  const previousUnsigned = state.phase >>> 0;
  state.phase = (state.phase + state.increment) | 0;

  if ((state.phase >>> 0) < previousUnsigned) {
    state.rngState = nextRandomState(state.rngState);
    state.holdValue = randomBipolar(state.rngState);
  }

  if (state.delayFramesRemaining > 0) {
    state.delayFramesRemaining -= 1;
  } else if (state.fadeIn < 1) {
    state.fadeIn = Math.min(1, state.fadeIn + state.fadeInIncrement);
  }

  return value * state.fadeIn;
}

/**
 * Factor multiplicativo de afinación por modulación de tono del LFO (RF-18,
 * RF-20): profundidad del patch (0–99) por sensibilidad global a la voz
 * (0–7), igual convención lineal por unidad que `envelopeRateScalingBonus` y
 * `velocityLevelSteps` (scaling.ts). En 1 sin desviación, igual que
 * `pitchEnvelopeFactor` en su centro — se combinan multiplicando los dos
 * factores, no sumando cents, porque cada uno ya es un factor de octava.
 */
export function lfoPitchRatio(lfoValue: number, depth: number, sens: number): number {
  const clampedDepth = clampToRange(depth, MAX_LFO_DEPTH);
  const clampedSens = clampToRange(sens, MAX_PITCH_MOD_SENS);
  const amount = (clampedDepth / MAX_LFO_DEPTH) * (clampedSens / MAX_PITCH_MOD_SENS);
  if (amount === 0) return 1;

  const cents = amount * lfoValue * LFO_PITCH_MOD_MAX_CENTS;
  return 2 ** (cents / CENTS_PER_OCTAVE);
}

/**
 * Ganancia multiplicativa de amplitud por modulación del LFO (RF-17, RF-18):
 * profundidad del patch (0–99) por sensibilidad del operador (0–3). Unipolar
 * y acotada a [1 - amount, 1]: el LFO sólo atenúa, nunca amplifica por encima
 * de la ganancia ya calculada por `operatorGain` — el trémolo del instrumento
 * de referencia reduce el nivel, no lo excede.
 */
export function lfoAmplitudeGain(lfoValue: number, depth: number, sens: number): number {
  const clampedDepth = clampToRange(depth, MAX_LFO_DEPTH);
  const clampedSens = clampToRange(sens, MAX_AMPLITUDE_MOD_SENS);
  const amount = (clampedDepth / MAX_LFO_DEPTH) * (clampedSens / MAX_AMPLITUDE_MOD_SENS);
  if (amount === 0) return 1;

  const unipolar = (lfoValue + 1) * 0.5;
  return 1 - amount * (1 - unipolar);
}
