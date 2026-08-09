import { describe, expect, it } from 'vitest';
import { isBlackKey, midiNoteName } from '../../src/lib/audio/piano-keys';

describe('midiNoteName', () => {
  it('nombra C4 (nota 60) en notación científica', () => {
    expect(midiNoteName(60)).toBe('C4');
  });

  it('nombra octavas adyacentes y sostenidos correctamente', () => {
    expect(midiNoteName(61)).toBe('C#4');
    expect(midiNoteName(72)).toBe('C5');
    expect(midiNoteName(48)).toBe('C3');
  });

  it('nombra la nota MIDI 0 (C-1, límite inferior del protocolo)', () => {
    expect(midiNoteName(0)).toBe('C-1');
  });
});

describe('isBlackKey', () => {
  it('identifica las cinco teclas negras de una octava', () => {
    const black = [1, 3, 6, 8, 10].map((semitone) => 60 + semitone);
    for (const note of black) expect(isBlackKey(note)).toBe(true);
  });

  it('identifica las siete teclas blancas de una octava', () => {
    const white = [0, 2, 4, 5, 7, 9, 11].map((semitone) => 60 + semitone);
    for (const note of white) expect(isBlackKey(note)).toBe(false);
  });
});
