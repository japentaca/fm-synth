import { createDefaultPatch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { setPatchParam } from '../../src/lib/audio/patch-param';

describe('setPatchParam', () => {
  it('ajusta una hoja numérica existente', () => {
    const patch = createDefaultPatch();
    const updated = setPatchParam(patch, 'operators.0.outputLevel', 42);
    expect(updated?.operators[0].outputLevel).toBe(42);
  });

  it('ajusta una hoja de texto y una booleana', () => {
    const patch = createDefaultPatch();
    expect(setPatchParam(patch, 'operators.0.mode', 'fixed')?.operators[0].mode).toBe('fixed');
    expect(setPatchParam(patch, 'operators.0.enabled', false)?.operators[0].enabled).toBe(false);
  });

  it('rechaza un valor de tipo distinto al de la hoja existente', () => {
    const patch = createDefaultPatch();
    expect(setPatchParam(patch, 'operators.0.outputLevel', 'no numérico' as never)).toBeNull();
    expect(setPatchParam(patch, 'operators.0.mode', 42 as never)).toBeNull();
  });

  // `PatchParamValue` es `number|string|boolean` a nivel de tipo, pero eso no
  // rige en el límite del worklet (`postMessage`, sin tipado en runtime): sin
  // el chequeo explícito, `typeof current === typeof value` deja pasar un
  // array u objeto como "compatible" porque ambos son `typeof 'object'`, y
  // reemplazaría un subárbol entero (p.ej. las cuatro etapas de envolvente)
  // en lo que se supone que es un ajuste de una sola hoja.
  it('rechaza un array o un objeto como value, aunque el path resuelva a una hoja "object"', () => {
    const patch = createDefaultPatch();
    expect(setPatchParam(patch, 'operators.0.envelope.rates', [1, 2, 3, 4] as never)).toBeNull();
    expect(
      setPatchParam(patch, 'operators.0.levelScaling', { breakpoint: 1 } as never)
    ).toBeNull();
  });
});
