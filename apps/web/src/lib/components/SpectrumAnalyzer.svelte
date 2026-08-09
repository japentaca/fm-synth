<script lang="ts">
  import { binFrequencyHz, decibelsToY, frequencyToX } from '$lib/audio/spectrum-scale';

  /**
   * Analizador de espectro en tiempo real (RF-28): dibuja lo que ya calculó
   * el `AnalyserNode` nativo conectado en serie a la salida del único
   * `FmSynthNode` de la página — no reimplementa la FFT ni abre un camino de
   * audio propio (AD-19: el bloque de audio sale por el grafo nativo, no por
   * el port del worklet). Si `analyser` es `null` (todavía no hay audio
   * activo) muestra un estado vacío en vez de un lienzo con datos viejos o
   * inventados, para que lo mostrado siempre corresponda a la salida
   * audible real.
   */
  interface Props {
    analyser: AnalyserNode | null;
  }

  let { analyser }: Props = $props();

  const VIEW_WIDTH = 300;
  const VIEW_HEIGHT = 110;
  /** Piso del eje de frecuencia logarítmico: log(0) no existe. */
  const MIN_FREQUENCY_HZ = 20;

  let canvasEl: HTMLCanvasElement | undefined = $state();
  let frameHandle: number | null = null;
  let magnitudes: Float32Array<ArrayBuffer> | null = null;

  function draw(currentAnalyser: AnalyserNode): void {
    const ctx = canvasEl?.getContext('2d');
    if (!ctx) {
      frameHandle = requestAnimationFrame(() => draw(currentAnalyser));
      return;
    }

    if (magnitudes === null || magnitudes.length !== currentAnalyser.frequencyBinCount) {
      magnitudes = new Float32Array(currentAnalyser.frequencyBinCount);
    }
    currentAnalyser.getFloatFrequencyData(magnitudes);

    const nyquist = currentAnalyser.context.sampleRate / 2;
    const minDb = currentAnalyser.minDecibels;
    const maxDb = currentAnalyser.maxDecibels;

    ctx.clearRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    ctx.beginPath();
    ctx.moveTo(0, VIEW_HEIGHT);
    for (let bin = 0; bin < magnitudes.length; bin += 1) {
      const freq = binFrequencyHz(bin, currentAnalyser.fftSize, currentAnalyser.context.sampleRate);
      if (freq < MIN_FREQUENCY_HZ) continue;
      const x = frequencyToX(freq, MIN_FREQUENCY_HZ, nyquist, VIEW_WIDTH);
      const y = decibelsToY(magnitudes[bin], minDb, maxDb, VIEW_HEIGHT);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(VIEW_WIDTH, VIEW_HEIGHT);
    ctx.closePath();
    ctx.fillStyle = 'rgba(43, 108, 176, 0.35)';
    ctx.fill();
    ctx.strokeStyle = '#2b6cb0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    frameHandle = requestAnimationFrame(() => draw(currentAnalyser));
  }

  function stopDrawing(): void {
    if (frameHandle !== null) {
      cancelAnimationFrame(frameHandle);
      frameHandle = null;
    }
  }

  $effect(() => {
    stopDrawing();
    if (analyser) {
      const active = analyser;
      frameHandle = requestAnimationFrame(() => draw(active));
    }
    return stopDrawing;
  });
</script>

<div class="spectrum-analyzer" role="img" aria-label="Espectro de la salida">
  <canvas bind:this={canvasEl} width={VIEW_WIDTH} height={VIEW_HEIGHT} aria-hidden="true"></canvas>
  {#if !analyser}
    <p class="placeholder">Reproduce una nota para ver el espectro.</p>
  {/if}
</div>

<style>
  .spectrum-analyzer {
    position: relative;
    width: 100%;
    max-width: 300px;
  }

  canvas {
    width: 100%;
    max-width: 300px;
    height: auto;
    background: #f7fafc;
    border: 1px solid #e2e8f0;
    border-radius: 4px;
    display: block;
  }

  .placeholder {
    margin: 0.25rem 0 0;
    font-size: 0.8rem;
    color: #4a5568;
  }
</style>
