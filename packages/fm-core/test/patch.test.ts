import { describe, expect, it } from 'vitest';
import {
  createDefaultPatch,
  OPERATOR_COUNT,
  PATCH_VERSION,
  PITCH_ENVELOPE_CENTER,
  type Operator,
  type Stages
} from '../src/index';

const inRange = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

const stagesInRange = (stages: Stages) => stages.every((value) => inRange(value, 0, 99));

/**
 * Comprobación de rangos del SPEC §4.1. No es el esquema de validación —ese
 * llega con su propia historia—, es la garantía de que el valor con el que
 * arrancan los tests y el editor está dentro de lo que el motor admite.
 */
function expectOperatorInRange(operator: Operator) {
  expect(inRange(operator.coarse, 0, 31)).toBe(true);
  expect(inRange(operator.fine, 0, 99)).toBe(true);
  expect(inRange(operator.detune, -7, 7)).toBe(true);
  expect(inRange(operator.outputLevel, 0, 99)).toBe(true);
  expect(stagesInRange(operator.envelope.rates)).toBe(true);
  expect(stagesInRange(operator.envelope.levels)).toBe(true);
  expect(inRange(operator.levelScaling.breakpoint, 0, 127)).toBe(true);
  expect(inRange(operator.levelScaling.leftDepth, 0, 99)).toBe(true);
  expect(inRange(operator.levelScaling.rightDepth, 0, 99)).toBe(true);
  expect(inRange(operator.rateScaling, 0, 7)).toBe(true);
  expect(inRange(operator.velocitySens, 0, 7)).toBe(true);
  expect(inRange(operator.amplitudeModSens, 0, 3)).toBe(true);
}

describe('createDefaultPatch', () => {
  it('produce un patch dentro de los rangos del SPEC §4.1', () => {
    const patch = createDefaultPatch();

    expect(patch.version).toBe(PATCH_VERSION);
    expect(inRange(patch.algorithm, 1, 32)).toBe(true);
    expect(inRange(patch.feedback, 0, 7)).toBe(true);
    expect(patch.operators).toHaveLength(OPERATOR_COUNT);
    expect(stagesInRange(patch.pitchEnvelope.rates)).toBe(true);
    expect(stagesInRange(patch.pitchEnvelope.levels)).toBe(true);
    expect(inRange(patch.lfo.speed, 0, 99)).toBe(true);
    expect(inRange(patch.lfo.delay, 0, 99)).toBe(true);
    expect(inRange(patch.lfo.pitchModDepth, 0, 99)).toBe(true);
    expect(inRange(patch.lfo.amplitudeModDepth, 0, 99)).toBe(true);
    expect(inRange(patch.lfo.pitchModSens, 0, 7)).toBe(true);

    for (const operator of patch.operators) {
      expectOperatorInRange(operator);
    }
  });

  it('deja la envolvente de tono en el centro, sin desviación de afinación', () => {
    const patch = createDefaultPatch();

    expect(patch.pitchEnvelope.levels).toEqual([
      PITCH_ENVELOPE_CENTER,
      PITCH_ENVELOPE_CENTER,
      PITCH_ENVELOPE_CENTER,
      PITCH_ENVELOPE_CENTER
    ]);
  });

  it('deja sonando sólo al operador 1, como la voz de inicialización', () => {
    const patch = createDefaultPatch();
    const levels = patch.operators.map((operator) => operator.outputLevel);

    expect(levels).toEqual([99, 0, 0, 0, 0, 0]);
  });

  it('devuelve una instancia nueva en cada llamada', () => {
    const first = createDefaultPatch();
    const second = createDefaultPatch();

    first.operators[0].outputLevel = 0;
    first.name = 'MUTADO';

    expect(second.operators[0].outputLevel).toBe(99);
    expect(second.name).toBe('INIT VOICE');
  });
});
