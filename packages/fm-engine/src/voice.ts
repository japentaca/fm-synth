import { ALGORITHMS, OPERATOR_COUNT, type Patch } from '@fm/core';
import {
  advanceEnvelope,
  beginStealFade,
  createEnvelopeState,
  isEnvelopeFinished,
  isStealFadeFinished,
  releaseEnvelope,
  startEnvelope,
  type EnvelopeState
} from './envelope';
import { feedbackModulationIndex } from './feedback';
import {
  noteToFrequency,
  operatorFrequency,
  pitchEnvelopeFactor,
  PITCH_ENVELOPE_CENTER_SCALED
} from './frequency';
import {
  advanceLfo,
  createLfoState,
  lfoAmplitudeGain,
  lfoPitchRatio,
  startLfo,
  tuneLfoRate,
  type LfoState
} from './lfo';
import { operatorGain } from './scaling';
import {
  advanceOperator,
  createOperatorState,
  Q32_PER_RADIAN,
  resetOperatorPhase,
  setOperatorFrequency,
  type OperatorState
} from './operator';

export interface Voice {
  note: number;
  /** Velocidad de pulsación MIDI de la nota vigente (RF-16). Fija mientras la voz suena. */
  velocity: number;
  active: boolean;
  /** Orden de disparo: lo que compara la política de robo de voces (RF-21). */
  startedAt: number;
  /** true entre el note-off y que la voz deje de sonar (RF-7); la hace elegible para el robo antes que cualquiera sonando. */
  releasing: boolean;
  /** true mientras la voz se apaga rápido para robarse hacia `pendingNote` (RF-21). */
  stealing: boolean;
  /** Nota que arranca cuando termina el apagado del robo. Reservada con la voz, nunca creada en el render (RNF-4). */
  readonly pendingNote: { note: number; velocity: number; startedAt: number };
  readonly operators: OperatorState[];
  /** Ganancia por operador, recalculada al afinar la voz. */
  readonly gains: Float32Array;
  /**
   * Headroom de la voz completa (RNF-2), recalculado al afinar junto con
   * `gains`. Se aplica una sola vez sobre la suma ya construida de los seis
   * operadores, no dentro de `gains` — así el historial de realimentación
   * (`feedbackHistory1/2`), que captura la salida de cada operador antes de
   * sumarla, sigue dependiendo sólo de `patch.feedback` y del nivel del
   * propio operador con el lazo, no de cuántos otros operadores están
   * activos en el patch.
   */
  headroom: number;
  /** Envolvente por operador (RF-6). Se reserva con la voz, nunca en el render. */
  readonly envelopes: EnvelopeState[];
  /**
   * Frecuencia por operador antes de la envolvente de tono, en Hz. `tuneVoice`
   * la recalcula desde el patch; el render la relee cada muestra y sólo la
   * multiplica por el factor de la envolvente de tono (RF-10), sin recalcular
   * ratio, fixed ni detune en el camino de audio.
   */
  readonly baseFrequencies: Float64Array;
  /**
   * Envolvente de tono, global a la voz y bipolar respecto del centro
   * (RF-10). Es la misma máquina de estados que `envelopes` —mismo
   * `createEnvelopeState`/`advanceEnvelope`, sin una segunda implementación—;
   * sólo cambia cómo se interpreta `state.level` a la salida, en
   * `pitchEnvelopeFactor` en vez de `scaledLevelToGain`.
   */
  readonly pitchEnvelope: EnvelopeState;
  /**
   * Últimas dos salidas de cada operador, indexadas por operador (RF-13). Sólo
   * se leen y escriben en el índice del operador con realimentación de la
   * topología vigente; el resto queda en el valor con que se reservaron o el
   * de la última vez que ese operador sí tuvo realimentación. Un arreglo por
   * operador, no un par de escalares, porque cambiar de algoritmo a mitad de
   * nota mueve la realimentación a otro operador (RF-30: el patch es la única
   * fuente, `renderVoiceInto` relee `patch.algorithm` cada bloque) y así el
   * operador entrante arranca en silencio en vez de heredar el historial de
   * uno ajeno.
   */
  readonly feedbackHistory1: Float32Array;
  readonly feedbackHistory2: Float32Array;
  /**
   * Operador con realimentación en el bloque anterior, o -1 si todavía no se
   * renderizó ninguno. `renderVoiceInto` lo compara contra el de la topología
   * vigente: si un cambio de patch (`setPatch`, que reafina la voz sin pasar
   * por `startVoice`) mueve la realimentación a otro operador, el que la
   * recibe arranca en silencio en vez de heredar un historial que dejó de
   * actualizarse cuando perdió el lazo — incluso si es el mismo operador que
   * ya lo tuvo antes en la misma nota.
   */
  lastFeedbackOperator: number;
  /** LFO por voz (RF-18, RF-19). Se reserva con la voz, nunca en el render. */
  readonly lfo: LfoState;
}

export function createVoice(): Voice {
  const operators: OperatorState[] = [];
  const envelopes: EnvelopeState[] = [];
  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    operators.push(createOperatorState());
    envelopes.push(createEnvelopeState());
  }

  return {
    note: 0,
    velocity: 0,
    active: false,
    startedAt: 0,
    releasing: false,
    stealing: false,
    pendingNote: { note: 0, velocity: 0, startedAt: 0 },
    operators,
    gains: new Float32Array(OPERATOR_COUNT),
    headroom: 1,
    envelopes,
    baseFrequencies: new Float64Array(OPERATOR_COUNT),
    pitchEnvelope: createEnvelopeState(),
    feedbackHistory1: new Float32Array(OPERATOR_COUNT),
    feedbackHistory2: new Float32Array(OPERATOR_COUNT),
    lastFeedbackOperator: -1,
    lfo: createLfoState()
  };
}

/**
 * Cota de excursión de la salida de una voz, en amplitud lineal (RNF-2, §7.2).
 * Con la mezcla provisional —los operadores activos suman directo a la salida,
 * sin el enrutamiento de portador/modulador de RF-11, todavía pendiente— cada
 * operador aporta hasta 1.0 (ganancia unitaria por envolvente al máximo), así
 * que más de cuatro operadores activos a la vez pueden sumar por encima de
 * este límite si sus fases coinciden. Es la misma cota bajo la topología real
 * de RF-11: el algoritmo 32 del DX7 son seis portadores sin moduladores, así
 * que el caso que acota esto no desaparece cuando ese enrutamiento llegue.
 */
export const MAX_VOICE_EXCURSION = 4.0;

/**
 * Margen bajo `MAX_VOICE_EXCURSION` para absorber el redondeo de sumar varios
 * operadores en coma flotante: el caso de peor fase dejaría la suma pegada al
 * límite exacto, y ahí un error de última cifra podría cruzarlo.
 */
const HEADROOM_SAFETY_MARGIN = 0.999;

/**
 * Recalcula incrementos de fase, ganancias y headroom desde el patch. La
 * transposición es de la voz entera y se aplica antes de la frecuencia de
 * cada operador.
 *
 * El headroom de la voz completa (RNF-2) cubre que, con todos los operadores
 * activos en fase, la suma de sus salidas podría superar la cota de excursión
 * de `MAX_VOICE_EXCURSION`. No es un limitador (AD-15) — no lee la señal ni
 * decide muestra a muestra — sino una ganancia fija, derivada sólo de cuántos
 * operadores están activos en el patch, que se recalcula al afinar la voz
 * igual que el resto de `gains`. `renderVoiceInto` la aplica una única vez
 * sobre la suma ya construida, no operador por operador: horneada en cada
 * `gains[i]` también atenuaría lo que `feedbackHistory1/2` captura para la
 * automodulación del operador con realimentación (RF-13), acoplando su
 * profundidad percibida a cuántos operadores ajenos están activos en el
 * patch, algo que ningún requisito pide. Un patch con tres operadores activos
 * o menos no recibe recorte: el peor caso (3.0) ya cabe bajo el límite
 * incluso con el margen de seguridad. Con cuatro o más, el recorte empieza a
 * aplicarse desde cuatro y no sólo desde cinco, porque `HEADROOM_SAFETY_MARGIN`
 * deja el peor caso sin margen (4.0) pegado al límite exacto — justo el caso
 * que el margen existe para no dejar pasar.
 */
export function tuneVoice(voice: Voice, patch: Patch, sampleRate: number): void {
  const noteFrequency = noteToFrequency(voice.note, patch.transpose);
  const pitchRatio = pitchEnvelopeFactor(voice.pitchEnvelope.level);

  let activeOperators = 0;
  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    const operator = patch.operators[i];
    const baseFrequency = operatorFrequency(operator, noteFrequency);
    voice.baseFrequencies[i] = baseFrequency;

    setOperatorFrequency(voice.operators[i], baseFrequency * pitchRatio, sampleRate);

    const gain = operator.enabled ? operatorGain(operator, voice.note, voice.velocity) : 0;
    voice.gains[i] = gain;
    if (gain > 0) activeOperators += 1;
  }

  voice.headroom =
    activeOperators > 0 ? Math.min(1, (MAX_VOICE_EXCURSION * HEADROOM_SAFETY_MARGIN) / activeOperators) : 1;

  // Retunea la velocidad del LFO sin tocar su fase, retardo ni rampa en curso:
  // un cambio de patch a mitad de nota no produce discontinuidad (RF-24).
  tuneLfoRate(voice.lfo, patch.lfo, sampleRate);
}

/**
 * Arranca la voz.
 *
 * Con `oscillatorSync` activo las fases vuelven a cero en cada note-on, y dos
 * disparos del mismo patch producen exactamente la misma señal. Sin sync las
 * fases corren libres y el timbre del ataque varía entre notas: los dos
 * comportamientos son los del instrumento de referencia, y los bancos SysEx
 * traen patches de ambos tipos.
 */
export function startVoice(
  voice: Voice,
  patch: Patch,
  note: number,
  velocity: number,
  sampleRate: number,
  startedAt: number
): void {
  voice.note = note;
  voice.velocity = velocity;
  voice.active = true;
  voice.startedAt = startedAt;
  voice.releasing = false;
  voice.stealing = false;

  if (patch.oscillatorSync) {
    for (const operator of voice.operators) {
      resetOperatorPhase(operator);
    }
  }

  // Una voz robada reutiliza sus arreglos (RNF-4): sin este reseteo, la nota
  // nueva heredaría en su primera muestra el lazo de realimentación de la
  // nota anterior.
  voice.feedbackHistory1.fill(0);
  voice.feedbackHistory2.fill(0);
  voice.lastFeedbackOperator = -1;

  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    startEnvelope(
      voice.envelopes[i],
      patch.operators[i].envelope,
      sampleRate,
      0,
      patch.operators[i].rateScaling,
      note
    );
  }
  startEnvelope(voice.pitchEnvelope, patch.pitchEnvelope, sampleRate, PITCH_ENVELOPE_CENTER_SCALED);
  startLfo(voice.lfo, patch.lfo, sampleRate);

  tuneVoice(voice, patch, sampleRate);
}

/**
 * Suelta la nota: las envolventes pasan a la etapa de liberación desde el nivel
 * en que estén (RF-7). La voz sigue sonando hasta que la cola termina, y se
 * apaga sola en `renderVoiceInto`. Cortarla acá produciría el click que RF-9
 * prohíbe.
 */
export function releaseVoice(voice: Voice, patch: Patch, sampleRate: number): void {
  voice.releasing = true;

  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    releaseEnvelope(
      voice.envelopes[i],
      patch.operators[i].envelope,
      sampleRate,
      patch.operators[i].rateScaling,
      voice.note
    );
  }
  releaseEnvelope(voice.pitchEnvelope, patch.pitchEnvelope, sampleRate);
}

/**
 * Roba la voz para `note`: en vez de cortarla, apaga sus envolventes a la
 * velocidad más rápida (RF-9 prohíbe el salto) y deja la nota pendiente.
 * `renderVoiceInto` dispara `startVoice` con ella en la muestra exacta en que
 * las seis envolventes llegan a cero (RF-21: "sin salto audible").
 */
export function stealVoice(
  voice: Voice,
  patch: Patch,
  sampleRate: number,
  note: number,
  velocity: number,
  startedAt: number
): void {
  voice.stealing = true;
  voice.pendingNote.note = note;
  voice.pendingNote.velocity = velocity;
  voice.pendingNote.startedAt = startedAt;

  for (let i = 0; i < OPERATOR_COUNT; i += 1) {
    beginStealFade(voice.envelopes[i], sampleRate);
  }
  beginStealFade(voice.pitchEnvelope, sampleRate, PITCH_ENVELOPE_CENTER_SCALED);
}

/**
 * Una voz termina cuando ninguno de sus operadores puede volver a aportar
 * señal: todas las envolventes agotaron la etapa de liberación y cada operador
 * está mudo o llegó a silencio.
 *
 * Un patch con nivel 4 distinto de cero mantiene la voz sonando tras soltar la
 * tecla; es el comportamiento del instrumento de referencia (RF-8), y quien lo
 * acota es el robo de voces (RF-21), no la envolvente.
 */
function isVoiceFinished(voice: Voice): boolean {
  for (let op = 0; op < OPERATOR_COUNT; op += 1) {
    const envelope = voice.envelopes[op];
    if (!isEnvelopeFinished(envelope)) return false;
    if (voice.gains[op] !== 0 && envelope.level > 0) return false;
  }

  return true;
}

/**
 * Suma la voz en el bloque de salida.
 *
 * Mezcla provisional: todos los operadores suenan como portadores en paralelo,
 * porque el enrutamiento entre ellos lo define la topología (RF-11), que llega
 * en su propia historia. Con el patch por defecto sólo el operador 1 tiene
 * nivel, así que la salida es una sinusoide pura.
 *
 * La única arista de la topología que sí está en vigor acá es la realimentación
 * (RF-13): el operador de `ALGORITHMS[patch.algorithm - 1].feedbackOperator` se
 * automodula con el promedio de sus dos últimas salidas —no la última—, con
 * retardo de una muestra porque el promedio se calcula antes de generar la
 * muestra que después pasa a formar parte de él. Es una arista aparte del resto
 * del enrutamiento porque nunca cierra un ciclo dentro del mismo bloque: el
 * propio operador es su modulador con un retardo, no una dependencia que
 * `computeEvaluationOrder` tenga que resolver.
 *
 * El patch llega por parámetro y no se copia en la voz: las transiciones de
 * etapa leen los niveles y velocidades vigentes, sin una segunda representación
 * que pueda divergir (RF-30).
 *
 * Todos los operadores avanzan fase y envolvente, tengan ganancia o no: si
 * cualquiera de las dos se congelara mientras el operador está mudo, al subirle
 * el nivel entraría desde un estado viejo y produciría un salto.
 *
 * La envolvente de tono avanza una sola vez por muestra, no por operador —es
 * global a la voz (RF-10)— y su factor reafina los seis operadores antes de
 * leerlos: así el barrido de una etapa lenta se oye continuo, no como un
 * escalón por bloque.
 *
 * Escribe sólo `[start, end)`: `process` parte el bloque en los offsets de la
 * cola de eventos para que los disparos caigan en la muestra exacta (RF-22),
 * no reparte el buffer entero por evento.
 *
 * Mientras la voz está robándose (`stealing`), cada muestra revisa si las seis
 * envolventes ya llegaron a cero; en la muestra en que eso ocurre dispara
 * `startVoice` con la nota pendiente y sigue rellenando el resto del rango con
 * ella, sin discontinuidad porque ambos lados del empalme valen cero.
 */
export function renderVoiceInto(
  voice: Voice,
  patch: Patch,
  sampleRate: number,
  output: Float32Array,
  start = 0,
  end = output.length
): void {
  const {
    operators,
    gains,
    envelopes,
    baseFrequencies,
    pitchEnvelope,
    feedbackHistory1,
    feedbackHistory2,
    lfo
  } = voice;

  // El algoritmo no cambia muestra a muestra: se resuelve una sola vez por
  // llamada, no dentro del bucle de audio.
  const feedbackOperator = ALGORITHMS[patch.algorithm - 1].feedbackOperator;
  const feedbackIndex = feedbackModulationIndex(patch.feedback);
  const lfoWave = patch.lfo.wave;
  const pitchModDepth = patch.lfo.pitchModDepth;
  const pitchModSens = patch.lfo.pitchModSens;
  const amplitudeModDepth = patch.lfo.amplitudeModDepth;

  // `setPatch` puede mover la realimentación a otro operador a mitad de nota
  // sin pasar por `startVoice`. Si el operador con el lazo cambió desde el
  // bloque anterior, su historial arranca en silencio: sin este reseteo,
  // volver a un operador que ya tuvo el lazo antes en la misma nota
  // realimentaría un par de muestras congelado desde la última vez que lo
  // tuvo, sin relación con su salida actual.
  if (feedbackOperator !== voice.lastFeedbackOperator) {
    feedbackHistory1[feedbackOperator] = 0;
    feedbackHistory2[feedbackOperator] = 0;
    voice.lastFeedbackOperator = feedbackOperator;
  }

  for (let i = start; i < end; i += 1) {
    let sample = 0;
    let stealFadeDone = voice.stealing;

    advanceEnvelope(pitchEnvelope, patch.pitchEnvelope, sampleRate);
    // El LFO avanza siempre, tenga o no efecto audible esta nota: con sync
    // inactivo su fase corre libre entre notas (RF-19), y saltarle el avance
    // mientras las profundidades están en 0 la dejaría congelada — la
    // siguiente nota con profundidad > 0 arrancaría desde una fase que no es
    // la que le tocaba, y dos notas sin sync podrían coincidir por accidente.
    const lfoValue = advanceLfo(lfo, lfoWave);
    const pitchRatio =
      pitchModDepth === 0
        ? pitchEnvelopeFactor(pitchEnvelope.level)
        : pitchEnvelopeFactor(pitchEnvelope.level) * lfoPitchRatio(lfoValue, pitchModDepth, pitchModSens);

    for (let op = 0; op < OPERATOR_COUNT; op += 1) {
      setOperatorFrequency(operators[op], baseFrequencies[op] * pitchRatio, sampleRate);

      const envelope = advanceEnvelope(
        envelopes[op],
        patch.operators[op].envelope,
        sampleRate,
        patch.operators[op].rateScaling,
        voice.note
      );
      const ampLfoGain =
        amplitudeModDepth === 0
          ? 1
          : lfoAmplitudeGain(lfoValue, amplitudeModDepth, patch.operators[op].amplitudeModSens);

      let phaseOffset = 0;
      if (op === feedbackOperator) {
        const average = (feedbackHistory1[op] + feedbackHistory2[op]) * 0.5;
        phaseOffset = average * feedbackIndex * Q32_PER_RADIAN;
      }

      const operatorSample =
        advanceOperator(operators[op], phaseOffset) * gains[op] * envelope * ampLfoGain;
      sample += operatorSample;

      if (op === feedbackOperator) {
        feedbackHistory2[op] = feedbackHistory1[op];
        feedbackHistory1[op] = operatorSample;
      }

      if (voice.stealing && !isStealFadeFinished(envelopes[op])) stealFadeDone = false;
    }

    // El headroom se aplica una sola vez acá, sobre la suma ya construida
    // (RNF-2): `feedbackHistory1/2` ya capturaron `operatorSample` sin él,
    // así que la realimentación no lo hereda (ver el docstring de
    // `tuneVoice`).
    output[i] += sample * voice.headroom;

    if (voice.stealing && stealFadeDone) {
      // El robo dispara la nota pendiente a mitad de este mismo bucle:
      // `startVoice` pone `lastFeedbackOperator` en -1 para que una nota
      // nueva arranque en silencio (más arriba en este archivo). Pero acá
      // adentro `feedbackOperator` ya se resolvió antes del bucle y no
      // cambia, así que ese -1 no lo lee nadie hasta la resincronización de
      // más abajo: sin ella, la próxima llamada vería -1 contra el mismo
      // operador de siempre y borraría el historial recién reconstruido tras
      // el robo.
      startVoice(
        voice,
        patch,
        voice.pendingNote.note,
        voice.pendingNote.velocity,
        sampleRate,
        voice.pendingNote.startedAt
      );
    }
  }

  // Al llegar acá `feedbackHistory1/2[feedbackOperator]` ya reflejan el
  // estado vigente del operador con el lazo —sea porque no cambió, porque el
  // chequeo de arriba lo reseteó, o porque un robo disparó `startVoice` a
  // mitad de bucle y lo dejó en -1—: siempre corresponde resincronizar acá.
  voice.lastFeedbackOperator = feedbackOperator;

  if (isVoiceFinished(voice)) {
    voice.active = false;
  }
}
