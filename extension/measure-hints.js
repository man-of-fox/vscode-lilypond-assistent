'use strict';

const vscode = require('vscode');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { quote } = require('./score');

function summarize(output, source, lineCount) {
  const lines = new Map();
  for (const match of output.matchAll(/^LA-BAR\t(\d+)\t(-?\d+)\t(-?\d+)\t([^\r\n]+)$/gm)) {
    const [, number, first, last, filename] = match;
    // The injected include is line 1 in the copy. Decoration lines are zero-based.
    const line = Number(number) - 2;
    if (line < 0 || line >= lineCount || filename.normalize('NFC') !== source.normalize('NFC')) continue;
    if (!lines.has(line)) lines.set(line, []);
    lines.get(line).push([Number(first), Number(last)]);
  }
  return [...lines].map(([line, spans]) => {
    const ranges = [];
    for (const [first, last] of spans.sort(([a], [b]) => a - b)) {
      const current = ranges.at(-1);
      if (current && first <= current[1] + 1) current[1] = Math.max(current[1], last);
      else ranges.push([first, last]);
    }
    const label = ranges.map(([a, b]) => a === b ? String(a) : a + '–' + b).join(', ');
    return [line, (ranges.length === 1 && ranges[0][0] === ranges[0][1] ? 'Takt ' : 'Takte ') + label];
  });
}

function registerMeasureHints(context, withScoreCopy, build, log) {
  const ui = vscode.window;
  const hints = new Map();
  const running = new Set();
  const decoration = ui.createTextEditorDecorationType({
    after: { color: new vscode.ThemeColor('editorCodeLens.foreground'), margin: '0 0 0 1.25em' },
    rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
  });
  const update = () => {
    for (const editor of ui.visibleTextEditors) {
      const data = hints.get(editor.document);
      editor.setDecorations(decoration, (data ?? []).map(([line, contentText]) => {
        const end = editor.document.lineAt(line).range.end;
        return { range: new vscode.Range(end, end), renderOptions: { after: { contentText } } };
      }));
    }
  };
  context.subscriptions.push(decoration, ui.onDidChangeVisibleTextEditors(update),
    vscode.workspace.onDidCloseTextDocument(document => hints.delete(document)),
    vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length && hints.delete(document)) update();
    }));

  return async ({ document }) => {
    if (hints.delete(document)) {
      update();
      return;
    }
    if (running.has(document)) return;
    running.add(document);
    const version = document.version;
    const filename = document.fileName;
    try {
      const include = context.asAbsolutePath('measure-hints.ily').split(path.sep).join('/');
      const content = '\\include ' + quote(include) + '\n' + document.getText().replace(/^\uFEFF/, '');
      const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'lilypond-takte-'));
      let result;
      try {
        result = await ui.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Taktnummern mit LilyPond ermitteln' },
          () => withScoreCopy(filename, content, async copy => {
            const output = await build(filename, copy, path.join(folder, 'probe'), log, true);
            return summarize(output, copy, document.lineCount);
          }));
      } finally {
        await fs.rm(folder, { recursive: true, force: true });
      }
      if (document.isClosed || document.version !== version) return;
      if (!result.length) {
        await ui.showInformationMessage('LilyPond hat in dieser Datei keine zuordenbaren Noten- oder Textzeilen gemeldet.');
        return;
      }
      hints.set(document, result);
      update();
    } finally {
      running.delete(document);
    }
  };
}

module.exports = { registerMeasureHints, summarize };
