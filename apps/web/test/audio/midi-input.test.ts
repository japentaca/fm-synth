import { describe, expect, it, vi } from 'vitest';
import { connectMidiInput, isWebMidiSupported, parseMidiNoteMessage } from '../../src/lib/audio/midi-input';

describe('parseMidiNoteMessage', () => {
  it('decodifica un note-on (0x9n) con velocidad > 0', () => {
    expect(parseMidiNoteMessage(new Uint8Array([0x90, 60, 100]))).toEqual({
      kind: 'on',
      note: 60,
      velocity: 100
    });
  });

  it('trata un note-on con velocidad 0 como note-off (running status MIDI)', () => {
    expect(parseMidiNoteMessage(new Uint8Array([0x90, 60, 0]))).toEqual({
      kind: 'off',
      note: 60,
      velocity: 0
    });
  });

  it('decodifica un note-off explícito (0x8n)', () => {
    expect(parseMidiNoteMessage(new Uint8Array([0x80, 60, 64]))).toEqual({
      kind: 'off',
      note: 60,
      velocity: 0
    });
  });

  it('ignora otros mensajes de 3 bytes (p.ej. control change 0xBn)', () => {
    expect(parseMidiNoteMessage(new Uint8Array([0xb0, 7, 127]))).toBeNull();
  });

  it('ignora un mensaje demasiado corto o ausente', () => {
    expect(parseMidiNoteMessage(new Uint8Array([0x90, 60]))).toBeNull();
    expect(parseMidiNoteMessage(null)).toBeNull();
    expect(parseMidiNoteMessage(undefined)).toBeNull();
  });

  it('ignora el nibble de canal al identificar el tipo de mensaje', () => {
    // note-on en canal 2 (0x91) — el canal no debe impedir el reconocimiento.
    expect(parseMidiNoteMessage(new Uint8Array([0x91, 64, 90]))?.kind).toBe('on');
  });
});

describe('isWebMidiSupported', () => {
  it('es true cuando el navegador expone requestMIDIAccess', () => {
    expect(isWebMidiSupported({ requestMIDIAccess: vi.fn() })).toBe(true);
  });

  it('es false cuando no lo expone (RNF-8)', () => {
    expect(isWebMidiSupported({})).toBe(false);
  });
});

function fakeMidiAccess() {
  const input: MIDIInput = {
    type: 'input',
    state: 'connected',
    onmidimessage: null
  } as unknown as MIDIInput;

  const access = {
    inputs: {
      forEach: (callback: (input: MIDIInput) => void) => callback(input)
    },
    onstatechange: null
  } as unknown as MIDIAccess;

  return { access, input };
}

describe('connectMidiInput', () => {
  it('devuelve null sin lanzar cuando el navegador no soporta Web MIDI (RNF-8)', async () => {
    const controller = await connectMidiInput({ onNoteOn: vi.fn(), onNoteOff: vi.fn() }, {});
    expect(controller).toBeNull();
  });

  it('devuelve null sin lanzar cuando requestMIDIAccess rechaza (permiso denegado)', async () => {
    const nav = { requestMIDIAccess: vi.fn().mockRejectedValue(new Error('denegado')) };
    const controller = await connectMidiInput({ onNoteOn: vi.fn(), onNoteOff: vi.fn() }, nav);
    expect(controller).toBeNull();
  });

  it('conecta las entradas existentes y reenvía note-on/note-off a los manejadores', async () => {
    const { access, input } = fakeMidiAccess();
    const nav = { requestMIDIAccess: vi.fn().mockResolvedValue(access) };
    const onNoteOn = vi.fn();
    const onNoteOff = vi.fn();

    const controller = await connectMidiInput({ onNoteOn, onNoteOff }, nav);
    expect(controller).not.toBeNull();

    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 100]) } as MIDIMessageEvent);
    input.onmidimessage!({ data: new Uint8Array([0x80, 60, 0]) } as MIDIMessageEvent);

    expect(onNoteOn).toHaveBeenCalledExactlyOnceWith(60, 100);
    expect(onNoteOff).toHaveBeenCalledExactlyOnceWith(60);
  });

  it('disconnect() desconecta el listener de la entrada', async () => {
    const { access, input } = fakeMidiAccess();
    const nav = { requestMIDIAccess: vi.fn().mockResolvedValue(access) };
    const onNoteOn = vi.fn();

    const controller = await connectMidiInput({ onNoteOn, onNoteOff: vi.fn() }, nav);
    controller!.disconnect();

    expect(input.onmidimessage).toBeNull();
  });

  it('un note-on repetido sin note-off intermedio no duplica onNoteOn; un solo note-off la libera', async () => {
    const { access, input } = fakeMidiAccess();
    const nav = { requestMIDIAccess: vi.fn().mockResolvedValue(access) };
    const onNoteOn = vi.fn();
    const onNoteOff = vi.fn();

    await connectMidiInput({ onNoteOn, onNoteOff }, nav);

    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 100]) } as MIDIMessageEvent);
    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 90]) } as MIDIMessageEvent); // retrigger, sin off intermedio
    input.onmidimessage!({ data: new Uint8Array([0x80, 60, 0]) } as MIDIMessageEvent);

    expect(onNoteOn).toHaveBeenCalledOnce();
    expect(onNoteOff).toHaveBeenCalledExactlyOnceWith(60);
  });

  it('al desconectarse un puerto con una nota sostenida, la libera en vez de dejarla atascada', async () => {
    const { access, input } = fakeMidiAccess();
    const nav = { requestMIDIAccess: vi.fn().mockResolvedValue(access) };
    const onNoteOff = vi.fn();

    await connectMidiInput({ onNoteOn: vi.fn(), onNoteOff }, nav);
    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 100]) } as MIDIMessageEvent);

    (input as unknown as { state: string }).state = 'disconnected';
    access.onstatechange!({ port: input } as unknown as MIDIConnectionEvent);

    expect(onNoteOff).toHaveBeenCalledExactlyOnceWith(60);
  });

  it('disconnect() libera cualquier nota que haya quedado sostenida', async () => {
    const { access, input } = fakeMidiAccess();
    const nav = { requestMIDIAccess: vi.fn().mockResolvedValue(access) };
    const onNoteOff = vi.fn();

    const controller = await connectMidiInput({ onNoteOn: vi.fn(), onNoteOff }, nav);
    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 100]) } as MIDIMessageEvent);

    controller!.disconnect();

    expect(onNoteOff).toHaveBeenCalledExactlyOnceWith(60);
  });
});
