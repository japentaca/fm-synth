import { createDefaultPatch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import {
  A4_FREQUENCY,
  DETUNE_CENTS_PER_STEP,
  detuneFactor,
  fixedFrequency,
  frequencyToIncrement,
  noteToFrequency,
  operatorFrequency,
  ratioFor
} from '../src/index';
import { centsBetween } from './helpers/measure';

describe('noteToFrequency', () => {
  it('afina el la central en 440 Hz', () => {
    expect(noteToFrequency(69)).toBeCloseTo(A4_FREQUENCY, 10);
    expect(noteToFrequency(81)).toBeCloseTo(880, 10);
    expect(noteToFrequency(57)).toBeCloseTo(220, 10);
  });

  it('transpone la voz entera, dos octavas en cada sentido', () => {
    expect(noteToFrequency(60, 24)).toBeCloseTo(noteToFrequency(84), 10);
    expect(noteToFrequency(60, -24)).toBeCloseTo(noteToFrequency(36), 10);
    expect(centsBetween(noteToFrequency(60), noteToFrequency(60, 24))).toBeCloseTo(2400, 6);
  });
});

describe('ratioFor', () => {
  it('el paso grueso 0 vale media frecuencia de la nota', () => {
    expect(ratioFor(0, 0)).toBeCloseTo(0.5, 10);
  });

  it('el paso grueso es el múltiplo entero', () => {
    expect(ratioFor(1, 0)).toBeCloseTo(1, 10);
    expect(ratioFor(2, 0)).toBeCloseTo(2, 10);
    expect(ratioFor(31, 0)).toBeCloseTo(31, 10);
  });

  it('el paso fino escala el grueso, no le suma centésimas absolutas', () => {
    // El fino es un porcentaje del grueso: con grueso 2 y fino 50 el múltiplo
    // es 3.00, no 2.50. Es el comportamiento del instrumento de referencia, y
    // de él dependen los timbres de los bancos SysEx (RF-3).
    expect(ratioFor(1, 50)).toBeCloseTo(1.5, 10);
    expect(ratioFor(2, 50)).toBeCloseTo(3, 10);
    expect(ratioFor(0, 50)).toBeCloseTo(0.75, 10);
  });

  it('cubre el rango de RF-3, de 0.50 a 61.69', () => {
    expect(ratioFor(0, 0)).toBeCloseTo(0.5, 10);
    expect(ratioFor(31, 99)).toBeCloseTo(61.69, 10);
  });

  it('el tamaño del paso fino crece con el grueso', () => {
    // Un paso fino vale el 1% del grueso: 0.005 sobre 0.5, 0.01 sobre 1 y
    // 0.31 sobre 31.
    expect(ratioFor(0, 1) - ratioFor(0, 0)).toBeCloseTo(0.005, 10);
    expect(ratioFor(1, 1) - ratioFor(1, 0)).toBeCloseTo(0.01, 10);
    expect(ratioFor(31, 1) - ratioFor(31, 0)).toBeCloseTo(0.31, 10);
  });
});

describe('fixedFrequency', () => {
  it('recorre cuatro décadas, de 1 Hz a 9.772 kHz', () => {
    expect(fixedFrequency(0, 0)).toBeCloseTo(1, 10);
    expect(fixedFrequency(1, 0)).toBeCloseTo(10, 10);
    expect(fixedFrequency(3, 0)).toBeCloseTo(1000, 10);
    expect(fixedFrequency(3, 99)).toBeCloseTo(9772.37, 1);
  });

  it('el paso grueso se repite cada cuatro décadas', () => {
    expect(fixedFrequency(4, 0)).toBeCloseTo(fixedFrequency(0, 0), 10);
    expect(fixedFrequency(31, 0)).toBeCloseTo(fixedFrequency(3, 0), 10);
  });
});

describe('detuneFactor', () => {
  it('no desafina en el paso 0', () => {
    expect(detuneFactor(0)).toBe(1);
  });

  it('desplaza pocos cents por paso, simétrico en los dos sentidos', () => {
    expect(centsBetween(1, detuneFactor(1))).toBeCloseTo(DETUNE_CENTS_PER_STEP, 10);
    expect(centsBetween(1, detuneFactor(7))).toBeCloseTo(7 * DETUNE_CENTS_PER_STEP, 10);
    expect(centsBetween(1, detuneFactor(-7))).toBeCloseTo(-7 * DETUNE_CENTS_PER_STEP, 10);
    expect(detuneFactor(7) * detuneFactor(-7)).toBeCloseTo(1, 10);
  });
});

describe('operatorFrequency', () => {
  it('en modo ratio sigue a la nota', () => {
    const operator = createDefaultPatch().operators[0];
    operator.coarse = 2;

    expect(operatorFrequency(operator, 440)).toBeCloseTo(880, 10);
    expect(operatorFrequency(operator, 220)).toBeCloseTo(440, 10);
  });

  it('en modo fixed ignora la nota', () => {
    const operator = createDefaultPatch().operators[0];
    operator.mode = 'fixed';
    operator.coarse = 3;
    operator.fine = 0;

    expect(operatorFrequency(operator, 440)).toBeCloseTo(1000, 10);
    expect(operatorFrequency(operator, 55)).toBeCloseTo(1000, 10);
  });

  it('el detune se aplica en los dos modos', () => {
    const ratio = createDefaultPatch().operators[0];
    ratio.detune = 7;

    const fixed = createDefaultPatch().operators[0];
    fixed.mode = 'fixed';
    fixed.coarse = 3;
    fixed.detune = 7;

    expect(centsBetween(440, operatorFrequency(ratio, 440))).toBeCloseTo(
      7 * DETUNE_CENTS_PER_STEP,
      6
    );
    expect(centsBetween(1000, operatorFrequency(fixed, 440))).toBeCloseTo(
      7 * DETUNE_CENTS_PER_STEP,
      6
    );
  });
});

describe('frequencyToIncrement', () => {
  it('reparte el ciclo entero en el rango de 32 bits', () => {
    // Una vuelta completa por muestra es incremento cero: la fase queda quieta.
    expect(frequencyToIncrement(48_000, 48_000)).toBe(0);
    // Nyquist es media vuelta por muestra: el extremo negativo del entero.
    expect(frequencyToIncrement(24_000, 48_000)).toBe(-2_147_483_648);
    // Un cuarto de vuelta cae en el positivo alto, sin desbordar.
    expect(frequencyToIncrement(12_000, 48_000)).toBe(1_073_741_824);
  });

  it('conserva la frecuencia al volver del incremento', () => {
    const sampleRate = 48_000;
    const increment = frequencyToIncrement(440, sampleRate);
    const recovered = ((increment >>> 0) / 2 ** 32) * sampleRate;

    // El redondeo del incremento a un entero de 32 bits deja un error del
    // orden de una millonésima de Hz —unas 2·10⁻⁸ cents—: irrelevante.
    expect(recovered).toBeCloseTo(440, 4);
  });
});
