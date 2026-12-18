export function imageContentBounds(frame, image) {
  if (![frame?.width, frame?.height, image?.width, image?.height].every(Number.isFinite)
    || frame.width <= 0 || frame.height <= 0 || image.width <= 0 || image.height <= 0) return null;
  const scale = Math.min(frame.width / image.width, frame.height / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return { left: (frame.width - width) / 2, top: (frame.height - height) / 2, width, height };
}

export function aadhaarMaskFromDrag(start, end, bounds) {
  if (!start || !end || !bounds) return null;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const x1 = clamp(start.x, bounds.left, bounds.left + bounds.width);
  const y1 = clamp(start.y, bounds.top, bounds.top + bounds.height);
  const x2 = clamp(end.x, bounds.left, bounds.left + bounds.width);
  const y2 = clamp(end.y, bounds.top, bounds.top + bounds.height);
  const mask = {
    x: (Math.min(x1, x2) - bounds.left) / bounds.width,
    y: (Math.min(y1, y2) - bounds.top) / bounds.height,
    width: Math.abs(x2 - x1) / bounds.width,
    height: Math.abs(y2 - y1) / bounds.height,
  };
  return mask.width >= 0.025 && mask.height >= 0.015 ? mask : null;
}
