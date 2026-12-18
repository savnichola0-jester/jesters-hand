export type ParsedByteRange =
  | { kind: "none" }
  | { kind: "partial"; start: number; end: number }
  | { kind: "invalid" };

/** Parse one RFC-style bytes range; multipart ranges are deliberately rejected. */
export function parseByteRange(header: string | undefined, size: number): ParsedByteRange {
  if (header === undefined) return { kind: "none" };
  if (!Number.isSafeInteger(size) || size <= 0) return { kind: "invalid" };

  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match) return { kind: "invalid" };

  const [, startText, endText] = match;
  if (!startText && !endText) return { kind: "invalid" };

  if (!startText) {
    const suffixLength = Number(endText);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return { kind: "invalid" };
    return {
      kind: "partial",
      start: Math.max(0, size - suffixLength),
      end: size - 1,
    };
  }

  const start = Number(startText);
  const requestedEnd = endText ? Number(endText) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    requestedEnd < start ||
    start >= size
  ) {
    return { kind: "invalid" };
  }

  return {
    kind: "partial",
    start,
    end: Math.min(requestedEnd, size - 1),
  };
}
