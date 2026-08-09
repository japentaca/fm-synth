const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
const BLACK_KEY_SEMITONES = new Set([1, 3, 6, 8, 10]);

/** Nombre de nota en notación científica (C4 = nota MIDI 60). */
export function midiNoteName(note: number): string {
  const semitone = ((note % 12) + 12) % 12;
  const octave = Math.floor(note / 12) - 1;
  return `${NOTE_NAMES[semitone]}${octave}`;
}

/** Si la tecla de piano correspondiente a esta nota es negra (sostenido). */
export function isBlackKey(note: number): boolean {
  return BLACK_KEY_SEMITONES.has(((note % 12) + 12) % 12);
}
