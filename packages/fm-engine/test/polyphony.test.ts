import { createDefaultPatch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createEngine, DEFAULT_POLYPHONY, renderBlocks } from '../src/index';
import { concatBuffers, maxSampleJump, peakAmplitude } from './helpers/measure';

const SAMPLE_RATE = 48_000;

/** Umbral de discontinuidad de §7.4, también válido para el robo de voz (RF-21). */
const MAX_JUMP = 0.1;

/**
 * Ataque instantáneo y liberación lenta: deja una voz sonando en plena
 * liberación durante miles de muestras, ventana en la que el robo tiene que
 * encontrarla en vez de la más antigua sonando.
 */
function slowReleasePatch() {
  const patch = createDefaultPatch();
  patch.operators[0].envelope = { rates: [99, 99, 99, 60], levels: [99, 99, 99, 0] };
  return patch;
}

describe('robo de voz (RF-21)', () => {
  it('roba primero la voz más antigua en liberación, no la más antigua sonando', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    engine.setPatch(slowReleasePatch());

    const notes = Array.from({ length: DEFAULT_POLYPHONY }, (_, i) => 40 + i);
    for (const note of notes) engine.noteOn(note, 100);
    renderBlocks(engine, engine.blockSize);

    expect(engine.metrics().activeVoices).toBe(DEFAULT_POLYPHONY);

    // Se libera una voz que no es la más antigua (índice 10, no el índice 0):
    // si el robo ignorara la liberación y sólo mirara antigüedad, robaría la
    // voz de notes[0] en su lugar.
    engine.noteOff(notes[10]);
    renderBlocks(engine, engine.blockSize);

    renderBlocks(engine, 4096);

    // Con la liberación a velocidad 60 todavía en curso (tarda miles de
    // muestras en llegar a cero), la nueva nota no encuentra voces libres.
    engine.noteOn(90, 100);
    renderBlocks(engine, 4096);

    // notes[0] nunca se soltó. Si sigue vivo, este note-off lo apaga y la
    // cuenta de voces activas baja en uno. Si en cambio fue la voz robada,
    // ya no hay ninguna voz activa con esa nota: el note-off no encuentra a
    // quién apagar y la cuenta se queda igual.
    engine.noteOff(notes[0]);
    renderBlocks(engine, 16_384);

    expect(engine.metrics().activeVoices).toBe(DEFAULT_POLYPHONY - 1);
  });

  it('el robo no produce un salto audible en la señal', () => {
    // Polifonía 1: la única voz está siempre robándose a sí misma en el
    // segundo note-on, sin otras voces sumadas que enmascaren el empalme.
    const engine = createEngine({ sampleRate: SAMPLE_RATE, polyphony: 1 });
    engine.setPatch(slowReleasePatch());

    engine.noteOn(60, 100);
    const attack = renderBlocks(engine, 512);

    engine.noteOff(60);
    // Liberación a velocidad 60: sigue muy por encima de cero acá.
    const releasing = renderBlocks(engine, 512);
    expect(peakAmplitude(releasing.subarray(releasing.length - 128))).toBeGreaterThan(0.5);

    engine.noteOn(72, 100);
    const stolen = renderBlocks(engine, 512);

    expect(maxSampleJump(concatBuffers(attack, releasing, stolen))).toBeLessThan(MAX_JUMP);
  });
});

describe('disparo con precisión de muestra (RF-22)', () => {
  it('una nota con offset no suena antes de su muestra ni queda alineada al inicio del bloque', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    const offset = 40;

    engine.noteOn(69, 100, offset);

    const block = new Float32Array(engine.blockSize);
    engine.process(block);

    for (let i = 0; i < offset; i += 1) {
      expect(block[i]).toBe(0);
    }
    expect(peakAmplitude(block.subarray(offset))).toBeGreaterThan(0);
  });

  it('dos notas con offsets distintos en el mismo bloque arrancan en sus muestras exactas', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });
    const firstOffset = 10;
    const secondOffset = 90;

    engine.noteOn(60, 100, firstOffset);
    engine.noteOn(72, 100, secondOffset);

    const block = new Float32Array(engine.blockSize);
    engine.process(block);

    for (let i = 0; i < firstOffset; i += 1) {
      expect(block[i]).toBe(0);
    }
    expect(peakAmplitude(block.subarray(firstOffset, secondOffset))).toBeGreaterThan(0);
    expect(engine.metrics().activeVoices).toBe(2);
  });

  it('rechaza un offset fuera del bloque', () => {
    const engine = createEngine({ sampleRate: SAMPLE_RATE });

    expect(() => engine.noteOn(69, 100, engine.blockSize)).toThrow(RangeError);
    expect(() => engine.noteOn(69, 100, -1)).toThrow(RangeError);
  });
});
