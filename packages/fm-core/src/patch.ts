/**
 * Representación autoritativa del patch — SPEC §4.1.
 *
 * El tipo se declara una sola vez, acá. El editor, el motor, la biblioteca y el
 * importador SysEx hablan de este mismo tipo; no hay copias paralelas que puedan
 * divergir (RF-30). La validación del esquema y el store autoritativo llegan en
 * su propia historia: esto es la forma, no la comprobación.
 */

/** Curva de escalado de nivel por tecla, a cada lado del punto de quiebre. */
export type Curve = 'lin-' | 'exp-' | 'exp+' | 'lin+';

export type LfoWave = 'triangle' | 'saw-down' | 'saw-up' | 'square' | 'sine' | 'sample-hold';

/** Las cuatro etapas de una envolvente rate/level. */
export type Stages = [number, number, number, number];

export interface EnvelopeSpec {
  rates: Stages; // 0..99
  levels: Stages; // 0..99
}

export interface LevelScaling {
  breakpoint: number; // nota MIDI
  leftCurve: Curve;
  leftDepth: number; // 0..99
  rightCurve: Curve;
  rightDepth: number; // 0..99
}

export interface Operator {
  enabled: boolean;
  mode: 'ratio' | 'fixed';
  coarse: number; // 0..31
  fine: number; // 0..99
  detune: number; // -7..7
  outputLevel: number; // 0..99
  envelope: EnvelopeSpec;
  levelScaling: LevelScaling;
  rateScaling: number; // 0..7
  velocitySens: number; // 0..7
  amplitudeModSens: number; // 0..3
}

export interface LfoSpec {
  speed: number; // 0..99
  delay: number; // 0..99
  pitchModDepth: number; // 0..99
  amplitudeModDepth: number; // 0..99
  wave: LfoWave;
  sync: boolean;
  pitchModSens: number; // 0..7
}

export type Operators = [Operator, Operator, Operator, Operator, Operator, Operator];

export interface Patch {
  version: 1;
  name: string;
  algorithm: number; // 1..32
  feedback: number; // 0..7
  transpose: number; // semitonos
  oscillatorSync: boolean;
  pitchEnvelope: EnvelopeSpec;
  lfo: LfoSpec;
  operators: Operators;
}

export const PATCH_VERSION = 1 as const;

export const OPERATOR_COUNT = 6;

/** Centro de la envolvente de tono: nivel sin desviación de afinación (RF-10). */
export const PITCH_ENVELOPE_CENTER = 50;

/**
 * Operador de la voz de inicialización. Sólo el primero tiene nivel de salida:
 * en el algoritmo 1 es el único portador que suena, y los otros cinco quedan
 * como moduladores mudos hasta que el usuario los levante.
 */
export function createDefaultOperator(index: number): Operator {
  return {
    enabled: true,
    mode: 'ratio',
    coarse: 1,
    fine: 0,
    detune: 0,
    outputLevel: index === 0 ? 99 : 0,
    envelope: {
      rates: [99, 99, 99, 99],
      levels: [99, 99, 99, 0]
    },
    levelScaling: {
      breakpoint: 39, // A-1 en el teclado del DX7
      leftCurve: 'lin-',
      leftDepth: 0,
      rightCurve: 'lin-',
      rightDepth: 0
    },
    rateScaling: 0,
    velocitySens: 0,
    amplitudeModSens: 0
  };
}

/**
 * Patch por defecto con el que arrancan los tests y el editor: la voz de
 * inicialización del DX7, que produce una sinusoide pura por el operador 1.
 * Devuelve una instancia nueva en cada llamada — nadie comparte estado con el
 * valor por defecto.
 */
export function createDefaultPatch(): Patch {
  return {
    version: PATCH_VERSION,
    name: 'INIT VOICE',
    algorithm: 1,
    feedback: 0,
    transpose: 0,
    oscillatorSync: true,
    pitchEnvelope: {
      rates: [99, 99, 99, 99],
      levels: [
        PITCH_ENVELOPE_CENTER,
        PITCH_ENVELOPE_CENTER,
        PITCH_ENVELOPE_CENTER,
        PITCH_ENVELOPE_CENTER
      ]
    },
    lfo: {
      speed: 35,
      delay: 0,
      pitchModDepth: 0,
      amplitudeModDepth: 0,
      wave: 'triangle',
      sync: true,
      pitchModSens: 3
    },
    operators: [
      createDefaultOperator(0),
      createDefaultOperator(1),
      createDefaultOperator(2),
      createDefaultOperator(3),
      createDefaultOperator(4),
      createDefaultOperator(5)
    ]
  };
}
