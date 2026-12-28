'use strict';

const vscode = require('vscode');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const score = require('./score');
const { inspect } = require('./import-score');
const { replaceScore } = require('./replace');
const { registerSidebar, stem } = require('./sidebar');
const { registerMeasureHints } = require('./measure-hints');
const { createUpdateCheck } = require('./updates');
const { registerNotationCommands } = require('./notation-commands');

const execute = promisify(execFile);
const ui = vscode.window;
const cancelled = Symbol('cancelled');

async function choose(items, title, many = false) {
  const result = await ui.showQuickPick(items, {
    title, canPickMany: many, matchOnDescription: true, ignoreFocusOut: true,
  });
  if (result === undefined) throw cancelled;
  return result;
}

async function input(title, value, validateInput, prompt) {
  const result = await ui.showInputBox({ title, value, validateInput, prompt, ignoreFocusOut: true });
  if (result === undefined) throw cancelled;
  return result.trim();
}

function activeScore() {
  const editor = ui.activeTextEditor;
  if (!editor || editor.document.uri.scheme !== 'file' || !/\.ly$/i.test(editor.document.fileName)) {
    throw new Error('Bitte eine lokale LilyPond-Datei (.ly) öffnen.');
  }
  return editor;
}

function roleChoices(ids) {
  if (!ids.length) throw new Error('Für diese Aktion stehen keine Stimmen zur Auswahl.');
  return ids.map(id => ({ id, label: score.roles[id][0] }));
}

async function selectedRoles(ids, title) {
  const choices = await choose(roleChoices(ids), title, true);
  if (!choices.length) throw cancelled;
  return choices.map(choice => choice.id);
}

async function textBlocks() {
  const choice = await choose(['Kein Text', 'Ein Text ohne Strophennummer', 'Nummerierte Strophen'], 'Liedtext je neuer Chorstimme');
  if (choice === 'Kein Text') return 0;
  if (choice === 'Ein Text ohne Strophennummer') return -1;
  return Number(await input('Anzahl der nummerierten Strophen', '2',
    value => /^(?:[1-9]|1\d|2[0-6])$/.test(value.trim()) ? null : 'Bitte 1 bis 26 eingeben.'));
}

async function rehearsalLibrary(filename) {
  const uri = vscode.Uri.file(filename);
  const configured = vscode.workspace.getConfiguration('lilypondAssistent', uri).get('rehearsalLibrary');
  const folder = path.dirname(filename);
  const candidates = [];
  if (configured) {
    if (!path.isAbsolute(configured)) throw new Error('Bitte einen absoluten Pfad zur Übebibliothek einstellen.');
    candidates.push(configured);
  } else {
    for (let current = folder; ; current = path.dirname(current)) {
      candidates.push(path.join(current, 'Bibliothek', 'rehearsal-tools.ily'));
      candidates.push(path.join(current, 'frescobaldi', 'Bibliothek', 'rehearsal-tools.ily'));
      if (path.dirname(current) === current) break;
    }
  }
  for (const candidate of candidates) {
    try {
      if ((await fs.stat(candidate)).isFile()) return path.relative(folder, candidate).split(path.sep).join('/');
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
    }
  }
  if (configured) throw new Error('Die eingestellte Übebibliothek wurde nicht gefunden.');
  return null;
}

function bpmInput() {
  return input('Viertelschläge pro Minute', '100',
    value => /^\d+$/.test(value.trim()) && Number(value) >= 4 && Number(value) <= 600 ? null : 'Bitte 4 bis 600 eingeben.');
}

function filenamePart(value) {
  return value.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^\.+/, '').replace(/^-+|-+$/g, '');
}

function heading(source, filename) {
  const uncommented = source.replace(/"(?:\\.|[^"\\])*"|%\{[\s\S]*?%\}|%[^\r\n]*/g,
    token => token.startsWith('%') ? ' ' : token);
  const block = uncommented.match(/\\header\s*\{([\s\S]*)/)?.[1];
  const literal = block?.match(/^\s*title\s*=\s*("(?:\\.|[^"\\])*")/m)?.[1];
  if (!literal) return stem(filename);
  try {
    return JSON.parse(literal) || stem(filename);
  } catch {
    return stem(filename);
  }
}

async function createFromBrowser(context, sidebar, root) {
  const selection = sidebar.view.selection[0];
  const workspace = root?.uri ?? selection?.root ??
    vscode.workspace.workspaceFolders?.find(folder => folder.uri.scheme === 'file')?.uri;
  if (!workspace) throw new Error('Bitte zuerst einen Projektordner öffnen.');
  const selected = selection?.root?.toString() === workspace.toString() ? selection : null;
  let source = selected?.source;
  if (!source && selected && ['folder', 'root'].includes(selected.kind)) {
    const scores = (await sidebar.browser.entries(selected.uri))
      .filter(([name, type]) => type & vscode.FileType.File && /\.ly$/i.test(name))
      .map(([name]) => name);
    if (scores.length) {
      const filename = scores.length === 1 ? scores[0] : await choose(scores, 'Partitur für den Titel der Variante');
      source = vscode.Uri.joinPath(selected.uri, filename);
    }
  }
  if (!source) return create(context, { folder: workspace.fsPath });
  const document = await vscode.workspace.openTextDocument(source);
  const title = heading(document.getText(), path.basename(source.fsPath));
  const suffix = await input('Suffix für „' + title + '“', '', value =>
    filenamePart(value.trim()) && !/[\x00-\x1f]/.test(value) ? null : 'Bitte ein Suffix eingeben.');
  return create(context, {
    title: title + ' – ' + suffix,
    folder: path.dirname(source.fsPath),
    filename: stem(path.basename(source.fsPath)) + '-' + filenamePart(suffix) + '.ly',
  });
}

async function create(context, target) {
  const title = target?.title ?? await input('Titel der neuen Partitur', '', value =>
    value.trim() && !/[\x00-\x1f]/.test(value) ? null : 'Bitte einen Titel eingeben.');
  const suggested = (filenamePart(title) || 'Partitur') + '.ly';
  if (target) {
    try {
      await fs.stat(path.join(target.folder, target.filename ?? suggested));
      throw new Error('Unter diesem Dateinamen existiert bereits eine Partitur.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  const custom = 'Freie Besetzung';
  const preset = await choose([...Object.keys(score.presets), custom], 'Chorbesetzung');
  const ids = preset === custom
    ? await selectedRoles(Object.keys(score.roles), 'Stimmen und Klavier auswählen')
    : [...score.presets[preset]];
  if (preset !== custom && await choose(['Ohne Klavier', 'Mit Klavier'], 'Begleitung') === 'Mit Klavier') ids.push('piano');
  const verses = ids.some(id => id !== 'piano') ? await textBlocks() : 0;
  const key = await choose(score.keys.map(([note, mode]) => ({
    label: note + (mode === 'major' ? ' · Dur' : ' · Moll'), note, mode,
  })), 'Tonart');
  const time = await choose(['4/4', '3/4', '2/4', '6/8', '3/8', '2/2', '9/8', '12/8'], 'Taktart');
  const bpm = Number(await bpmInput());
  const current = ui.activeTextEditor?.document.uri;
  const folder = current?.scheme === 'file' ? path.dirname(current.fsPath) :
    vscode.workspace.workspaceFolders?.find(item => item.uri.scheme === 'file')?.uri.fsPath;
  const destination = target ? vscode.Uri.file(path.join(target.folder, target.filename ?? suggested)) :
    await ui.showSaveDialog({
      title: 'Neue Partitur speichern',
      defaultUri: folder ? vscode.Uri.file(path.join(folder, suggested)) : undefined,
      filters: { LilyPond: ['ly'] },
    });
  if (!destination) throw cancelled;
  if (destination.scheme !== 'file' || !/\.ly$/i.test(destination.fsPath)) throw new Error('Bitte eine lokale .ly-Datei wählen.');
  const config = score.state('assistent');
  config.library = await rehearsalLibrary(destination.fsPath);
  ensureLibrary(config);
  const global = config.prefix + 'global';
  let template = await fs.readFile(context.asAbsolutePath('templates/chor.ly'), 'utf8');
  const values = { TITLE: score.quote(title), GLOBAL: global, KEY: key.note + ' \\' + key.mode, TIME: time, TEMPO: bpm };
  template = template.replace(/@([A-Z]+)@/g, (marker, name) => values[name] ?? marker);
  const blocks = ids.map(id => score.addPart(config, id, verses, global, time));
  const prelude = attachLibrary(config, template + '\n' + blocks.join('\n\n') + '\n');
  await fs.writeFile(destination.fsPath, score.serialize(config, prelude), { flag: 'wx' });
  await ui.showTextDocument(destination);
}

async function editScore(editor, version, config, prelude) {
  const { document } = editor;
  if (document.isClosed || document.version !== version) throw new Error('Die Partitur wurde während der Auswahl geändert.');
  if (!await editor.edit(builder => builder.replace(
    new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)),
    score.serialize(config, prelude),
  ))) throw new Error('Die Partitur konnte nicht bearbeitet werden.');
}

async function changeParts(add) {
  const editor = activeScore();
  const version = editor.document.version;
  const { config, prelude } = score.read(editor.document.getText());
  const active = Object.keys(score.roles).filter(id => config.parts[id] && !config.parts[id].inactive);
  const ids = await selectedRoles(
    add ? Object.keys(score.roles).filter(id => !active.includes(id)) : active,
    add ? 'Stimmen hinzufügen oder wieder aktivieren' : 'Stimmen aus der Ausgabe entfernen',
  );
  if (!add && ids.length === active.length) throw new Error('Mindestens eine Stimme oder das Klavier muss aktiv bleiben.');
  const fresh = ids.filter(id => !config.parts[id]);
  const verses = fresh.some(id => id !== 'piano') ? await textBlocks() : 0;
  const global = config.prefix + 'global';
  const hasGlobal = new RegExp('^' + global + '\\s*=', 'm').test(prelude);
  const time = hasGlobal && /\\time\s+(\d+\/\d+)/.exec(prelude)?.[1];
  const blocks = fresh.map(id => score.addPart(config, id, verses, hasGlobal ? global : null, time));
  ids.forEach(id => { config.parts[id].inactive = !add; });
  const updated = blocks.length ? prelude.trimEnd() + '\n\n' + blocks.join('\n\n') + '\n' : prelude;
  await editScore(editor, version, config, updated);
}

async function interval(current) {
  const value = await input('Transpositionsintervall', current?.join(' ') ?? 'c d',
    value => {
      const notes = value.trim().split(/\s+/);
      return value.trim() === '' || notes.length === 2 && notes.every(note => score.pitch.test(note))
        ? null : 'Bitte zwei LilyPond-Töne eingeben, z. B. c d, c bes, oder c c\'.';
    }, 'Zwei absolute Töne in der Notensprache der Datei. Leer setzt die Transposition zurück.');
  return value ? value.split(/\s+/) : null;
}

async function transpose() {
  const editor = activeScore();
  const version = editor.document.version;
  const { config, prelude } = score.read(editor.document.getText());
  config.interval = await interval(config.interval);
  await editScore(editor, version, config, prelude);
}

async function configureBreaks() {
  const editor = activeScore();
  const version = editor.document.version;
  const { config, prelude } = score.read(editor.document.getText());
  if (config.format !== 2) throw new Error('Bitte die Partitur zuerst standardisieren.');
  const current = config.breaks;
  const value = await input('Takte pro System', String(current?.every ?? 4), text =>
    /^(?:0|[1-9]\d{0,2})$/.test(text.trim()) ? null : 'Bitte eine Zahl zwischen 0 und 999 eingeben.',
  '0 entfernt die im Assistenten konfigurierten Umbrüche.');
  if (value === '0') {
    delete config.breaks;
    await editScore(editor, version, config, prelude);
    return;
  }
  const resumeChoices = [
    { label: 'Ursprüngliches Raster beibehalten', value: 'grid' },
    { label: 'Ab dem verschobenen Umbruch weiterzählen', value: 'shifted' },
  ];
  if (current?.resume === 'shifted') resumeChoices.reverse();
  const resume = (await choose(resumeChoices, 'Nach einem verschobenen Umbruch')).value;
  const strictChoices = [
    { label: 'Nur geplante und explizite Umbrüche', value: true },
    { label: 'Zusätzliche Umbrüche bei Platzmangel erlauben', value: false },
  ];
  if (current?.strict === false) strictChoices.reverse();
  const strict = (await choose(strictChoices, 'Automatische Zeilenumbrüche')).value;
  const include = /^\s*\\include\s+"[^"\r\n]*?measure-breaks\.ily"/m.test(prelude) ? null :
    path.posix.join(path.posix.dirname(config.library ??
      /^\s*\\include\s+"([^"\r\n]*?rehearsal-tools\.ily)"/m.exec(prelude)?.[1] ??
      'rehearsal-tools.ily'), 'measure-breaks.ily');
  const parse = text => text.trim() ? text.trim().split(',').map(pair =>
    /^\s*(\d+)\s*:\s*([+-]?\d+)\s*$/.exec(pair)?.slice(1).map(Number)) : [];
  const settings = { every: Number(value), shifts: [], resume, strict, include };
  const raw = await input('Einzelne Umbrüche verschieben', current?.shifts.map(pair => pair.join(':')).join(', ') ?? '',
    text => {
      const shifts = parse(text);
      if (shifts.some(pair => !pair)) return 'Bitte geplanten Takt und Versatz eingeben, z. B. 8:+1, 16:-1.';
      return score.validBreaks({ ...settings, shifts }) ? null :
        'Die Takte müssen im Raster liegen und die Umbrüche ihre Reihenfolge behalten.';
    }, 'Format: geplanter Takt:Versatz. Mehrere Angaben mit Komma trennen.');
  config.breaks = { ...settings, shifts: parse(raw) };
  await editScore(editor, version, config, prelude);
}

function variableRole(name) {
  return name.replace(/^score[A-Z](?=[A-Z])/, '')
    .replace(/^(?:[Vv]erse|[Ss]trophe)(?:One|Two|Three|Four)?(?=[A-Z])/, '')
    .replace(/(?:Voice|Music|[Vv]erse|[Tt]ext)/g, '')
    .replace(/IV$/, 'Four').replace(/III$/, 'Three').replace(/II$/, 'Two').replace(/I$/, 'One')
    .toLowerCase()
    .replace(/^(.+)solo$/, 'solo$1')
    .replace(/^mezzosoprano$/, 'mezzo')
    .replace(/^(?:maenner|manner|menvoice)$/, 'men')
    .replace(/^soloalt$/, 'soloalto');
}

function suggest(candidates, names) {
  return candidates.map(label => ({
    label, description: names.includes(variableRole(label)) ? 'Namensvorschlag' : undefined,
  })).sort((a, b) => Number(Boolean(b.description)) - Number(Boolean(a.description)));
}

async function mapMusic(candidates, label, role) {
  return (await choose(suggest(candidates, [role.toLowerCase()]), label + ' · Notenvariable zuordnen')).label;
}

async function mapLyrics(candidates, label, music, role) {
  const lyrics = [];
  while (candidates.length) {
    const choices = [{ label: lyrics.length ? 'Textzuordnung abschließen' : 'Ohne Text', done: true },
      ...suggest(candidates, [variableRole(music), role.toLowerCase()])];
    const choice = await choose(choices, label + ' · Textzeile ' + (lyrics.length + 1));
    if (choice.done) break;
    lyrics.push(choice.label);
    candidates = candidates.filter(name => name !== choice.label);
  }
  return lyrics;
}

function ensureLibrary(config) {
  if (!config.library && !config.rehearsalIncluded) {
    throw new Error('Bitte die gemeinsame rehearsal-tools.ily unter lilypondAssistent.rehearsalLibrary einstellen.');
  }
}

function attachLibrary(config, prelude) {
  if (config.rehearsalIncluded) return prelude;
  ensureLibrary(config);
  config.rehearsalIncluded = true;
  const include = '\\include ' + score.quote(config.library) + '\n';
  const version = /^\\version[ \t]+"[^"]+"[ \t]*\n/.exec(prelude)?.[0];
  return version ? version + include + prelude.slice(version.length) : include + prelude;
}

async function migrate(log) {
  const { document } = activeScore();
  if (document.isDirty) throw new Error('Bitte die vorhandenen Änderungen vor der Umstellung speichern.');
  const version = document.version;
  const filename = document.fileName;
  const original = await fs.readFile(filename);
  const source = original.toString('utf8');
  if (!Buffer.from(source, 'utf8').equals(original) ||
      source.replace(/^\uFEFF/, '') !== document.getText().replace(/^\uFEFF/, '')) {
    throw new Error('Die Umstellung benötigt eine aktuelle UTF-8-Datei.');
  }
  const library = await rehearsalLibrary(filename);
  let config;
  let prelude;
  let lines;
  let replaced = '';
  if (source.replace(/^\uFEFF/, '').startsWith(score.metadata)) {
    const managed = score.read(document.getText().replace(/^\uFEFF/, ''));
    config = managed.config;
    prelude = managed.prelude;
    if (config.format === 2) throw new Error('Diese Datei verwendet bereits die kompakte Assistentenvorlage.');
    config.practice = Boolean(config.library);
    if (config.practice && !/\\tempo\b/.test(prelude)) {
      prelude += '\n' + config.prefix + 'Options = #(list #:tempo ' + config.bpm + ')\n';
    }
    config.library = config.library ?? library;
    config.format = 2;
    delete config.bpm;
    lines = ['Besetzung, Texte und Transposition werden aus der bisherigen Assistentenfassung übernommen.'];
    replaced = '\nDer bisherige Ausgabeblock wird von der gemeinsamen Bibliothek übernommen.';
  } else {
    const imported = inspect(source);
    if (!imported.music.length) throw new Error('Keine unterstützten benannten Notenblöcke gefunden.');
    config = score.state(imported.prefix);
    prelude = imported.prelude;
    if (imported.hasMarks) {
      prelude += '\n' + config.prefix + 'Options = #(list #:marks rehearsalMarks)\n';
    }
    config.library = library;
    config.rehearsalIncluded = imported.rehearsalIncluded;
    ensureLibrary(config);
    const ids = await selectedRoles(Object.keys(score.roles), 'Besetzung der neuen Standardpartitur');
    for (const id of ids) {
      const [label] = score.roles[id];
      if (id === 'piano') {
        const right = await mapMusic(imported.music, 'Klavier · rechte Hand', 'right');
        const left = await mapMusic(imported.music, 'Klavier · linke Hand', 'left');
        config.parts[id] = { right, left };
      } else {
        const music = await mapMusic(imported.music, label, id);
        const lyrics = await mapLyrics(imported.lyrics, label, music, id);
        config.parts[id] = { music, lyrics };
      }
    }
    config.practice = await choose(['Standard-PDF und MIDI', 'Zusätzlich Übe-PDFs und Übe-MIDIs'],
      'Ausgabe der Standardpartitur') !== 'Standard-PDF und MIDI';
    lines = ids.map(id => {
      const part = config.parts[id];
      return score.roles[id][0] + ' → ' + (part.music ?? [part.right, part.left].join(', ')) +
        (part.lyrics?.length ? ' · Text: ' + part.lyrics.join(', ') : '');
    });
    if (imported.replaced.length) replaced = '\nErsetzt: ' + imported.replaced.join(', ');
  }
  ensureLibrary(config);
  const confirm = 'Umstellen und Original sichern';
  if (await ui.showWarningMessage('Partitur auf die Standardvorlage umstellen?', {
    modal: true,
    detail: lines.join('\n') + replaced + '\nDie Originalfassung erhält das Suffix -prvious.',
  }, confirm) !== confirm) throw cancelled;
  const replacement = score.serialize(config, attachLibrary(config, prelude));
  const verification = await fs.mkdtemp(path.join(os.tmpdir(), 'lilypond-assistent-'));
  try {
    await ui.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Standardfassung mit LilyPond prüfen' },
      () => withScoreCopy(filename, replacement,
        copy => runLilypond(filename, copy, path.join(verification, 'probe'), log, true)));
  } finally {
    await fs.rm(verification, { recursive: true, force: true });
  }
  const backup = await replaceScore(filename, original, replacement,
    () => !document.isClosed && !document.isDirty && document.version === version);
  await ui.showInformationMessage('Partitur umgestellt. Sicherung: ' + path.basename(backup));
}

async function withScoreCopy(filename, content, action) {
  const temp = path.join(path.dirname(filename), '.lilypond-assistent-' + randomUUID() + '.ly');
  await fs.writeFile(temp, content, { flag: 'wx' });
  try {
    return await action(temp);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

async function runLilypond(filename, sourceFile, outputBase, log, verify = false, quiet = false) {
  const uri = vscode.Uri.file(filename);
  const studio = vscode.workspace.getConfiguration('lilypondStudio', uri);
  const executable = vscode.workspace.getConfiguration('lilypondAssistent', uri).get('executable') ||
    studio.get('executablePath') || 'lilypond';
  const includes = studio.get('includeDirs', []).flatMap(folder => ['-I', folder]);
  if (!verify) log.show(true);
  if (!quiet) log.appendLine('LilyPond · ' + filename);
  try {
    const mode = verify ? ['-dpoint-and-click', '-dno-print-pages'] : ['-dno-point-and-click'];
    const { stdout, stderr } = await execute(executable, [...includes, ...mode, '-o', outputBase, sourceFile], {
      cwd: path.dirname(filename), maxBuffer: 8 * 1024 * 1024, timeout: quiet ? 12000 : 0,
    });
    if (!quiet) log.append((verify ? '' : stdout) + stderr);
    return stdout;
  } catch (error) {
    if (quiet) throw error;
    log.show(true);
    log.appendLine((error.stdout ?? '') + (error.stderr ?? '') + '\n' + error.message);
    throw new Error('LilyPond fehlgeschlagen. Details stehen im Ausgabekanal LilyPond-Assistent.');
  }
}

async function publish(log) {
  const { document } = activeScore();
  if (document.isDirty && !await document.save()) throw new Error('Die Partitur konnte nicht gespeichert werden.');
  const filename = document.fileName;
  await runLilypond(filename, filename, filename.slice(0, -path.extname(filename).length), log);
  await ui.showInformationMessage('LilyPond-Ausgabe erstellt.');
}

async function exportTranspose(log) {
  const { document } = activeScore();
  const filename = document.fileName;
  const { config, prelude } = score.read(document.getText());
  config.interval = await interval(config.interval);
  if (!config.interval) throw cancelled;
  const stem = path.basename(filename, path.extname(filename));
  const folder = await fs.mkdtemp(path.join(path.dirname(filename), stem + '-transponiert-'));
  await withScoreCopy(filename, score.serialize(config, prelude),
    copy => runLilypond(filename, copy, path.join(folder, stem), log));
  const open = 'Ordner öffnen';
  if (await ui.showInformationMessage('Transponierte Ausgabe erstellt: ' + path.basename(folder), open) === open) {
    await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(folder));
  }
}

function activate(context) {
  const log = ui.createOutputChannel('LilyPond-Assistent');
  context.subscriptions.push(log);
  const sidebar = registerSidebar(context);
  const measureHints = registerMeasureHints(context, withScoreCopy, runLilypond, log);
  const synchronize = registerNotationCommands(context, withScoreCopy, runLilypond, log);
  const checkUpdates = createUpdateCheck(context, log);
  const commands = {
    checkUpdates,
    create: () => create(context),
    createFromSidebar: root => createFromBrowser(context, sidebar, root),
    refreshScores: () => sidebar.browser.refresh(),
    openScoreItem: item => item.category === 'MIDI'
      ? vscode.env.openExternal(item.uri)
      : vscode.commands.executeCommand('vscode.open', item.uri),
    editFromSidebar: async id => {
      const source = sidebar.view.selection[0]?.source;
      if (source) await ui.showTextDocument(source, { preview: false });
      await vscode.commands.executeCommand('lilypondAssistent.' + id);
    },
    breaks: configureBreaks,
    syncRepeats: () => synchronize(activeScore(), 'repeat'),
    syncTiming: () => synchronize(activeScore(), 'timing'),
    measureHints: () => measureHints(activeScore()),
    add: () => changeParts(true),
    remove: () => changeParts(false),
    transpose,
    exportTranspose: () => exportTranspose(log),
    migrate: () => migrate(log),
    publish: () => publish(log),
  };
  for (const [command, run] of Object.entries(commands)) {
    context.subscriptions.push(vscode.commands.registerCommand('lilypondAssistent.' + command, async (...args) => {
      try {
        await run(...args);
      } catch (error) {
        if (error !== cancelled) await ui.showErrorMessage('LilyPond-Assistent: ' + error.message);
      }
    }));
  }
}

module.exports = { activate };
