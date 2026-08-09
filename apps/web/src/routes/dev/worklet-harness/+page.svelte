<script lang="ts">
  import { createDefaultPatch } from '@fm/core';
  import { onMount } from 'svelte';
  import { base } from '$app/paths';
  import { createFmSynthNode, type FmSynthNode } from '$lib/audio/fm-node';
  import { FM_BESSEL_TEST_PROCESSOR_NAME } from '$lib/audio/processor-name';

  const BESSEL_WORKLET_URL = `${base}/fm-bessel-test-processor.js`;

  /**
   * Arnés de pruebas del worklet, sólo para el banco de pruebas de
   * navegador de Playwright (bloqueante B-2). No es UI de producto: el
   * editor llega en su propia historia. Expone en `window` lo que
   * Playwright necesita para instanciar el worklet real, dispararlo y
   * capturar su salida — nunca lee nada de vuelta del patch (AD-19), sólo
   * el buffer de audio que ya sale por el grafo nativo.
   */

  const BLOCK_SIZE = 128;

  interface RenderResult {
    sampleRate: number;
    blockSize: number;
    samples: number[];
  }

  interface ScriptStep {
    blockIndex: number;
    send: () => void;
  }

  /**
   * Un `OfflineAudioContext` no corre a ritmo de tiempo real: puede procesar
   * todos los bloques pedidos más rápido de lo que tarda en llegar un
   * `postMessage` al hilo de audio, y — empíricamente, en Chromium — sólo el
   * primer mensaje enviado justo después de un `resume()` llega de forma
   * confiable antes de que el render siga de largo. `suspend`/`resume` en
   * cadena, un mensaje por punto de suspensión, es la forma determinista
   * (no basada en temporizadores) de garantizar que cada mensaje se aplicó
   * antes del bloque que le corresponde. `suspend` sólo resuelve una vez que
   * el render alcanza ese punto, así que el render tiene que estar en marcha
   * (`startRendering()` ya llamado) antes de esperar la cadena.
   */
  async function runScript(
    context: OfflineAudioContext,
    sampleRate: number,
    steps: ScriptStep[]
  ): Promise<AudioBuffer> {
    // `OfflineAudioContext.suspend` rechaza si dos pasos piden el mismo
    // cuanto, o si no llegan en orden creciente de tiempo — un error nativo
    // confuso lejos de dónde está el problema real. Falla acá, temprano y
    // con un mensaje que apunta al script mal armado.
    for (let i = 1; i < steps.length; i += 1) {
      if (steps[i].blockIndex <= steps[i - 1].blockIndex) {
        throw new Error(
          `runScript: los pasos deben venir en bloques estrictamente crecientes; ` +
            `el paso ${i} (bloque ${steps[i].blockIndex}) no es mayor que el anterior (bloque ${steps[i - 1].blockIndex})`
        );
      }
    }

    const renderingDone = context.startRendering();

    let chain: Promise<void> = Promise.resolve();
    for (const step of steps) {
      chain = chain.then(() =>
        context.suspend((step.blockIndex * BLOCK_SIZE) / sampleRate).then(async () => {
          step.send();
          await context.resume();
        })
      );
    }
    await chain;

    return renderingDone;
  }

  async function setUpNode(context: OfflineAudioContext): Promise<FmSynthNode> {
    const node = await createFmSynthNode(context);
    node.connect(context.destination);
    return node;
  }

  function toResult(sampleRate: number, buffer: AudioBuffer): RenderResult {
    return { sampleRate, blockSize: BLOCK_SIZE, samples: Array.from(buffer.getChannelData(0)) };
  }

  async function renderParityBuffer(
    totalBlocks: number,
    sampleRate: number,
    outputLevel: number
  ): Promise<RenderResult> {
    const context = new OfflineAudioContext(1, totalBlocks * BLOCK_SIZE, sampleRate);
    const node = await setUpNode(context);

    const patch = createDefaultPatch();
    patch.operators[0].outputLevel = outputLevel;

    const buffer = await runScript(context, sampleRate, [
      { blockIndex: 0, send: () => node.setPatch(patch) },
      { blockIndex: 1, send: () => node.noteOn(69, 100, 0) }
    ]);
    return toResult(sampleRate, buffer);
  }

  async function renderLiveEditBuffer(
    totalBlocks: number,
    sampleRate: number,
    editAtBlock: number,
    newOutputLevel: number
  ): Promise<RenderResult> {
    const context = new OfflineAudioContext(1, totalBlocks * BLOCK_SIZE, sampleRate);
    const node = await setUpNode(context);

    const buffer = await runScript(context, sampleRate, [
      { blockIndex: 0, send: () => node.setPatch(createDefaultPatch()) },
      { blockIndex: 1, send: () => node.noteOn(69, 100, 0) },
      { blockIndex: editAtBlock, send: () => node.setParam('operators.0.outputLevel', newOutputLevel) }
    ]);
    return toResult(sampleRate, buffer);
  }

  /**
   * Renderiza el escenario de dos operadores (portador + modulador) de la
   * verificación de Bessel (RNF-1, §7.1) dentro de un `AudioWorkletProcessor`
   * real, con `FmBesselTestProcessor` (`bessel-test-processor.ts`) — el
   * worklet de sólo prueba de la historia de equivalencia del motor. No pasa
   * por `FmSynthNode`/`fm-processor.ts`: ese es el motor de producción, con
   * enrutamiento portador/modulador todavía sin implementar (RF-11); acá se
   * ejercitan las primitivas de operador sueltas, las mismas que verifica
   * `bessel-scenario.ts` en Node.
   */
  async function renderBesselScenario(
    totalBlocks: number,
    sampleRate: number,
    carrierHz: number,
    modulatorHz: number,
    modulationIndex: number
  ): Promise<RenderResult> {
    const context = new OfflineAudioContext(1, totalBlocks * BLOCK_SIZE, sampleRate);
    await context.audioWorklet.addModule(BESSEL_WORKLET_URL);

    const node = new AudioWorkletNode(context, FM_BESSEL_TEST_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { carrierHz, modulatorHz, modulationIndex }
    });
    node.connect(context.destination);

    const buffer = await context.startRendering();
    return toResult(sampleRate, buffer);
  }

  interface SpectrumSnapshot {
    sampleRate: number;
    fftSize: number;
    magnitudesDb: number[];
  }

  /**
   * Espectro en vivo del escenario de Bessel (RNF-1), leído con un
   * `AnalyserNode` nativo — el mismo mecanismo que usa `SpectrumAnalyzer.svelte`
   * (RF-28) en el editor de producción, no una segunda implementación de FFT.
   * Existe para la historia de RF-28: sin esto, "sirve para observar las
   * bandas laterales de RNF-1" no tiene ninguna verificación automatizada que
   * ejercite el analizador real contra una señal que de verdad las tenga —
   * el motor de producción todavía no enruta un operador a otro (RF-11
   * pendiente, ver el comentario "Mezcla provisional" en `voice.ts`), así
   * que un patch de dos operadores del editor no sirve para esto hoy. Este
   * arnés usa la misma construcción de sólo prueba que ya sanciona la
   * verificación de RNF-1 (`FmBesselTestProcessor`), en un `AudioContext`
   * real (no offline: `AnalyserNode.getFloatFrequencyData` sólo tiene
   * sentido leído en vivo, después de que el audio ya fluyó).
   */
  async function renderBesselSpectrumSnapshot(
    sampleRate: number,
    carrierHz: number,
    modulatorHz: number,
    modulationIndex: number,
    fftSize: number
  ): Promise<SpectrumSnapshot> {
    const context = new AudioContext({ sampleRate });
    await context.audioWorklet.addModule(BESSEL_WORKLET_URL);

    const node = new AudioWorkletNode(context, FM_BESSEL_TEST_PROCESSOR_NAME, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { carrierHz, modulatorHz, modulationIndex }
    });

    const analyser = context.createAnalyser();
    analyser.fftSize = fftSize;
    // Sin promediado: la primera lectura ya refleja la ventana de audio real
    // más reciente, sin esperar a que un filtro exponencial se asiente.
    analyser.smoothingTimeConstant = 0;
    node.connect(analyser).connect(context.destination);

    if (context.state === 'suspended') await context.resume();

    // Deja correr audio real más que de sobra para llenar una ventana de
    // análisis completa (fftSize muestras) y absorber la latencia de arranque
    // del hilo de audio.
    await new Promise((resolve) => setTimeout(resolve, 500));

    const magnitudes = new Float32Array(analyser.frequencyBinCount);
    analyser.getFloatFrequencyData(magnitudes);

    node.disconnect();
    await context.close();

    return { sampleRate: context.sampleRate, fftSize, magnitudesDb: Array.from(magnitudes) };
  }

  onMount(() => {
    (window as unknown as { __fmSynthHarness: unknown }).__fmSynthHarness = {
      renderParityBuffer,
      renderLiveEditBuffer,
      renderBesselScenario,
      renderBesselSpectrumSnapshot
    };
  });
</script>

<svelte:head>
  <title>fm-synth — arnés de worklet</title>
</svelte:head>

<p>Arnés de pruebas del worklet (B-2). No es UI de producto — lo conduce Playwright.</p>
