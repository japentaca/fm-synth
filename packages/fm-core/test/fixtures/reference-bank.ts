/**
 * Las 32 voces del banco de referencia (RF-35, §7.3): un fixture GENERADO,
 * no un archivo de terceros. Determinista — nada de `Math.random` — para que
 * el banco se pueda reconstruir byte a byte desde este módulo.
 *
 * Las voces 0-3 llevan los campos empaquetados por byte (curvas, modo,
 * detune/rate-scaling, AMS/KVS, feedback/oscillatorSync, LFO) a sus cuatro
 * combinaciones extremas, exhaustivamente. Las voces 4-31 barren el resto del
 * rango con una fórmula determinista por índice, para variedad realista sin
 * repetir siempre los mismos valores.
 *
 * El nivel de salida de todo operador se mantiene bajo (15-54 sobre 0-99): no
 * es un campo empaquetado, así que no necesita tocar su extremo, y mantenerlo
 * bajo es lo que deja a las 32 voces dentro de RNF-2 bajo el mezclado
 * provisional del motor —todos los operadores como portadores en paralelo—,
 * vigente hasta que la historia de topologías conecte el enrutamiento real.
 */

import { OPERATOR_COUNT, SYSEX_BANK_VOICES, type Curve, type LfoWave, type Operator, type Patch } from '../../src/index';

const CURVES: readonly Curve[] = ['lin-', 'exp-', 'exp+', 'lin+'];
const LFO_WAVES: readonly LfoWave[] = [
  'triangle',
  'saw-down',
  'saw-up',
  'square',
  'sine',
  'sample-hold'
];

interface ExtremeSpec {
  mode: 'ratio' | 'fixed';
  coarse: number;
  detune: number;
  rateScaling: number;
  amplitudeModSens: number;
  velocitySens: number;
  leftCurve: Curve;
  rightCurve: Curve;
  breakpoint: number; // nota MIDI ya convertida
  algorithm: number;
  feedback: number;
  oscillatorSync: boolean;
  transpose: number;
  lfoWave: LfoWave;
  lfoSync: boolean;
  lfoPitchModSens: number;
}

const EXTREME_VOICES: readonly ExtremeSpec[] = [
  {
    // Extremo alto de todo lo binario/escalar y 'lin+' de ambos lados.
    mode: 'fixed',
    coarse: 31,
    detune: 7,
    rateScaling: 7,
    amplitudeModSens: 3,
    velocitySens: 7,
    leftCurve: 'lin+',
    rightCurve: 'lin+',
    breakpoint: 120, // raw 99
    algorithm: 1,
    feedback: 7,
    oscillatorSync: true,
    transpose: 24, // raw 48
    lfoWave: 'sample-hold',
    lfoSync: true,
    lfoPitchModSens: 7
  },
  {
    // Extremo bajo simétrico, 'lin-' de ambos lados.
    mode: 'ratio',
    coarse: 0,
    detune: -7,
    rateScaling: 0,
    amplitudeModSens: 0,
    velocitySens: 0,
    leftCurve: 'lin-',
    rightCurve: 'lin-',
    breakpoint: 21, // raw 0
    algorithm: 2,
    feedback: 0,
    oscillatorSync: false,
    transpose: -24, // raw 0
    lfoWave: 'triangle',
    lfoSync: false,
    lfoPitchModSens: 0
  },
  {
    // Las dos combinaciones de curva que las voces 0-1 no cubren.
    mode: 'ratio',
    coarse: 16,
    detune: 3,
    rateScaling: 4,
    amplitudeModSens: 1,
    velocitySens: 3,
    leftCurve: 'exp-',
    rightCurve: 'exp+',
    breakpoint: 60,
    algorithm: 3,
    feedback: 3,
    oscillatorSync: true,
    transpose: 0,
    lfoWave: 'saw-down',
    lfoSync: false,
    lfoPitchModSens: 4
  },
  {
    mode: 'fixed',
    coarse: 8,
    detune: -3,
    rateScaling: 2,
    amplitudeModSens: 2,
    velocitySens: 5,
    leftCurve: 'exp+',
    rightCurve: 'exp-',
    breakpoint: 90,
    algorithm: 4,
    feedback: 5,
    oscillatorSync: false,
    transpose: 12,
    lfoWave: 'saw-up',
    lfoSync: true,
    lfoPitchModSens: 2
  }
];

function safeOutputLevel(voiceIndex: number, opIndex: number): number {
  return 15 + ((voiceIndex * 5 + opIndex * 9) % 40);
}

function stage4(seedA: number, seedB: number): [number, number, number, number] {
  return [seedA % 100, (seedA + seedB) % 100, (seedA + 2 * seedB) % 100, (seedA + 3 * seedB) % 100];
}

function buildExtremeOperator(spec: ExtremeSpec, voiceIndex: number, opIndex: number): Operator {
  return {
    enabled: true,
    mode: spec.mode,
    coarse: spec.coarse,
    fine: spec.mode === 'fixed' ? 99 : 0,
    detune: spec.detune,
    outputLevel: safeOutputLevel(voiceIndex, opIndex),
    envelope: {
      rates: stage4(20 + opIndex, 7),
      levels: stage4(50 + opIndex, 5)
    },
    levelScaling: {
      breakpoint: spec.breakpoint,
      leftCurve: spec.leftCurve,
      leftDepth: (voiceIndex * 3 + opIndex * 11) % 100,
      rightCurve: spec.rightCurve,
      rightDepth: (voiceIndex * 7 + opIndex * 13) % 100
    },
    rateScaling: spec.rateScaling,
    velocitySens: spec.velocitySens,
    amplitudeModSens: spec.amplitudeModSens
  };
}

function buildExtremeVoice(spec: ExtremeSpec, voiceIndex: number): Patch {
  const operators: Operator[] = [];
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    operators.push(buildExtremeOperator(spec, voiceIndex, op));
  }

  return {
    version: 1,
    name: `REF EXT ${voiceIndex + 1}`,
    algorithm: spec.algorithm,
    feedback: spec.feedback,
    transpose: spec.transpose,
    oscillatorSync: spec.oscillatorSync,
    pitchEnvelope: {
      rates: stage4(60, 6),
      levels: stage4(50, 0)
    },
    lfo: {
      speed: 20 + voiceIndex,
      delay: voiceIndex % 50,
      pitchModDepth: (voiceIndex * 3) % 100,
      amplitudeModDepth: (voiceIndex * 5) % 100,
      wave: spec.lfoWave,
      sync: spec.lfoSync,
      pitchModSens: spec.lfoPitchModSens
    },
    operators: operators as Patch['operators']
  };
}

function buildSweepOperator(voiceIndex: number, opIndex: number): Operator {
  const key = voiceIndex + opIndex;
  return {
    enabled: true,
    mode: key % 2 === 0 ? 'ratio' : 'fixed',
    coarse: (voiceIndex + opIndex * 3) % 32,
    fine: (voiceIndex * 7 + opIndex * 13) % 100,
    detune: -7 + (key % 15),
    outputLevel: safeOutputLevel(voiceIndex, opIndex),
    envelope: {
      rates: stage4(voiceIndex + opIndex, 11),
      levels: stage4(voiceIndex * 2 + opIndex, 9)
    },
    levelScaling: {
      breakpoint: 21 + ((voiceIndex * 3 + opIndex * 5) % 100),
      leftCurve: CURVES[key % 4],
      leftDepth: (voiceIndex * 3 + opIndex * 11) % 100,
      rightCurve: CURVES[(key * 2 + 1) % 4],
      rightDepth: (voiceIndex * 7 + opIndex * 13) % 100
    },
    rateScaling: key % 8,
    velocitySens: (key * 3) % 8,
    amplitudeModSens: key % 4
  };
}

function buildSweepVoice(voiceIndex: number): Patch {
  const operators: Operator[] = [];
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    operators.push(buildSweepOperator(voiceIndex, op));
  }

  return {
    version: 1,
    name: `REF ${voiceIndex + 1}`,
    algorithm: (voiceIndex % 32) + 1,
    feedback: voiceIndex % 8,
    transpose: -24 + (voiceIndex % 49),
    oscillatorSync: voiceIndex % 2 === 0,
    pitchEnvelope: {
      rates: stage4(voiceIndex, 13),
      levels: stage4(voiceIndex * 2, 17)
    },
    lfo: {
      speed: (voiceIndex * 3) % 100,
      delay: (voiceIndex * 7) % 100,
      pitchModDepth: (voiceIndex * 11) % 100,
      amplitudeModDepth: (voiceIndex * 13) % 100,
      wave: LFO_WAVES[voiceIndex % LFO_WAVES.length],
      sync: voiceIndex % 3 === 0,
      pitchModSens: voiceIndex % 8
    },
    operators: operators as Patch['operators']
  };
}

/** Las 32 voces del banco de referencia, en orden. Puro y determinista. */
export function buildReferenceBankVoices(): Patch[] {
  const voices: Patch[] = [];

  for (let i = 0; i < EXTREME_VOICES.length; i += 1) {
    voices.push(buildExtremeVoice(EXTREME_VOICES[i], i));
  }

  for (let i = EXTREME_VOICES.length; i < SYSEX_BANK_VOICES; i += 1) {
    voices.push(buildSweepVoice(i));
  }

  return voices;
}
