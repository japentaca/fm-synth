<script lang="ts">
  import type { PageData, ActionData } from './$types';

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head>
  <title>fm-synth — {data.preset.name}</title>
</svelte:head>

<main>
  <p><a href="/browse">Volver a la biblioteca</a></p>

  {#if form?.errors}
    <ul role="alert">
      {#each form.errors as message}
        <li>{message}</li>
      {/each}
    </ul>
  {/if}

  <h1>{data.preset.name}</h1>
  <dl>
    <dt>Autor</dt>
    <dd>{data.preset.author ?? '—'}</dd>
    <dt>Topología</dt>
    <dd>{data.preset.algorithm}</dd>
    <dt>Etiquetas</dt>
    <dd>{data.preset.tags ?? '—'}</dd>
    <dt>Actualizado</dt>
    <dd>{new Date(data.preset.updatedAt).toLocaleString('es-AR')}</dd>
  </dl>

  <!-- El SVG lo produce renderAlgorithmSceneToSvg a partir de las 32 topologías fijas del motor
       (mismo razonamiento que AlgorithmPicker.svelte): nada de lo que interpola viene del preset
       guardado, así que {@html} acá no abre una superficie de inyección. -->
  <div class="diagram">{@html data.diagramSvg}</div>

  <!-- El editor (/edit, RT-4) todavía no carga un preset existente por id — esa integración es
       de su propia historia (ver comentario de src/routes/edit/+page.svelte). Un enlace con
       `?preset=` que nadie consume prometería una carga que no ocurre; hasta que exista esa
       integración, sólo se abre el editor en blanco. -->
  <p><a href="/edit">Abrir en el editor</a></p>

  <form method="POST" action="?/rename">
    <input type="hidden" name="id" value={data.preset.id} />
    <label>
      Nombre
      <input type="text" name="name" value={data.preset.name} required />
    </label>
    <button type="submit">Renombrar</button>
  </form>

  <form method="POST" action="?/duplicate">
    <input type="hidden" name="id" value={data.preset.id} />
    <button type="submit">Duplicar</button>
  </form>

  <form method="POST" action="?/delete">
    <input type="hidden" name="id" value={data.preset.id} />
    <button type="submit">Eliminar</button>
  </form>
</main>
