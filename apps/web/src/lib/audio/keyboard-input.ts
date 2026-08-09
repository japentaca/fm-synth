/**
 * Nota base de la fila de disparo del teclado físico: 'a' sobre C4 (RF-23).
 * `OnScreenKeyboard.svelte` reutiliza el mismo layout para etiquetar cada
 * tecla en pantalla con su equivalente físico — una sola definición
 * autoritativa del mapeo, no dos que puedan divergir.
 */
export const KEYBOARD_BASE_NOTE = 60;

/**
 * El teclado físico y el teclado en pantalla no tienen sensor de velocidad
 * de pulsación: RF-16 (sensibilidad a la velocidad) sólo tiene una señal real
 * que interpretar cuando la nota llega por MIDI (ver midi-input.ts). Un valor
 * medio fijo evita que ambas entradas suenen siempre al máximo o al mínimo.
 */
export const KEYBOARD_VELOCITY = 100;

/** Distribución tipo "teclado de piano sobre QWERTY", de grave a agudo. */
export const COMPUTER_KEYBOARD_LAYOUT: ReadonlyArray<{ key: string; semitone: number }> = [
  { key: 'a', semitone: 0 },
  { key: 'w', semitone: 1 },
  { key: 's', semitone: 2 },
  { key: 'e', semitone: 3 },
  { key: 'd', semitone: 4 },
  { key: 'f', semitone: 5 },
  { key: 't', semitone: 6 },
  { key: 'g', semitone: 7 },
  { key: 'y', semitone: 8 },
  { key: 'h', semitone: 9 },
  { key: 'u', semitone: 10 },
  { key: 'j', semitone: 11 },
  { key: 'k', semitone: 12 },
  { key: 'o', semitone: 13 },
  { key: 'l', semitone: 14 },
  { key: 'p', semitone: 15 },
  { key: ';', semitone: 16 }
];

const SEMITONE_BY_KEY = new Map(COMPUTER_KEYBOARD_LAYOUT.map(({ key, semitone }) => [key, semitone]));

/** Nota MIDI para una tecla física dada, o `null` si no está mapeada. */
export function noteForKeyboardKey(key: string): number | null {
  const semitone = SEMITONE_BY_KEY.get(key.toLowerCase());
  return semitone === undefined ? null : KEYBOARD_BASE_NOTE + semitone;
}

export interface NoteInputHandlers {
  onNoteOn(note: number, velocity: number): void;
  onNoteOff(note: number): void;
}

export interface NoteInputController {
  disconnect(): void;
}

// Chequeo por forma (`tagName`), no `instanceof HTMLElement`: esta función
// corre tanto en el navegador como bajo Vitest en Node (sin DOM real), donde
// la clase global `HTMLElement` no existe — un `instanceof` contra un
// identificador no declarado lanza `ReferenceError` ahí mismo.
function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!element || typeof element.tagName !== 'string') return false;
  return element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || element.isContentEditable === true;
}

/**
 * Conecta el teclado físico de la computadora como entrada de notas (RF-23),
 * a nivel de `window`: el editor no tiene todavía ningún campo de texto, pero
 * el chequeo de foco evita secuestrar la escritura si alguno se agrega más
 * adelante. Repeticiones de `keydown` por tecla sostenida (`event.repeat`) y
 * combinaciones con modificador se ignoran para no disparar la nota de nuevo
 * en cada repetición del sistema operativo.
 */
export function connectComputerKeyboardInput(
  handlers: NoteInputHandlers,
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window
): NoteInputController {
  const heldKeys = new Set<string>();

  const onKeyDown = (event: Event): void => {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.repeat || keyboardEvent.altKey || keyboardEvent.ctrlKey || keyboardEvent.metaKey) return;
    if (isTextEntryTarget(keyboardEvent.target)) return;

    const key = keyboardEvent.key.toLowerCase();
    const note = noteForKeyboardKey(key);
    if (note === null || heldKeys.has(key)) return;

    heldKeys.add(key);
    handlers.onNoteOn(note, KEYBOARD_VELOCITY);
  };

  const onKeyUp = (event: Event): void => {
    const key = (event as KeyboardEvent).key.toLowerCase();
    if (!heldKeys.delete(key)) return;

    const note = noteForKeyboardKey(key);
    if (note !== null) handlers.onNoteOff(note);
  };

  // Si la ventana pierde el foco con teclas sostenidas (alt-tab, DevTools),
  // nunca llega el `keyup` correspondiente: sin esto la nota queda sonando
  // para siempre, el mismo riesgo de "silencio irrecuperable" que documenta
  // §4.1 para el límite del servidor, aquí en el límite de la entrada.
  const releaseAll = (): void => {
    for (const key of heldKeys) {
      const note = noteForKeyboardKey(key);
      if (note !== null) handlers.onNoteOff(note);
    }
    heldKeys.clear();
  };

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', releaseAll);

  return {
    disconnect(): void {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', releaseAll);
      releaseAll();
    }
  };
}
