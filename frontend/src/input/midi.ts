export interface MidiNoteEvent {
  type: 'on' | 'off'
  pitch: number
  velocity: number // 0-127
  time: number // seconds, AudioContext clock
}

export interface MidiDeviceInfo {
  id: string
  name: string
}

type NoteHandler = (e: MidiNoteEvent) => void
type SustainHandler = (on: boolean) => void
type DevicesHandler = (devices: MidiDeviceInfo[]) => void

/**
 * Wraps the Web MIDI API behind the project's InputSource shape
 * ({type, pitch, velocity, time}), with device hot-plug and sustain pedal
 * (CC64) surfaced separately since they aren't "notes". `MicInput` will
 * implement the same onNote/onSustain-less shape later (milestone 5).
 */
export class MidiInput {
  private ctx: AudioContext
  private access: MIDIAccess | null = null
  private noteHandlers = new Set<NoteHandler>()
  private sustainHandlers = new Set<SustainHandler>()
  private devicesHandlers = new Set<DevicesHandler>()
  private activeInputId: string | null = null

  constructor(ctx: AudioContext) {
    this.ctx = ctx
  }

  async init() {
    this.access = await navigator.requestMIDIAccess()
    this.access.onstatechange = () => this.refreshDevices()
    this.refreshDevices()
  }

  get devices(): MidiDeviceInfo[] {
    if (!this.access) return []
    return [...this.access.inputs.values()].map((i) => ({ id: i.id, name: i.name ?? i.id }))
  }

  selectDevice(id: string) {
    this.activeInputId = id
    this.attachListeners()
  }

  onNote(handler: NoteHandler): () => void {
    this.noteHandlers.add(handler)
    return () => this.noteHandlers.delete(handler)
  }

  onSustain(handler: SustainHandler): () => void {
    this.sustainHandlers.add(handler)
    return () => this.sustainHandlers.delete(handler)
  }

  onDevicesChanged(handler: DevicesHandler): () => void {
    this.devicesHandlers.add(handler)
    return () => this.devicesHandlers.delete(handler)
  }

  private refreshDevices() {
    const devices = this.devices
    if (!this.activeInputId || !devices.find((d) => d.id === this.activeInputId)) {
      this.activeInputId = devices[0]?.id ?? null
    }
    this.attachListeners()
    for (const h of this.devicesHandlers) h(devices)
  }

  private attachListeners() {
    if (!this.access) return
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = input.id === this.activeInputId ? (e) => this.handleMessage(e) : null
    }
  }

  private handleMessage(e: MIDIMessageEvent) {
    const data = e.data
    if (!data || data.length < 2) return
    const [status, d1, d2 = 0] = data
    const command = status & 0xf0
    const time = this.ctx.currentTime

    if (command === 0x90 && d2 > 0) {
      this.emitNote({ type: 'on', pitch: d1, velocity: d2, time })
    } else if (command === 0x80 || (command === 0x90 && d2 === 0)) {
      this.emitNote({ type: 'off', pitch: d1, velocity: d2, time })
    } else if (command === 0xb0 && d1 === 64) {
      for (const h of this.sustainHandlers) h(d2 >= 64)
    }
  }

  private emitNote(e: MidiNoteEvent) {
    for (const h of this.noteHandlers) h(e)
  }
}
