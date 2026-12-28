'use strict';

const vscode = require('vscode');

const pages = new URL('https://vscode-lilypond-4d1a86.pages.git.hc01.goeppel.eu/');
const releasePattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function isNewer(latest, installed) {
  const versions = [latest, installed].map(value =>
    typeof value === 'string' ? releasePattern.exec(value)?.slice(1).map(BigInt) : undefined);
  const [available, current] = versions;
  if (!available || !current) throw new Error('Die Versionsangaben sind ungültig.');
  const firstDifference = available.findIndex((part, index) => part !== current[index]);
  return firstDifference !== -1 && available[firstDifference] > current[firstDifference];
}

function createUpdateCheck(context, log) {
  let inProgress;
  let notifiedVersion;
  const installed = context.extension.packageJSON.version;

  async function check(manual) {
    const response = await fetch(new URL('latest.json', pages), {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error('GitLab Pages hat HTTP ' + response.status + ' gemeldet.');
    const { extensionId, version, filename } = await response.json();
    if (extensionId !== context.extension.id) {
      throw new Error('Der Release-Kanal gehört zu einer anderen Erweiterungs-ID.');
    }
    if (filename !== 'lilypond-assistent-' + version + '.vsix') {
      throw new Error('Der Release-Download ist ungültig.');
    }
    if (!isNewer(version, installed)) {
      if (manual) await vscode.window.showInformationMessage('LilyPond-Assistent ' + installed + ' ist aktuell.');
      return;
    }
    if (!manual && notifiedVersion === version) return;
    notifiedVersion = version;
    const action = 'VSIX herunterladen';
    if (await vscode.window.showInformationMessage(
      'LilyPond-Assistent ' + version + ' ist verfügbar.', action,
    ) === action) {
      await vscode.env.openExternal(vscode.Uri.parse(new URL(filename, pages).href));
    }
  }

  const checkManually = () => {
    if (!inProgress) inProgress = check(true).finally(() => { inProgress = undefined; });
    return inProgress;
  };

  if (vscode.workspace.getConfiguration('lilypondAssistent').get('checkUpdatesOnActivation')) {
    inProgress = check(false)
      .catch(error => log.appendLine('LilyPond-Updateprüfung: ' + error.message))
      .finally(() => { inProgress = undefined; });
  }
  return checkManually;
}

module.exports = { createUpdateCheck, isNewer };
