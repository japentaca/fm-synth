import { describe, expect, it } from 'vitest';
import { HeldNoteTracker } from '../../src/lib/audio/held-notes';

describe('HeldNoteTracker', () => {
  it('press() de una nota nueva devuelve true (hay que encenderla)', () => {
    const tracker = new HeldNoteTracker();
    expect(tracker.press(60)).toBe(true);
  });

  it('press() de una nota ya sostenida por otra fuente devuelve false (no retriggerear)', () => {
    const tracker = new HeldNoteTracker();
    tracker.press(60);
    expect(tracker.press(60)).toBe(false);
  });

  it('release() sólo devuelve true cuando la última fuente suelta la nota', () => {
    const tracker = new HeldNoteTracker();
    tracker.press(60);
    tracker.press(60); // dos fuentes sosteniendo la misma nota

    expect(tracker.release(60)).toBe(false); // sigue sonando por la otra fuente
    expect(tracker.isHeld(60)).toBe(true);

    expect(tracker.release(60)).toBe(true); // última fuente: hay que apagarla
    expect(tracker.isHeld(60)).toBe(false);
  });

  it('release() de una nota que nadie sostiene devuelve false y no revienta', () => {
    const tracker = new HeldNoteTracker();
    expect(tracker.release(60)).toBe(false);
  });

  it('lleva la cuenta de cada nota de forma independiente', () => {
    const tracker = new HeldNoteTracker();
    tracker.press(60);
    tracker.press(64);

    expect(tracker.release(64)).toBe(true);
    expect(tracker.isHeld(60)).toBe(true);
    expect(tracker.isHeld(64)).toBe(false);
  });

  it('tras soltar del todo, volver a presionar la misma nota vuelve a devolver true', () => {
    const tracker = new HeldNoteTracker();
    tracker.press(60);
    tracker.release(60);
    expect(tracker.press(60)).toBe(true);
  });

  it('clear() suelta todo el estado sin emitir nada', () => {
    const tracker = new HeldNoteTracker();
    tracker.press(60);
    tracker.press(64);
    tracker.clear();

    expect(tracker.isHeld(60)).toBe(false);
    expect(tracker.isHeld(64)).toBe(false);
    expect(tracker.press(60)).toBe(true);
  });
});
