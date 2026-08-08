import { expect, test } from '@playwright/test';
import { createDefaultPatch, type Patch } from '@fm/core';
import { besselJ } from '../../../packages/fm-engine/test/helpers/bessel';
import { amplitudeErrorDb, magnitudeAt } from '../../../packages/fm-engine/test/helpers/spectrum';
import { renderBesselScenarioOffline } from '../src/lib/audio/bessel-scenario';
import { FmWorkletCore } from '../src/lib/audio/worklet-core';

/**
 * Banco de pruebas de navegador (bloqueante B-2, §7.1). Sin esto la mitad
 * «dentro del worklet» de la verificación de Bessel de RNF-1 no tiene forma
 * de correr: sólo existía la mitad de Node
 * (`packages/fm-engine/test/spectrum.test.ts`).
 *
 * Dos verificaciones de paridad, no una: la primera prueba lo que ya estaba
 * en juego en la historia que arrancó este banco — que ejecutar
 * `FmWorkletCore` dentro de un `AudioWorkletProcessor` real produce el mismo
 * resultado, muestra por muestra, que ejecutar la misma clase en Node. La
 * segunda (historia de equivalencia del motor, §7.1, AD-28) cierra lo que esa
 * primera dejó pendiente: que el escenario de Bessel de RNF-1, ya probado
 * «fuera del navegador» sobre las primitivas de operador sueltas
 * (`packages/fm-engine/test/spectrum.test.ts`), produce el mismo espectro —
 * y el mismo buffer, muestra por muestra — ejecutado dentro de un worklet
 * real (`FmBesselTestProcessor`, `bessel-test-processor.ts`).
 */

const SAMPLE_RATE = 48_000;
const BLOCK_SIZE = 128;
const NOTE = 69;
const VELOCITY = 100;

interface HarnessResult {
  sampleRate: number;
  blockSize: number;
  samples: number[];
}

interface Harness {
  renderParityBuffer(totalBlocks: number, sampleRate: number, outputLevel: number): Promise<HarnessResult>;
  renderLiveEditBuffer(
    totalBlocks: number,
    sampleRate: number,
    suspendAtBlock: number,
    newOutputLevel: number
  ): Promise<HarnessResult>;
  renderBesselScenario(
    totalBlocks: number,
    sampleRate: number,
    carrierHz: number,
    modulatorHz: number,
    modulationIndex: number
  ): Promise<HarnessResult>;
}

declare global {
  interface Window {
    __fmSynthHarness?: Harness;
  }
}

/**
 * Referencia de Node: la misma secuencia de mensajes que manda el arnés del
 * navegador, en el mismo límite de bloque exacto — el patch antes de
 * procesar el bloque 0, la nota antes del bloque 1 (`sendAtBlockBoundary` en
 * `+page.svelte`, que envía un mensaje por punto de suspensión).
 */
function renderNodeReference(totalBlocks: number, outputLevel: number): Float32Array {
  const core = new FmWorkletCore({ sampleRate: SAMPLE_RATE, blockSize: BLOCK_SIZE });

  const patch: Patch = createDefaultPatch();
  patch.operators[0].outputLevel = outputLevel;

  const out = new Float32Array(totalBlocks * BLOCK_SIZE);
  const block = new Float32Array(BLOCK_SIZE);
  for (let i = 0; i < totalBlocks; i += 1) {
    if (i === 0) core.handleMessage({ type: 'patch', patch });
    if (i === 1) core.handleMessage({ type: 'note', on: true, note: NOTE, velocity: VELOCITY, frameOffset: 0 });
    core.process(block);
    out.set(block, i * BLOCK_SIZE);
  }
  return out;
}

test.beforeEach(async ({ page }) => {
  await page.goto('/dev/worklet-harness');
  await page.waitForFunction(() => window.__fmSynthHarness !== undefined);
});

test('el worklet real produce, muestra por muestra, el mismo resultado que el motor en Node (§7.1)', async ({ page }) => {
  const totalBlocks = 20;
  const outputLevel = 60;

  const browserResult = await page.evaluate(
    async ({ totalBlocks, sampleRate, outputLevel }) => window.__fmSynthHarness!.renderParityBuffer(totalBlocks, sampleRate, outputLevel),
    { totalBlocks, sampleRate: SAMPLE_RATE, outputLevel }
  );

  expect(browserResult.sampleRate).toBe(SAMPLE_RATE);
  expect(browserResult.blockSize).toBe(BLOCK_SIZE);
  expect(browserResult.samples).toHaveLength(totalBlocks * BLOCK_SIZE);

  const nodeReference = renderNodeReference(totalBlocks, outputLevel);

  expect(browserResult.samples.some((sample) => sample !== 0)).toBe(true);
  for (let i = 0; i < nodeReference.length; i += 1) {
    expect(browserResult.samples[i]).toBeCloseTo(nodeReference[i], 6);
  }
});

test('un cambio de parámetro en vivo, dentro del worklet real, no produce discontinuidades mayores a 0.1 (RF-24)', async ({ page }) => {
  const totalBlocks = 40;
  const suspendAtBlock = 15;

  const result = await page.evaluate(
    async ({ totalBlocks, sampleRate, suspendAtBlock }) =>
      window.__fmSynthHarness!.renderLiveEditBuffer(totalBlocks, sampleRate, suspendAtBlock, 0),
    { totalBlocks, sampleRate: SAMPLE_RATE, suspendAtBlock }
  );

  expect(result.samples).toHaveLength(totalBlocks * BLOCK_SIZE);
  expect(result.samples.some((sample) => sample !== 0)).toBe(true);

  let maxDelta = 0;
  for (let i = 1; i < result.samples.length; i += 1) {
    const delta = Math.abs(result.samples[i] - result.samples[i - 1]);
    if (delta > maxDelta) maxDelta = delta;
  }

  expect(maxDelta).toBeLessThanOrEqual(0.1);
});

/**
 * Mismos `fc`/`fm` enteros y mismo buffer de exactamente un segundo que
 * `packages/fm-engine/test/spectrum.test.ts`: con `SAMPLE_RATE` muestras la
 * resolución del análisis es de 1 Hz, así que las trece frecuencias de
 * interés caen siempre en un bin exacto, sin fuga espectral. `SAMPLE_RATE /
 * BLOCK_SIZE` es entero (375): el último bloque no queda parcial.
 */
const BESSEL_CARRIER_HZ = 1000;
const BESSEL_MODULATOR_HZ = 137;
const BESSEL_MODULATION_INDEX = 2;
const BESSEL_SIDEBANDS = 6;
const BESSEL_TOLERANCE_DB = 0.5;
const BESSEL_TOTAL_BLOCKS = SAMPLE_RATE / BLOCK_SIZE;

function assertBesselSpectrum(buffer: Float64Array): void {
  for (let n = 0; n <= BESSEL_SIDEBANDS; n += 1) {
    const expected = Math.abs(besselJ(n, BESSEL_MODULATION_INDEX));
    const positive = magnitudeAt(buffer, SAMPLE_RATE, BESSEL_CARRIER_HZ + n * BESSEL_MODULATOR_HZ);
    expect(Math.abs(amplitudeErrorDb(positive, expected))).toBeLessThanOrEqual(BESSEL_TOLERANCE_DB);

    if (n > 0) {
      const negative = magnitudeAt(buffer, SAMPLE_RATE, BESSEL_CARRIER_HZ - n * BESSEL_MODULATOR_HZ);
      expect(Math.abs(amplitudeErrorDb(negative, expected))).toBeLessThanOrEqual(BESSEL_TOLERANCE_DB);
    }
  }
}

test(
  'el escenario de verificación de Bessel (RNF-1) produce el mismo espectro y el mismo buffer ' +
    'dentro del worklet real que en el arnés offline de Node (§7.1, AD-28)',
  async ({ page }) => {
    const browserResult = await page.evaluate(
      async ({ totalBlocks, sampleRate, carrierHz, modulatorHz, modulationIndex }) =>
        window.__fmSynthHarness!.renderBesselScenario(totalBlocks, sampleRate, carrierHz, modulatorHz, modulationIndex),
      {
        totalBlocks: BESSEL_TOTAL_BLOCKS,
        sampleRate: SAMPLE_RATE,
        carrierHz: BESSEL_CARRIER_HZ,
        modulatorHz: BESSEL_MODULATOR_HZ,
        modulationIndex: BESSEL_MODULATION_INDEX
      }
    );

    expect(browserResult.samples).toHaveLength(BESSEL_TOTAL_BLOCKS * BLOCK_SIZE);

    const nodeSamples = renderBesselScenarioOffline(
      {
        carrierHz: BESSEL_CARRIER_HZ,
        modulatorHz: BESSEL_MODULATOR_HZ,
        modulationIndex: BESSEL_MODULATION_INDEX,
        sampleRate: SAMPLE_RATE
      },
      BESSEL_TOTAL_BLOCKS * BLOCK_SIZE
    );

    // Buffers de un escenario determinista: coinciden muestra a muestra
    // entre el worklet real y el arnés offline de Node.
    for (let i = 0; i < nodeSamples.length; i += 1) {
      expect(browserResult.samples[i]).toBeCloseTo(nodeSamples[i], 6);
    }

    // Mismo espectro dentro de la tolerancia de RNF-1, verificado de forma
    // independiente sobre cada buffer — no sólo por transitividad de la
    // igualdad muestra a muestra de arriba.
    assertBesselSpectrum(Float64Array.from(browserResult.samples));
    assertBesselSpectrum(Float64Array.from(nodeSamples));
  }
);
