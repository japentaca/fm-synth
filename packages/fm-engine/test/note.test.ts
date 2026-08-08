import { createDefaultPatch, type Patch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createEngine, renderBlocks } from '../src/index';
import { centsBetween, estimateFrequency, peakAmplitude } from './helpers/measure';

const SAMPLE_RATE = 48_000;
const FRAMES = 16_384;

/** Dispara una nota con el patch dado y devuelve el buffer resultante. */
function renderNote(patch: Patch, note: number, frames = FRAMES): Float32Array {
  const engine = createEngine({ sampleRate: SAMPLE_RATE });
  engine.setPatch(patch);
  engine.noteOn(note, 100);

  return renderBlocks(engine, frames);
}

function measureNote(patch: Patch, note: number, frames = FRAMES): number {
  return estimateFrequency(renderNote(patch, note, frames), SAMPLE_RATE);
}

describe('modo ratio', () => {
  it('suena en el múltiplo declarado de la nota', () => {
    const patch = createDefaultPatch();

    expect(measureNote(patch, 69)).toBeCloseTo(440, 1);
    expect(measureNote(patch, 81)).toBeCloseTo(880, 1);

    patch.operators[0].coarse = 2;
    expect(measureNote(patch, 69)).toBeCloseTo(880, 1);

    patch.operators[0].coarse = 0;
    expect(measureNote(patch, 69)).toBeCloseTo(220, 1);
  });
});

describe('modo fixed', () => {
  it('suena a frecuencia absoluta, sea cual sea la nota', () => {
    const patch = createDefaultPatch();
    patch.operators[0].mode = 'fixed';
    patch.operators[0].coarse = 3;
    patch.operators[0].fine = 0;

    expect(measureNote(patch, 69)).toBeCloseTo(1000, 0);
    expect(measureNote(patch, 40)).toBeCloseTo(1000, 0);
    expect(measureNote(patch, 90)).toBeCloseTo(1000, 0);
  });
});

describe('detune', () => {
  it('desplaza la afinación en el sentido y la magnitud esperados', () => {
    const patch = createDefaultPatch();
    const reference = measureNote(patch, 69);

    patch.operators[0].detune = 7;
    const sharp = measureNote(patch, 69);

    patch.operators[0].detune = -7;
    const flat = measureNote(patch, 69);

    expect(sharp).toBeGreaterThan(reference);
    expect(flat).toBeLessThan(reference);
    expect(centsBetween(reference, sharp)).toBeCloseTo(11.9, 0);
    expect(centsBetween(reference, flat)).toBeCloseTo(-11.9, 0);
  });
});

describe('transpose', () => {
  it('desplaza la voz entera, dos octavas en cada sentido', () => {
    const patch = createDefaultPatch();

    patch.transpose = 24;
    expect(measureNote(patch, 69)).toBeCloseTo(1760, 0);

    patch.transpose = -24;
    expect(measureNote(patch, 69)).toBeCloseTo(110, 1);
  });
});

describe('oscillatorSync', () => {
  function renderTwoNotes(patch: Patch): [Float32Array, Float32Array] {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(patch);

    engine.noteOn(69, 100);
    const first = renderBlocks(engine, 512);

    // La segunda nota espera a que termine la liberación de la primera: con la
    // envolvente conectada, el note-off ya no apaga la voz de inmediato.
    engine.noteOff(69);
    renderBlocks(engine, 512);

    engine.noteOn(69, 100);
    const second = renderBlocks(engine, 512);

    return [first, second];
  }

  it('con sync, dos note-on producen la misma señal muestra a muestra', () => {
    const patch = createDefaultPatch();
    patch.oscillatorSync = true;

    const [first, second] = renderTwoNotes(patch);

    expect(Array.from(second)).toEqual(Array.from(first));
  });

  it('sin sync, la fase corre libre y el ataque no se repite', () => {
    const patch = createDefaultPatch();
    patch.oscillatorSync = false;

    const [first, second] = renderTwoNotes(patch);

    expect(Array.from(second)).not.toEqual(Array.from(first));
  });
});

describe('nivel de salida', () => {
  it('el patch por defecto entrega una sinusoide a plena escala', () => {
    const rendered = renderNote(createDefaultPatch(), 69, 4096);

    expect(peakAmplitude(rendered)).toBeCloseTo(1, 2);
  });

  it('un operador en nivel 0 no aporta señal', () => {
    const patch = createDefaultPatch();
    patch.operators[0].outputLevel = 0;

    const rendered = renderNote(patch, 69, 1024);

    expect(peakAmplitude(rendered)).toBe(0);
  });

  it('un operador deshabilitado tampoco', () => {
    const patch = createDefaultPatch();
    patch.operators[0].enabled = false;

    const rendered = renderNote(patch, 69, 1024);

    expect(peakAmplitude(rendered)).toBe(0);
  });
});

describe('voces', () => {
  it('el note-off libera la voz, que se apaga al terminar la envolvente', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.noteOn(69, 100);
    renderBlocks(engine, 128);

    expect(engine.metrics().activeVoices).toBe(1);

    // La voz sigue contando mientras dura la cola de liberación (RF-7).
    engine.noteOff(69);
    const release = renderBlocks(engine, 128);

    expect(engine.metrics().activeVoices).toBe(1);
    expect(peakAmplitude(release)).toBeGreaterThan(0);

    const silence = renderBlocks(engine, 512);

    expect(engine.metrics().activeVoices).toBe(0);
    expect(peakAmplitude(silence.subarray(silence.length - 128))).toBe(0);
  });

  it('un cambio de patch reafina lo que ya está sonando', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.noteOn(69, 100);
    renderBlocks(engine, 128);

    const patch = createDefaultPatch();
    patch.operators[0].coarse = 2;
    engine.setPatch(patch);

    expect(estimateFrequency(renderBlocks(engine, FRAMES), SAMPLE_RATE)).toBeCloseTo(880, 1);
  });
});
