export interface CanvasPoint {
  x: number;
  y: number;
}
export interface SelectionTransform {
  invert: (point: [number, number]) => [number, number];
  apply: (point: [number, number]) => [number, number];
}

// Ramped viewport movement near each edge in screen pixels, independent of zoom and display refresh rate.
export function selectionEdgePan(
  pointer: CanvasPoint,
  width: number,
  height: number,
  elapsed: number,
) {
  const speed = (position: number, size: number) => {
    const margin = Math.min(56, size / 4);
    if (margin <= 0) return 0;
    const strength =
      position < margin
        ? (margin - position) / margin
        : position > size - margin
          ? (size - margin - position) / margin
          : 0;
    return (
      (Math.sign(strength) *
        Math.min(1, Math.abs(strength)) ** 2 *
        650 *
        Math.min(32, Math.max(0, elapsed))) /
      1000
    );
  };
  return { x: speed(pointer.x, width), y: speed(pointer.y, height) };
}

// Kept the selection anchor in graph coordinates while the endpoint followed the moving viewport.
export function selectionRectangle(
  anchor: CanvasPoint,
  pointer: CanvasPoint,
  transform: SelectionTransform,
) {
  const end = transform.invert([pointer.x, pointer.y]);
  const start = transform.apply([anchor.x, anchor.y]);
  return {
    world: {
      left: Math.min(anchor.x, end[0]),
      top: Math.min(anchor.y, end[1]),
      right: Math.max(anchor.x, end[0]),
      bottom: Math.max(anchor.y, end[1]),
    },
    screen: {
      x: Math.min(start[0], pointer.x),
      y: Math.min(start[1], pointer.y),
      width: Math.abs(start[0] - pointer.x),
      height: Math.abs(start[1] - pointer.y),
    },
  };
}
