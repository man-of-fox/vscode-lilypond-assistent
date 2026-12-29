'use strict';

const roles = {
  solo: ['Solo', 'treble', "c''"],
  soloSoprano: ['Sopran-Solo', 'treble', "c''"],
  soloAlto: ['Alt-Solo', 'treble', "c'"],
  soloTenor: ['Tenor-Solo', 'treble_8', "c'"],
  soloBass: ['Bass-Solo', 'bass', 'c'],
  soprano: ['Sopran', 'treble', "c''"],
  sopranoOne: ['Sopran I', 'treble', "c''"],
  sopranoTwo: ['Sopran II', 'treble', "c''"],
  mezzo: ['Mezzosopran', 'treble', "c''"],
  alto: ['Alt', 'treble', "c'"],
  altoOne: ['Alt I', 'treble', "c'"],
  altoTwo: ['Alt II', 'treble', "c'"],
  altoThree: ['Alt III', 'treble', "c'"],
  altoFour: ['Alt IV', 'treble', "c'"],
  men: ['Männerstimme', 'bass', 'c'],
  tenor: ['Tenor', 'treble_8', "c'"],
  tenorOne: ['Tenor I', 'treble_8', "c'"],
  tenorTwo: ['Tenor II', 'treble_8', "c'"],
  bass: ['Bass', 'bass', 'c'],
  bassOne: ['Bass I', 'bass', 'c'],
  bassTwo: ['Bass II', 'bass', 'c'],
  piano: ['Klavier'],
};
const hands = {
  right: ['Rechte Hand', 'treble', "c''"],
  left: ['Linke Hand', 'bass', "c'"],
};
const presets = {
  'S · Sopran': ['soprano'],
  'SA · Sopran und Alt': ['soprano', 'alto'],
  'SMA · Sopran, Mezzosopran und Alt': ['soprano', 'mezzo', 'alto'],
  'SSAA · Sopran I/II und Alt I/II': ['sopranoOne', 'sopranoTwo', 'altoOne', 'altoTwo'],
  'SAB · Sopran, Alt und Bass': ['soprano', 'alto', 'bass'],
  'SMTB · Sopran, Mezzosopran, Tenor und Bass': ['soprano', 'mezzo', 'tenor', 'bass'],
  'SSATB · Sopran I/II, Alt, Tenor und Bass': ['sopranoOne', 'sopranoTwo', 'alto', 'tenor', 'bass'],
  'SATB · Sopran, Alt, Tenor und Bass': ['soprano', 'alto', 'tenor', 'bass'],
};
const keys = [
  ...'c g d a e b fis cis f bes ees aes des ges ces'.split(' ').map(note => [note, 'major']),
  ...'a e b fis cis gis dis ais d g c f bes ees aes'.split(' ').map(note => [note, 'minor']),
];
const metadata = '% LilyPond-Assistent 1 ';
const outputMarker = '% LilyPond-Assistent: Ausgabe (automatisch erzeugt)';
const identifier = /^[a-zA-Z][a-zA-Z_-]*$/;
const pitch = /^[a-zA-Z]+(?:'+|,+)?$/;
const quote = value => JSON.stringify(value);
const ref = name => '\\' + name;
const layouts = ['paired', 'musicFirst', 'lyricsFirst'];
const group = id => id === 'piano' ? 'Instrumente' : id.startsWith('solo') ? 'Solo' : 'Chor';
const groups = ['Solo', 'Chor', 'Instrumente'];
const variable = (config, suffix) => config.prefix +
  (/^la[A-Z]*$/.test(config.prefix) ? suffix[0].toUpperCase() + suffix.slice(1) : suffix);

function partOrder(config) {
  const ids = [...new Set([...(config.order ?? []), ...Object.keys(roles)])].filter(id => config.parts[id]);
  return groups.flatMap(label => ids.filter(id => group(id) === label));
}

function definitions(config) {
  const pairs = partOrder(config).map(id => {
    const part = config.parts[id];
    return id === 'piano' ? [[part.right, part.left], []] : [[part.music], part.lyrics];
  });
  const music = pairs.flatMap(([notes]) => notes);
  const lyrics = pairs.flatMap(([, texts]) => texts);
  if (config.layout === 'musicFirst') return [...music, ...lyrics];
  if (config.layout === 'lyricsFirst') return [...lyrics, ...music];
  return pairs.flat(2);
}

function keySpec([note, mode]) {
  const [base] = note;
  const alteration = note.endsWith('is') ? 1 : /^[a-g](?:es|s)$/.test(note) ? -1 : 0;
  return '(' + ['cdefgab'.indexOf(base), alteration, mode].join(' ') + ')';
}

function validKey(key) {
  return Array.isArray(key) && key.length === 2 && keys.some(pair => pair.every((value, i) => value === key[i]));
}

function state(prefix) {
  return {
    prefix, parts: {}, interval: null, library: null,
    rehearsalIncluded: false, format: 2, practice: true,
  };
}

function addPart(config, id, verses = 0, global = null, time = null, reserved = new Set()) {
  const available = base => {
    let name = base;
    while (reserved.has(name)) name += 'X';
    reserved.add(name);
    return name;
  };
  const part = {};
  const definition = (name, [, clef, anchor]) => {
    return [
      name + ' = \\relative ' + anchor + ' {',
      '  \\clef ' + quote(clef),
      ...(global ? ['  ' + ref(global)] : []),
      '  % Noten eingeben.',
      '  s1' + (time ? '*' + time : ''),
      '}',
    ].join('\n');
  };
  if (id === 'piano') {
    config.parts[id] = part;
    return Object.entries(hands).map(([key, spec]) => {
      part[key] = available(variable(config, key));
      return definition(part[key], spec);
    }).join('\n\n');
  }
  part.music = available(variable(config, id));
  part.lyrics = [];
  const blocks = [definition(part.music, roles[id])];
  for (let index = 0; index < Math.abs(verses); index++) {
    const name = available(part.music + 'Text' + String.fromCharCode(65 + index));
    part.lyrics.push(name);
    blocks.push([
      name + ' = \\lyricmode {',
      ...(verses > 0 ? ['  \\set stanza = ' + quote((index + 1) + '.')] : []),
      '  % Text eingeben.',
      '}',
    ].join('\n'));
  }
  config.parts[id] = part;
  return blocks.join('\n\n');
}

function renderLegacy(config) {
  const { prefix, parts, interval, library, bpm } = config;
  const arrangement = [];
  const definitions = [];
  const practice = [];
  const musicRef = (id, name) => {
    const alias = prefix + id + 'Output';
    const expression = interval ? '\\transpose ' + interval.join(' ') + ' { ' + ref(name) + ' }' : ref(name);
    definitions.push(alias + ' = ' + expression);
    return alias;
  };

  for (const id of partOrder(config)) {
    const [label, clef] = roles[id];
    const part = parts[id];
    if (!part || part.inactive) continue;
    if (id === 'piano') {
      const right = musicRef('right', part.right);
      const left = musicRef('left', part.left);
      arrangement.push(
        '  \\new PianoStaff \\with { instrumentName = "Klavier" } <<',
        '    \\new Staff \\with { midiInstrument = "acoustic grand" } { \\clef treble ' + ref(right) + ' }',
        '    \\new Staff \\with { midiInstrument = "acoustic grand" } { \\clef bass ' + ref(left) + ' }',
        '  >>',
      );
      practice.push('  (rehearsalPiano "piano" "Klavier" ' + quote(right) + ' ' + quote(left) + ')');
      continue;
    }
    const music = musicRef(id, part.music);
    const solo = id.startsWith('solo');
    const instrument = solo ? 'flute' : 'choir aahs';
    const voice = prefix + id + 'Voice';
    arrangement.push(
      '  \\new Staff \\with { instrumentName = ' + quote(label) + ' midiInstrument = ' + quote(instrument) + ' } {',
      '    \\new Voice = ' + quote(voice) + ' { \\clef ' + quote(clef) + ' ' + ref(music) + ' }',
      '  }',
      ...part.lyrics.map(lyric => '  \\new Lyrics \\lyricsto ' + quote(voice) + ' ' + ref(lyric)),
    );
    const lyrics = part.lyrics.length ? '(list ' + part.lyrics.map(quote).join(' ') + ')' : "'()";
    const kind = solo ? 'rehearsalSolo' : 'rehearsalVoice';
    const outputId = id.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
    practice.push('  (' + kind + ' ' + [outputId, label, music].map(quote).join(' ') +
      ' ' + lyrics + ' #:instrument ' + quote(instrument) + ' #:clef ' + quote(clef) + ')');
  }

  return [
    outputMarker,
    ...definitions,
    '',
    prefix + 'ensemble = <<',
    ...arrangement,
    '>>',
    '',
    '\\paper { indent = 20\\mm }',
    '\\score { ' + ref(prefix + 'ensemble') + ' \\layout { } }',
    '\\score {',
    '  \\unfoldRepeats ' + ref(prefix + 'ensemble'),
    '  \\midi { \\context { \\Lyrics \\remove Staff_performer \\remove Lyric_performer } }',
    '}',
    ...(library ? [
      '',
      ...(config.rehearsalIncluded ? [] : ['\\include ' + quote(library)]),
      prefix + 'rehearsal = #(list',
      ...practice,
      ')',
      "#(when (not (ly:get-option 'point-and-click))",
      "   (generate-rehearsal-outputs " + prefix + "rehearsal '() " + bpm + "))",
    ] : []),
    '',
  ].join('\n');
}

function render(config) {
  if (config.format !== 2) return renderLegacy(config);
  const parts = [];
  for (const id of partOrder(config)) {
    const part = config.parts[id];
    if (!part || part.inactive) continue;
    const role = id.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase());
    const names = id === 'piano' ? [part.right, part.left] : [part.music, ...part.lyrics];
    parts.push('(' + [role, ...names].join(' ') + ')');
  }
  const options = [];
  if (!config.practice) options.push('#:practice #f');
  if (config.interval) options.push("#:transpose '(" + config.interval.map(quote).join(' ') + ')');
  if (config.keyChange) {
    const { from, to, notes } = config.keyChange;
    options.push("#:key-change '(" + keySpec(from) + ' ' + keySpec(to) + ' ' + (notes ? '#t' : '#f') + ')');
  }
  if (config.breaks) {
    const { every, shifts, resume, strict } = config.breaks;
    const offsets = shifts.map(([bar, offset]) => '(' + bar + ' . ' + offset + ')').join(' ');
    options.push(`#:breaks (measure-breaks ${every} '(${offsets}) #:resume '${resume} #:strict ${strict ? '#t' : '#f'})`);
  }
  const lookup = "(ly:parser-lookup '" + config.prefix + "Options)";
  const argumentsList = options.length ? '(append ' + lookup + ' (list ' + options.join(' ') + '))' : lookup;
  return [
    outputMarker,
    ...(config.breaks?.include ? ['\\include ' + quote(config.breaks.include)] : []),
    "#(apply rehearsal-score '(" + parts.join(' ') + ") " + argumentsList + ")",
    '',
  ].join('\n');
}

function validBreaks(settings) {
  if (!settings || !Number.isSafeInteger(settings.every) || settings.every < 1 ||
      !['grid', 'shifted'].includes(settings.resume) || typeof settings.strict !== 'boolean' ||
      !(settings.include === null || typeof settings.include === 'string') ||
      !Array.isArray(settings.shifts)) return false;
  const { every, shifts, resume } = settings;
  if (!shifts.every(pair => Array.isArray(pair) && pair.length === 2 &&
      pair.every(Number.isSafeInteger) && pair[0] > 0 && pair[0] % every === 0)) return false;
  const offsets = new Map(shifts);
  if (offsets.size !== shifts.length) return false;
  const target = planned => planned + (resume === 'grid' ? offsets.get(planned) ?? 0 :
    shifts.reduce((sum, [bar, offset]) => bar <= planned ? sum + offset : sum, 0));
  return shifts.every(([bar]) => target(bar - every) < target(bar) && target(bar) < target(bar + every));
}

function serialize(config, prelude) {
  return metadata + JSON.stringify(config) + '\n' + prelude + '\n' + render(config);
}

function read(source) {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  if (!lines[0].startsWith(metadata)) {
    throw new Error('Diese Datei ist noch keine Assistentenpartitur. „Partitur standardisieren“ erstellt eine Standardfassung.');
  }
  const config = JSON.parse(lines[0].slice(metadata.length));
  const sections = Object.entries(config.parts ?? {});
  const validFormat = config.format === 2
    ? Boolean(config.library || config.rehearsalIncluded) && typeof config.practice === 'boolean'
    : config.format === undefined && Number.isInteger(config.bpm) && config.bpm >= 4 && config.bpm <= 600;
  if (!/^[a-zA-Z]+$/.test(config.prefix ?? '') || !validFormat ||
      !(config.library === null || typeof config.library === 'string') ||
      !(config.interval === null || Array.isArray(config.interval) &&
        config.interval.length === 2 && config.interval.every(note => typeof note === 'string' && pitch.test(note))) ||
      config.layout !== undefined && !layouts.includes(config.layout) ||
      config.order !== undefined && (!Array.isArray(config.order) ||
        config.order.some(id => !Object.hasOwn(config.parts, id)) || new Set(config.order).size !== config.order.length) ||
      config.keyChange !== undefined && (!validKey(config.keyChange?.from) || !validKey(config.keyChange?.to) ||
        typeof config.keyChange?.notes !== 'boolean') ||
      config.breaks !== undefined && !validBreaks(config.breaks) ||
      !sections.some(([, part]) => part && !part.inactive) ||
      sections.some(([id, part]) => !Object.hasOwn(roles, id) || !part ||
        (id === 'piano' ? !identifier.test(part.right ?? '') || !identifier.test(part.left ?? '') :
          !identifier.test(part.music ?? '') || !Array.isArray(part.lyrics) ||
          part.lyrics.some(name => !identifier.test(name))))) {
    throw new Error('Die Konfiguration am Anfang der Partitur ist ungültig.');
  }
  const generated = lines.indexOf(outputMarker, 1);
  const output = lines.slice(generated).join('\n').replace(/^\$\(apply rehearsal-score /m, '#(apply rehearsal-score ');
  if (generated < 0 || output.trimEnd() !== render(config).trimEnd()) {
    throw new Error('Der automatisch erzeugte Ausgabeblock wurde geändert. Bitte die Änderungen zuerst in den editierbaren Teil verschieben.');
  }
  return { config, prelude: lines.slice(1, generated).join('\n') };
}

module.exports = { roles, hands, presets, keys, pitch, quote, metadata, layouts, group, partOrder, definitions, variable, state, addPart, serialize, read, validBreaks };
