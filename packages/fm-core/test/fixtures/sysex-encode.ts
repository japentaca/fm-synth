/**
 * Empaquetador SysEx de banco DX7 — sólo para generar y verificar el fixture
 * de referencia de este test. No es parte de la superficie pública de
 * `@fm/core`: la exportación a SysEx queda fuera de alcance de RF-35 (el
 * SPEC sólo pide importar).
 */

import {
  OPERATOR_COUNT,
  SYSEX_BANK_DATA_BYTES,
  SYSEX_BANK_FORMAT,
  SYSEX_BANK_MESSAGE_BYTES,
  SYSEX_BANK_VOICES,
  SYSEX_MANUFACTURER_ID,
  SYSEX_VOICE_BYTES,
  type Curve,
  type LfoWave,
  type Operator,
  type Patch
} from '../../src/index';

const CURVES: readonly Curve[] = ['lin-', 'exp-', 'exp+', 'lin+'];
const LFO_WAVES: readonly LfoWave[] = [
  'triangle',
  'saw-down',
  'saw-up',
  'square',
  'sine',
  'sample-hold'
];

function curveIndex(curve: Curve): number {
  return CURVES.indexOf(curve);
}

function waveIndex(wave: LfoWave): number {
  return LFO_WAVES.indexOf(wave);
}

function packOperator(operator: Operator, data: Uint8Array, base: number): void {
  data.set(operator.envelope.rates, base);
  data.set(operator.envelope.levels, base + 4);
  data[base + 8] = operator.levelScaling.breakpoint - 21;
  data[base + 9] = operator.levelScaling.leftDepth;
  data[base + 10] = operator.levelScaling.rightDepth;
  data[base + 11] =
    (curveIndex(operator.levelScaling.leftCurve) & 0x3) |
    ((curveIndex(operator.levelScaling.rightCurve) & 0x3) << 2);
  data[base + 12] = (operator.rateScaling & 0x7) | (((operator.detune + 7) & 0xf) << 3);
  data[base + 13] = (operator.amplitudeModSens & 0x3) | ((operator.velocitySens & 0x7) << 2);
  data[base + 14] = operator.outputLevel;
  data[base + 15] = (operator.mode === 'fixed' ? 1 : 0) | ((operator.coarse & 0x1f) << 1);
  data[base + 16] = operator.fine;
}

function packName(name: string, data: Uint8Array, base: number): void {
  const padded = name.slice(0, 10).padEnd(10, ' ');
  for (let i = 0; i < 10; i += 1) {
    data[base + i] = padded.charCodeAt(i) & 0x7f;
  }
}

/** Empaqueta una voz en 128 bytes, empezando en `offset` de `data`. */
export function packVoice(patch: Patch, data: Uint8Array, offset = 0): void {
  const base = offset;

  for (let physicalOp = 0; physicalOp < OPERATOR_COUNT; physicalOp += 1) {
    const blockIndex = OPERATOR_COUNT - 1 - physicalOp;
    packOperator(patch.operators[physicalOp], data, base + blockIndex * 17);
  }

  data.set(patch.pitchEnvelope.rates, base + 102);
  data.set(patch.pitchEnvelope.levels, base + 106);
  data[base + 110] = (patch.algorithm - 1) & 0x1f;
  data[base + 111] = (patch.feedback & 0x7) | ((patch.oscillatorSync ? 1 : 0) << 3);
  data[base + 112] = patch.lfo.speed;
  data[base + 113] = patch.lfo.delay;
  data[base + 114] = patch.lfo.pitchModDepth;
  data[base + 115] = patch.lfo.amplitudeModDepth;
  data[base + 116] =
    ((patch.lfo.sync ? 1 : 0) & 0x1) |
    ((waveIndex(patch.lfo.wave) & 0x7) << 1) |
    ((patch.lfo.pitchModSens & 0x7) << 4);
  data[base + 117] = patch.transpose + 24;
  packName(patch.name, data, base + 118);
}

function computeChecksum(data: Uint8Array): number {
  let sum = 0;
  for (const byte of data) sum += byte;
  return -sum & 0x7f;
}

/** Empaqueta 32 voces en el mensaje SysEx completo (cabecera, datos, checksum, F7). */
export function packBank(patches: readonly Patch[], midiChannel = 0): Uint8Array {
  if (patches.length !== SYSEX_BANK_VOICES) {
    throw new Error(`se esperaban ${SYSEX_BANK_VOICES} voces; se recibieron ${patches.length}`);
  }

  const message = new Uint8Array(SYSEX_BANK_MESSAGE_BYTES);
  message[0] = 0xf0;
  message[1] = SYSEX_MANUFACTURER_ID;
  message[2] = midiChannel & 0x0f;
  message[3] = SYSEX_BANK_FORMAT;
  message[4] = 0x20;
  message[5] = 0x00;

  const data = message.subarray(6, 6 + SYSEX_BANK_DATA_BYTES);
  for (let voice = 0; voice < SYSEX_BANK_VOICES; voice += 1) {
    packVoice(patches[voice], data, voice * SYSEX_VOICE_BYTES);
  }

  message[6 + SYSEX_BANK_DATA_BYTES] = computeChecksum(data);
  message[6 + SYSEX_BANK_DATA_BYTES + 1] = 0xf7;

  return message;
}
