import type { EnvelopeSpec } from '@fm/core';
import { describe, expect, it } from 'vitest';
import {
  advanceEnvelope,
  advanceOperator,
  createEnvelopeState,
  createOperatorState,
  Q32_PER_RADIAN,
  setOperatorFrequency,
  startEnvelope
} from '../src/index';
import { besselJ } from './helpers/bessel';
import { amplitudeErrorDb, magnitudeAt } from './helpers/spectrum';

/**
 * Verificación espectral de Bessel (RNF-1, criterio de aceptación §7.1).
 *
 * `fc` y `fm` son enteros y el buffer dura exactamente un segundo: con
 * `sampleRate` muestras la resolución del análisis es de 1 Hz, así que las
 * trece frecuencias de interés (`fc ± n·fm`, n de 0 a 6) caen siempre en un
 * bin exacto del análisis, sin fuga espectral que contamine la medición.
 */
const SAMPLE_RATE = 48_000;
const SAMPLES = SAMPLE_RATE;
const CARRIER_HZ = 1000;
const MODULATOR_HZ = 137;
const SIDEBANDS = 6;
const TOLERANCE_DB = 0.5;

function synthesizePhaseModulation(index: number): Float64Array {
  const modulator = createOperatorState();
  const carrier = createOperatorState();
  setOperatorFrequency(modulator, MODULATOR_HZ, SAMPLE_RATE);
  setOperatorFrequency(carrier, CARRIER_HZ, SAMPLE_RATE);

  const buffer = new Float64Array(SAMPLES);
  for (let i = 0; i < SAMPLES; i += 1) {
    const modulatorSample = advanceOperator(modulator);
    const phaseOffset = modulatorSample * index * Q32_PER_RADIAN;
    buffer[i] = advanceOperator(carrier, phaseOffset);
  }

  return buffer;
}

describe('verificación espectral de Bessel (RNF-1)', () => {
  for (let index = 0.5; index <= 5; index += 0.5) {
    it(`índice de modulación ${index}: las seis bandas laterales caen dentro de ±${TOLERANCE_DB} dB`, () => {
      const buffer = synthesizePhaseModulation(index);

      for (let n = 0; n <= SIDEBANDS; n += 1) {
        const expected = Math.abs(besselJ(n, index));
        const positive = magnitudeAt(buffer, SAMPLE_RATE, CARRIER_HZ + n * MODULATOR_HZ);

        expect(Math.abs(amplitudeErrorDb(positive, expected))).toBeLessThanOrEqual(TOLERANCE_DB);

        if (n > 0) {
          const negative = magnitudeAt(buffer, SAMPLE_RATE, CARRIER_HZ - n * MODULATOR_HZ);
          expect(Math.abs(amplitudeErrorDb(negative, expected))).toBeLessThanOrEqual(TOLERANCE_DB);
        }
      }
    });
  }
});

describe('una envolvente profunda del modulador no desplaza la frecuencia central del portador', () => {
  it('el acumulador de fase del portador es idéntico con y sin modulación', () => {
    const sampleRate = 48_000;
    const samples = sampleRate * 2;

    // Ataque muy rápido a nivel máximo, decaimiento a un sostenido todavía
    // alto: la profundidad de modulación resultante barre desde cero hasta
    // muy por encima de cualquier índice audible dentro de la misma nota.
    const deepEnvelope: EnvelopeSpec = {
      rates: [80, 40, 30, 20],
      levels: [99, 60, 90, 0]
    };
    const MAX_INDEX = 20;

    const modulator = createOperatorState();
    const modulatedCarrier = createOperatorState();
    const cleanCarrier = createOperatorState();
    const envelope = createEnvelopeState();

    setOperatorFrequency(modulator, 137, sampleRate);
    setOperatorFrequency(modulatedCarrier, 1000, sampleRate);
    setOperatorFrequency(cleanCarrier, 1000, sampleRate);
    startEnvelope(envelope, deepEnvelope, sampleRate);

    for (let i = 0; i < samples; i += 1) {
      const depth = advanceEnvelope(envelope, deepEnvelope, sampleRate) * MAX_INDEX;
      const modulatorSample = advanceOperator(modulator);
      const phaseOffset = modulatorSample * depth * Q32_PER_RADIAN;

      advanceOperator(modulatedCarrier, phaseOffset);
      advanceOperator(cleanCarrier);

      // Es una comparación de enteros, muestra a muestra: si el desplazamiento
      // de fase se integrara en el acumulador —modulación de frecuencia en vez
      // de fase—, divergería en la primera muestra con offset distinto de cero.
      expect(modulatedCarrier.phase).toBe(cleanCarrier.phase);
    }
  });
});
