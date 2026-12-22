type Parts = (string | number)[];

// JSON escapes embedded newlines, so each variant occupies exactly one line.
export function packPage(variants: Record<string, Parts>) {
  return [Object.keys(variants), ...Object.values(variants)].map(row => JSON.stringify(row)).join('\n') + '\n';
}

export function pageParts(bytes: Uint8Array, variant: string): Parts | undefined {
  const decoder = new TextDecoder();
  let start = 0;
  function nextLine() {
    const end = bytes.indexOf(10, start);
    if (end < 0) throw new Error('Incomplete library page');
    const line = bytes.subarray(start, end);
    start = end + 1;
    return line;
  }
  const keys: string[] = JSON.parse(decoder.decode(nextLine()));
  const index = keys.indexOf(variant);
  if (index < 0) return;
  for (let i = 0; i < index; i++) nextLine();
  return JSON.parse(decoder.decode(nextLine()));
}
