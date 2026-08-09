<script lang="ts">
  import PresetList from '$lib/components/PresetList.svelte';
  import type { PageData, ActionData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
  <title>fm-synth</title>
</svelte:head>

<main>
  <h1>fm-synth</h1>
  <p><a href="/browse">Buscar en toda la biblioteca</a></p>

  <h2>Presets públicos recientes</h2>
  <PresetList presets={data.presets} errors={form?.errors} />
</main>
