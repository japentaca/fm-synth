<script lang="ts">
  import { COMPUTER_KEYBOARD_LAYOUT, KEYBOARD_BASE_NOTE, KEYBOARD_VELOCITY } from '$lib/audio/keyboard-input';
  import { HeldNoteTracker } from '$lib/audio/held-notes';
  import { isBlackKey, midiNoteName } from '$lib/audio/piano-keys';

  interface Props {
    onnoteon: (note: number, velocity: number) => void;
    onnoteoff: (note: number) => void;
  }

  let { onnoteon, onnoteoff }: Props = $props();

  // Mismo layout que el teclado físico (RF-23): cada tecla en pantalla
  // etiqueta también su equivalente físico, una sola definición autoritativa
  // del mapeo entre ambas entradas.
  const keys = COMPUTER_KEYBOARD_LAYOUT.map(({ key, semitone }) => {
    const note = KEYBOARD_BASE_NOTE + semitone;
    return { note, key, name: midiNoteName(note), black: isBlackKey(note) };
  });

  let activeNotes = $state(new Set<number>());

  // Ref-count por nota, no un booleano: en pantalla táctil, dos dedos pueden
  // sostener la MISMA tecla a la vez, cada uno con su propio `pointerId` — el
  // mismo riesgo que `HeldNoteTracker` ya resuelve para las otras fuentes de
  // entrada en +page.svelte. Sin contar por fuente, el primer dedo en soltar
  // cortaría la nota aunque el segundo la siga tocando.
  const held = new HeldNoteTracker();

  // Qué nota sostiene cada `pointerId`: un solo contacto puede disparar más
  // de un evento de fin (`pointerup` seguido de `pointerleave`, algo que los
  // navegadores táctiles hacen de verdad al levantar el dedo, porque dejar
  // de tocar también saca al puntero de encima del elemento). Sin esta
  // marca, el segundo evento del MISMO contacto volvería a llamar a
  // `held.release()` y robaría una de las cuentas que le corresponden a un
  // segundo dedo genuino sosteniendo la misma tecla.
  const pointerNotes = new Map<number, number>();

  function press(note: number): void {
    if (!held.press(note)) return;
    activeNotes = new Set(activeNotes).add(note);
    onnoteon(note, KEYBOARD_VELOCITY);
  }

  function release(note: number): void {
    if (!held.release(note)) return;
    const next = new Set(activeNotes);
    next.delete(note);
    activeNotes = next;
    onnoteoff(note);
  }

  function onKeyPointerDown(note: number, event: PointerEvent): void {
    pointerNotes.set(event.pointerId, note);
    press(note);
  }

  function onKeyPointerEnd(event: PointerEvent): void {
    const note = pointerNotes.get(event.pointerId);
    if (note === undefined) return;
    pointerNotes.delete(event.pointerId);
    release(note);
  }
</script>

<div class="on-screen-keyboard" role="group" aria-label="Teclado en pantalla">
  {#each keys as k (k.note)}
    <button
      type="button"
      class="key"
      class:black={k.black}
      class:active={activeNotes.has(k.note)}
      aria-label={`Tecla ${k.name}`}
      onpointerdown={(event) => onKeyPointerDown(k.note, event)}
      onpointerup={onKeyPointerEnd}
      onpointerleave={onKeyPointerEnd}
      onpointercancel={onKeyPointerEnd}
    >
      <span class="key-hint">{k.key.toUpperCase()}</span>
    </button>
  {/each}
</div>

<style>
  .on-screen-keyboard {
    display: flex;
    gap: 2px;
    touch-action: none;
    user-select: none;
  }

  .key {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    width: 36px;
    height: 120px;
    padding-bottom: 0.35rem;
    border: 1px solid #cbd5e0;
    border-radius: 0 0 4px 4px;
    background: white;
    color: #2d3748;
    cursor: pointer;
  }

  .key.black {
    width: 26px;
    height: 76px;
    margin: 0 -13px;
    background: #1a202c;
    color: #e2e8f0;
    border-color: #1a202c;
    z-index: 1;
  }

  .key.active {
    background: #2b6cb0;
    color: white;
    border-color: #2b6cb0;
  }

  .key-hint {
    font-size: 0.7rem;
    opacity: 0.7;
  }
</style>
