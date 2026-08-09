<script lang="ts">
  import type { PresetSummary } from '$lib/server/presets-api';

  interface Props {
    presets: PresetSummary[];
    errors?: string[];
  }

  let { presets, errors }: Props = $props();
</script>

{#if errors && errors.length > 0}
  <ul role="alert">
    {#each errors as message}
      <li>{message}</li>
    {/each}
  </ul>
{/if}

{#if presets.length === 0}
  <p>No hay presets.</p>
{:else}
  <ul class="preset-list">
    {#each presets as preset (preset.id)}
      <li>
        <a href="/p/{preset.id}">{preset.name}</a>
        <span>Topología {preset.algorithm}</span>
        {#if preset.author}<span>por {preset.author}</span>{/if}
        {#if preset.tags}<span>{preset.tags}</span>{/if}

        <form method="POST" action="?/rename">
          <input type="hidden" name="id" value={preset.id} />
          <label>
            Nuevo nombre
            <input type="text" name="name" value={preset.name} required />
          </label>
          <button type="submit">Renombrar</button>
        </form>

        <form method="POST" action="?/duplicate">
          <input type="hidden" name="id" value={preset.id} />
          <button type="submit">Duplicar</button>
        </form>

        <form method="POST" action="?/delete">
          <input type="hidden" name="id" value={preset.id} />
          <button type="submit">Eliminar</button>
        </form>
      </li>
    {/each}
  </ul>
{/if}
