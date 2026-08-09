import type { NoteInputController, NoteInputHandlers } from './keyboard-input';

const NOTE_ON_STATUS = 0x90;
const NOTE_OFF_STATUS = 0x80;

export interface ParsedMidiNoteMessage {
  kind: 'on' | 'off';
  note: number;
  velocity: number;
}

/**
 * Decodifica un mensaje MIDI crudo de 3 bytes a un evento de nota, o `null`
 * si no es note-on/note-off (control change, pitch bend, etc.) — el resto se
 * ignora en el límite de la entrada en vez de arriesgar el motor con un
 * evento que no le corresponde. Por convención MIDI, un note-on con
 * velocidad 0 es un note-off (running status).
 */
export function parseMidiNoteMessage(data: Uint8Array | null | undefined): ParsedMidiNoteMessage | null {
  if (!data || data.length < 3) return null;

  const status = data[0] & 0xf0;
  const note = data[1];
  const velocity = data[2];

  if (status === NOTE_ON_STATUS && velocity > 0) return { kind: 'on', note, velocity };
  if (status === NOTE_ON_STATUS || status === NOTE_OFF_STATUS) return { kind: 'off', note, velocity: 0 };
  return null;
}

/**
 * Independiente de `Navigator` real: ese tipo declara `requestMIDIAccess`
 * obligatorio (el navegador lo tiene o no existe la propiedad en absoluto),
 * pero RNF-8 pide tratar su ausencia como un caso normal, no excepcional —
 * de ahí el `?`, y de ahí una interfaz propia en vez de `Pick<Navigator, ...>`.
 */
interface NavigatorLike {
  requestMIDIAccess?: (options?: MIDIOptions) => Promise<MIDIAccess>;
}

export function isWebMidiSupported(nav: NavigatorLike = navigator): boolean {
  return typeof nav.requestMIDIAccess === 'function';
}

/**
 * Conecta la entrada MIDI cuando el navegador la expone (RF-23). Si no la
 * expone, o si `requestMIDIAccess` rechaza (permiso denegado u otro fallo),
 * devuelve `null` sin lanzar: la ausencia de MIDI no puede degradar el resto
 * del editor (RNF-8), que sigue tocable por teclado en pantalla y físico.
 */
export async function connectMidiInput(
  handlers: NoteInputHandlers,
  nav: NavigatorLike = navigator
): Promise<NoteInputController | null> {
  if (!isWebMidiSupported(nav)) return null;

  let access: MIDIAccess;
  try {
    access = await nav.requestMIDIAccess!();
  } catch {
    return null;
  }

  // Por entrada, no global: dos dispositivos MIDI pueden sostener la misma
  // nota a la vez, y liberar uno no debe pisar el estado del otro.
  const activeNotesByInput = new Map<MIDIInput, Set<number>>();

  const releaseAllFor = (input: MIDIInput): void => {
    const activeNotes = activeNotesByInput.get(input);
    if (!activeNotes) return;
    for (const note of activeNotes) handlers.onNoteOff(note);
    activeNotes.clear();
  };

  const attach = (input: MIDIInput): void => {
    // El spec permite más de un evento `statechange` a `'connected'` para la
    // misma entrada (p.ej. al abrirla para mensajería, además de al
    // detectarla). Reatachar de nuevo pisaría `activeNotes` con un Set vacío
    // y perdería el rastro de cualquier nota que siguiera sonando desde esa
    // entrada — su note-off real ya nunca la encontraría para liberarla.
    if (activeNotesByInput.has(input)) return;

    const activeNotes = new Set<number>();
    activeNotesByInput.set(input, activeNotes);

    input.onmidimessage = (event) => {
      const parsed = parseMidiNoteMessage(event.data);
      if (parsed === null) return;

      if (parsed.kind === 'on') {
        // Un dispositivo o driver puede repetir un note-on de la misma nota
        // sin un note-off intermedio (retrigger legato, ruido de teclado);
        // reenviarlo tal cual infla el conteo de sostenimiento en el llamador
        // (HeldNoteTracker) sin un note-off que lo compense — la nota queda
        // sonando para siempre aunque la tecla física ya se soltó.
        if (activeNotes.has(parsed.note)) return;
        activeNotes.add(parsed.note);
        handlers.onNoteOn(parsed.note, parsed.velocity);
      } else {
        if (!activeNotes.delete(parsed.note)) return;
        handlers.onNoteOff(parsed.note);
      }
    };
  };

  access.inputs.forEach(attach);

  // Un dispositivo conectado después de abrir el editor (p.ej. un teclado
  // MIDI enchufado en caliente) también debe quedar tocable sin recargar. Si
  // en cambio se desconecta con una nota sostenida, su note-off ya nunca va
  // a llegar — sin `releaseAllFor` acá, esa nota queda sonando para siempre,
  // el mismo riesgo de nota atascada que `blur` cubre para el teclado físico.
  access.onstatechange = (event) => {
    const port = event.port;
    if (!port || port.type !== 'input') return;
    const input = port as MIDIInput;
    if (port.state === 'connected') attach(input);
    else releaseAllFor(input);
  };

  return {
    disconnect(): void {
      access.onstatechange = null;
      for (const input of activeNotesByInput.keys()) {
        input.onmidimessage = null;
        releaseAllFor(input);
      }
      activeNotesByInput.clear();
    }
  };
}
