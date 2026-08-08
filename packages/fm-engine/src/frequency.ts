import { PITCH_ENVELOPE_CENTER, type Operator } from '@fm/core';
import { MAX_SCALED_LEVEL, scaleOutputLevel } from './level';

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

/**
 * Nivel central de la envolvente de tono, ya en la escala interna (RF-10).
 * Comparte la conversión con las envolventes de amplitud (AD-12) —es lo que
 * permite reusar el código de la envolvente sin una segunda implementación—,
 * pero esa escala no es simétrica alrededor del centro: la tabla de
 * compresión de bajo nivel de `scaleOutputLevel` deja más recorrido interno
 * entre el centro y 0 que entre el centro y 127. `pitchEnvelopeFactor` lo
 * corrige normalizando cada lado por separado.
 */
export const PITCH_ENVELOPE_CENTER_SCALED = scaleOutputLevel(PITCH_ENVELOPE_CENTER);

/**
 * Desviación en cents de cada extremo de la envolvente de tono respecto del
 * centro (RF-10): nivel 0 llega a `-PITCH_ENVELOPE_MAX_CENTS` y nivel 99 a
 * `+PITCH_ENVELOPE_MAX_CENTS`, la misma magnitud a los dos lados aunque
 * `scaleOutputLevel` no sea simétrica — "bipolar respecto del centro" pide
 * los dos extremos a igual distancia, no que la escala interna que se reusa
 * lo sea. El valor exacto se calibra contra el instrumento de referencia
 * cuando haya mediciones, mismo espíritu que `DETUNE_CENTS_PER_STEP`; el
 * orden de magnitud —alrededor de una octava— es el que fija el SPEC.
 */
export const PITCH_ENVELOPE_MAX_CENTS = CENTS_PER_OCTAVE;

/**
 * Factor de afinación de la envolvente de tono a partir del nivel corriente
 * de su `EnvelopeState`, en la escala interna. En el centro el factor es 1:
 * ninguna desviación (RF-10). Por encima del centro sube, por debajo baja —
 * bipolar, sin caso especial, igual que RF-8 no distingue subida de bajada—,
 * y a igual magnitud en los dos extremos: la distancia al centro se
 * normaliza por el recorrido de su propio lado antes de convertirla a cents.
 */
export function pitchEnvelopeFactor(scaledLevel: number): number {
  const distance = scaledLevel - PITCH_ENVELOPE_CENTER_SCALED;
  const span =
    distance < 0 ? PITCH_ENVELOPE_CENTER_SCALED : MAX_SCALED_LEVEL - PITCH_ENVELOPE_CENTER_SCALED;
  const cents = span === 0 ? 0 : (distance / span) * PITCH_ENVELOPE_MAX_CENTS;

  return 2 ** (cents / CENTS_PER_OCTAVE);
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
