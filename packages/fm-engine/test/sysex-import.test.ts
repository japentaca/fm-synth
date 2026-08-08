import { parseSysExBank, type Patch } from '@fm/core';
import { describe, expect, it } from 'vitest';
import { createEngine, renderBlocks } from '../src/index';
import { concatBuffers } from './helpers/measure';
import { packBank } from '../../fm-core/test/fixtures/sysex-encode';
import { buildReferenceBankVoices } from '../../fm-core/test/fixtures/reference-bank';

const SAMPLE_RATE = 48_000;
const ATTACK_FRAMES = 4096;
const RELEASE_FRAMES = 4096;
const STABILITY_LIMIT = 4.0;

/** Ataque más liberación: cubre las dos mitades de la envolvente en un barrido. */
function renderNoteLifecycle(patch: Patch): Float32Array {
  const engine = createEngine({ sampleRate: SAMPLE_RATE });
  engine.setPatch(patch);
  engine.noteOn(69, 100);
  const attack = renderBlocks(engine, ATTACK_FRAMES);

  engine.noteOff(69);
  const release = renderBlocks(engine, RELEASE_FRAMES);

  return concatBuffers(attack, release);
}

function findInstability(buffer: Float32Array): number {
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = buffer[i];
    if (!Number.isFinite(sample) || Math.abs(sample) > STABILITY_LIMIT) return i;
  }
  return -1;
}

describe('importación de banco SysEx: estabilidad numérica (§7.3, RNF-2)', () => {
  it('las 32 voces importadas no producen NaN/Inf ni exceden ±4.0 de excursión', () => {
    const patches = parseSysExBank(packBank(buildReferenceBankVoices()));
    expect(patches).toHaveLength(32);

    const unstable = patches
      .map((patch, index) => ({ index, patch, at: findInstability(renderNoteLifecycle(patch)) }))
      .filter((result) => result.at !== -1);

    expect(
      unstable.map(({ index, patch, at }) => `voz ${index + 1} "${patch.name}" en la muestra ${at}`)
    ).toEqual([]);
  });
});
