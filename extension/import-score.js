'use strict';

const outputCommands = new Set(['score', 'book', 'bookpart', 'paper', 'layout', 'midi']);
const preambleCommands = new Set(['version', 'language', 'include', 'header', 'pointAndClickOff', 'pointAndClickOn']);
const assignment = /^([a-zA-Z][a-zA-Z_-]*)[ \t\r\n]*=[ \t\r\n]*([\s\S]*)$/;

// Expose only tokens at LilyPond's outer level. Braces in comments and strings
// and Scheme parentheses must not be mistaken for LilyPond block delimiters.
function outerLines(source) {
  const tokens = /%\{|%\}|%[^\r\n]*|"(?:\\[\s\S]|[^"\\])*"|"(?!")|[#\$]'?\s*\(|#\{|#\}|<<|>>|[{}()]|;|\r?\n|[^\S\r\n]+|\\[a-zA-Z][a-zA-Z-]*|[a-zA-Z][a-zA-Z_-]*|./gy;
  const stack = [];
  const starts = [];
  const ends = [];
  let atStart = true;
  let comment = 0;
  let match;
  while ((match = tokens.exec(source))) {
    const value = match[0];
    const top = stack.at(-1);
    if (value.includes('\n')) atStart = true;
    if (value === '%{') {
      comment++;
      continue;
    }
    if (value === '%}' && comment) {
      comment--;
      continue;
    }
    if (comment || value.startsWith('%') && top !== ')') continue;
    if (/^\s+$/.test(value)) continue;
    if (top === ')' && (value === ';' || value.startsWith('%') && value !== '%')) {
      // Scheme uses semicolon comments. The tokenizer may have read a percent
      // symbol and the rest of the line together in LilyPond mode.
      if (value === ';') {
        const end = source.indexOf('\n', tokens.lastIndex);
        tokens.lastIndex = end < 0 ? source.length : end;
      } else {
        tokens.lastIndex = match.index + 1;
      }
      continue;
    }
    if (value === '"') throw new Error('Ein Textstring ist nicht abgeschlossen.');
    if (atStart && !top) {
      const previous = source.slice(starts.at(-1), match.index).trim();
      const awaitingBlock = /^\\(?:score|book|bookpart|paper|layout|midi|header)$/.test(previous);
      const awaitingValue = /^[a-zA-Z][a-zA-Z_-]*\s*=$/.test(previous);
      if (!(value === '{' && awaitingBlock) && !awaitingValue) starts.push(match.index);
    }
    atStart = false;
    if (value === top) {
      stack.pop();
      if (!stack.length) ends.push(tokens.lastIndex);
    } else if (value === '#{') {
      stack.push('#}');
    } else if (/^[#\$]'?\s*\($/.test(value) || value === '(' && top === ')') {
      stack.push(')');
    } else if (top !== ')' && (value === '{' || value === '<<')) {
      stack.push(value === '{' ? '}' : '>>');
    } else if (value === '}' || value === '>>' || value === '#}') {
      if (top !== ')') throw new Error('Die Datei enthält einen unerwarteten Blockabschluss.');
    }
  }
  if (stack.length || comment) throw new Error('Die Datei enthält einen offenen Block.');
  return { starts, ends };
}

function inspect(source) {
  source = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const { starts, ends } = outerLines(source);
  const prelude = [{ text: source.slice(0, starts[0] ?? source.length) }];
  const labels = new Map();
  const replaced = new Set();
  let staffPart = false;
  let rehearsalIncluded = false;
  for (const [index, start] of starts.entries()) {
    const chunk = source.slice(start, starts[index + 1] ?? source.length);
    const defined = assignment.exec(chunk);
    if (defined) {
      const [, name, raw] = defined;
      let kind = null;
      if (/^\\(?:lyricmode|lyrics)\b/.test(raw)) kind = 'lyrics';
      if (/^(?:\\(?:relative|fixed|absolute|transpose|repeat|unfoldRepeats|chordmode|drummode)\b|\{|<<)/.test(raw)) {
        kind = 'music';
      }
      labels.set(name, kind);
      staffPart = /^\\new\b/.test(raw);
      prelude.push({
        name, text: chunk,
        boilerplate: staffPart || ['rehearsalMidi', 'rehearsalVoices', 'rehearsalTempo'].includes(name),
      });
      continue;
    }
    const command = /^\\([a-zA-Z][a-zA-Z-]*)\b/.exec(chunk)?.[1];
    if (staffPart && command === 'addlyrics') {
      prelude.at(-1).text += chunk;
      continue;
    }
    staffPart = false;
    if (outputCommands.has(command)) {
      if (!/^\\[a-zA-Z]+\s*\{/.test(chunk)) {
        throw new Error('Ausgabeblock bitte mit einer öffnenden Klammer direkt nach dem Befehl beginnen: \\' + command);
      }
      const end = ends.find(offset => offset > start);
      if (!end || end > start + chunk.length || outerLines(source.slice(end, start + chunk.length)).starts.length) {
        throw new Error('Bitte jeden Ausgabeblock in eigene Zeilen setzen: \\' + command);
      }
      replaced.add('\\' + command);
    } else if (/^#\(set-global-staff-size\s+[\d.]+\)/.test(chunk)) {
      replaced.add('globale Notenzeilengröße');
    } else if (preambleCommands.has(command) || /^#\(define(?:\s|-)/.test(chunk)) {
      if (command === 'include' && /^\\include\s+"(?:[^"]*[\\/])?rehearsal-tools\.ily"/.test(chunk)) {
        rehearsalIncluded = true;
      }
      prelude.push({ text: chunk });
    } else if (/^\$\(generate-rehearsal-outputs\s+rehearsalVoices\s+rehearsalMarks\s+rehearsalTempo\)/.test(chunk) ||
        /^#\((?:when|unless)\b/.test(chunk) &&
        /\(generate-rehearsal-outputs\s+rehearsalVoices\s+rehearsalMarks\s+rehearsalTempo\)\s*\)/.test(chunk)) {
      replaced.add('bisherige Übeausgaben');
    } else {
      const line = source.slice(0, start).split('\n').length;
      throw new Error('Zeile ' + line + ' enthält einen nicht unterstützten Ausdruck auf oberster Ebene.');
    }
  }
  // Keep old staff assemblies only when another retained definition needs
  // them. Their original book/score consumers were replaced above.
  const retained = new Set(prelude.filter(item => !item.boilerplate));
  let changed = true;
  while (changed) {
    changed = false;
    const knownSource = [...retained].map(item => item.text).join('');
    for (const item of prelude) {
      if (item.boilerplate && !retained.has(item) &&
          new RegExp('(^|[^a-zA-Z_-])' + item.name + '(?=[^a-zA-Z_-]|$)').test(knownSource)) {
        retained.add(item);
        changed = true;
      }
    }
  }
  const sources = [...labels].filter(([, kind]) => kind);
  // A fresh prefix keeps the original variable names and their dependencies intact.
  let prefix = 'la';
  while (labels.has(prefix + 'Options')) prefix += 'A';
  return {
    prefix,
    prelude: prelude.filter(item => retained.has(item)).map(item => item.text).join('').trimEnd() + '\n',
    hasMarks: labels.has('rehearsalMarks'),
    music: sources.filter(([, kind]) => kind === 'music').map(([name]) => name),
    lyrics: sources.filter(([, kind]) => kind === 'lyrics').map(([name]) => name),
    replaced: [...replaced],
    rehearsalIncluded,
  };
}

module.exports = { inspect, outerLines };
