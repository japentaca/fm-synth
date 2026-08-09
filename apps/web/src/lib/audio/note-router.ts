import { HeldNoteTracker } from './held-notes';

/**
 * Lo mínimo que `NoteRouter` necesita del `AudioContext` real: el reloj para
 * resolver `atFrame` (RF-22) y el estado/`resume()` que exige la política de
 * autoplay del navegador. Una interfaz propia, no `AudioContext` completo,
 * para poder testear con un doble sin DOM real (mismo patrón que
 * `keyboard-input.ts`).
 */
export interface NoteRouterClock {
  readonly currentTime: number;
  readonly sampleRate: number;
  // `string`, no una unión cerrada: `AudioContextState` real trae además
  // `'interrupted'` (Safari) y esta interfaz sólo necesita distinguir
  // `'suspended'` del resto para decidir si hace falta `resume()`.
  readonly state: string;
  resume(): Promise<void>;
}

export interface NoteRouterSynth {
  noteOn(note: number, velocity: number, atFrame?: number): void;
  noteOff(note: number, atFrame?: number): void;
}

export interface NoteRouterPreview {
  context: NoteRouterClock;
  node: NoteRouterSynth;
}

export interface NoteRouterHost {
  /** Garantiza (creando si hace falta) el preview activo; `null` si no se pudo. */
  ensurePreview(): Promise<NoteRouterPreview | null>;
  /** El preview activo AHORA, sin crear uno nuevo — o `null` si todavía no existe. */
  getActivePreview(): NoteRouterPreview | null;
}

function computeAtFrame(context: NoteRouterClock): number {
  return Math.round(context.currentTime * context.sampleRate);
}

/**
 * Enruta `noteOn`/`noteOff` de las cuatro fuentes de entrada (botón de
 * prueba, teclado físico, teclado en pantalla, MIDI) hacia el único preview
 * activo, resolviendo dos cosas que ninguna fuente puede resolver por sí
 * sola:
 *
 * - Cuántas fuentes sostienen cada nota a la vez (`HeldNoteTracker`), para
 *   que soltar una no corte la nota mientras otra la sigue sosteniendo.
 * - Con qué generación de "apretar" corresponde cada `noteOn` en vuelo: si
 *   la nota se suelta y se vuelve a apretar mientras el primer intento
 *   todavía está esperando `ensurePreview()`/`resume()` (los únicos dos
 *   puntos de suspensión de la ruta), el intento viejo tiene que abortar sin
 *   mandar nada — si ganara la carrera, mandaría la velocidad de una
 *   pulsación que ya nadie sostiene, no la de la que sigue sostenida.
 */
export class NoteRouter {
  private readonly heldNotes = new HeldNoteTracker();

  // Generación vigente por nota: se asigna en cada transición 0→1 real
  // (`heldNotes.press` devuelve `true`). Un `playNote` en vuelo que, al
  // resolver sus `await`, ve que la generación cambió sabe que fue superado
  // por un release+re-press más nuevo y aborta sin tocar el motor.
  private readonly generationByNote = new Map<number, number>();
  private nextGeneration = 0;

  // Generación para la que de verdad se mandó un `noteOn` al motor. Sin
  // esto, `stopNote` no puede distinguir "el noteOn de esta generación ya
  // salió, corresponde un noteOff" de "esta generación fue abandonada en
  // pleno vuelo, no hay nada que apagar".
  private readonly sentNoteOnGeneration = new Map<number, number>();

  constructor(private readonly host: NoteRouterHost) {}

  async playNote(note: number, velocity: number): Promise<void> {
    if (!this.heldNotes.press(note)) return;

    const generation = ++this.nextGeneration;
    this.generationByNote.set(note, generation);

    const active = await this.host.ensurePreview();
    if (!active) return;

    // `resume()` es OTRO punto de suspensión (típico en la primera nota de
    // la sesión, con el `AudioContext` recién creado en `'suspended'`): la
    // revalidación de generación tiene que repetirse DESPUÉS de él, no sólo
    // antes — si se soltó y volvió a apretar la nota mientras `resume()`
    // estaba pendiente, comprobar sólo antes de ese await deja pasar un
    // `noteOn` con la velocidad de la pulsación vieja.
    if (active.context.state === 'suspended') await active.context.resume();

    if (this.generationByNote.get(note) !== generation) return;

    this.sentNoteOnGeneration.set(note, generation);
    active.node.noteOn(note, velocity, computeAtFrame(active.context));
  }

  stopNote(note: number): void {
    if (!this.heldNotes.release(note)) return;

    const generation = this.generationByNote.get(note);
    this.generationByNote.delete(note);
    if (generation === undefined) return;

    // Nunca se mandó el `noteOn` de ESTA generación (todavía en vuelo, o ya
    // abortado por una generación más nueva): no hay nada que apagar, y
    // mandar un `noteOff` sin `noteOn` pareado sería un evento huérfano.
    if (this.sentNoteOnGeneration.get(note) !== generation) return;
    this.sentNoteOnGeneration.delete(note);

    const active = this.host.getActivePreview();
    active?.node.noteOff(note, computeAtFrame(active.context));
  }

  /** Limpia todo el estado sin mandar ningún `noteOff` (el nodo ya se está cerrando). */
  clear(): void {
    this.heldNotes.clear();
    this.generationByNote.clear();
    this.sentNoteOnGeneration.clear();
  }
}
