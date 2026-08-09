<script lang="ts">
  import { onDestroy } from 'svelte';
  import { createPatchStore } from '$lib/patch-store';
  import AlgorithmPicker from '$lib/components/AlgorithmPicker.svelte';
  import OperatorPanel from '$lib/components/OperatorPanel.svelte';
  import SpectrumAnalyzer from '$lib/components/SpectrumAnalyzer.svelte';
  import { createFmSynthNode, type FmSynthNode } from '$lib/audio/fm-node';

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
   * Audio en vivo para el analizador de espectro (RF-28): esta ruta no tenía
   * ningún `FmSynthNode` conectado hasta ahora (RF-23, teclado/MIDI, llega en
   * su propia historia). El único worklet de la página se crea al vuelo, con
   * una nota de prueba fija — no un teclado — porque eso es todo lo que RF-28
   * necesita para tener salida audible que analizar. El `AnalyserNode` cuelga
   * en serie de la salida del worklet: `node → analyser → destination` es un
   * único camino, no dos.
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

  // Si se soltó el botón/tecla antes de que `ensurePreview()` resolviera, la
  // continuación de `startPreviewNote` no puede confiar en `preview` (sigue
  // en `null`) para saber si todavía corresponde encender la nota — sin este
  // flag, ese `noteOn` tardío queda sonando para siempre porque el `noteOff`
  // que le correspondía ya se perdió contra un `preview` todavía nulo.
  let heldNote = false;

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

  async function startPreviewNote(): Promise<void> {
    heldNote = true;
    const active = await ensurePreview();
    if (!active || !heldNote) return;
    if (active.context.state === 'suspended') await active.context.resume();
    active.node.noteOn(PREVIEW_NOTE, PREVIEW_VELOCITY);
  }

  function stopPreviewNote(): void {
    heldNote = false;
    preview?.node.noteOff(PREVIEW_NOTE);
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

  onDestroy(() => {
    destroyed = true;
    heldNote = false;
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
