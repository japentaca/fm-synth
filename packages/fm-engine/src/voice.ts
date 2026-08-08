import { OPERATOR_COUNT, type Patch } from '@fm/core';
import {
  advanceEnvelope,
  createEnvelopeState,
  isEnvelopeFinished,
  releaseEnvelope,
  startEnvelope,
  type EnvelopeState
} from './envelope';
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
  /** Envolvente por operador (RF-6). Se reserva con la voz, nunca en el render. */
  readonly envelopes: EnvelopeState[];
}

export function createVoice(): Voice {
  const operators: OperatorState[] = [];
  const envelopes: EnvelopeState[] = [];
  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    operators.push(createOperatorState());
    envelopes.push(createEnvelopeState());
  }

  return {
    note: 0,
    active: false,
    startedAt: 0,
    operators,
    gains: new Float32Array(OPERATOR_COUNT),
    envelopes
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

  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    startEnvelope(voice.envelopes[i], patch.operators[i].envelope, sampleRate);
  }

  tuneVoice(voice, patch, sampleRate);
}

/**
 * Suelta la nota: las envolventes pasan a la etapa de liberación desde el nivel
 * en que estén (RF-7). La voz sigue sonando hasta que la cola termina, y se
 * apaga sola en `renderVoiceInto`. Cortarla acá produciría el click que RF-9
 * prohíbe.
 */
export function releaseVoice(voice: Voice, patch: Patch, sampleRate: number): void {
  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    releaseEnvelope(voice.envelopes[i], patch.operators[i].envelope, sampleRate);
  }
}

/**
 * Una voz termina cuando ninguno de sus operadores puede volver a aportar
 * señal: todas las envolventes agotaron la etapa de liberación y cada operador
 * está mudo o llegó a silencio.
 *
 * Un patch con nivel 4 distinto de cero mantiene la voz sonando tras soltar la
 * tecla; es el comportamiento del instrumento de referencia (RF-8), y quien lo
 * acota es el robo de voces (RF-21), no la envolvente.
 */
function isVoiceFinished(voice: Voice): boolean {
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    const envelope = voice.envelopes[op];
    if (!isEnvelopeFinished(envelope)) return false;
    if (voice.gains[op] !== 0 && envelope.level > 0) return false;
  }

  return true;
}

/**
 * Suma la voz en el bloque de salida.
 *
 * Mezcla provisional: todos los operadores suenan como portadores en paralelo,
 * porque el enrutamiento entre ellos lo define la topología (RF-11), que llega
 * en su propia historia. Con el patch por defecto sólo el operador 1 tiene
 * nivel, así que la salida es una sinusoide pura.
 *
 * El patch llega por parámetro y no se copia en la voz: las transiciones de
 * etapa leen los niveles y velocidades vigentes, sin una segunda representación
 * que pueda divergir (RF-30).
 *
 * Todos los operadores avanzan fase y envolvente, tengan ganancia o no: si
 * cualquiera de las dos se congelara mientras el operador está mudo, al subirle
 * el nivel entraría desde un estado viejo y produciría un salto.
 */
export function renderVoiceInto(
  voice: Voice,
  patch: Patch,
  sampleRate: number,
  output: Float32Array
): void {
  const { operators, gains, envelopes } = voice;

  for (let i = 0; i < output.length; i += 1) {
    let sample = 0;

    for (let op = 0; op < OPERATOR_COUNT; op += 1) {
      const envelope = advanceEnvelope(envelopes[op], patch.operators[op].envelope, sampleRate);
      sample += advanceOperator(operators[op]) * gains[op] * envelope;
    }

    output[i] += sample;
  }

  if (isVoiceFinished(voice)) {
    voice.active = false;
  }
}
