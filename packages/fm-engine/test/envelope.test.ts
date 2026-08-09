import { createDefaultPatch, type Patch, type Stages } from '@fm/core';
import { describe, expect, it } from 'vitest';
import {
  createEngine,
  MAX_RATE,
  rateForStepsPerSecond,
  rateStepsPerSecond,
  renderBlocks,
  scaleOutputLevel
} from '../src/index';
import {
  concatBuffers,
  framesUntilAmplitude,
  maxSampleJump,
  peakAmplitude
} from './helpers/measure';

const SAMPLE_RATE = 48_000;

/** Nota grave: cuanto más baja, menos se mueve la propia sinusoide entre muestras. */
const LOW_NOTE = 48;

/** Umbral de discontinuidad de §7.4. */
const MAX_JUMP = 0.1;

function patchWithEnvelope(rates: Stages, levels: Stages): Patch {
  const patch = createDefaultPatch();
  patch.operators[0].envelope = { rates, levels };
  return patch;
}

/**
 * Renderiza una nota soltándola en el momento pedido y devuelve la señal
 * completa, antes y después del note-off, en un solo buffer.
 *
 * Los cortes son múltiplos del bloque para que la unión de los tramos no
 * introduzca una discontinuidad propia de la medición.
 */
function renderWithNoteOff(patch: Patch, noteOffFrames: number[], totalFrames: number) {
  const engine = createEngine({ sampleRate: SAMPLE_RATE });
  engine.setPatch(patch);
  engine.noteOn(LOW_NOTE, 100);

  const segments: Float32Array[] = [];
  let rendered = 0;

  for (const frames of noteOffFrames) {
    segments.push(renderBlocks(engine, frames - rendered));
    rendered = frames;
    engine.noteOff(LOW_NOTE);
  }

  segments.push(renderBlocks(engine, totalFrames - rendered));

  return concatBuffers(...segments);
}

describe('continuidad de la envolvente (§7.4)', () => {
  // Etapas lentas y con niveles altos y distintos entre sí: soltar la nota
  // dentro de cualquiera de ellas deja la envolvente en una zona audible, donde
  // un salto sería visible en la señal.
  const RATES: Stages = [60, 60, 60, 60];
  const LEVELS: Stages = [99, 85, 95, 0];

  // Frontera de cada etapa a partir de la tabla de velocidades: la envolvente
  // recorre la distancia entre niveles a los pasos por segundo de su etapa.
  const stepsPerFrame = rateStepsPerSecond(60) / SAMPLE_RATE;
  const [first, second, third] = LEVELS.map(scaleOutputLevel);
  const stageOneEnd = first / stepsPerFrame; // 0 → 127
  const stageTwoEnd = stageOneEnd + (first - second) / stepsPerFrame;
  const stageThreeEnd = stageTwoEnd + (third - second) / stepsPerFrame;

  const TOTAL_FRAMES = 32_768;

  function assertContinuous(noteOffFrames: number[]) {
    const rendered = renderWithNoteOff(
      patchWithEnvelope(RATES, LEVELS),
      noteOffFrames,
      TOTAL_FRAMES
    );

    expect(peakAmplitude(rendered)).toBeGreaterThan(0.4);
    expect(maxSampleJump(rendered)).toBeLessThan(MAX_JUMP);
  }

  it('soltando la nota durante la etapa 1', () => {
    expect(stageOneEnd).toBeGreaterThan(8704);
    assertContinuous([8704]);
  });

  it('soltando la nota durante la etapa 2', () => {
    expect(stageOneEnd).toBeLessThan(9856);
    expect(stageTwoEnd).toBeGreaterThan(9856);
    assertContinuous([9856]);
  });

  it('soltando la nota durante la etapa 3', () => {
    expect(stageTwoEnd).toBeLessThan(10_496);
    expect(stageThreeEnd).toBeGreaterThan(10_496);
    assertContinuous([10_496]);
  });

  it('soltando la nota durante la etapa 4, ya liberándose', () => {
    // El segundo note-off cae dentro de la liberación abierta por el primero.
    assertContinuous([10_496, 11_776]);
  });

  it('soltando la nota con la etapa 3 sosteniendo', () => {
    expect(stageThreeEnd).toBeLessThan(12_800);
    assertContinuous([12_800]);
  });

  it('el patch por defecto, con las etapas más rápidas, tampoco salta', () => {
    const rendered = renderWithNoteOff(createDefaultPatch(), [4096], 8192);

    expect(maxSampleJump(rendered)).toBeLessThan(MAX_JUMP);
  });
});

describe('tiempos de ataque (§7.5)', () => {
  it('la tabla de velocidades es estrictamente creciente en todo el rango', () => {
    for (let rate = 1; rate <= MAX_RATE; rate += 1) {
      expect(rateStepsPerSecond(rate)).toBeGreaterThan(rateStepsPerSecond(rate - 1));
    }
  });

  it('rateForStepsPerSecond recupera exactamente la velocidad para cada entrada de su propia tabla', () => {
    for (let rate = 0; rate <= MAX_RATE; rate += 1) {
      expect(rateForStepsPerSecond(rateStepsPerSecond(rate))).toBe(rate);
    }
  });

  it('rateForStepsPerSecond trata +Infinity como "más rápido que la tabla entera" (MAX_RATE), no como no-finito', () => {
    expect(rateForStepsPerSecond(Number.POSITIVE_INFINITY)).toBe(MAX_RATE);
  });

  it('rateForStepsPerSecond con NaN o valores por debajo de la tabla cae en la velocidad más lenta', () => {
    expect(rateForStepsPerSecond(Number.NaN)).toBe(0);
    expect(rateForStepsPerSecond(0)).toBe(0);
    expect(rateForStepsPerSecond(-1)).toBe(0);
  });

  it('el ataque es más corto cuanto mayor es la velocidad de la etapa', () => {
    const FRAMES = 131_072;
    const HALF_SCALE = 0.5;

    const times = [40, 50, 60, 70, 80, 90, 99].map((rate) => {
      const engine = createEngine({ sampleRate: SAMPLE_RATE });
      engine.setPatch(patchWithEnvelope([rate, 99, 99, 99], [99, 99, 99, 0]));
      engine.noteOn(69, 100);

      const frames = framesUntilAmplitude(renderBlocks(engine, FRAMES), HALF_SCALE);
      expect(frames).toBeGreaterThan(0);

      return frames;
    });

    for (let i = 1; i < times.length; i += 1) {
      expect(times[i]).toBeLessThan(times[i - 1]);
    }
  });
});

describe('envolvente ascendente en la liberación (RF-8)', () => {
  it('un nivel 4 por encima del 3 crece al soltar la tecla', () => {
    const patch = patchWithEnvelope([99, 99, 99, 50], [99, 99, 50, 99]);

    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(LOW_NOTE, 100);

    const sustained = renderBlocks(engine, 8192);
    engine.noteOff(LOW_NOTE);
    const released = renderBlocks(engine, 32_768);

    const sustainPeak = peakAmplitude(sustained.subarray(4096));
    const releasePeak = peakAmplitude(released.subarray(released.length - 4096));

    expect(sustainPeak).toBeLessThan(0.1);
    expect(releasePeak).toBeGreaterThan(0.9);
    expect(maxSampleJump(concatBuffers(sustained, released))).toBeLessThan(MAX_JUMP);
  });

  it('la voz sigue sonando: con nivel 4 distinto de cero no se libera sola', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patchWithEnvelope([99, 99, 99, 50], [99, 99, 50, 99]));
    engine.noteOn(LOW_NOTE, 100);
    renderBlocks(engine, 4096);

    engine.noteOff(LOW_NOTE);
    renderBlocks(engine, 65_536);

    expect(engine.metrics().activeVoices).toBe(1);
  });
});

describe('liberación desde el nivel corriente (AD-13)', () => {
  it('soltar la nota antes de que el ataque termine no recoloca el nivel', () => {
    const patch = patchWithEnvelope([40, 99, 99, 40], [99, 99, 99, 0]);

    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(LOW_NOTE, 100);

    const attack = renderBlocks(engine, 16_384);
    engine.noteOff(LOW_NOTE);
    const release = renderBlocks(engine, 2048);

    // La liberación arranca donde estaba el ataque, muy por debajo del nivel de
    // la etapa 3: una implementación que recolocara el nivel al soltar saltaría
    // acá tres órdenes de magnitud.
    const before = peakAmplitude(attack.subarray(attack.length - 512));
    const after = peakAmplitude(release.subarray(0, 512));

    expect(before).toBeLessThan(0.01);
    expect(after / before).toBeCloseTo(1, 1);
    expect(maxSampleJump(concatBuffers(attack, release))).toBeLessThan(MAX_JUMP);
  });
});
