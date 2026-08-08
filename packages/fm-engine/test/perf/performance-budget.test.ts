/**
 * Puerta de CI del presupuesto de rendimiento (RNF-5).
 *
 * No compara contra una cifra absoluta — eso no es reproducible entre
 * máquinas de CI y de desarrollo — sino contra la línea base versionada en
 * `baseline.json`, con el margen que ella misma declara. La cifra absoluta
 * del escenario de 16 voces × 6 operadores vive en `baseline.reference`,
 * anotada junto a la máquina en que se tomó: es documentación, no puerta.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PerformanceBaseline } from '../../perf/baseline-schema';
import { measureEngineCost } from './measure-cost';

const BASELINE_PATH = fileURLToPath(new URL('../../perf/baseline.json', import.meta.url));

function loadBaseline(): PerformanceBaseline {
  return JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as PerformanceBaseline;
}

describe('presupuesto de rendimiento (RNF-5)', () => {
  it(
    'el coste por voz y por bloque no regresa más allá del margen acordado',
    () => {
      const baseline = loadBaseline();

      // Muestra deliberadamente más chica que la de `bench:update`: esto
      // corre dentro de `npm run test`, en paralelo con el resto de la
      // batería, así que un lote grande arriesga el timeout del test antes
      // que el propio presupuesto de rendimiento. La precisión que pierde la
      // absorbe el margen generoso de `allowedRegressionRatio`.
      const sample = measureEngineCost({
        polyphony: baseline.polyphony,
        blockSize: baseline.blockSize,
        sampleRate: baseline.sampleRate,
        warmupBlocks: 32,
        measuredBlocks: 500
      });

      const limit = baseline.nsPerVoicePerBlock * (1 + baseline.allowedRegressionRatio);

      expect(
        sample.nsPerVoicePerBlock,
        `coste medido ${sample.nsPerVoicePerBlock.toFixed(1)} ns/voz/bloque supera el límite de ` +
          `${limit.toFixed(1)} (línea base ${baseline.nsPerVoicePerBlock.toFixed(1)} + margen ` +
          `${(baseline.allowedRegressionRatio * 100).toFixed(0)}%)`
      ).toBeLessThanOrEqual(limit);
    },
    20_000
  );
});
