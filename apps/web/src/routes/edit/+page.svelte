<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { createPatchStore } from '$lib/patch-store';
  import AlgorithmPicker from '$lib/components/AlgorithmPicker.svelte';
  import OperatorPanel from '$lib/components/OperatorPanel.svelte';
  import SpectrumAnalyzer from '$lib/components/SpectrumAnalyzer.svelte';
  import OnScreenKeyboard from '$lib/components/OnScreenKeyboard.svelte';
  import { createFmSynthNode, type FmSynthNode } from '$lib/audio/fm-node';
  import { connectComputerKeyboardInput, type NoteInputController } from '$lib/audio/keyboard-input';
  import { connectMidiInput } from '$lib/audio/midi-input';
  import { HeldNoteTracker } from '$lib/audio/held-notes';

  /**
   * Store autoritativo único del patch (RF-30), local a esta ruta: el resto
   * de los paneles del editor (RF-27 a RF-29) llegan en sus propias
   * historias y se cuelgan del mismo store cuando lo hagan.
   */
  const patchStore = createPatchStore();

  function selectAlgorithm(algorithmNumber: number): void {
    patchStore.setParam('algorithm', algorithmNumber);
  }

  function changeOperatorParam(path: string, value: number | string | boolean): void {
    patchStore.setParam(path, value);
  }

  /**
   * Audio en vivo para el analizador de espectro (RF-28): el único worklet de
   * la página (RT-2) se crea al vuelo, ya sea por esta nota de prueba fija o
   * por la primera nota que llegue de teclado/MIDI (RF-23) más abajo — nunca
   * una segunda instancia. El `AnalyserNode` cuelga en serie de la salida del
   * worklet: `node → analyser → destination` es un único camino, no dos.
   */
  const PREVIEW_NOTE = 60;
  const PREVIEW_VELOCITY = 100;

  interface AudioPreview {
    context: AudioContext;
    node: FmSynthNode;
    analyser: AnalyserNode;
  }

  let preview: AudioPreview | null = $state(null);
  let audioError: string | null = $state(null);

  // Guarda la PROMESA en curso, no sólo `preview`: sin esto, dos llamadores
  // (p.ej. un `pointerdown` y un `keydown` casi simultáneos, antes de que el
  // primer `await createFmSynthNode` resuelva) verían `preview` todavía en
  // `null` y cada uno crearía su propio `AudioContext`/`FmSynthNode` — una
  // segunda instancia de worklet, justo lo que el criterio de aceptación de
  // RF-28 prohíbe. Mismo patrón que `loadFmSynthWorkletModule` en
  // `fm-node.ts` (RT-2).
  let previewPromise: Promise<AudioPreview | null> | null = null;

  // Si el componente se destruye (navegación fuera de /edit) mientras
  // `createFmSynthNode` sigue en curso, `onDestroy` ve `preview === null` y
  // no tiene nada que cerrar. Sin este flag, la promesa igual conecta el
  // nodo a `destination` y lo deja sonando sin ninguna referencia viva desde
  // la que cerrarlo.
  let destroyed = false;

  function ensurePreview(): Promise<AudioPreview | null> {
    if (previewPromise) return previewPromise;
    previewPromise = createPreview();
    return previewPromise;
  }

  async function createPreview(): Promise<AudioPreview | null> {
    audioError = null;

    const context = new AudioContext();
    let node: FmSynthNode;
    try {
      node = await createFmSynthNode(context);
    } catch {
      // `addModule` puede rechazar de verdad (404/MIME/CSP, fm-node.ts lo
      // documenta como un caso real) — sin cerrar acá, el `AudioContext` ya
      // creado queda huérfano, y cada reintento fallido suma otro hasta
      // agotar el límite de contextos vivos del navegador.
      await context.close().catch(() => {});
      audioError = 'No se pudo inicializar el audio del editor.';
      previewPromise = null;
      return null;
    }

    if (destroyed) {
      node.disconnect();
      await context.close().catch(() => {});
      return null;
    }

    const analyser = context.createAnalyser();
    node.connect(analyser).connect(context.destination);
    patchStore.attach(node);
    const created: AudioPreview = { context, node, analyser };
    preview = created;
    return created;
  }

  /**
   * El botón de prueba, el teclado en pantalla, el teclado físico y la
   * entrada MIDI (RF-23) comparten el mismo `preview` — un único worklet por
   * página (RT-2) — y por eso también comparten UNA sola cuenta de qué notas
   * están sostenidas: las cuatro fuentes pueden tocar la misma nota MIDI 60
   * (la tecla física 'a', "Tecla C4" en pantalla y `PREVIEW_NOTE` coinciden a
   * propósito). Si cada fuente llevara su propio estado de "sostenida"
   * (como ocurría antes con un `heldNote` separado para el botón de
   * prueba), soltar cualquiera de las fuentes cortaría la nota aunque otra
   * la siga sosteniendo. `HeldNoteTracker` cuenta por fuente: sólo la
   * primera en presionar dispara el `noteOn` real y sólo la última en
   * soltar dispara el `noteOff`.
   */
  const heldNotes = new HeldNoteTracker();

  // Notas para las que ya se envió el `noteOn` real al motor. Necesario
  // además de `heldNotes`: si la nota se suelta y se vuelve a presionar
  // mientras la PRIMERA llamada a `ensurePreview()` sigue pendiente (sólo
  // pasa en la nota inicial de la página, antes de que el worklet exista),
  // dos invocaciones de `playNote` esperan la misma promesa memoizada y las
  // dos verían `heldNotes.isHeld(note)` en `true` al resolver — sin esta
  // marca, ambas dispararían su propio `noteOn` para lo que el conteo de
  // `heldNotes` considera una sola nota sostenida.
  const sentNoteOn = new Set<number>();

  async function playNote(note: number, velocity: number): Promise<void> {
    if (!heldNotes.press(note)) return;
    const active = await ensurePreview();
    if (!active) return;
    // `resume()` es OTRO punto de suspensión (típico en la primera nota de
    // la sesión, con el `AudioContext` recién creado en `'suspended'`): el
    // chequeo de `heldNotes`/`sentNoteOn` tiene que repetirse DESPUÉS de él,
    // no sólo después de `ensurePreview()` — si se suelta la nota mientras
    // `resume()` está pendiente, comprobar sólo antes de ese await deja
    // pasar un `noteOn` para una nota que ya nadie sostiene, y sin `noteOff`
    // que lo compense queda sonando para siempre.
    if (active.context.state === 'suspended') await active.context.resume();
    if (!heldNotes.isHeld(note) || sentNoteOn.has(note)) return;
    sentNoteOn.add(note);
    active.node.noteOn(note, velocity);
  }

  function stopNote(note: number): void {
    if (!heldNotes.release(note)) return;
    sentNoteOn.delete(note);
    preview?.node.noteOff(note);
  }

  async function startPreviewNote(): Promise<void> {
    await playNote(PREVIEW_NOTE, PREVIEW_VELOCITY);
  }

  function stopPreviewNote(): void {
    stopNote(PREVIEW_NOTE);
  }

  function onPreviewKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    if (event.repeat) return;
    void startPreviewNote();
  }

  function onPreviewKeyup(event: KeyboardEvent): void {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    stopPreviewNote();
  }

  let keyboardController: NoteInputController | null = null;
  let midiController: NoteInputController | null = null;

  onMount(() => {
    keyboardController = connectComputerKeyboardInput({
      onNoteOn: (note, velocity) => void playNote(note, velocity),
      onNoteOff: (note) => stopNote(note)
    });

    // Web MIDI es opcional (RNF-8): en un navegador que no lo expone, o si
    // `requestMIDIAccess` rechaza, `connectMidiInput` resuelve `null` sin
    // lanzar y el teclado en pantalla/físico siguen funcionando igual.
    void connectMidiInput({
      onNoteOn: (note, velocity) => void playNote(note, velocity),
      onNoteOff: (note) => stopNote(note)
    }).then((controller) => {
      if (destroyed) {
        controller?.disconnect();
        return;
      }
      midiController = controller;
    });
  });

  onDestroy(() => {
    destroyed = true;
    heldNotes.clear();
    sentNoteOn.clear();
    keyboardController?.disconnect();
    midiController?.disconnect();
    preview?.node.disconnect();
    preview?.context.close().catch(() => {});
  });
</script>

<svelte:head>
  <title>fm-synth — editor</title>
</svelte:head>

<main>
  <h1>Editor</h1>

  <section>
    <h2>Topología</h2>
    <p>Algoritmo seleccionado: {$patchStore.algorithm}</p>
    <AlgorithmPicker selected={$patchStore.algorithm} onselect={selectAlgorithm} />
  </section>

  <section>
    <h2>Operadores</h2>
    <div class="operators">
      {#each $patchStore.operators as operator, index (index)}
        <OperatorPanel {operator} {index} onparamchange={changeOperatorParam} />
      {/each}
    </div>
  </section>

  <section>
    <h2>Teclado</h2>
    <p>Tocable por MIDI, teclado en pantalla o teclado físico de la computadora (fila A–; sobre C4).</p>
    <OnScreenKeyboard onnoteon={(note, velocity) => void playNote(note, velocity)} onnoteoff={stopNote} />
  </section>

  <section>
    <h2>Espectro</h2>
    <button
      type="button"
      onpointerdown={startPreviewNote}
      onpointerup={stopPreviewNote}
      onpointerleave={stopPreviewNote}
      onpointercancel={stopPreviewNote}
      onkeydown={onPreviewKeydown}
      onkeyup={onPreviewKeyup}
    >
      Reproducir nota de prueba
    </button>
    {#if audioError}
      <p class="audio-error">{audioError}</p>
    {/if}
    <SpectrumAnalyzer analyser={preview?.analyser ?? null} />
  </section>
</main>

<style>
  .operators {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 0.75rem;
  }

  .audio-error {
    color: #c53030;
    font-size: 0.85rem;
  }
</style>
