export function narrationSegments(chapter, limit = 340) {
  const groups = [];
  const segmenter = new Intl.Segmenter(undefined, { granularity: 'sentence' });
  let current;
  for (const [block, { text }] of chapter.blocks.entries()) {
    if (!text?.trim()) continue;
    const start = text.length - text.trimStart().length;
    for (const { segment, index } of segmenter.segment(text.trim())) {
      let rest = segment.trim();
      let offset = start + index + segment.length - segment.trimStart().length;
      while (rest) {
        const chars = Array.from(rest);
        let size = Math.min(chars.length, limit);
        if (chars.length > limit) {
          const boundary = chars.slice(0, limit).findLastIndex(char => /[，、；：,;:\s]/.test(char));
          if (boundary > limit / 2) size = boundary + 1;
        }
        const part = chars.slice(0, size).join('');
        const untrimmed = chars.slice(size).join('');
        rest = untrimmed.trimStart();
        const joiner = current?.endBlock === block ? ' ' : '\n\n';
        if (!current || current.length + size + joiner.length > limit) {
          current = { text: part, block, endBlock: block, length: size, locations: [] };
          groups.push(current);
        } else {
          current.text += joiner + part;
          current.length += size + joiner.length;
          current.endBlock = block;
        }
        current.locations.push({ block, offset, at: current.text.length - part.length, length: part.length });
        offset += part.length + untrimmed.length - rest.length;
      }
    }
  }
  return groups.map(({ length, ...group }) => group);
}
