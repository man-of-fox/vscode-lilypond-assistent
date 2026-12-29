'use strict';

const vscode = require('vscode');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const score = require('./score');
const notation = require('./sync-notation');

function registerNotationCommands(context, withScoreCopy, build, log) {
  const ui = vscode.window;
  const include = context.asAbsolutePath('measure-hints.ily').split(path.sep).join('/');

  async function compile(filename, source, quiet = false) {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'lilypond-notation-'));
    const copySource = "#(define lilypond-assistent-timing-probe #t)\n\\include " + score.quote(include) +
      '\n' + source.replace(/^\uFEFF/, ' ');
    try {
      return await withScoreCopy(filename, copySource, async copy => {
        const output = await build(filename, copy, path.join(folder, 'probe'), log, true, quiet);
        return notation.readTiming(source, output, copy);
      });
    } finally {
      await fs.rm(folder, { recursive: true, force: true });
    }
  }

  async function synchronize(editor, kind) {
    const { document } = editor;
    const version = document.version;
    const source = document.getText();
    const blocks = await ui.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Taktpositionen mit LilyPond ermitteln' },
      () => compile(document.fileName, source));
    const edits = kind === 'repeat'
      ? notation.repeatEdits(blocks, notation.repeatedSections(blocks))
      : notation.timingEdits(blocks, notation.timingChanges(source, blocks));
    if (!edits.length) {
      await ui.showInformationMessage(kind === 'repeat'
        ? 'Keine fehlenden, eindeutig zuordenbaren Volta-Wiederholungen oder Alternativen gefunden.'
        : 'Keine fehlenden, eindeutig zuordenbaren Tonart- oder Tempoangaben gefunden.');
      return;
    }
    const items = edits.map(edit => ({
      label: edit.block.name,
      description: 'Takt ' + edit.bar + ' · ' + edit.description,
      picked: true, edit,
    }));
    const selected = await ui.showQuickPick(items, {
      canPickMany: true,
      title: kind === 'repeat' ? 'Wiederholung für dieselben Noten bzw. denselben Text übernehmen' :
        'Tonart und Tempo abgleichen',
      matchOnDescription: true,
    });
    if (!selected?.length) return;
    if (document.isClosed || document.version !== version) throw new Error('Die Partitur wurde während der Auswahl geändert.');
    // Compose insertions that meet between consecutive repeat sections and keep
    // the same ordering for the verification build and the editor operation.
    const changes = new Map();
    for (const [offset, text] of selected.flatMap(item => item.edit.insertions)) {
      changes.set(offset, (changes.get(offset) ?? '') + text);
    }
    const revised = [...changes].sort(([a], [b]) => b - a)
      .reduce((text, [offset, addition]) => text.slice(0, offset) + addition + text.slice(offset), source);
    await ui.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Vorgeschlagene Änderungen mit LilyPond prüfen' },
      () => compile(document.fileName, revised));
    if (document.isClosed || document.version !== version) throw new Error('Die Partitur wurde während der Prüfung geändert.');
    if (!await editor.edit(builder => {
      for (const [offset, addition] of changes) builder.insert(document.positionAt(offset), addition);
    })) throw new Error('Die Partitur konnte nicht bearbeitet werden.');
  }

  const cached = new WeakMap();
  const provider = {
    async provideCompletionItems(document, cursor, cancellation) {
      const prefix = document.lineAt(cursor.line).text.slice(0, cursor.character);
      if (!/\\[a-z]*$/i.test(prefix) || cancellation.isCancellationRequested) return;
      const count = prefix.match(/\\[a-z]*$/i)?.[0].length ?? 0;
      const offset = document.offsetAt(cursor) - count;
      const original = document.getText();
      const source = original.slice(0, offset) + ' '.repeat(count) + original.slice(offset + count);
      try {
        if (!notation.blocksIn(source).some(block => !block.lyrics && block.start <= offset &&
            block.end >= offset)) return;
        let entry = cached.get(document);
        if (!entry || entry.source !== source) {
          entry = { source, analysis: compile(document.fileName, source, true) };
          cached.set(document, entry);
        }
        const version = document.version;
        const blocks = await entry.analysis;
        if (cancellation.isCancellationRequested || version !== document.version) return;
        const results = notation.completionAt(blocks, notation.repeatedSections(blocks),
          notation.timingChanges(source, blocks), offset);
        return results.map(result => {
          const item = new vscode.CompletionItem(result.text, vscode.CompletionItemKind.Snippet);
          item.detail = 'Aus der Partitur · Takt ' + result.bar;
          item.range = new vscode.Range(document.positionAt(offset), cursor);
          item.filterText = result.text;
          if (result.repeat) {
            const snippet = new vscode.SnippetString().appendText(result.text + ' {\n\t').appendTabstop(1);
            if (result.endings.length) {
              snippet.appendText('\n} \\alternative {');
              for (const [index, label] of result.endings.entries()) {
                snippet.appendText('\n\t' + (label ? '\\volta ' + label + ' ' : '') + '{ ')
                  .appendTabstop(index + 2).appendText(' }');
              }
            }
            item.insertText = snippet.appendText('\n}').appendTabstop(0);
          } else {
            item.insertText = result.text;
          }
          return item;
        });
      } catch {
        // Incomplete LilyPond input is normal while editing.
        return undefined;
      }
    },
  };
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider(
    { scheme: 'file', pattern: '**/*.ly' }, provider, '\\'));
  return synchronize;
}

module.exports = { registerNotationCommands };
