import { frequencyToIncrement } from './frequency';
import { readWavetable, SINE_TABLE } from './wavetable';

/**
 * Un operador: un oscilador sinusoidal con acumulador de fase Q32 (RF-1, AD-6).
 * Los seis son idénticos; lo que los distingue es el patch.
 */
export interface OperatorState {
  /** Fase en Q32. Entero de 32 bits con signo: el desbordamiento es el wrap. */
  phase: number;
  /** Incremento de fase por muestra, en Q32. */
  increment: number;
}

export function createOperatorState(): OperatorState {
  return { phase: 0, increment: 0 };
}

/**
 * Fases Q32 por radián: la escala fija entre el índice de modulación estándar
 * de PM/FM (en radianes, el argumento de las funciones de Bessel) y el
 * `phaseOffset` que espera `advanceOperator`. Un desplazamiento de fase de
 * `2π` radianes es una vuelta completa de la tabla, es decir `2^32` en Q32.
 */
export const Q32_PER_RADIAN = 0x1_0000_0000 / (2 * Math.PI);

export function resetOperatorPhase(state: OperatorState): void {
  state.phase = 0;
}

export function setOperatorFrequency(
  state: OperatorState,
  frequencyHz: number,
  sampleRate: number
): void {
  state.increment = frequencyToIncrement(frequencyHz, sampleRate);
}

/**
 * Devuelve la muestra en `fase + phaseOffset` y avanza el acumulador.
 *
 * El desplazamiento se suma al índice de fase en el momento de leer la tabla y
 * no toca el acumulador: es modulación de fase, no de frecuencia (RF-2, AD-7).
 * Una modulación que entrara al acumulador se integraría y desviaría la
 * afinación bajo envolventes profundas.
 */
export function advanceOperator(state: OperatorState, phaseOffset = 0): number {
  const sample = readWavetable(SINE_TABLE, (state.phase + phaseOffset) | 0);
  state.phase = (state.phase + state.increment) | 0;
  return sample;
}
