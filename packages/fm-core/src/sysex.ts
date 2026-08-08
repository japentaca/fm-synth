/**
 * Importador de bancos SysEx de 32 voces del DX7 — SPEC §3.9 (RF-35), §4.1.
 *
 * El formato empaqueta 155 parámetros en 128 bytes por voz: la mayoría ocupan
 * un byte entero, pero varios comparten un solo byte entre dos o tres campos.
 * Los desplazamientos de bit de acá reproducen el formato real de Yamaha (no
 * uno inventado), así que el importador sirve para bancos genuinos, no sólo
 * para el fixture que genera su propio test.
 *
 * Los operadores viajan en el banco en orden inverso: el primer bloque de 17
 * bytes es OP6 y el último es OP1. `operators[0]` de `Patch` es OP1 (RF-30 no
 * admite una segunda convención de orden), así que decodificar invierte el
 * bloque al índice.
 */

import { OPERATOR_COUNT, PATCH_VERSION } from './patch';
import type { Curve, LfoWave, Operator, Operators, Patch, Stages } from './patch';

export const SYSEX_MANUFACTURER_ID = 0x43;
export const SYSEX_BANK_FORMAT = 0x09;

export const SYSEX_VOICE_BYTES = 128;
export const SYSEX_BANK_VOICES = 32;
export const SYSEX_BANK_DATA_BYTES = SYSEX_VOICE_BYTES * SYSEX_BANK_VOICES;

const SYSEX_HEADER_BYTES = 6; // F0 43 0g 09 20 00
const SYSEX_TRAILER_BYTES = 2; // checksum, F7
export const SYSEX_BANK_MESSAGE_BYTES =
  SYSEX_HEADER_BYTES + SYSEX_BANK_DATA_BYTES + SYSEX_TRAILER_BYTES;

/** Orden real de las curvas de escalado de nivel en el byte empaquetado. */
const CURVES: readonly Curve[] = ['lin-', 'exp-', 'exp+', 'lin+'];

/** Orden real de las formas de onda del LFO en el byte empaquetado. */
const LFO_WAVES: readonly LfoWave[] = [
  'triangle',
  'saw-down',
  'saw-up',
  'square',
  'sine',
  'sample-hold'
];

/** El punto de quiebre del DX7 es 0–99 con 0 = A-1 (nota MIDI 21). */
const BREAKPOINT_MIDI_OFFSET = 21;

/** El byte de transposición es 0–48; 24 es el centro, sin transposición. */
const TRANSPOSE_CENTER = 24;

/** El byte de detune es 0–14; 7 es el centro, sin desviación. */
const DETUNE_CENTER = 7;

function readStage4(data: Uint8Array, base: number): Stages {
  return [data[base], data[base + 1], data[base + 2], data[base + 3]];
}

function unpackCurve(raw: number, field: string): Curve {
  const curve = CURVES[raw & 0x3];
  if (curve === undefined) {
    throw new Error(`curva de escalado de nivel fuera de rango en ${field}: ${raw}`);
  }
  return curve;
}

/**
 * Un operador ocupa 17 bytes. Los bytes 11, 12, 13 y 15 empaquetan más de un
 * campo cada uno; el resto son un valor por byte.
 */
function unpackOperator(data: Uint8Array, base: number): Operator {
  const leftRightCurves = data[base + 11] & 0xf;
  const detuneRs = data[base + 12] & 0x7f;
  const kvsAms = data[base + 13] & 0x1f;
  const fcoarseMode = data[base + 15] & 0x3f;

  const rateScaling = detuneRs & 0x7;
  const detuneRaw = (detuneRs >> 3) & 0x7f;
  if (detuneRaw > 14) {
    throw new Error(`detune fuera de rango: ${detuneRaw}`);
  }

  const amplitudeModSens = kvsAms & 0x3;
  const velocitySens = (kvsAms >> 2) & 0x7;

  const coarse = (fcoarseMode >> 1) & 0x1f;
  const mode = (fcoarseMode & 0x1) === 0 ? 'ratio' : 'fixed';

  return {
    // El estado on/off por operador es de performance, no de la memoria de
    // voz: el banco no lo trae, así que todo operador importado empieza
    // habilitado.
    enabled: true,
    mode,
    coarse,
    fine: data[base + 16],
    detune: detuneRaw - DETUNE_CENTER,
    outputLevel: data[base + 14],
    envelope: {
      rates: readStage4(data, base),
      levels: readStage4(data, base + 4)
    },
    levelScaling: {
      breakpoint: data[base + 8] + BREAKPOINT_MIDI_OFFSET,
      leftCurve: unpackCurve(leftRightCurves, 'leftCurve'),
      leftDepth: data[base + 9],
      rightCurve: unpackCurve(leftRightCurves >> 2, 'rightCurve'),
      rightDepth: data[base + 10]
    },
    rateScaling,
    velocitySens,
    amplitudeModSens
  };
}

function unpackOperators(data: Uint8Array, base: number): Operators {
  const operators: Operator[] = [];
  for (let physicalOp = 0; physicalOp < OPERATOR_COUNT; physicalOp += 1) {
    const blockIndex = OPERATOR_COUNT - 1 - physicalOp;
    operators.push(unpackOperator(data, base + blockIndex * 17));
  }
  return operators as Operators;
}

function unpackVoiceName(data: Uint8Array, base: number): string {
  let name = '';
  for (let i = 0; i < 10; i += 1) {
    name += String.fromCharCode(data[base + i] & 0x7f);
  }
  return name.trimEnd();
}

/**
 * Decodifica una voz de 128 bytes en `data`, empezando en `offset`.
 * `data` es el bloque de 4096 bytes de datos del banco, no el mensaje SysEx
 * completo (que además trae cabecera, checksum y F7).
 */
export function unpackVoice(data: Uint8Array, offset = 0): Patch {
  if (data.length - offset < SYSEX_VOICE_BYTES) {
    throw new Error(
      `faltan bytes para decodificar la voz: se necesitan ${SYSEX_VOICE_BYTES} desde el offset ${offset}`
    );
  }

  const base = offset;

  const algorithm = (data[base + 110] & 0x1f) + 1;

  const oksFb = data[base + 111] & 0xf;
  const feedback = oksFb & 0x7;
  const oscillatorSync = (oksFb >> 3) === 1;

  const lpmsLfwLks = data[base + 116] & 0x7f;
  const lfoSync = (lpmsLfwLks & 0x1) === 1;
  const waveIndex = (lpmsLfwLks >> 1) & 0x7;
  const wave = LFO_WAVES[waveIndex];
  if (wave === undefined) {
    throw new Error(`forma de onda de LFO fuera de rango: ${waveIndex}`);
  }
  const pitchModSens = lpmsLfwLks >> 4;

  return {
    version: PATCH_VERSION,
    name: unpackVoiceName(data, base + 118),
    algorithm,
    feedback,
    transpose: data[base + 117] - TRANSPOSE_CENTER,
    oscillatorSync,
    pitchEnvelope: {
      rates: readStage4(data, base + 102),
      levels: readStage4(data, base + 106)
    },
    lfo: {
      speed: data[base + 112],
      delay: data[base + 113],
      pitchModDepth: data[base + 114],
      amplitudeModDepth: data[base + 115],
      wave,
      sync: lfoSync,
      pitchModSens
    },
    operators: unpackOperators(data, base)
  };
}

function computeChecksum(data: Uint8Array): number {
  let sum = 0;
  for (const byte of data) sum += byte;
  return -sum & 0x7f;
}

/**
 * Decodifica un mensaje SysEx completo de banco de 32 voces (RF-35):
 * cabecera `F0 43 0g 09 20 00`, 4096 bytes de datos, checksum y `F7`.
 *
 * Rechaza cualquier mensaje mal formado — longitud, cabecera, checksum — en
 * el límite del importador, antes de que un banco corrupto produzca patches
 * silenciosamente incorrectos.
 */
export function parseSysExBank(message: Uint8Array): Patch[] {
  if (message.length !== SYSEX_BANK_MESSAGE_BYTES) {
    throw new Error(
      `el mensaje SysEx debe tener ${SYSEX_BANK_MESSAGE_BYTES} bytes; se recibieron ${message.length}`
    );
  }

  if (
    message[0] !== 0xf0 ||
    message[1] !== SYSEX_MANUFACTURER_ID ||
    (message[2] & 0xf0) !== 0 ||
    message[3] !== SYSEX_BANK_FORMAT ||
    message[4] !== 0x20 ||
    message[5] !== 0x00
  ) {
    throw new Error('cabecera SysEx de banco de 32 voces del DX7 inválida');
  }

  if (message[message.length - 1] !== 0xf7) {
    throw new Error('el mensaje SysEx no termina en F7');
  }

  const data = message.subarray(SYSEX_HEADER_BYTES, SYSEX_HEADER_BYTES + SYSEX_BANK_DATA_BYTES);
  const declaredChecksum = message[SYSEX_HEADER_BYTES + SYSEX_BANK_DATA_BYTES];
  const actualChecksum = computeChecksum(data);
  if (declaredChecksum !== actualChecksum) {
    throw new Error(
      `checksum de banco SysEx inválido: se esperaba ${actualChecksum}, el mensaje trae ${declaredChecksum}`
    );
  }

  const patches: Patch[] = [];
  for (let voice = 0; voice < SYSEX_BANK_VOICES; voice += 1) {
    patches.push(unpackVoice(data, voice * SYSEX_VOICE_BYTES));
  }
  return patches;
}
