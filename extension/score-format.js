'use strict';

const { outerLines } = require('./import-score');
const score = require('./score');

function chunks(source) {
  const { starts } = outerLines(source);
  return [
    { text: source.slice(0, starts[0] ?? source.length) },
    ...starts.map((start, index) => {
      const text = source.slice(start, starts[index + 1] ?? source.length);
      return { text, name: /^([a-zA-Z][a-zA-Z_-]*)\s*=/.exec(text)?.[1] };
    }),
  ];
}

const tokens = /%\{[\s\S]*?%\}|%[^\r\n]*|"(?:\\.|[^"\\])*"|[a-zA-Z][a-zA-Z_-]*/g;

function mentions(text, name) {
  return [...text.matchAll(tokens)].some(match => match[0] === name || match[0] === JSON.stringify(name));
}

function arrange(source, config) {
  const sections = chunks(source);
  const names = [...new Set(score.definitions(config))];
  const movable = sections.filter(item => names.includes(item.name) &&
    sections.filter(other => other.name === item.name).length === 1);
  const queue = [...movable].sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
  const result = sections.map(item => movable.includes(item) ? queue.shift() : item);
  const conflicts = movable.some(item => sections.some(other => other !== item &&
    ((other.name && mentions(item.text, other.name)) || mentions(other.text, item.name)) &&
    Math.sign(sections.indexOf(other) - sections.indexOf(item)) !== Math.sign(result.indexOf(other) - result.indexOf(item))));
  return { source: (conflicts ? sections : result)
    .map(item => item.text && !item.text.endsWith('\n') ? item.text + '\n' : item.text).join(''), conflicts };
}

function remove(source, config, ids) {
  const names = [...new Set(ids.flatMap(id => score.definitions({ ...config, parts: { [id]: config.parts[id] }, order: [] })))];
  const retained = score.definitions({ ...config,
    parts: Object.fromEntries(Object.entries(config.parts).filter(([id]) => !ids.includes(id))), order: [],
  });
  const sections = chunks(source);
  const removable = new Set(names.filter(name => !retained.includes(name) &&
    sections.filter(item => item.name === name).length === 1));
  let changed;
  do {
    changed = false;
    for (const name of removable) {
      if (sections.some(item => !removable.has(item.name) && mentions(item.text, name))) {
        removable.delete(name);
        changed = true;
      }
    }
  } while (changed);
  return {
    source: sections.filter(item => !removable.has(item.name)).map(item => item.text).join(''),
    kept: names.filter(name => !removable.has(name)),
  };
}

function shorten(source, config) {
  if (config.prefix === 'la') return source;
  const old = config.prefix;
  const occupied = [...source.matchAll(tokens)].map(match => match[0]);
  const names = new Map();
  const suffixes = ['global', 'Options', 'left', 'right', ...Object.keys(score.roles)];
  for (const name of new Set([...score.definitions(config), old + 'global', old + 'Options'])) {
    if (!name.startsWith(old)) continue;
    const suffix = name.slice(old.length);
    if (!suffixes.includes(suffix) && !/^[a-zA-Z]+Text[A-Z]$/.test(suffix)) continue;
    const qualified = score.variable({ prefix: 'la' }, suffix);
    if (!occupied.includes(qualified) && !occupied.includes(JSON.stringify(name))) names.set(name, qualified);
    else if (suffix === 'Options') return source;
  }
  for (const [id, part] of Object.entries(config.parts)) {
    if (id === 'piano') {
      for (const hand of ['right', 'left']) part[hand] = names.get(part[hand]) ?? part[hand];
    } else {
      part.music = names.get(part.music) ?? part.music;
      part.lyrics = part.lyrics.map(name => names.get(name) ?? name);
    }
  }
  const global = config.global ?? old + 'global';
  if (chunks(source).some(item => item.name === global)) config.global = names.get(global) ?? global;
  config.prefix = 'la';
  return source.replace(tokens, token => names.get(token) ?? token);
}

module.exports = { arrange, remove, shorten };
