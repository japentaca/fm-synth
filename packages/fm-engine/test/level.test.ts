import { describe, expect, it } from 'vitest';
import { DB_PER_STEP, MAX_SCALED_LEVEL, outputLevelToGain, scaleOutputLevel } from '../src/index';

describe('scaleOutputLevel', () => {
  it('lleva el nivel máximo al tope de la escala interna', () => {
    expect(scaleOutputLevel(99)).toBe(MAX_SCALED_LEVEL);
  });

  it('el nivel 0 es el fondo de la escala', () => {
    expect(scaleOutputLevel(0)).toBe(0);
  });

  it('los primeros pasos caen por la tabla, no por la recta', () => {
    // Por debajo de 20 la curva no es lineal: el salto entre pasos es mayor.
    expect(scaleOutputLevel(1)).toBe(5);
    expect(scaleOutputLevel(19)).toBe(46);
    expect(scaleOutputLevel(20)).toBe(48);
    expect(scaleOutputLevel(21)).toBe(49);
  });

  it('es monótona', () => {
    for (let level = 1; level <= 99; level += 1) {
      expect(scaleOutputLevel(level)).toBeGreaterThan(scaleOutputLevel(level - 1));
    }
  });

  it('acota los valores fuera de rango en vez de salirse de la tabla', () => {
    expect(scaleOutputLevel(-5)).toBe(0);
    expect(scaleOutputLevel(500)).toBe(MAX_SCALED_LEVEL);
    expect(scaleOutputLevel(Number.NaN)).toBe(0);
  });
});

describe('outputLevelToGain', () => {
  it('el nivel máximo es ganancia unitaria', () => {
    expect(outputLevelToGain(99)).toBeCloseTo(1, 10);
  });

  it('el nivel 0 es silencio exacto, no un residuo inaudible', () => {
    expect(outputLevelToGain(0)).toBe(0);
  });

  it('cada paso de la escala interna vale los mismos decibeles', () => {
    const ratio = outputLevelToGain(98) / outputLevelToGain(99);

    expect(20 * Math.log10(ratio)).toBeCloseTo(-DB_PER_STEP, 10);
  });

  it('es monótona y nunca produce valores no numéricos', () => {
    for (let level = 1; level <= 99; level += 1) {
      const gain = outputLevelToGain(level);

      expect(Number.isFinite(gain)).toBe(true);
      expect(gain).toBeGreaterThan(outputLevelToGain(level - 1));
      expect(gain).toBeLessThanOrEqual(1);
    }
  });
});
