/**
 * Regenera `baseline.json` (RNF-5). Se corre a mano — `npm run bench:update`
 * — nunca desde `npm run test`/`check`: por eso vive fuera de `test/` y su
 * config de Vitest es otra (`vitest.bench.config.ts`), que no comparte
 * `include` con `vitest.config.ts`. Si compartiera glob, cada corrida de CI
 * reescribiría la línea base con el ruido de ese runner en particular.
 */

import { arch, cpus, platform } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPERATOR_COUNT } from '@fm/core';
import { describe, it } from 'vitest';
import { measureEngineCost } from '../test/perf/measure-cost';
import type { PerformanceBaseline } from './baseline-schema';

const BASELINE_PATH = fileURLToPath(new URL('./baseline.json', import.meta.url));

/**
 * Margen de regresión frente a la línea base. Generoso a propósito: absorbe
 * la varianza de un runner de CI compartido sin dejar de atrapar una
 * regresión real (una asignación en el camino de audio, un bucle que pasó de
 * O(n) a O(n²)), que se sale del margen por un factor, no por un porcentaje.
 */
const ALLOWED_REGRESSION_RATIO = 1.0;

describe('actualización de la línea base de rendimiento (RNF-5)', () => {
  it(
    'mide el coste del motor a máxima carga y reescribe baseline.json',
    () => {
      // Corrida manual, sin presión de tiempo de CI: más bloques que la
      // puerta de CI (performance-budget.test.ts) para una referencia más
      // precisa, ya que ésta es la cifra contra la que se compara todo lo
      // demás.
      const sample = measureEngineCost({ warmupBlocks: 64, measuredBlocks: 8_000 });
      const realTimeNsPerBlock = (sample.blockSize / sample.sampleRate) * 1e9;

      const existing = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Partial<PerformanceBaseline>;

      const baseline: PerformanceBaseline = {
        description:
          existing.description ??
          'Línea base de coste de audio del motor, por voz y por bloque (RNF-5). Se regenera con `npm run bench:update` tras un cambio deliberado de rendimiento; no se edita a mano.',
        blockSize: sample.blockSize,
        sampleRate: sample.sampleRate,
        polyphony: sample.polyphony,
        nsPerVoicePerBlock: sample.nsPerVoicePerBlock,
        allowedRegressionRatio: ALLOWED_REGRESSION_RATIO,
        reference: {
          measuredAt: new Date().toISOString(),
          machine: {
            platform: platform(),
            arch: arch(),
            cpuModel: cpus()[0]?.model ?? 'desconocido',
            cpuCount: cpus().length,
            nodeVersion: process.version
          },
          polyphony: sample.polyphony,
          operatorsPerVoice: OPERATOR_COUNT,
          realTimeNsPerBlock,
          measuredNsPerBlock: sample.nsPerBlock,
          cpuFraction: sample.nsPerBlock / realTimeNsPerBlock
        }
      };

      writeFileSync(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`);

      console.log(
        `línea base actualizada: ${baseline.nsPerVoicePerBlock.toFixed(1)} ns/voz/bloque; ` +
          `referencia ${(baseline.reference.cpuFraction * 100).toFixed(1)}% de un núcleo en ` +
          `${baseline.reference.machine.cpuModel}`
      );
    },
    30_000
  );
});
