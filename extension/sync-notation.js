'use strict';

const path = require('node:path');
const { outerLines } = require('./import-score');

const lex = /%\{[\s\S]*?%\}|%[^\r\n]*|"(?:\\.|[^"\\])*"|<<|>>|<[^<>\r\n]+>[^\s{}%<>"\\]*|\\[a-zA-Z][a-zA-Z_-]*|[{}\[\]()|~]|[^\s{}\[\]()|~%<>"\\]+|./gu;
const separator = /^(?:\||--|__|[~()\[\]<>!?.:+-]+)$/;
const musicIdentifier = /^\\[a-zA-Z][a-zA-Z_-]*$/;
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
  const candidates = new Map();
  const normalized = name => path.resolve(name).normalize('NFC');
  for (const match of output.matchAll(/^LA-TIME\t(\d+)\t(\d+)\t(-?\d+)\t([\d/-]+)\t([\d/-]+)\t(?:(\d+)\t)?([^\r\n]+)$/gm)) {
    const [, row, column, bar, start, duration, scoreId = '0', name] = match;
    // The timing mode and the helper include occupy two lines in the copy.
    const line = Number(row) - 3;
    if (line < 0 || line >= lines.length || normalized(name) !== normalized(filename)) continue;
    const position = lineOffsets[line] + [...lines[line]].slice(0, Number(column)).join('').length;
    const block = blocks.find(item => position >= item.start && position < item.end);
    if (!block) continue;
    const token = block.tokens.find(item => item.start <= position && position < item.end);
    if (!token) continue;
    if (!candidates.has(scoreId)) candidates.set(scoreId, new Map());
    const perScore = candidates.get(scoreId);
    if (!perScore.has(block.name)) perScore.set(block.name, []);
    perScore.get(block.name).push({ token, time: toNumber(start), duration: toNumber(duration), bar: Number(bar) });
  }
  const results = [...candidates.values()].map(perScore => blocks.map(block => {
    const observed = perScore.get(block.name) ?? [];
    const unique = new Map(observed.map(event => [event.token.start + ':' + event.time, event]));
    const all = [...unique.values()].sort((a, b) => a.token.start - b.token.start);
    const events = all.filter(event => block.lyrics || !['\\key', '\\tempo'].includes(event.token.text) && event.duration > 0);
    const ambiguous = events.some((event, index) => index > 0 &&
      (event.time < events[index - 1].time ||
        event.token === events[index - 1].token && !same(event.time, events[index - 1].time)));
    return { ...block, all, events, ambiguous };
  }));
  const coverage = items => items.filter(block => !block.ambiguous && block.events.length).length;
  return results.sort((a, b) => coverage(b) - coverage(a))[0] ?? blocks;
}

function repeatSpans(block) {
  const repeats = [];
  const tokens = block.tokens;
  const closing = open => open?.text === '{' && open.close !== undefined ? tokens[open.close - 1] : null;
  const span = (start, end) => {
    const notes = block.events.filter(event => event.token.start >= start && event.token.end <= end);
    if (!notes.length) return null;
    return {
      start: notes[0].time, bar: notes[0].bar,
      end: Math.max(...notes.map(event => event.time + event.duration)), lastAttack: notes.at(-1).time,
    };
  };
  for (const [index, token] of tokens.entries()) {
    if (token.text !== '\\repeat' || token.depth !== 1) continue;
    const [, mode, count, open] = tokens.slice(index, index + 4);
    const close = closing(open);
    if (!close || mode?.text !== 'volta' || !/^\d+$/.test(count?.text ?? '') || Number(count.text) < 2) continue;
    const embedded = tokens.findIndex((item, position) => position > index + 3 && position < open.close - 1 &&
      item.depth === 2 && item.text === '\\alternative');
    const trailing = tokens[open.close]?.text === '\\alternative' ? open.close : -1;
    const alternative = embedded >= 0 ? embedded : trailing;
    const body = span(open.end, embedded >= 0 ? tokens[embedded].start : close.start);
    if (!body || tokens.some(item => item.start > open.start && item.start < close.start && item.text === '\\repeat')) continue;
    const pieces = [body];
    let last = close;
    if (alternative >= 0) {
      const altOpen = tokens[alternative + 1];
      const altClose = closing(altOpen);
      if (!altClose || embedded >= 0 && tokens[altOpen.close] !== close) continue;
      let position = alternative + 2;
      while (position < altOpen.close - 1) {
        const labelled = tokens[position]?.text === '\\volta';
        const label = labelled ? tokens[position + 1]?.text : null;
        const ending = tokens[position + (labelled ? 2 : 0)];
        const end = closing(ending);
        if (!end || labelled && !/^\d+(?:,\d+)*$/.test(label ?? '')) break;
        const notes = span(ending.end, end.start);
        if (!notes || !same(pieces.at(-1).end, notes.start)) break;
        pieces.push({ ...notes, label });
        position = ending.close;
      }
      if (pieces.length === 1 || position !== altOpen.close - 1) continue;
      if (trailing >= 0) last = altClose;
    }
    const headers = [null, ...pieces.slice(1).map(piece => piece.label)];
    repeats.push({ block, mode: mode.text, count: Number(count.text), start: body.start, bar: body.bar,
      end: pieces.at(-1).end, pieces, headers, close, from: token.start, to: last.end });
  }
  return repeats;
}

function repeatedSections(blocks) {
  const all = blocks.filter(block => !block.lyrics && !block.ambiguous).flatMap(repeatSpans);
  const compatible = (a, b) => {
    if (!same(a.start, b.start) || a.count !== b.count) return false;
    const shared = Math.min(a.pieces.length, b.pieces.length);
    return (a.pieces.length === b.pieces.length || shared === 1) &&
      a.pieces.slice(0, shared).every((piece, index) =>
        same(piece.end, b.pieces[index].end) && a.headers[index] === b.headers[index]);
  };
  const repeats = all.filter(item => !all.some(other =>
    item.start < other.end && other.start < item.end && !compatible(item, other)))
    .sort((a, b) => b.pieces.length - a.pieces.length || a.start - b.start);
  return repeats.filter((item, index) => repeats.findIndex(other => same(other.start, item.start)) === index)
    .sort((a, b) => a.start - b.start);
}

function pieceBounds(block, piece, after = 0) {
  const events = block.events.filter(event => event.time >= piece.start - 1e-8 && event.time < piece.end - 1e-8);
  if (!events.length || !same(events[0].time, piece.start) || events.some(event => event.token.depth !== 1)) return null;
  const first = events[0].token;
  const last = events.at(-1).token;
  const previous = block.events.findLast(event => event.time < piece.start - 1e-8);
  const next = block.events.find(event => event.time >= piece.end - 1e-8);
  const middle = block.tokens.filter(token => token.start >= first.start && token.end <= last.end);
  if (middle.some(token => ['\\repeat', '\\alternative', '\\volta', '<<', '>>'].includes(token.text))) return null;
  if (previous && block.tokens.some(token => token.start >= Math.max(after, previous.token.end) && token.end <= first.start &&
      !separator.test(token.text))) return null;
  if (block.lyrics) {
    if (next ? !same(next.time, piece.end) : !same(events.at(-1).time, piece.lastAttack)) return null;
  } else if (!same(Math.max(...events.map(event => event.time + event.duration)), piece.end) ||
      previous && previous.time + previous.duration > piece.start + 1e-8) return null;
  // Include bar checks, ties and simple articulation suffixes with the preceding note.
  const tail = block.tokens.filter(token => token.start >= last.end && token.end <= (next?.token.start ?? block.end));
  if (tail.some(token => !separator.test(token.text))) return null;
  return [first.start, tail.at(-1)?.end ?? last.end];
}

function repeatEdits(blocks, sections) {
  const edits = [];
  for (const block of blocks) {
    if (block.ambiguous || !block.events.length) continue;
    const existing = repeatSpans(block);
    for (const section of sections) {
      const overlapping = existing.filter(item => item.start < section.end && section.start < item.end);
      const partial = overlapping.length === 1 ? overlapping.find(item => section.pieces.length > 1 &&
        item.pieces.length === 1 && item.count === section.count && same(item.start, section.start) &&
        same(item.end, section.pieces[0].end)) : undefined;
      if (overlapping.length && !partial) continue;
      const bounds = section.pieces.map((piece, index) => partial && index === 0 ?
        [partial.from, partial.close.start] : pieceBounds(block, piece, partial?.close.end));
      if (bounds.some(bound => !bound)) continue;
      const description = '\\repeat ' + section.mode + ' ' + section.count;
      const insertions = partial ? [] : [[bounds[0][0], description + ' { '], [bounds[0][1], ' }']];
      if (bounds.length > 1) {
        const labelled = section.headers.some(Boolean);
        if (labelled && !partial) insertions[1][1] = ' ';
        // In the legacy syntax the alternative follows the closing brace. LilyPond
        // also accepts labelled endings in that form, so an existing body stays intact.
        for (const [index, [start, end]] of bounds.slice(1).entries()) {
          const label = section.headers[index + 1];
          const opening = (index === 0 ? '\\alternative { ' : '') + (label ? '\\volta ' + label + ' ' : '') + '{ ';
          const final = index === bounds.length - 2 ? (labelled && !partial ? ' } }' : ' }') : '';
          insertions.push([start, ' ' + opening], [end, ' }' + final]);
        }
      }
      edits.push({ block, bar: section.bar, description: description + (bounds.length > 1 ? ' mit \\alternative' : ''), insertions });
    }
  }
  return edits;
}

const directives = /\\(?:(?<key>key)\s+[a-zA-Z]+\s+\\[a-zA-Z]+|(?<tempo>tempo)(?:\s+"(?:\\.|[^"\\])*"(?:\s+\d+\.*\s*=\s*\d+(?:\s*[-–]\s*\d+)?)?|\s+\d+\.*\s*=\s*\d+(?:\s*[-–]\s*\d+)?)|(?<time>time)\s+\d+\/\d+|(?<named>clef|bar|barLabel)\s+(?:"(?:\\.|[^"\\])*"|[a-zA-Z][a-zA-Z_\d-]*)|(?<mark>mark)(?:\s+\\default|\s+"(?:\\.|[^"\\])*"))/g;

function timingChanges(source, blocks) {
  const changes = [];
  for (const block of blocks.filter(item => !item.lyrics && !item.ambiguous)) {
    for (const match of source.slice(block.start, block.end).matchAll(directives)) {
      const position = block.start + match.index;
      const token = block.tokens.find(item => item.start === position);
      if (!token) continue;
      const previous = block.events.findLast(event => event.token.start < position);
      const next = block.events.find(event => event.token.start >= position + match[0].length);
      const observed = (block.all ?? []).filter(event => event.token === token);
      const end = previous ? previous.time + previous.duration : 0;
      const time = observed[0]?.time ?? next?.time ?? end;
      if (observed.some(event => !same(event.time, time)) ||
          !observed.length && previous && next && !same(end, next.time)) continue;
      const text = match[0].replace(/"(?:\\.|[^"\\])*"|\s+/g, value => value.startsWith('"') ? value : ' ');
      const [, command] = /^\\([a-zA-Z]+)/.exec(text);
      changes.push({ block, text, kind: command, position, length: match[0].length, time, bar: observed[0]?.bar ?? next?.bar ?? previous?.bar ?? 1 });
    }
  }
  return changes;
}

function relevantChanges(block, changes, blocks, samePlace = (a, b) => same(a.time, b.time)) {
  const referenced = new Set([block.name]);
  function visit(item) {
    for (const token of item.tokens.filter(t => musicIdentifier.test(t.text))) {
      const name = token.text.slice(1);
      const target = blocks.find(candidate => candidate.name === name);
      if (target && !referenced.has(name)) {
        referenced.add(name);
        visit(target);
      }
    }
  }
  visit(block);
  const possible = changes.filter(change => !referenced.has(change.block.name) && !changes.some(other =>
    other.kind === change.kind && samePlace(other, change) &&
    (referenced.has(other.block.name) || other.text !== change.text)));
  return possible.filter((change, index) => possible.findIndex(other =>
    other.kind === change.kind && samePlace(other, change)) === index);
}

function timingEdits(blocks, changes) {
  const timing = changes.filter(change => ['key', 'tempo'].includes(change.kind));
  return blocks.filter(block => !block.lyrics && !block.ambiguous && block.events.length).flatMap(block =>
    relevantChanges(block, timing, blocks).flatMap(change => {
      const event = block.events.find(item => same(item.time, change.time));
      if (!event) return [];
      // Insert before a rhythmic event, never inside a chord or simultaneous passage.
      if (block.tokens.some(token => token.text === '<<' && token.start < event.token.start &&
        !block.tokens.some(end => end.text === '>>' && end.start > token.start && end.start < event.token.start))) return [];
      return [{ block, bar: change.bar, description: change.text, insertions: [[event.token.start, change.text + ' ']] }];
    }));
}

function otherCommands(blocks, changes) {
  const structural = new Set(['\\repeat', '\\alternative', '\\volta', '\\key', '\\tempo', '\\major', '\\minor',
    '\\relative', '\\fixed', '\\absolute', '\\lyricmode', '\\include']);
  return blocks.filter(block => !block.lyrics && !block.ambiguous && block.events.length).flatMap(block =>
    block.tokens.filter(token => musicIdentifier.test(token.text) && !structural.has(token.text)).flatMap(token => {
      if (changes.some(change => change.block === block && change.position <= token.start &&
        change.position + change.length > token.start)) return [];
      const next = block.events.find(event => event.token.start >= token.end);
      const previous = block.events.findLast(event => event.token.end <= token.start);
      const event = next ?? previous;
      return event ? [{ block, text: token.text, kind: token.text, time: event.time, bar: event.bar }] : [];
    }));
}

function completionAt(blocks, sections, changes, offset) {
  const block = blocks.find(item => item.start <= offset && item.end >= offset);
  if (!block || block.lyrics || block.ambiguous) return [];
  const previous = block.events.findLast(event => event.token.end <= offset);
  const next = block.events.find(event => event.token.start >= offset);
  const time = next?.time ?? (previous ? previous.time + previous.duration : 0);
  const bar = next?.bar ?? previous?.bar ?? 1;
  const result = relevantChanges(block, [...changes, ...otherCommands(blocks, changes)], blocks, (a, b) => a.bar === b.bar)
    .filter(change => change.bar === bar || !next && same(change.time, time));
  const existing = repeatSpans(block);
  const repeat = sections.find(section => (next ? section.bar === bar : same(section.start, time)) &&
    !existing.some(item => item.start <= time && time < item.end));
  if (repeat) result.unshift({ text: '\\repeat ' + repeat.mode + ' ' + repeat.count, bar: repeat.bar, repeat: true, endings: repeat.headers.slice(1) });
  return result;
}

module.exports = { blocksIn, readTiming, repeatedSections, repeatEdits, timingChanges, timingEdits, completionAt };
