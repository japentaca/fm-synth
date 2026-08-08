import { OPERATOR_COUNT, type Patch } from '@fm/core';
import { noteToFrequency, operatorFrequency } from './frequency';
import { outputLevelToGain } from './level';
import {
  advanceOperator,
  createOperatorState,
  resetOperatorPhase,
  setOperatorFrequency,
  type OperatorState
} from './operator';

export interface Voice {
  note: number;
  active: boolean;
  /**
   * Orden de disparo. Todavía no se usa: la política de robo de voces (RF-21)
   * llega con la polifonía.
   */
  startedAt: number;
  readonly operators: OperatorState[];
  /** Ganancia por operador, recalculada al afinar la voz. */
  readonly gains: Float32Array;
}

export function createVoice(): Voice {
  const operators: OperatorState[] = [];
  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    operators.push(createOperatorState());
  }

  return {
    note: 0,
    active: false,
    startedAt: 0,
    operators,
    gains: new Float32Array(OPERATOR_COUNT)
  };
}

/**
 * Recalcula incrementos de fase y ganancias desde el patch. La transposición es
 * de la voz entera y se aplica antes de la frecuencia de cada operador.
 */
export function tuneVoice(voice: Voice, patch: Patch, sampleRate: number): void {
  const noteFrequency = noteToFrequency(voice.note, patch.transpose);

  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    const operator = patch.operators[i];

    setOperatorFrequency(
      voice.operators[i],
      operatorFrequency(operator, noteFrequency),
      sampleRate
    );
    voice.gains[i] = operator.enabled ? outputLevelToGain(operator.outputLevel) : 0;
  }
}

/**
 * Arranca la voz.
 *
 * Con `oscillatorSync` activo las fases vuelven a cero en cada note-on, y dos
 * disparos del mismo patch producen exactamente la misma señal. Sin sync las
 * fases corren libres y el timbre del ataque varía entre notas: los dos
 * comportamientos son los del instrumento de referencia, y los bancos SysEx
 * traen patches de ambos tipos.
 */
export function startVoice(
  voice: Voice,
  patch: Patch,
  note: number,
  sampleRate: number,
  startedAt: number
): void {
  voice.note = note;
  voice.active = true;
  voice.startedAt = startedAt;

  if (patch.oscillatorSync) {
    for (const operator of voice.operators) {
      resetOperatorPhase(operator);
    }
  }

  tuneVoice(voice, patch, sampleRate);
}

export function stopVoice(voice: Voice): void {
  // Corte inmediato. La liberación por envolvente —y con ella la ausencia de
  // clicks (RF-9, RF-24)— llega con la historia 3.
  voice.active = false;
}

/**
 * Suma la voz en el bloque de salida.
 *
 * Mezcla provisional: todos los operadores suenan como portadores en paralelo,
 * porque el enrutamiento entre ellos lo define la topología (RF-11), que llega
 * en su propia historia. Con el patch por defecto sólo el operador 1 tiene
 * nivel, así que la salida es una sinusoide pura.
 *
 * Todos los operadores avanzan su fase, tengan ganancia o no: si una fase se
 * congelara mientras el operador está mudo, al subirle el nivel entraría desde
 * una fase vieja y produciría un salto.
 */
export function renderVoiceInto(voice: Voice, output: Float32Array): void {
  const { operators, gains } = voice;

  for (let i = 0; i < output.length; i += 1) {
    let sample = 0;

    for (let op = 0; op < OPERATOR_COUNT; op += 1) {
      sample += advanceOperator(operators[op]) * gains[op];
    }

    output[i] += sample;
  }
}
