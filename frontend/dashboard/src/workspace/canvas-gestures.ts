// Allowed the middle button as a temporary hand tool in every editing mode.
export function middlePan(event: { type: string; button?: number }, blocked: boolean) {
  return event.type === 'mousedown' && event.button === 1 && !blocked;
}
