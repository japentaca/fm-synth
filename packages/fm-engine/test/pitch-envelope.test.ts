import { createDefaultPatch, type Patch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createEngine, renderBlocks } from '../src/index';
import { centsBetween, estimateFrequency } from './helpers/measure';

const SAMPLE_RATE = 48_000;
const FRAMES = 16_384;

/**
 * Deja asentar la envolvente de tono antes de medir: incluso a la velocidad
 * más rápida tarda unas pocas muestras en llegar al objetivo de la primera
 * etapa, y `estimateFrequency` promedia sobre todo el buffer que recibe.
 */
const WARMUP_FRAMES = 4096;

function measureSettled(patch: Patch, note = 69, frames = FRAMES): number {
  const engine = createEngine({ sampleRate: SAMPLE_RATE });
  engine.setPatch(patch);
  engine.noteOn(note, 100);
  renderBlocks(engine, WARMUP_FRAMES);

  return estimateFrequency(renderBlocks(engine, frames), SAMPLE_RATE);
}

describe('envolvente de tono (RF-10)', () => {
  it('con todos los niveles en el centro, la afinación es igual a sin envolvente de tono', () => {
    const patch = createDefaultPatch();

    expect(measureSettled(patch, 69)).toBeCloseTo(440, 3);
    expect(measureSettled(patch, 81)).toBeCloseTo(880, 3);
  });

  it('un nivel por encima del centro sube la afinación', () => {
    const center = measureSettled(createDefaultPatch());

    const sharp = createDefaultPatch();
    sharp.pitchEnvelope = { rates: [99, 99, 99, 99], levels: [80, 80, 80, 80] };

    expect(measureSettled(sharp)).toBeGreaterThan(center);
  });

  it('un nivel por debajo del centro baja la afinación', () => {
    const center = measureSettled(createDefaultPatch());

    const flat = createDefaultPatch();
    flat.pitchEnvelope = { rates: [99, 99, 99, 99], levels: [20, 20, 20, 20] };

    expect(measureSettled(flat)).toBeLessThan(center);
  });

  it('modula la frecuencia de todos los operadores, no sólo del portador', () => {
    const patch = createDefaultPatch();
    patch.algorithm = 1;
    // Prende un segundo operador como portador propio para medir su afinación
    // por separado de la del operador 1.
    patch.operators[1].outputLevel = 99;
    patch.operators[1].coarse = 2;
    patch.operators[0].outputLevel = 0;

    const center = measureSettled(patch);

    const sharp = createDefaultPatch();
    sharp.operators[1].outputLevel = 99;
    sharp.operators[1].coarse = 2;
    sharp.operators[0].outputLevel = 0;
    sharp.pitchEnvelope = { rates: [99, 99, 99, 99], levels: [80, 80, 80, 80] };

    expect(measureSettled(sharp)).toBeGreaterThan(center);
  });

  it('con una etapa lenta, la afinación se desliza hacia el objetivo en vez de saltar', () => {
    const patch = createDefaultPatch();
    patch.pitchEnvelope = { rates: [20, 99, 99, 99], levels: [80, 80, 80, 80] };

    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);
    engine.noteOn(69, 100);

    const early = estimateFrequency(renderBlocks(engine, 2048), SAMPLE_RATE);
    const late = estimateFrequency(renderBlocks(engine, FRAMES), SAMPLE_RATE);

    expect(late).toBeGreaterThan(early);
  });

  it('los extremos 0 y 99 desvían la misma magnitud a cada lado del centro', () => {
    const center = measureSettled(createDefaultPatch());

    const sharp = createDefaultPatch();
    sharp.pitchEnvelope = { rates: [99, 99, 99, 99], levels: [99, 99, 99, 99] };

    const flat = createDefaultPatch();
    flat.pitchEnvelope = { rates: [99, 99, 99, 99], levels: [0, 0, 0, 0] };

    const up = centsBetween(center, measureSettled(sharp));
    const down = centsBetween(center, measureSettled(flat));

    expect(up).toBeCloseTo(-down, 0);
  });

  it('el robo de voz no deja la afinación desviada tras la reasignación (RF-21)', () => {
    // Polifonía 1: la única voz se roba a sí misma en el segundo note-on,
    // mientras su envolvente de tono —centrada— todavía está en la fundida
    // rápida del robo.
    const engine = createEngine({ sampleRate: SAMPLE_RATE, polyphony: 1 });
    const patch = createDefaultPatch();
    patch.operators[0].envelope = { rates: [99, 99, 99, 60], levels: [99, 99, 99, 0] };
    engine.setPatch(patch);

    engine.noteOn(60, 100);
    renderBlocks(engine, 512);
    engine.noteOff(60);
    renderBlocks(engine, 512);

    engine.noteOn(69, 100);
    renderBlocks(engine, WARMUP_FRAMES);

    const settled = estimateFrequency(renderBlocks(engine, FRAMES), SAMPLE_RATE);
    expect(settled).toBeCloseTo(440, 1);
  });
});
