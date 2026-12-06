const LOWEST = 21 // A0
const HIGHEST = 108 // C8
const WHITE_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11])

export function isWhiteKey(pitch: number): boolean {
  return WHITE_PITCH_CLASSES.has(((pitch % 12) + 12) % 12)
}

export interface KeyboardGeometry {
  whiteKeyWidth: number
  blackKeyWidth: number
  /** Left-edge x in px for every pitch 21-108, keyed by pitch. */
  x: Map<number, number>
  whiteKeyCount: number
}

/** Precomputes standard 88-key piano geometry for a given canvas width. */
export function buildKeyboardGeometry(canvasWidth: number): KeyboardGeometry {
  let whiteKeyCount = 0
  const whiteIndex = new Map<number, number>()
  for (let p = LOWEST; p <= HIGHEST; p++) {
    if (isWhiteKey(p)) {
      whiteIndex.set(p, whiteKeyCount)
      whiteKeyCount++
    }
  }

  const whiteKeyWidth = canvasWidth / whiteKeyCount
  const blackKeyWidth = whiteKeyWidth * 0.6

  const x = new Map<number, number>()
  for (let p = LOWEST; p <= HIGHEST; p++) {
    if (isWhiteKey(p)) {
      x.set(p, whiteIndex.get(p)! * whiteKeyWidth)
    } else {
      // Centered on the boundary between the white key below and above it.
      const leftWhiteIndex = whiteIndex.get(p - 1)!
      x.set(p, (leftWhiteIndex + 1) * whiteKeyWidth - blackKeyWidth / 2)
    }
  }

  return { whiteKeyWidth, blackKeyWidth, x, whiteKeyCount }
}

export const KEYBOARD_RANGE = { lowest: LOWEST, highest: HIGHEST }
