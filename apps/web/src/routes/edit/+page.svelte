<script lang="ts">
  import { createPatchStore } from '$lib/patch-store';
  import AlgorithmPicker from '$lib/components/AlgorithmPicker.svelte';
  import OperatorPanel from '$lib/components/OperatorPanel.svelte';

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
</main>

<style>
  .operators {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 0.75rem;
  }
</style>
