import { DEFAULT_BLOCK_SIZE } from '@fm/engine';
import { describe, expect, it } from 'vitest';
import { besselJ } from '../../../../packages/fm-engine/test/helpers/bessel';
import { amplitudeErrorDb, magnitudeAt } from '../../../../packages/fm-engine/test/helpers/spectrum';
import { renderBesselScenarioOffline } from '../../src/lib/audio/bessel-scenario';

/**
 * Mitad "fuera del navegador" de la verificación de equivalencia del motor
 * (§7.1, AD-28): el mismo escenario de dos operadores que
 * `apps/web/test-browser/worklet-parity.spec.ts` ejecuta dentro de un
 * worklet real, corrido acá con `renderBesselScenarioOffline` — el arnés
 * offline de Node (`renderBlocks`) — y verificado contra la misma tolerancia
 * de RNF-1 que `packages/fm-engine/test/spectrum.test.ts`.
 */
const SAMPLE_RATE = 48_000;
const CARRIER_HZ = 1000;
const MODULATOR_HZ = 137;
const MODULATION_INDEX = 2;
const SIDEBANDS = 6;
const TOLERANCE_DB = 0.5;

describe('escenario de Bessel sobre el arnés offline (RNF-1, §7.1)', () => {
  it('las seis bandas laterales caen dentro de ±0.5 dB, igual que sobre las primitivas sueltas', () => {
    const samples = renderBesselScenarioOffline(
      { carrierHz: CARRIER_HZ, modulatorHz: MODULATOR_HZ, modulationIndex: MODULATION_INDEX, sampleRate: SAMPLE_RATE },
      SAMPLE_RATE
    );

    expect(samples.length).toBe(SAMPLE_RATE);
    const buffer = Float64Array.from(samples);

    for (let n = 0; n <= SIDEBANDS; n += 1) {
      const expected = Math.abs(besselJ(n, MODULATION_INDEX));
      const positive = magnitudeAt(buffer, SAMPLE_RATE, CARRIER_HZ + n * MODULATOR_HZ);
      expect(Math.abs(amplitudeErrorDb(positive, expected))).toBeLessThanOrEqual(TOLERANCE_DB);

      if (n > 0) {
        const negative = magnitudeAt(buffer, SAMPLE_RATE, CARRIER_HZ - n * MODULATOR_HZ);
        expect(Math.abs(amplitudeErrorDb(negative, expected))).toBeLessThanOrEqual(TOLERANCE_DB);
      }
    }
  });

  it('renderiza en cuantos del tamaño de bloque por defecto del motor, como el resto de las verificaciones offline', () => {
    const frames = DEFAULT_BLOCK_SIZE * 3 + 1;
    const samples = renderBesselScenarioOffline(
      { carrierHz: CARRIER_HZ, modulatorHz: MODULATOR_HZ, modulationIndex: MODULATION_INDEX, sampleRate: SAMPLE_RATE },
      frames
    );

    expect(samples.length).toBe(frames);
  });
});
