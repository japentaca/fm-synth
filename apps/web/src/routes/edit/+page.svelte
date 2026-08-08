<script lang="ts">
  import { createPatchStore } from '$lib/patch-store';
  import AlgorithmPicker from '$lib/components/AlgorithmPicker.svelte';

  /**
   * Store autoritativo único del patch (RF-30), local a esta ruta: el resto
   * de los paneles del editor (RF-26 a RF-29) llegan en sus propias
   * historias y se cuelgan del mismo store cuando lo hagan.
   */
  const patchStore = createPatchStore();

  function selectAlgorithm(algorithmNumber: number): void {
    patchStore.setParam('algorithm', algorithmNumber);
  }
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
</main>
