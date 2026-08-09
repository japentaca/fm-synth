import { describe, expect, it } from 'vitest';
import { binFrequencyHz, decibelsToY, frequencyToX } from '../../src/lib/audio/spectrum-scale';

describe('binFrequencyHz', () => {
  it('el bin 0 es continua (0 Hz)', () => {
    expect(binFrequencyHz(0, 2048, 48_000)).toBe(0);
  });

  it('el bin 1 vale sampleRate/fftSize', () => {
    expect(binFrequencyHz(1, 2048, 48_000)).toBeCloseTo(48_000 / 2048, 6);
  });

  it('escala linealmente con el índice de bin', () => {
    expect(binFrequencyHz(10, 2048, 48_000)).toBeCloseTo(10 * (48_000 / 2048), 6);
  });
});

describe('frequencyToX', () => {
  it('el mínimo de frecuencia cae en x=0', () => {
    expect(frequencyToX(20, 20, 20_000, 300)).toBe(0);
  });

  it('el máximo de frecuencia cae en x=width', () => {
    expect(frequencyToX(20_000, 20, 20_000, 300)).toBe(300);
  });

  it('recorta frecuencias por debajo del mínimo a x=0, no las extrapola fuera del lienzo', () => {
    expect(frequencyToX(1, 20, 20_000, 300)).toBe(0);
  });

  it('recorta frecuencias por encima del máximo a x=width', () => {
    expect(frequencyToX(40_000, 20, 20_000, 300)).toBe(300);
  });

  it('cada octava ocupa el mismo ancho de pantalla (escala logarítmica)', () => {
    const xAt100 = frequencyToX(100, 20, 20_000, 300);
    const xAt200 = frequencyToX(200, 20, 20_000, 300);
    const xAt400 = frequencyToX(400, 20, 20_000, 300);
    expect(xAt200 - xAt100).toBeCloseTo(xAt400 - xAt200, 6);
  });

  it('no propaga NaN: un valor inválido se trata como el piso', () => {
    expect(frequencyToX(Number.NaN, 20, 20_000, 300)).toBe(0);
  });

  it('+Infinity recorta al techo (x=width), no al piso: es una frecuencia fuera de rango por arriba, no un dato inválido', () => {
    expect(frequencyToX(Number.POSITIVE_INFINITY, 20, 20_000, 300)).toBe(300);
  });

  it('-Infinity recorta al piso (x=0)', () => {
    expect(frequencyToX(Number.NEGATIVE_INFINITY, 20, 20_000, 300)).toBe(0);
  });

  it('un rango degenerado (min == max) no reserva una posición fuera del lienzo', () => {
    expect(frequencyToX(1000, 1000, 1000, 300)).toBe(0);
  });

  it('minFrequencyHz=0 (el piso exacto que devuelve binFrequencyHz(0, ...)) no propaga NaN', () => {
    expect(frequencyToX(0, 0, 20_000, 300)).toBe(0);
    expect(frequencyToX(100, 0, 20_000, 300)).not.toBeNaN();
  });
});

describe('decibelsToY', () => {
  it('el nivel máximo (maxDb) cae en y=0 (arriba del lienzo)', () => {
    expect(decibelsToY(-30, -100, -30, 110)).toBe(0);
  });

  it('el piso (minDb) cae en y=height (abajo del lienzo)', () => {
    expect(decibelsToY(-100, -100, -30, 110)).toBe(110);
  });

  it('recorta -Infinity (silencio, el valor real de un bin sin energía) al piso', () => {
    expect(decibelsToY(Number.NEGATIVE_INFINITY, -100, -30, 110)).toBe(110);
  });

  it('recorta +Infinity al techo (y=0), no al piso: es una lectura por encima del rango representable, no un dato inválido', () => {
    expect(decibelsToY(Number.POSITIVE_INFINITY, -100, -30, 110)).toBe(0);
  });

  it('no propaga NaN: un valor inválido se trata como el piso', () => {
    expect(decibelsToY(Number.NaN, -100, -30, 110)).toBe(110);
  });

  it('recorta un valor por encima del máximo, no lo extrapola fuera del lienzo', () => {
    expect(decibelsToY(10, -100, -30, 110)).toBe(0);
  });

  it('un rango degenerado (minDb == maxDb) no reserva una posición fuera del lienzo', () => {
    expect(decibelsToY(-50, -60, -60, 110)).toBe(110);
  });
});
