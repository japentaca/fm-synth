import type { LevelScaling } from '@fm/core';
import { describe, expect, it } from 'vitest';
import {
  envelopeRateScalingBonus,
  keyLevelScalingSteps,
  MAX_SCALED_LEVEL,
  velocityLevelSteps
} from '../src/index';

function scaling(overrides: Partial<LevelScaling> = {}): LevelScaling {
  return {
    breakpoint: 60,
    leftCurve: 'lin-',
    leftDepth: 0,
    rightCurve: 'lin-',
    rightDepth: 0,
    ...overrides
  };
}

describe('keyLevelScalingSteps (RF-14)', () => {
  it('en el punto de quiebre no hay desplazamiento, sea cual sea la profundidad', () => {
    const spec = scaling({ leftDepth: 99, rightDepth: 99, leftCurve: 'exp+', rightCurve: 'exp+' });

    expect(keyLevelScalingSteps(spec, 60)).toBe(0);
  });

  it('con profundidad 0 a ambos lados no hay desplazamiento en ninguna nota', () => {
    const spec = scaling();

    expect(keyLevelScalingSteps(spec, 0)).toBe(0);
    expect(keyLevelScalingSteps(spec, 127)).toBe(0);
  });

  it('una curva "+" aumenta el nivel al alejarse del punto de quiebre', () => {
    const spec = scaling({ rightCurve: 'lin+', rightDepth: 50 });

    expect(keyLevelScalingSteps(spec, 72)).toBeGreaterThan(0);
  });

  it('una curva "-" reduce el nivel al alejarse del punto de quiebre', () => {
    const spec = scaling({ rightCurve: 'lin-', rightDepth: 50 });

    expect(keyLevelScalingSteps(spec, 72)).toBeLessThan(0);
  });

  it('cada lado usa su propia curva y profundidad, de forma independiente', () => {
    const spec = scaling({ leftCurve: 'lin+', leftDepth: 40, rightCurve: 'lin-', rightDepth: 90 });

    expect(keyLevelScalingSteps(spec, 48)).toBeGreaterThan(0);
    expect(keyLevelScalingSteps(spec, 72)).toBeLessThan(0);
  });

  it('la magnitud crece monótonamente con la distancia al punto de quiebre', () => {
    const spec = scaling({ rightCurve: 'lin-', rightDepth: 60 });

    let previous = 0;
    for (let note = 60; note <= 127; note += 1) {
      const magnitude = Math.abs(keyLevelScalingSteps(spec, note));
      expect(magnitude).toBeGreaterThanOrEqual(previous);
      previous = magnitude;
    }
  });

  it('la magnitud crece monótonamente con la profundidad', () => {
    let previous = 0;
    for (let depth = 0; depth <= 99; depth += 1) {
      const magnitude = Math.abs(keyLevelScalingSteps(scaling({ rightDepth: depth }), 84));
      expect(magnitude).toBeGreaterThanOrEqual(previous);
      previous = magnitude;
    }
  });

  it('la curva exponencial crece más rápido que la lineal a igual profundidad', () => {
    // Profundidad y distancia moderadas: ninguna de las dos curvas debe tocar
    // el techo de la escala interna (127), o la comparación sólo probaría que
    // ambas saturan, no que la exponencial crece más rápido.
    const linear = Math.abs(keyLevelScalingSteps(scaling({ rightCurve: 'lin-', rightDepth: 20 }), 84));
    const exponential = Math.abs(keyLevelScalingSteps(scaling({ rightCurve: 'exp-', rightDepth: 20 }), 84));

    expect(linear).toBeLessThan(MAX_SCALED_LEVEL);
    expect(exponential).toBeLessThan(MAX_SCALED_LEVEL);
    expect(exponential).toBeGreaterThan(linear);
  });

  it('nunca produce NaN ni infinito, incluso en los extremos del teclado', () => {
    const spec = scaling({ breakpoint: 0, leftDepth: 99, rightDepth: 99, leftCurve: 'exp-', rightCurve: 'exp+' });

    for (const note of [0, 1, 63, 126, 127, -10, 200, Number.NaN]) {
      expect(Number.isFinite(keyLevelScalingSteps(spec, note))).toBe(true);
    }
  });
});

describe('envelopeRateScalingBonus (RF-15)', () => {
  it('con rateScaling 0 no hay bono, en ninguna nota', () => {
    expect(envelopeRateScalingBonus(0, 0)).toBe(0);
    expect(envelopeRateScalingBonus(0, 127)).toBe(0);
  });

  it('en la nota más grave el bono es nulo o mínimo, aunque rateScaling sea máximo', () => {
    expect(envelopeRateScalingBonus(7, 0)).toBe(0);
  });

  it('el bono crece monótonamente con la nota', () => {
    let previous = -Infinity;
    for (let note = 0; note <= 127; note += 1) {
      const bonus = envelopeRateScalingBonus(7, note);
      expect(bonus).toBeGreaterThanOrEqual(previous);
      previous = bonus;
    }
  });

  it('el bono crece monótonamente con rateScaling, para una nota fija', () => {
    let previous = -Infinity;
    for (let rateScaling = 0; rateScaling <= 7; rateScaling += 1) {
      const bonus = envelopeRateScalingBonus(rateScaling, 96);
      expect(bonus).toBeGreaterThanOrEqual(previous);
      previous = bonus;
    }
  });

  it('nunca es negativo ni no numérico', () => {
    for (const note of [-10, 0, 200, Number.NaN]) {
      for (const rateScaling of [0, 3, 7]) {
        const bonus = envelopeRateScalingBonus(rateScaling, note);
        expect(Number.isFinite(bonus)).toBe(true);
        expect(bonus).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('velocityLevelSteps (RF-16)', () => {
  it('con sensibilidad 0 la velocidad MIDI no altera el nivel de salida, en ningún valor', () => {
    for (const velocity of [0, 1, 64, 100, 127, -10, 500, Number.NaN]) {
      expect(velocityLevelSteps(0, velocity)).toBe(0);
    }
  });

  it('con sensibilidad positiva, menor velocidad reduce más el nivel', () => {
    const low = velocityLevelSteps(5, 10);
    const high = velocityLevelSteps(5, 120);

    expect(low).toBeLessThan(high);
    expect(low).toBeLessThan(0);
  });

  it('la atenuación crece monótonamente con la sensibilidad, a igual velocidad', () => {
    let previous = 0;
    for (let sens = 0; sens <= 7; sens += 1) {
      const steps = velocityLevelSteps(sens, 0);
      expect(steps).toBeLessThanOrEqual(previous);
      previous = steps;
    }
  });

  it('nunca produce NaN ni infinito, incluso con velocidades fuera de rango', () => {
    for (const velocity of [-50, 500, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(Number.isFinite(velocityLevelSteps(7, velocity))).toBe(true);
    }
  });
});
