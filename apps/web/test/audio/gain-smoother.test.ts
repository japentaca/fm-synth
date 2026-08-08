import { describe, expect, it } from 'vitest';
import { GainSmootherBank, OnePoleSmoother } from '../../src/lib/audio/gain-smoother';

const BLOCK_DURATION_SECONDS = 128 / 48_000;

describe('OnePoleSmoother', () => {
  it('arranca asentado en el valor inicial', () => {
    const smoother = new OnePoleSmoother(0.5, BLOCK_DURATION_SECONDS);
    expect(smoother.settled).toBe(true);
    expect(smoother.value).toBe(0.5);
  });

  it('se acerca al destino un paso por bloque sin llegar de un salto', () => {
    const smoother = new OnePoleSmoother(1, BLOCK_DURATION_SECONDS);
    smoother.setTarget(0);

    const first = smoother.step();
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(1);
  });

  // Regresión: un filtro de un polo puro (`current += delta * coeficiente`)
  // es una asíntota exponencial que en punto flotante se estanca a una
  // distancia no nula del destino — nunca cumple `current === target` — y
  // sin un corte por epsilon `settled` queda en `false` para siempre después
  // del primer cambio de nivel en vivo, violando RNF-4 indefinidamente (cada
  // bloque futuro reafina voces y reserva un patch nuevo sin necesidad).
  it('realmente se asienta (settled=true) después de suficientes bloques, incluso en un cambio de punta a punta', () => {
    const smoother = new OnePoleSmoother(1, BLOCK_DURATION_SECONDS);
    smoother.setTarget(0);

    let settledAt = -1;
    for (let block = 0; block < 2000; block += 1) {
      smoother.step();
      if (smoother.settled) {
        settledAt = block;
        break;
      }
    }

    expect(settledAt).toBeGreaterThan(-1);
    expect(smoother.value).toBe(0);
  });

  it('snapTo asienta de inmediato, sin rampa', () => {
    const smoother = new OnePoleSmoother(1, BLOCK_DURATION_SECONDS);
    smoother.snapTo(0.3);
    expect(smoother.settled).toBe(true);
    expect(smoother.value).toBe(0.3);
  });
});

describe('GainSmootherBank', () => {
  it('exige exactamente OPERATOR_COUNT ganancias iniciales', () => {
    expect(() => new GainSmootherBank([1, 1, 1], BLOCK_DURATION_SECONDS)).toThrow(RangeError);
  });

  it('rechaza índices de operador fuera de [0,5]', () => {
    const bank = new GainSmootherBank([1, 1, 1, 1, 1, 1], BLOCK_DURATION_SECONDS);
    expect(() => bank.setTarget(6, 0.5)).toThrow(RangeError);
    expect(() => bank.setTarget(-1, 0.5)).toThrow(RangeError);
    expect(() => bank.valueOf(6)).toThrow(RangeError);
  });

  // Regresión del mismo bug que el test de OnePoleSmoother, pero a través
  // de la API que worklet-core.ts realmente usa (`anyUnsettled`): si esto
  // se queda en `true` para siempre, `FmWorkletCore` nunca deja de reafinar
  // voces bloque a bloque.
  it('anyUnsettled() vuelve a false después de que todos los operadores se asientan', () => {
    const bank = new GainSmootherBank([1, 1, 1, 1, 1, 1], BLOCK_DURATION_SECONDS);
    bank.setTarget(0, 0);

    let unsettledAfter = -1;
    for (let block = 0; block < 2000; block += 1) {
      bank.stepAll();
      if (!bank.anyUnsettled()) {
        unsettledAfter = block;
        break;
      }
    }

    expect(unsettledAfter).toBeGreaterThan(-1);
  });
});
