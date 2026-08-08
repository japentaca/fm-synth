import { describe, expect, it } from 'vitest';
import { createDefaultPatch, validatePatch } from '../src/index';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('validatePatch', () => {
  it('acepta el patch por defecto', () => {
    const result = validatePatch(createDefaultPatch());
    expect(result).toEqual({ valid: true, errors: [] });
  });

  it('rechaza valores que no son un objeto', () => {
    expect(validatePatch(null).valid).toBe(false);
    expect(validatePatch(undefined).valid).toBe(false);
    expect(validatePatch('patch').valid).toBe(false);
    expect(validatePatch(42).valid).toBe(false);
    expect(validatePatch([]).valid).toBe(false);
  });

  it('rechaza una versión distinta de 1', () => {
    const patch = clone(createDefaultPatch());
    (patch as unknown as Record<string, unknown>)['version'] = 2;
    const result = validatePatch(patch);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.startsWith('version:'))).toBe(true);
  });

  it('rechaza un nombre vacío o de más de 10 caracteres', () => {
    const empty = clone(createDefaultPatch());
    empty.name = '';
    expect(validatePatch(empty).valid).toBe(false);

    const tooLong = clone(createDefaultPatch());
    tooLong.name = 'DEMASIADO LARGO';
    expect(validatePatch(tooLong).valid).toBe(false);
  });

  it('rechaza algorithm fuera de 1..32', () => {
    const zero = clone(createDefaultPatch());
    zero.algorithm = 0;
    expect(validatePatch(zero).valid).toBe(false);

    const tooHigh = clone(createDefaultPatch());
    tooHigh.algorithm = 33;
    expect(validatePatch(tooHigh).valid).toBe(false);

    const fractional = clone(createDefaultPatch());
    (fractional as unknown as Record<string, unknown>)['algorithm'] = 1.5;
    expect(validatePatch(fractional).valid).toBe(false);
  });

  it('rechaza feedback fuera de 0..7', () => {
    const patch = clone(createDefaultPatch());
    patch.feedback = 8;
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza transpose fuera de -24..24', () => {
    const patch = clone(createDefaultPatch());
    patch.transpose = 25;
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza oscillatorSync no booleano', () => {
    const patch = clone(createDefaultPatch());
    (patch as unknown as Record<string, unknown>)['oscillatorSync'] = 'true';
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza una etapa de envolvente fuera de 0..99', () => {
    const patch = clone(createDefaultPatch());
    patch.pitchEnvelope.rates[0] = 100;
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza un wave de LFO desconocido', () => {
    const patch = clone(createDefaultPatch());
    (patch.lfo as unknown as Record<string, unknown>)['wave'] = 'noise';
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza operators con menos de 6 elementos', () => {
    const patch = clone(createDefaultPatch());
    (patch as unknown as { operators: unknown[] }).operators = patch.operators.slice(0, 5);
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza un mode de operador inválido', () => {
    const patch = clone(createDefaultPatch());
    (patch.operators[0] as unknown as Record<string, unknown>)['mode'] = 'invalid';
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza coarse de operador fuera de 0..31', () => {
    const patch = clone(createDefaultPatch());
    patch.operators[0].coarse = 32;
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza detune de operador fuera de -7..7', () => {
    const patch = clone(createDefaultPatch());
    patch.operators[0].detune = 8;
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza una curva de level scaling desconocida', () => {
    const patch = clone(createDefaultPatch());
    (patch.operators[0].levelScaling as unknown as Record<string, unknown>)['leftCurve'] = 'flat';
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('rechaza un breakpoint de level scaling fuera de 0..127', () => {
    const patch = clone(createDefaultPatch());
    patch.operators[0].levelScaling.breakpoint = 128;
    expect(validatePatch(patch).valid).toBe(false);
  });

  it('acumula errores de varios campos a la vez en vez de detenerse en el primero', () => {
    const patch = clone(createDefaultPatch());
    patch.algorithm = 99;
    patch.feedback = 99;
    const result = validatePatch(patch);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });
});
