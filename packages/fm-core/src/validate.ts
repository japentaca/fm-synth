/**
 * Validación del esquema del patch — SPEC §4.1, §7.7, RF-31.
 *
 * Único módulo de validación: lo usa tanto el editor (cliente) como la API de
 * la biblioteca (servidor). Un patch inválido que alcance el motor produce
 * valores no numéricos y silencio irrecuperable sin recarga, así que la
 * comprobación ocurre acá, no en cada llamador por separado.
 */

import { OPERATOR_COUNT, PATCH_VERSION } from './patch';
import type { Curve, LfoWave } from './patch';

export interface ValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

const CURVES: readonly Curve[] = ['lin-', 'exp-', 'exp+', 'lin+'];
const LFO_WAVES: readonly LfoWave[] = [
  'triangle',
  'saw-down',
  'saw-up',
  'square',
  'sine',
  'sample-hold'
];

/** Nombre de voz DX7: hasta 10 caracteres (formato SysEx, §3.9). */
const MAX_NAME_LENGTH = 10;

/** Transposición: dos octavas en cada sentido (RT y sysex.ts: raw 0..48 centrado en 24). */
const TRANSPOSE_MIN = -24;
const TRANSPOSE_MAX = 24;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function checkIntRange(
  errors: string[],
  path: string,
  value: unknown,
  min: number,
  max: number
): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    errors.push(`${path}: se esperaba un entero entre ${min} y ${max}, se recibió ${JSON.stringify(value)}`);
  }
}

function checkBoolean(errors: string[], path: string, value: unknown): void {
  if (typeof value !== 'boolean') {
    errors.push(`${path}: se esperaba boolean, se recibió ${JSON.stringify(value)}`);
  }
}

function checkStages(errors: string[], path: string, value: unknown): void {
  if (!Array.isArray(value) || value.length !== 4) {
    errors.push(`${path}: se esperaba un arreglo de 4 elementos, se recibió ${JSON.stringify(value)}`);
    return;
  }
  for (let i = 0; i < value.length; i += 1) {
    checkIntRange(errors, `${path}[${i}]`, value[i], 0, 99);
  }
}

function checkEnvelope(errors: string[], path: string, value: unknown): void {
  if (!isPlainObject(value)) {
    errors.push(`${path}: se esperaba un objeto`);
    return;
  }
  checkStages(errors, `${path}.rates`, value['rates']);
  checkStages(errors, `${path}.levels`, value['levels']);
}

function checkCurve(errors: string[], path: string, value: unknown): void {
  if (typeof value !== 'string' || !CURVES.includes(value as Curve)) {
    errors.push(`${path}: se esperaba una de ${CURVES.join(', ')}, se recibió ${JSON.stringify(value)}`);
  }
}

function checkLevelScaling(errors: string[], path: string, value: unknown): void {
  if (!isPlainObject(value)) {
    errors.push(`${path}: se esperaba un objeto`);
    return;
  }
  checkIntRange(errors, `${path}.breakpoint`, value['breakpoint'], 0, 127);
  checkCurve(errors, `${path}.leftCurve`, value['leftCurve']);
  checkIntRange(errors, `${path}.leftDepth`, value['leftDepth'], 0, 99);
  checkCurve(errors, `${path}.rightCurve`, value['rightCurve']);
  checkIntRange(errors, `${path}.rightDepth`, value['rightDepth'], 0, 99);
}

function checkOperator(errors: string[], path: string, value: unknown): void {
  if (!isPlainObject(value)) {
    errors.push(`${path}: se esperaba un objeto`);
    return;
  }
  checkBoolean(errors, `${path}.enabled`, value['enabled']);
  if (value['mode'] !== 'ratio' && value['mode'] !== 'fixed') {
    errors.push(`${path}.mode: se esperaba 'ratio' o 'fixed', se recibió ${JSON.stringify(value['mode'])}`);
  }
  checkIntRange(errors, `${path}.coarse`, value['coarse'], 0, 31);
  checkIntRange(errors, `${path}.fine`, value['fine'], 0, 99);
  checkIntRange(errors, `${path}.detune`, value['detune'], -7, 7);
  checkIntRange(errors, `${path}.outputLevel`, value['outputLevel'], 0, 99);
  checkEnvelope(errors, `${path}.envelope`, value['envelope']);
  checkLevelScaling(errors, `${path}.levelScaling`, value['levelScaling']);
  checkIntRange(errors, `${path}.rateScaling`, value['rateScaling'], 0, 7);
  checkIntRange(errors, `${path}.velocitySens`, value['velocitySens'], 0, 7);
  checkIntRange(errors, `${path}.amplitudeModSens`, value['amplitudeModSens'], 0, 3);
}

function checkLfo(errors: string[], path: string, value: unknown): void {
  if (!isPlainObject(value)) {
    errors.push(`${path}: se esperaba un objeto`);
    return;
  }
  checkIntRange(errors, `${path}.speed`, value['speed'], 0, 99);
  checkIntRange(errors, `${path}.delay`, value['delay'], 0, 99);
  checkIntRange(errors, `${path}.pitchModDepth`, value['pitchModDepth'], 0, 99);
  checkIntRange(errors, `${path}.amplitudeModDepth`, value['amplitudeModDepth'], 0, 99);
  if (typeof value['wave'] !== 'string' || !LFO_WAVES.includes(value['wave'] as LfoWave)) {
    errors.push(`${path}.wave: se esperaba una de ${LFO_WAVES.join(', ')}, se recibió ${JSON.stringify(value['wave'])}`);
  }
  checkBoolean(errors, `${path}.sync`, value['sync']);
  checkIntRange(errors, `${path}.pitchModSens`, value['pitchModSens'], 0, 7);
}

/**
 * Valida un valor arbitrario (típicamente `JSON.parse` de una request) contra
 * el esquema de `Patch`. No lanza: junta todos los errores encontrados en vez
 * de detenerse en el primero, para que el llamador pueda reportarlos todos.
 */
export function validatePatch(value: unknown): ValidationResult {
  const errors: string[] = [];

  if (!isPlainObject(value)) {
    return { valid: false, errors: ['patch: se esperaba un objeto'] };
  }

  if (value['version'] !== PATCH_VERSION) {
    errors.push(`version: se esperaba ${PATCH_VERSION}, se recibió ${JSON.stringify(value['version'])}`);
  }

  if (
    typeof value['name'] !== 'string' ||
    value['name'].length === 0 ||
    value['name'].length > MAX_NAME_LENGTH
  ) {
    errors.push(`name: se esperaba texto de 1 a ${MAX_NAME_LENGTH} caracteres`);
  }

  checkIntRange(errors, 'algorithm', value['algorithm'], 1, 32);
  checkIntRange(errors, 'feedback', value['feedback'], 0, 7);
  checkIntRange(errors, 'transpose', value['transpose'], TRANSPOSE_MIN, TRANSPOSE_MAX);
  checkBoolean(errors, 'oscillatorSync', value['oscillatorSync']);
  checkEnvelope(errors, 'pitchEnvelope', value['pitchEnvelope']);
  checkLfo(errors, 'lfo', value['lfo']);

  const operators = value['operators'];
  if (!Array.isArray(operators) || operators.length !== OPERATOR_COUNT) {
    errors.push(`operators: se esperaba un arreglo de ${OPERATOR_COUNT} elementos, se recibió ${JSON.stringify(operators)}`);
  } else {
    for (let i = 0; i < operators.length; i += 1) {
      checkOperator(errors, `operators[${i}]`, operators[i]);
    }
  }

  return { valid: errors.length === 0, errors };
}
