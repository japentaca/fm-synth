<script lang="ts">
  import PresetList from '$lib/components/PresetList.svelte';
  import type { PageData, ActionData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const algorithmOptions = $derived(Array.from({ length: data.algorithmCount }, (_, index) => index + 1));
</script>

<svelte:head>
  <title>fm-synth — biblioteca</title>
</svelte:head>

<main>
  <h1>Biblioteca</h1>
  <p><a href="/">Volver a la portada</a></p>

  <form method="get">
    <label>
      Buscar por nombre o etiqueta
      <input type="search" name="q" value={data.query} />
    </label>
    <label>
      Topología
      <select name="algorithm">
        <option value="">Todas</option>
        {#each algorithmOptions as algorithmNumber}
          <option value={algorithmNumber} selected={data.selectedAlgorithm === algorithmNumber}>
            {algorithmNumber}
          </option>
        {/each}
      </select>
    </label>
    <button type="submit">Buscar</button>
  </form>

  <PresetList presets={data.presets} errors={form?.errors} />
</main>
