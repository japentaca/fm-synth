import { describe, expect, it } from 'vitest';
import {
  OPERATOR_COUNT,
  parseSysExBank,
  SYSEX_BANK_MESSAGE_BYTES,
  SYSEX_BANK_VOICES,
  type Operator,
  type Patch,
  type Stages
} from '../src/index';
import { packBank } from './fixtures/sysex-encode';
import { buildReferenceBankVoices } from './fixtures/reference-bank';

const inRange = (value: number, min: number, max: number) =>
  Number.isInteger(value) && value >= min && value <= max;

const stagesInRange = (stages: Stages) => stages.every((value) => inRange(value, 0, 99));

/**
 * El esquema de validación compartido llega con su propia historia (ver
 * `patch.test.ts`); esta es la comprobación de rangos del SPEC §4.1 que le
 * corresponde al importador — ningún patch decodificado desde un banco SysEx
 * puede salir de acá fuera de estos límites.
 */
function expectValidOperator(operator: Operator) {
  expect(typeof operator.enabled).toBe('boolean');
  expect(['ratio', 'fixed']).toContain(operator.mode);
  expect(inRange(operator.coarse, 0, 31)).toBe(true);
  expect(inRange(operator.fine, 0, 99)).toBe(true);
  expect(inRange(operator.detune, -7, 7)).toBe(true);
  expect(inRange(operator.outputLevel, 0, 99)).toBe(true);
  expect(stagesInRange(operator.envelope.rates)).toBe(true);
  expect(stagesInRange(operator.envelope.levels)).toBe(true);
  expect(inRange(operator.levelScaling.breakpoint, 21, 120)).toBe(true);
  expect(inRange(operator.levelScaling.leftDepth, 0, 99)).toBe(true);
  expect(inRange(operator.levelScaling.rightDepth, 0, 99)).toBe(true);
  expect(['lin-', 'exp-', 'exp+', 'lin+']).toContain(operator.levelScaling.leftCurve);
  expect(['lin-', 'exp-', 'exp+', 'lin+']).toContain(operator.levelScaling.rightCurve);
  expect(inRange(operator.rateScaling, 0, 7)).toBe(true);
  expect(inRange(operator.velocitySens, 0, 7)).toBe(true);
  expect(inRange(operator.amplitudeModSens, 0, 3)).toBe(true);
}

function expectValidPatch(patch: Patch) {
  expect(patch.version).toBe(1);
  expect(typeof patch.name).toBe('string');
  expect(inRange(patch.algorithm, 1, 32)).toBe(true);
  expect(inRange(patch.feedback, 0, 7)).toBe(true);
  expect(typeof patch.oscillatorSync).toBe('boolean');
  expect(stagesInRange(patch.pitchEnvelope.rates)).toBe(true);
  expect(stagesInRange(patch.pitchEnvelope.levels)).toBe(true);
  expect(inRange(patch.lfo.speed, 0, 99)).toBe(true);
  expect(inRange(patch.lfo.delay, 0, 99)).toBe(true);
  expect(inRange(patch.lfo.pitchModDepth, 0, 99)).toBe(true);
  expect(inRange(patch.lfo.amplitudeModDepth, 0, 99)).toBe(true);
  expect(['triangle', 'saw-down', 'saw-up', 'square', 'sine', 'sample-hold']).toContain(
    patch.lfo.wave
  );
  expect(typeof patch.lfo.sync).toBe('boolean');
  expect(inRange(patch.lfo.pitchModSens, 0, 7)).toBe(true);
  expect(patch.operators).toHaveLength(OPERATOR_COUNT);

  for (const operator of patch.operators) {
    expectValidOperator(operator);
  }
}

describe('banco de referencia SysEx (§7.3)', () => {
  it('buildReferenceBankVoices es determinista: el banco se reconstruye byte a byte', () => {
    const first = packBank(buildReferenceBankVoices());
    const second = packBank(buildReferenceBankVoices());

    expect(first).toEqual(second);
  });

  it('el banco generado tiene el tamaño de mensaje SysEx correcto', () => {
    const message = packBank(buildReferenceBankVoices());
    expect(message.length).toBe(SYSEX_BANK_MESSAGE_BYTES);
  });

  it('importa las 32 voces completas y todas satisfacen el esquema de rangos del SPEC §4.1', () => {
    const message = packBank(buildReferenceBankVoices());
    const patches = parseSysExBank(message);

    expect(patches).toHaveLength(SYSEX_BANK_VOICES);
    for (const patch of patches) {
      expectValidPatch(patch);
    }
  });

  it('desempaqueta las combinaciones extremas de campos empaquetados de las voces 0-3', () => {
    const patches = parseSysExBank(packBank(buildReferenceBankVoices()));

    const [v0, v1, v2, v3] = patches;

    expect(v0.operators[0].mode).toBe('fixed');
    expect(v0.operators[0].coarse).toBe(31);
    expect(v0.operators[0].detune).toBe(7);
    expect(v0.operators[0].rateScaling).toBe(7);
    expect(v0.operators[0].amplitudeModSens).toBe(3);
    expect(v0.operators[0].velocitySens).toBe(7);
    expect(v0.operators[0].levelScaling.leftCurve).toBe('lin+');
    expect(v0.operators[0].levelScaling.rightCurve).toBe('lin+');
    expect(v0.operators[0].levelScaling.breakpoint).toBe(120);
    expect(v0.feedback).toBe(7);
    expect(v0.oscillatorSync).toBe(true);
    expect(v0.transpose).toBe(24);
    expect(v0.lfo.wave).toBe('sample-hold');
    expect(v0.lfo.sync).toBe(true);
    expect(v0.lfo.pitchModSens).toBe(7);

    expect(v1.operators[0].mode).toBe('ratio');
    expect(v1.operators[0].coarse).toBe(0);
    expect(v1.operators[0].detune).toBe(-7);
    expect(v1.operators[0].rateScaling).toBe(0);
    expect(v1.operators[0].amplitudeModSens).toBe(0);
    expect(v1.operators[0].velocitySens).toBe(0);
    expect(v1.operators[0].levelScaling.leftCurve).toBe('lin-');
    expect(v1.operators[0].levelScaling.rightCurve).toBe('lin-');
    expect(v1.operators[0].levelScaling.breakpoint).toBe(21);
    expect(v1.feedback).toBe(0);
    expect(v1.oscillatorSync).toBe(false);
    expect(v1.transpose).toBe(-24);
    expect(v1.lfo.wave).toBe('triangle');
    expect(v1.lfo.sync).toBe(false);
    expect(v1.lfo.pitchModSens).toBe(0);

    expect(v2.operators[0].levelScaling.leftCurve).toBe('exp-');
    expect(v2.operators[0].levelScaling.rightCurve).toBe('exp+');
    expect(v3.operators[0].levelScaling.leftCurve).toBe('exp+');
    expect(v3.operators[0].levelScaling.rightCurve).toBe('exp-');
  });

  it('rechaza el banco si el checksum no coincide', () => {
    const message = packBank(buildReferenceBankVoices());
    const corrupted = message.slice();
    corrupted[6] = (corrupted[6] + 1) & 0xff; // altera un byte de datos, no el checksum

    expect(() => parseSysExBank(corrupted)).toThrow(/checksum/);
  });

  it('rechaza un mensaje con la longitud incorrecta', () => {
    const message = packBank(buildReferenceBankVoices());
    expect(() => parseSysExBank(message.slice(0, message.length - 1))).toThrow(/bytes/);
  });

  it('rechaza una cabecera SysEx que no es la de un banco de 32 voces del DX7', () => {
    const message = packBank(buildReferenceBankVoices());
    const corrupted = message.slice();
    corrupted[3] = 0x00; // formato distinto de 09 (banco de 32 voces)

    expect(() => parseSysExBank(corrupted)).toThrow(/cabecera/);
  });
});
