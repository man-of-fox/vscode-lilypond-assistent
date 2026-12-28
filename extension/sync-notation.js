'use strict';

const { outerLines } = require('./import-score');

const lex = /%\{[\s\S]*?%\}|%[^\r\n]*|"(?:\\.|[^"\\])*"|<<|>>|<[^<>\r\n]+>[^\s{}%<>"\\]*|\\[a-zA-Z][a-zA-Z-]*|[{}]|[^\s{}%<>"\\]+|./gu;
const separator = /^(?:\||--|__)$/;
const musicIdentifier = /^\\[a-zA-Z][a-zA-Z-]*$/;
const toNumber = input => input.split('/').map(Number).reduce((a, b) => a / b);
const same = (left, right) => Math.abs(left - right) < 1e-8;

function blocksIn(source) {
  const { starts } = outerLines(source);
  const blocks = [];
  for (const [index, start] of starts.entries()) {
    const chunk = source.slice(start, starts[index + 1] ?? source.length);
    const head = /^([a-zA-Z][a-zA-Z_-]*)\s*=\s*(?:(\\(?:relative|fixed|absolute|lyricmode|lyrics))[^{}\r\n]*\s*)?\{/.exec(chunk);
    if (!head) continue;
    const tokens = [...chunk.matchAll(lex)]
      .filter(token => !/^\s|^%/.test(token[0]) && token.index >= head[0].length - 1)
      .map(token => ({ text: token[0], start: start + token.index, end: start + token.index + token[0].length }));
    const brackets = [];
    let last = 0;
    for (const [position, token] of tokens.entries()) {
      if (token.text === '{') brackets.push(position);
      token.depth = brackets.length;
      if (token.text === '}') {
        const open = brackets.pop();
        if (open !== undefined) tokens[open].close = position;
        if (!brackets.length) {
          last = position;
          break;
        }
      }
    }
    if (!last) continue;
    blocks.push({
      name: head[1], lyrics: /lyric/.test(head[2] ?? ''), tokens: tokens.slice(1, last),
      start: tokens[0].end, end: tokens[last].start, events: [],
    });
  }
  return blocks;
}

function readTiming(source, output, filename) {
  const lines = source.split('\n');
  let offset = 0;
  const lineOffsets = lines.map(line => {
    const start = offset;
    offset += line.length + 1;
    return start;
  });
  const blocks = blocksIn(source);
  for (const match of output.matchAll(/^LA-TIME\t(\d+)\t(\d+)\t(-?\d+)\t([\d/-]+)\t([\d/-]+)\t([^\r\n]+)$/gm)) {
    const [, row, column, bar, start, duration, name] = match;
    // The timing mode and the helper include occupy two lines in the copy.
    const line = Number(row) - 3;
    if (line < 0 || line >= lines.length || name.normalize('NFC') !== filename.normalize('NFC')) continue;
    const position = lineOffsets[line] + [...lines[line]].slice(0, Number(column)).join('').length;
    const block = blocks.find(item => position >= item.start && position < item.end);
    if (!block) continue;
    const token = block.tokens.find(item => item.start <= position && position < item.end);
    if (token) block.events.push({ token, time: toNumber(start), duration: toNumber(duration), bar: Number(bar) });
  }
  for (const block of blocks) {
    const unique = new Map(block.events.map(event => [event.token.start + ':' + event.time + ':' + event.duration, event]));
    block.events = [...unique.values()].sort((a, b) => a.token.start - b.token.start);
    block.ambiguous = block.events.some((event, index, events) => index > 0 &&
      (event.time < events[index - 1].time ||
        event.token === events[index - 1].token && !same(event.time, events[index - 1].time)));
  }
  return blocks;
}

function repeatSpans(block) {
  const repeats = [];
  for (const [index, token] of block.tokens.entries()) {
    if (token.text !== '\\repeat') continue;
    const [, mode, count, open] = block.tokens.slice(index, index + 4);
    // One contiguous volta body. Exclude nested repeats and alternative endings.
    const opening = open?.text === '{' && open.close !== undefined;
    const close = opening ? block.tokens[open.close - 1] : undefined;
    if (token.depth !== 1 || mode?.text !== 'volta' || !/^[2-9]\d*$|^1\d+$/.test(count?.text ?? '') ||
        close?.text !== '}' || block.tokens[open.close]?.text === '\\alternative' ||
        block.tokens.slice(index + 4, open.close - 1).some(item => ['\\repeat', '\\alternative', '\\volta', '<<'].includes(item.text))) {
      return null;
    }
    const notes = block.events.filter(event => event.token.start >= open.end && event.token.end <= close.start);
    if (!notes.length) return null;
    repeats.push({
      block, count: Number(count.text), start: notes[0].time, bar: notes[0].bar,
      end: Math.max(...notes.map(event => event.time + event.duration)),
      lastAttack: notes.at(-1).time, from: token.start, to: close.end,
    });
  }
  return repeats;
}

function repeatedSections(blocks) {
  const all = blocks.filter(block => !block.lyrics && !block.ambiguous)
    .flatMap(block => repeatSpans(block) ?? []);
  const compatible = all.filter(item => !all.some(other =>
    item.start < other.end && other.start < item.end &&
    !(same(item.start, other.start) && same(item.end, other.end) && item.count === other.count)));
  return compatible.filter((item, index) => compatible.findIndex(other => same(other.start, item.start)) === index);
}

function repeatEdits(blocks, sections) {
  const edits = [];
  for (const block of blocks) {
    if (block.ambiguous || !block.events.length ||
        block.lyrics && block.tokens.some(token => ['\\repeat', '\\skip', '\\lyricsto', '\\set'].includes(token.text) &&
          !(token.text === '\\set' && block.tokens[block.tokens.indexOf(token) + 1]?.text === 'stanza'))) continue;
    const existing = repeatSpans(block);
    if (!existing) continue;
    for (const section of sections) {
      if (existing.some(item => item.start < section.end && section.start < item.end)) continue;
      const events = block.events.filter(event => event.time >= section.start && event.time < section.end);
      if (!events.length || !same(events[0].time, section.start) || events.some(event => event.token.depth !== 1)) continue;
      const first = events[0].token;
      const last = events.at(-1).token;
      const previous = block.events.findLast(event => event.time < section.start);
      const next = block.events.find(event => event.time >= section.end);
      const middle = block.tokens.filter(token => token.start >= first.start && token.end <= last.end);
      if (middle.some(token => ['\\repeat', '\\alternative', '\\volta', '<<', '>>'].includes(token.text))) continue;
      if (previous && block.tokens.some(token => token.start >= previous.token.end && token.end <= first.start &&
          !separator.test(token.text))) continue;
      if (block.lyrics) {
        if (next ? !same(next.time, section.end) : !same(events.at(-1).time, section.lastAttack)) continue;
      } else {
        if (!same(Math.max(...events.map(event => event.time + event.duration)), section.end) ||
            previous && previous.time + previous.duration > section.start + 1e-8) continue;
      }
      const tail = block.tokens.filter(token => token.start >= last.end && token.end <= (next?.token.start ?? block.end));
      if (tail.some(token => !separator.test(token.text))) continue;
      edits.push({
        block, bar: section.bar, description: '\\repeat volta ' + section.count,
        insertions: [[first.start, '\\repeat volta ' + section.count + ' { '], [tail.at(-1)?.end ?? last.end, ' }']],
      });
    }
  }
  return edits;
}

const directives = /\\(?:key\s+[a-zA-Z]+\s+\\(?:major|minor)|tempo\s+(?:"(?:\\.|[^"\\])*"\s*)?\d+\.*\s*=\s*\d+(?:\s*[-–]\s*\d+)?)/g;

function timingChanges(source, blocks) {
  const changes = [];
  for (const block of blocks.filter(item => !item.lyrics && !item.ambiguous)) {
    for (const match of source.slice(block.start, block.end).matchAll(directives)) {
      const position = block.start + match.index;
      const token = block.tokens.find(item => item.start === position);
      if (!token || token.depth !== 1) continue;
      const next = block.events.find(event => event.token.start >= position + match[0].length);
      // Without a following event only leading declarations have a known time.
      const following = block.tokens.filter(item => item.start >= position + match[0].length && item.start < (next?.token.start ?? block.end));
      if (following.some(item => /^(?:r|s|R)[\d.*]+$|^\\skip$/.test(item.text))) continue;
      if (!next && block.tokens.some(item => item.start < position && /^(?:r|s|R)[\d.*]+$|^\\skip$/.test(item.text))) continue;
      const text = match[0].replace(/\s+/g, ' ');
      changes.push({ block, text, kind: text.startsWith('\\key') ? 'key' : 'tempo', time: next?.time ?? 0, bar: next?.bar ?? 1 });
    }
  }
  return changes;
}

function relevantChanges(block, changes) {
  const references = new Set(block.tokens.filter(token => musicIdentifier.test(token.text)).map(token => token.text.slice(1)));
  const possible = changes.filter(change => change.block !== block && !changes.some(other =>
    other.kind === change.kind && same(other.time, change.time) &&
    (other.block === block || references.has(other.block.name) || other.text !== change.text)));
  return possible.filter((change, index) => possible.findIndex(other =>
    other.kind === change.kind && same(other.time, change.time)) === index);
}

function timingEdits(blocks, changes) {
  return blocks.filter(block => !block.lyrics && !block.ambiguous).flatMap(block => relevantChanges(block, changes)
    .flatMap(change => {
      const event = block.events.find(event => same(event.time, change.time));
      if (!event || event.token.depth !== 1) return [];
      return [{ block, bar: change.bar, description: change.text, insertions: [[event.token.start, change.text + ' ']] }];
    }));
}

function completionAt(blocks, sections, changes, offset) {
  const block = blocks.find(item => item.start <= offset && item.end >= offset);
  if (!block || block.lyrics || block.ambiguous) return [];
  const previous = block.events.findLast(event => event.token.end <= offset);
  const next = block.events.find(event => event.token.start >= offset);
  // Suggest new scaffolding only at the end of the music entered so far.
  if (next || block.tokens.some(token => token.start >= offset) ||
      block.tokens.some(token => token.start >= (previous?.token.end ?? block.start) &&
        token.end <= offset && !separator.test(token.text) && !musicIdentifier.test(token.text))) return [];
  const time = previous ? previous.time + previous.duration : 0;
  const existing = repeatSpans(block);
  const repeat = existing && sections.find(section => same(section.start, time) &&
    !existing.some(item => item.start <= time && time < item.end));
  const result = relevantChanges(block, changes).filter(change => same(change.time, time));
  if (repeat) result.unshift({ text: '\\repeat volta ' + repeat.count, bar: repeat.bar, repeat: true });
  return result;
}

module.exports = { blocksIn, readTiming, repeatedSections, repeatEdits, timingChanges, timingEdits, completionAt };
