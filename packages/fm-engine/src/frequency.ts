import type { Operator } from '@fm/core';

/**
 * De los parámetros del patch a la frecuencia de cada operador, y de ahí al
 * incremento de fase Q32 (RF-3, RF-4).
 */

export const A4_MIDI_NOTE = 69;
export const A4_FREQUENCY = 440;

/** Transposición de la voz entera, centrada en el Do central (±2 octavas). */
export const MAX_TRANSPOSE = 24;

/**
 * Cada paso de detune desplaza la afinación unos pocos cents (RF-4). El valor
 * exacto se calibra contra el instrumento de referencia cuando entren los
 * bancos SysEx; el orden de magnitud y el sentido son los que fija el SPEC.
 */
export const DETUNE_CENTS_PER_STEP = 1.7;

export const CENTS_PER_OCTAVE = 1200;

/** 2^32: la fase da la vuelta entera en un ciclo. */
const PHASE_SCALE = 0x1_0000_0000;

/**
 * Frecuencia de la nota, con la transposición de la voz ya aplicada. El
 * transpose es de la voz, no del operador: se aplica antes de calcular la
 * frecuencia de cada uno.
 */
export function noteToFrequency(note: number, transpose = 0): number {
  return A4_FREQUENCY * 2 ** ((note + transpose - A4_MIDI_NOTE) / 12);
}

/**
 * Múltiplo de la frecuencia de la nota en modo ratio (RF-3).
 *
 * El paso grueso 0 vale 0.5 —media frecuencia de la nota— y el fino escala
 * multiplicativamente: es un porcentaje del grueso, no una centésima absoluta.
 * Con grueso 2 y fino 50 el múltiplo es 3.00, no 2.50, y el máximo del rango es
 * 31 × 1.99 = 61.69. Leerlo como una suma desafina todo patch importado con
 * fino distinto de cero y grueso mayor que uno.
 */
export function ratioFor(coarse: number, fine: number): number {
  const base = coarse === 0 ? 0.5 : coarse;
  return base * (1 + fine / 100);
}

/**
 * Frecuencia absoluta en modo fixed, independiente de la nota: cuatro décadas
 * en escala logarítmica, de 1 Hz a 9.772 kHz (RF-3). El paso grueso elige la
 * década y el fino recorre las centésimas del exponente.
 */
export function fixedFrequency(coarse: number, fine: number): number {
  return 10 ** ((coarse % 4) + fine / 100);
}

/** Factor de afinación del detune, en cents por paso. */
export function detuneFactor(detune: number): number {
  return 2 ** ((detune * DETUNE_CENTS_PER_STEP) / CENTS_PER_OCTAVE);
}

/** Frecuencia final de un operador para una nota ya transpuesta. */
export function operatorFrequency(operator: Operator, noteFrequency: number): number {
  const base =
    operator.mode === 'fixed'
      ? fixedFrequency(operator.coarse, operator.fine)
      : noteFrequency * ratioFor(operator.coarse, operator.fine);

  return base * detuneFactor(operator.detune);
}

/**
 * Incremento de fase por muestra, en Q32. El truncado a 32 bits con signo es
 * deliberado: es la misma aritmética con la que después se acumula la fase.
 */
export function frequencyToIncrement(frequencyHz: number, sampleRate: number): number {
  return Math.round((frequencyHz / sampleRate) * PHASE_SCALE) | 0;
}
