import { expect, test } from '@playwright/test';
import { createDefaultPatch, type Patch } from '@fm/core';
import { FmWorkletCore } from '../src/lib/audio/worklet-core';

/**
 * Banco de pruebas de navegador (bloqueante B-2, §7.1). Sin esto la mitad
 * «dentro del worklet» de la verificación de Bessel de RNF-1 no tiene forma
 * de correr: sólo existía la mitad de Node
 * (`packages/fm-engine/test/spectrum.test.ts`).
 *
 * En vez de reimplementar el análisis espectral dentro de un navegador
 * headless, esta suite prueba lo que de verdad está en juego en esta
 * historia — que ejecutar `FmWorkletCore` dentro de un `AudioWorkletProcessor`
 * real produce el mismo resultado, muestra por muestra, que ejecutar la
 * misma clase en Node. La corrección espectral en sí (RNF-1) ya está
 * probada «fuera del navegador»; lo que faltaba comprobar es que meterla
 * dentro del worklet no la cambia.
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
