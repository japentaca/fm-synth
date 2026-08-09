<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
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

  // Activar por teclado (RF-29) es una fuente de press/release aparte del
  // puntero: `HeldNoteTracker` ya cuenta por fuente, así que Tab+mantener
  // Enter en una tecla y tocarla a la vez con el puntero no pierde ninguno
  // de los dos releases. Mismo patrón que el botón de nota de prueba de
  // +page.svelte — guardia de `event.repeat` para no repetir el note-on en
  // cada auto-repetición del sistema operativo mientras la tecla queda
  // apretada.
  //
  // Sólo existe UNA tecla física Enter y UNA Espacio en el teclado: cada una
  // sostiene, a lo sumo, una nota a la vez. Por eso el estado se rastrea por
  // TECLA FÍSICA (qué nota activó Enter, qué nota activó Espacio), no por
  // nota ni por el botón que esté enfocado en cada momento — un `keyup`
  // apunta al elemento que tenga el foco EN ESE INSTANTE, no al que recibió
  // el `keydown` original, así que si se guardara el estado en el botón
  // (p. ej. contando por `note`) un ciclo de Tab-afuera-y-Tab-de-vuelta
  // sobre el mismo botón, con una tecla nueva presionada en el medio, podía
  // hacer que el `keyup` tardío de la tecla vieja liberase la nota de la
  // tecla nueva por error. Resolviendo directamente "qué nota encendió
  // Enter/Espacio" ese desfasaje de foco no importa: la liberación siempre
  // apaga la nota correcta, la haya encendido quien la haya encendido.
  let enterHeldNote: number | null = null;
  let spaceHeldNote: number | null = null;

  function onKeyKeyDown(note: number, event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.key === 'Enter') {
      if (enterHeldNote !== null) return;
      enterHeldNote = note;
    } else {
      if (spaceHeldNote !== null) return;
      spaceHeldNote = note;
    }
    press(note);
  }

  function onKeyKeyUp(note: number, event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (event.key === 'Enter') {
      if (enterHeldNote === null) return;
      const held = enterHeldNote;
      enterHeldNote = null;
      release(held);
    } else {
      if (spaceHeldNote === null) return;
      const held = spaceHeldNote;
      spaceHeldNote = null;
      release(held);
    }
  }

  // Mover el foco (Tab, clic en otro control) mientras una tecla física
  // sigue apretada deja la nota sonando para siempre si no se libera acá: el
  // `keyup` llega al elemento que tenga el foco en ese momento, no al botón
  // que iba a recibirlo, así que nunca se llama a `release()` desde ahí.
  // `onKeyBlur` libera lo que ESTE botón tenga pendiente en cualquiera de
  // las dos teclas; mismo riesgo que documenta
  // `connectComputerKeyboardInput` en keyboard-input.ts para el teclado
  // físico (ahí resuelto con un listener de `blur` en `window`, acá con uno
  // por tecla porque el evento que importa es perder el foco de ESE botón).
  function onKeyBlur(note: number): void {
    if (enterHeldNote === note) {
      enterHeldNote = null;
      release(note);
    }
    if (spaceHeldNote === note) {
      spaceHeldNote = null;
      release(note);
    }
  }

  // Red de seguridad para alt-tab / DevTools: la ventana pierde el foco sin
  // que ningún botón individual dispare `blur` (el elemento activo sigue
  // siendo el mismo), así que sin esto una tecla sostenida con Enter en ese
  // momento queda sonando para siempre — mismo patrón que `releaseAll` en
  // keyboard-input.ts.
  function releaseAllKeyboardHeld(): void {
    if (enterHeldNote !== null) {
      const held = enterHeldNote;
      enterHeldNote = null;
      release(held);
    }
    if (spaceHeldNote !== null) {
      const held = spaceHeldNote;
      spaceHeldNote = null;
      release(held);
    }
  }

  onMount(() => {
    window.addEventListener('blur', releaseAllKeyboardHeld);
    return () => window.removeEventListener('blur', releaseAllKeyboardHeld);
  });

  onDestroy(releaseAllKeyboardHeld);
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
      onkeydown={(event) => onKeyKeyDown(k.note, event)}
      onkeyup={(event) => onKeyKeyUp(k.note, event)}
      onblur={() => onKeyBlur(k.note)}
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
