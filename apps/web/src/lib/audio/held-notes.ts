/**
 * Cuenta cuántas fuentes de entrada (teclado físico, teclado en pantalla,
 * MIDI) sostienen cada nota a la vez. Sin este conteo, dos fuentes tocando la
 * misma nota — p.ej. la tecla física `a` y "Tecla C4" en pantalla, que
 * comparten a propósito el mismo layout (RF-23) — se pisan: soltar cualquiera
 * de las dos corta la nota aunque la otra la siga sosteniendo, y presionar
 * ambas dispara dos note-on para la misma nota en el motor.
 */
export class HeldNoteTracker {
  private readonly counts = new Map<number, number>();

  /** `true` si esta es la primera fuente en sostener la nota (hay que encenderla). */
  press(note: number): boolean {
    const count = this.counts.get(note) ?? 0;
    this.counts.set(note, count + 1);
    return count === 0;
  }

  /** `true` si esta fue la última fuente en soltar la nota (hay que apagarla). */
  release(note: number): boolean {
    const count = this.counts.get(note);
    if (count === undefined) return false;
    if (count <= 1) {
      this.counts.delete(note);
      return true;
    }
    this.counts.set(note, count - 1);
    return false;
  }

  isHeld(note: number): boolean {
    return this.counts.has(note);
  }

  clear(): void {
    this.counts.clear();
  }
}
