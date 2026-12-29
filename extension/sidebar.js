'use strict';

const vscode = require('vscode');
const path = require('node:path');

const browserView = 'lilypondAssistent.scores';
const actionsView = 'lilypondAssistent.editing';
const command = id => 'lilypondAssistent.' + id;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const actions = [
  ['migrate', 'Partitur standardisieren / Format aktualisieren', 'symbol-structure'],
  ['add', 'Stimmen hinzufügen', 'add'],
  ['remove', 'Stimmen entfernen', 'remove'],
  ['transpose', 'Tonhöhe der Partitur ändern', 'arrow-swap'],
  ['exportTranspose', 'Transponierte Ausgabe erstellen', 'export'],
  ['syncRepeats', 'Wiederholungen übernehmen', 'sync'],
  ['syncTiming', 'Tonart und Tempo abgleichen', 'symbol-event'],
  ['breaks', 'Umbrüche konfigurieren', 'list-ordered'],
  ['measureHints', 'Taktnummern im Editor ein-/ausblenden', 'list-selection'],
  ['publish', 'Partitur veröffentlichen', 'file-symlink-file'],
];

function normalized(value) {
  return value.normalize('NFC').toLowerCase();
}

function stem(filename) {
  return filename.slice(0, -path.extname(filename).length);
}

function groupOutputs(filenames) {
  const sources = filenames.filter(name => /\.ly$/i.test(name));
  const groups = new Map(sources.map(name => [name, { PDF: [], MIDI: [] }]));
  const candidates = sources.map(name => [name, normalized(stem(name))])
    .sort((a, b) => b[1].length - a[1].length);
  for (const filename of filenames) {
    const extension = path.extname(filename).toLowerCase();
    const category = extension === '.pdf' ? 'PDF' : /^\.midi?$/.test(extension) ? 'MIDI' : null;
    if (!category) continue;
    const output = normalized(stem(filename));
    const owner = candidates.find(([, base]) => output === base ||
      output.startsWith(base) && '-_.'.includes(output.charAt(base.length)));
    if (owner) groups.get(owner[0])[category].push(filename);
  }
  return groups;
}

class ScoreBrowser {
  constructor() {
    this.changed = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.changed.event;
  }

  refresh() {
    this.changed.fire(undefined);
  }

  dispose() {
    this.changed.dispose();
  }

  async entries(uri) {
    try {
      return (await vscode.workspace.fs.readDirectory(uri))
        .filter(([name]) => !name.startsWith('.'))
        .sort(([a], [b]) => collator.compare(a, b));
    } catch (error) {
      if (['FileNotFound', 'NoPermissions', 'FileNotADirectory'].includes(error.code)) return [];
      throw error;
    }
  }

  async getChildren(item) {
    if (!item) {
      return (vscode.workspace.workspaceFolders ?? [])
        .filter(root => root.uri.scheme === 'file')
        .map(root => ({ kind: 'root', uri: root.uri, root: root.uri, label: root.name }));
    }
    if (item.kind === 'group') {
      return item.files.map(label => ({
        kind: 'output', label, uri: vscode.Uri.joinPath(item.folder, label), parent: item,
        root: item.root, source: item.source, category: item.category,
      }));
    }
    if (!['root', 'folder'].includes(item.kind)) return [];
    const result = [];
    const files = [];
    for (const [label, type] of await this.entries(item.uri)) {
      if (type & vscode.FileType.Directory) {
        result.push({ kind: 'folder', label, uri: vscode.Uri.joinPath(item.uri, label), root: item.root, parent: item });
      } else if (type & vscode.FileType.File) {
        files.push(label);
      }
    }
    for (const [label, groups] of groupOutputs(files)) {
      const uri = vscode.Uri.joinPath(item.uri, label);
      result.push({ kind: 'score', label, uri, source: uri, root: item.root, parent: item });
      for (const [category, outputs] of Object.entries(groups)) {
        if (outputs.length) result.push({
          kind: 'group', label: category, files: outputs, folder: item.uri, parent: item,
          root: item.root, source: uri, category,
        });
      }
    }
    return result;
  }

  getParent(item) {
    return item.parent;
  }

  async findScore(uri) {
    if (uri.scheme !== 'file' || !/\.ly$/i.test(uri.fsPath)) return;
    const root = vscode.workspace.getWorkspaceFolder(uri);
    if (!root || root.uri.scheme !== 'file') return;
    const segments = path.relative(root.uri.fsPath.normalize('NFC'), uri.fsPath.normalize('NFC')).split(path.sep);
    let item = { kind: 'root', uri: root.uri, root: root.uri, label: root.name };
    for (const [index, segment] of segments.entries()) {
      if (!segment || segment.startsWith('.')) return;
      const kind = index === segments.length - 1 ? 'score' : 'folder';
      item = (await this.getChildren(item)).find(child =>
        child.kind === kind && child.label.normalize('NFC') === segment.normalize('NFC'));
      if (!item) return;
    }
    return item;
  }

  getTreeItem(item) {
    const collapsible = vscode.TreeItemCollapsibleState;
    const state = item.kind === 'root' ? collapsible.Expanded :
      ['folder', 'group'].includes(item.kind) ? collapsible.Collapsed : collapsible.None;
    const tree = new vscode.TreeItem(item.label, state);
    tree.id = item.kind + ':' + (item.uri ?? item.source).toString() + ':' + (item.category ?? '');
    tree.contextValue = item.kind;
    if (item.uri) tree.resourceUri = item.uri;
    if (item.kind === 'root' || item.kind === 'folder') tree.iconPath = vscode.ThemeIcon.Folder;
    if (item.kind === 'group') {
      tree.iconPath = new vscode.ThemeIcon(item.category === 'PDF' ? 'file-pdf' : 'music');
      tree.description = String(item.files.length);
      tree.tooltip = item.category + ' · ' + path.basename(item.source.fsPath);
      tree.accessibilityInformation = { label: tree.tooltip };
    }
    if (item.kind === 'score' || item.kind === 'output') {
      tree.command = {
        command: command('openScoreItem'), title: 'Öffnen', arguments: [item],
      };
    }
    return tree;
  }
}

function registerSidebar(context) {
  const browser = new ScoreBrowser();
  const view = vscode.window.createTreeView(browserView, { treeDataProvider: browser });
  const editing = vscode.window.createTreeView(actionsView, {
    treeDataProvider: {
      getChildren: () => actions,
      getTreeItem([id, label, icon]) {
        const item = new vscode.TreeItem(label);
        item.iconPath = new vscode.ThemeIcon(icon);
        item.command = { command: command('editFromSidebar'), title: label, arguments: [id] };
        return item;
      },
    },
  });
  let revealRequest = 0;
  async function revealActiveScore() {
    const request = ++revealRequest;
    const uri = vscode.window.activeTextEditor?.document.uri;
    if (!uri || !view.visible) return;
    try {
      const item = await browser.findScore(uri);
      if (item && request === revealRequest && view.visible) {
        await view.reveal(item, { select: true, focus: false });
      }
    } catch (error) {
      // The tree may have been refreshed or disposed while resolving the item.
      if (request === revealRequest && view.visible) console.warn('LilyPond-Assistent:', error);
    }
  }

  const files = vscode.workspace.createFileSystemWatcher('**/*');
  let timer;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => browser.refresh(), 150);
  };
  const refreshForPath = uri => {
    if (!path.basename(uri.fsPath).startsWith('.')) refresh();
  };
  context.subscriptions.push(browser, view, editing, files, {
    dispose() {
      ++revealRequest;
      clearTimeout(timer);
    },
  },
    vscode.window.onDidChangeActiveTextEditor(revealActiveScore),
    view.onDidChangeVisibility(revealActiveScore),
    vscode.workspace.onDidChangeWorkspaceFolders(refresh),
    files.onDidCreate(refreshForPath), files.onDidDelete(refreshForPath));
  void revealActiveScore();
  return { browser, view };
}

module.exports = { groupOutputs, registerSidebar, stem };
