import { describe, expect, it } from 'vitest';
import {
  createEngine,
  DEFAULT_BLOCK_SIZE,
  DEFAULT_POLYPHONY,
  renderBlocks
} from '../src/index';

const SAMPLE_RATE = 48_000;

describe('createEngine', () => {
  it('toma los valores por defecto del cuanto de render y de la polifonía', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });

    expect(engine.sampleRate).toBe(SAMPLE_RATE);
    expect(engine.blockSize).toBe(DEFAULT_BLOCK_SIZE);
    expect(engine.polyphony).toBe(DEFAULT_POLYPHONY);
  });

  it('rechaza opciones fuera de rango en la construcción, no en el camino de audio', () => {
    expect(() => createEngine({ sampleRate: 0 })).toThrow(RangeError);
    expect(() => createEngine({ sampleRate: Number.NaN })).toThrow(RangeError);
    expect(() => createEngine({ sampleRate: SAMPLE_RATE, blockSize: 0 })).toThrow(RangeError);
    expect(() => createEngine({ sampleRate: SAMPLE_RATE, blockSize: 12.5 })).toThrow(RangeError);
    expect(() => createEngine({ sampleRate: SAMPLE_RATE, polyphony: -1 })).toThrow(RangeError);
  });

  it('exige un bloque del tamaño declarado', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE, blockSize: 64 });

    expect(() => engine.process(new Float32Array(63))).toThrow(RangeError);
    expect(() => engine.process(new Float32Array(64))).not.toThrow();
  });

  it('devuelve la misma instancia de métricas, actualizada en el lugar', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    const metrics = engine.metrics();
    const block = new Float32Array(engine.blockSize);

    expect(metrics.blocksProcessed).toBe(0);

    engine.process(block);
    engine.process(block);

    expect(engine.metrics()).toBe(metrics);
    expect(metrics.blocksProcessed).toBe(2);
  });
});

describe('renderBlocks', () => {
  it('devuelve un buffer del tamaño pedido con un motor vacío', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    const frames = engine.blockSize * 4;

    const rendered = renderBlocks(engine, frames);

    expect(rendered).toBeInstanceOf(Float32Array);
    expect(rendered).toHaveLength(frames);
    expect(rendered.every((sample) => sample === 0)).toBe(true);
  });

  it('respeta el tamaño pedido cuando no es múltiplo del bloque', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE, blockSize: 64 });

    const rendered = renderBlocks(engine, 100);

    expect(rendered).toHaveLength(100);
    // Dos bloques completos procesados; del segundo se conservan 36 muestras.
    expect(engine.metrics().blocksProcessed).toBe(2);
  });

  it('no procesa nada para cero muestras', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });

    const rendered = renderBlocks(engine, 0);

    expect(rendered).toHaveLength(0);
    expect(engine.metrics().blocksProcessed).toBe(0);
  });

  it('rechaza una cantidad de muestras inválida', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });

    expect(() => renderBlocks(engine, -1)).toThrow(RangeError);
    expect(() => renderBlocks(engine, 1.5)).toThrow(RangeError);
  });
});
