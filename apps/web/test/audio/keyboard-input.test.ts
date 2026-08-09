import { describe, expect, it, vi } from 'vitest';
import {
  COMPUTER_KEYBOARD_LAYOUT,
  KEYBOARD_BASE_NOTE,
  KEYBOARD_VELOCITY,
  connectComputerKeyboardInput,
  noteForKeyboardKey
} from '../../src/lib/audio/keyboard-input';

describe('COMPUTER_KEYBOARD_LAYOUT', () => {
  it('no repite tecla física ni semitono', () => {
    const keys = COMPUTER_KEYBOARD_LAYOUT.map((entry) => entry.key);
    const semitones = COMPUTER_KEYBOARD_LAYOUT.map((entry) => entry.semitone);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(semitones).size).toBe(semitones.length);
  });
});

describe('noteForKeyboardKey', () => {
  it('mapea la tecla base a la nota base', () => {
    expect(noteForKeyboardKey('a')).toBe(KEYBOARD_BASE_NOTE);
  });

  it('es insensible a mayúsculas', () => {
    expect(noteForKeyboardKey('A')).toBe(KEYBOARD_BASE_NOTE);
  });

  it('devuelve null para una tecla no mapeada', () => {
    expect(noteForKeyboardKey('1')).toBeNull();
    expect(noteForKeyboardKey('Escape')).toBeNull();
  });
});

/** Simula un `window` sin depender de un DOM real (entorno Vitest 'node'). */
class FakeEventTarget {
  private listeners = new Map<string, Set<(event: unknown) => void>>();

  addEventListener(type: string, listener: (event: unknown) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

function keyEvent(key: string, overrides: Partial<Record<string, unknown>> = {}) {
  return {
    key,
    repeat: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    target: null,
    ...overrides
  };
}

describe('connectComputerKeyboardInput', () => {
  it('note-on al presionar una tecla mapeada, con la velocidad fija del teclado', () => {
    const target = new FakeEventTarget();
    const onNoteOn = vi.fn();
    const onNoteOff = vi.fn();
    connectComputerKeyboardInput({ onNoteOn, onNoteOff }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('a'));

    expect(onNoteOn).toHaveBeenCalledExactlyOnceWith(KEYBOARD_BASE_NOTE, KEYBOARD_VELOCITY);
  });

  it('note-off al soltar la tecla', () => {
    const target = new FakeEventTarget();
    const onNoteOn = vi.fn();
    const onNoteOff = vi.fn();
    connectComputerKeyboardInput({ onNoteOn, onNoteOff }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('a'));
    target.dispatch('keyup', keyEvent('a'));

    expect(onNoteOff).toHaveBeenCalledExactlyOnceWith(KEYBOARD_BASE_NOTE);
  });

  it('un keydown repetido por auto-repetición del sistema no retriggerea la nota', () => {
    const target = new FakeEventTarget();
    const onNoteOn = vi.fn();
    connectComputerKeyboardInput({ onNoteOn, onNoteOff: vi.fn() }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('a'));
    target.dispatch('keydown', keyEvent('a', { repeat: true }));
    target.dispatch('keydown', keyEvent('a')); // sostenida sin keyup intermedio

    expect(onNoteOn).toHaveBeenCalledTimes(1);
  });

  it('ignora combinaciones con modificador (alt/ctrl/meta)', () => {
    const target = new FakeEventTarget();
    const onNoteOn = vi.fn();
    connectComputerKeyboardInput({ onNoteOn, onNoteOff: vi.fn() }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('a', { altKey: true }));
    target.dispatch('keydown', keyEvent('a', { ctrlKey: true }));
    target.dispatch('keydown', keyEvent('a', { metaKey: true }));

    expect(onNoteOn).not.toHaveBeenCalled();
  });

  it('ignora una tecla no mapeada sin llamar a los manejadores', () => {
    const target = new FakeEventTarget();
    const onNoteOn = vi.fn();
    connectComputerKeyboardInput({ onNoteOn, onNoteOff: vi.fn() }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('1'));

    expect(onNoteOn).not.toHaveBeenCalled();
  });

  it('no dispara nada cuando el foco está en un campo de texto', () => {
    const target = new FakeEventTarget();
    const onNoteOn = vi.fn();
    connectComputerKeyboardInput({ onNoteOn, onNoteOff: vi.fn() }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('a', { target: { tagName: 'INPUT' } }));

    expect(onNoteOn).not.toHaveBeenCalled();
  });

  it('al perder el foco de la ventana, suelta todas las teclas sostenidas', () => {
    const target = new FakeEventTarget();
    const onNoteOff = vi.fn();
    connectComputerKeyboardInput({ onNoteOn: vi.fn(), onNoteOff }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('a'));
    target.dispatch('keydown', keyEvent('s'));
    target.dispatch('blur', {});

    expect(onNoteOff).toHaveBeenCalledTimes(2);
  });

  it('disconnect() quita los listeners y no deja pendiente ninguna nota', () => {
    const target = new FakeEventTarget();
    const onNoteOff = vi.fn();
    const controller = connectComputerKeyboardInput({ onNoteOn: vi.fn(), onNoteOff }, target as unknown as Window);

    target.dispatch('keydown', keyEvent('a'));
    controller.disconnect();

    expect(onNoteOff).toHaveBeenCalledExactlyOnceWith(KEYBOARD_BASE_NOTE);
    expect(target.listenerCount('keydown')).toBe(0);
    expect(target.listenerCount('keyup')).toBe(0);
    expect(target.listenerCount('blur')).toBe(0);
  });
});
