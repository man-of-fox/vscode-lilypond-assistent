'use strict';

const fs = require('node:fs/promises');
const { COPYFILE_EXCL } = require('node:fs').constants;
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const pending = new Set();

async function replaceScore(filename, original, replacement, unchanged) {
  const resolved = await fs.realpath(filename);
  if (pending.has(resolved)) throw new Error('Diese Partitur wird bereits umgestellt.');
  pending.add(resolved);
  try {
    return await replaceWithBackup(filename, original, replacement, unchanged);
  } finally {
    pending.delete(resolved);
  }
}

async function replaceWithBackup(filename, original, replacement, unchanged) {
  const stat = await fs.lstat(filename);
  if (!stat.isFile()) throw new Error('Die Umstellung benötigt eine reguläre Datei.');
  const folder = path.dirname(filename);
  const stem = path.basename(filename, path.extname(filename));
  const temp = path.join(folder, '.lilypond-assistent-' + randomUUID() + '.tmp');
  let backup;
  let committed = false;
  try {
    await fs.writeFile(temp, replacement, { flag: 'wx', mode: stat.mode & 0o777 });
    const stillCurrent = async () => {
      const current = await fs.lstat(filename);
      if (current.dev !== stat.dev || current.ino !== stat.ino ||
          !(await fs.readFile(filename)).equals(original) || !unchanged()) {
        throw new Error('Die Originaldatei hat sich während der Umstellung geändert. Bitte den Befehl erneut starten.');
      }
    };
    await stillCurrent();
    for (let index = 1; !backup; index++) {
      const candidate = path.join(folder, stem + '-prvious' + (index === 1 ? '' : '-' + index) + '.ly');
      try {
        await fs.copyFile(filename, candidate, COPYFILE_EXCL);
        backup = candidate;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    if (!(await fs.readFile(backup)).equals(original)) {
      throw new Error('Die Sicherung stimmt nicht mit der geprüften Originaldatei überein.');
    }
    await stillCurrent();
    await fs.rename(temp, filename);
    committed = true;
    return backup;
  } finally {
    if (!committed) {
      // Keep any backup if the process is interrupted or replacement fails.
      await fs.rm(temp, { force: true });
    }
  }
}

module.exports = { replaceScore };
