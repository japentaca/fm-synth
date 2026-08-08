import { describe, expect, it } from 'vitest';
import {
  DB_PER_STEP,
  gainToOutputLevel,
  MAX_SCALED_LEVEL,
  outputLevelToGain,
  scaleOutputLevel
} from '../src/index';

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

describe('gainToOutputLevel', () => {
  it('es la inversa de outputLevelToGain en los niveles enteros', () => {
    for (let level = 0; level <= 99; level += 1) {
      expect(gainToOutputLevel(outputLevelToGain(level))).toBeCloseTo(level, 6);
    }
  });

  it('ganancia 0 es nivel 0, ganancia 1 es nivel máximo', () => {
    expect(gainToOutputLevel(0)).toBe(0);
    expect(gainToOutputLevel(1)).toBeCloseTo(99, 6);
  });

  it('es monótona y nunca produce valores no numéricos', () => {
    let previous = gainToOutputLevel(0);
    for (let i = 1; i <= 100; i += 1) {
      const level = gainToOutputLevel(i / 100);
      expect(Number.isFinite(level)).toBe(true);
      expect(level).toBeGreaterThanOrEqual(previous);
      previous = level;
    }
  });

  it('acota entradas fuera de rango en vez de producir NaN', () => {
    expect(gainToOutputLevel(-1)).toBe(0);
    expect(gainToOutputLevel(2)).toBeCloseTo(99, 6);
    expect(gainToOutputLevel(Number.NaN)).toBe(0);
  });

  it('un paso pequeño de ganancia cerca del tope no vuelve a saltar varios decibeles de nivel', () => {
    // Esto es justo lo que el suavizado del host necesita (RF-24, AD-18): un
    // paso lineal en ganancia, cerca de ganancia 1, tiene que traducirse en
    // un paso de nivel PEQUEÑO — si acá saltara varias unidades de nivel (y
    // por lo tanto varios dB), suavizar la ganancia no serviría de nada.
    const highLevel = gainToOutputLevel(0.99);
    const nearTop = gainToOutputLevel(1);
    expect(nearTop - highLevel).toBeLessThan(5);
  });
});
