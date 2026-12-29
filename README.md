# LilyPond in VS Code

Ein Assistent, der das Erstellen und Bearbeiten von LilyPond-Dateien vereinfacht.

| Inhalt | Verwendung |
| --- | --- |
| [Downloadseite](https://vscode-lilypond-4d1a86.pages.git.hc01.goeppel.eu/) | Installierbare VS-Code-Erweiterung |
| [profile/LilyPond.code-profile](profile/LilyPond.code-profile) | Optionales Profil auf Basis des bisherigen LilyPond-Profils mit PDF-Vorschau |
| [extension/](extension/) | Quellcode, [Chorvorlage](extension/templates/chor.ly) und Snippets |
| [docs/](docs/) | [Vorlagenformat und Übernahme](docs/partituren.md), [Ideen für den Ausbau](docs/ideen.md) |

## Installation

1. Im bisherigen LilyPond-Profil bleiben oder ein separates Profil importieren. Dazu [LilyPond.code-profile](profile/LilyPond.code-profile) aus dem Finder in den **Editorbereich** von VS Code ziehen und im Profil-Editor **Create** (Erstellen) wählen. Alternativ unten links über das Zahnrad oder das Profilsymbol den Profil-Editor öffnen und im Dropdown neben **New Profile** den Eintrag **Import Profile…** wählen. Dann die Datei auswählen und **Create** bestätigen. [Profilimport in VS Code](https://code.visualstudio.com/docs/configure/profiles#import), [Datei per Drag-and-drop importieren](https://code.visualstudio.com/updates/v1_108#import-profile-by-drag-and-drop)
2. Im gewählten Profil die Befehlspalette öffnen und **Extensions: Install from VSIX…** mit der heruntergeladenen VSIX ausführen. Für PDF-Vorschau und Syntaxhervorhebung **LilyPond Studio** (`tuftyindigo.lilypond-studio`) verwenden. [VSIX installieren](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_install-from-a-vsix)
3. LilyPond 2.26 oder neuer bereitstellen. Falls VS Code `lilypond` nicht findet, in `lilypondStudio.executablePath` den absoluten Programmpfad eintragen.

Die [Bibliotheksdokumentation](../Bibliothek/README-rehearsal-tools.md) enthält Beispiele für mehrere Strophen, Wiederholungstexte, Taktmarkierungen und Zeilenumbrüche.

## GitLab Pages

Branches und Merge Requests prüfen die JavaScript- und JSON-Dateien. Release-Tags wie `v0.5.0` oder `0.5.0` bauen zusätzlich die VSIX und veröffentlichen dasselbe Paket auf GitLab Pages. Andere Tags führen nur die Prüfung aus. Die Adresse zeigt GitLab unter **Deploy → Pages** an. Der Zugriff richtet sich nach der Pages-Sichtbarkeit des Projekts.

Der Release-Build übernimmt die Versionsnummer aus dem Tag in den Dateinamen, das VSIX-Manifest und die mitgelieferte `extension/package.json`. Die Downloadseite zeigt bis zu zehn Release-Versionen der aktuellen Erweiterungs-ID, absteigend nach Versionsnummer. Ältere VSIX-Dateien verschwinden beim nächsten Deployment von Pages und bleiben in der GitLab-Paketregistrierung archiviert. Die Historie beginnt mit dem ersten in der Paketregistrierung veröffentlichten Release von `gpesos.lilypond-assistent`. Das optionale `LilyPond.code-profile` steht separat zum Download bereit und stammt aus dem Stand des deployenden Tags. Ein lokaler Build ohne `--tag` verwendet die im Repository eingetragene Version.

## Visual Studio Marketplace

GitLab ist das führende Repository. Der GitHub-Spiegel führt bei Pushes und Pull Requests dieselben Prüfungen über `ci/check.sh` aus. Bei einem neu synchronisierten Versionstag wie `v0.6.1` baut GitHub Actions die VSIX und veröffentlicht das Artefakt automatisch als `gpesos.lilypond-assistent` im Marketplace. GitLab Pages stellt weiterhin die Downloads und den Update-Feed bereit.

Für die erstmalige Einrichtung auf GitHub:

1. Actions im Zielrepository aktivieren. Der Spiegeljob muss auch neu erstellte Tags übertragen und Änderungen in `.github/workflows/` pushen dürfen. GitHub erzeugt beim Push von mehr als drei Tags auf einmal keine Tag-Events. Für Releases deshalb einzelne neue Tags synchronisieren. [GitHub-Ereignisse für Pushes](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#push)
2. Unter **Settings → Rules → Rulesets** ein aktives Tag-Regelset für die verwendeten Release-Tags anlegen, etwa `v*`. Die Sync-Identität muss die Tags erstellen dürfen. Der Workflow verlangt für die Veröffentlichung einen geschützten Tag. [GitHub-Regelsets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/about-rulesets)
3. Beim Marketplace-Publisher **GPeSoS** unter **Trusted Publishing** den GitHub-Owner, das Zielrepository und den Workflow-Dateinamen `release.yml` hinterlegen. Das Feld **Environment** bleibt leer. Der GitHub-Job verwendet OIDC mit `id-token: write`. [Marketplace Trusted Publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#publish-with-github-actions-and-trusted-publishing)

### Manueller Upload aus GitLab

Für den Notfall steht bei einem geschützten GitLab-Release-Tag **publish-marketplace** als optionaler Job bereit. Starte ihn nur für eine Version, die GitHub noch nicht im Marketplace veröffentlicht hat. Sobald die VSIX gebaut ist, lässt sich der Upload in der Pipeline über **▶ Run** starten. Der Job lädt dieselbe VSIX wie GitLab Pages mit Microsofts `vsce` als `gpesos.lilypond-assistent` in den öffentlichen Marketplace hoch. Ein ausgelassener oder fehlgeschlagener Marketplace-Job blockiert GitLab Pages und den Pipeline-Abschluss nicht.

1. In Azure DevOps einen Personal Access Token für **All accessible organizations** mit dem Scope **Marketplace → Manage** erstellen. Das Konto muss Veröffentlichungsrechte für den Publisher `gpesos` besitzen. [Microsoft-Dokumentation](https://code.visualstudio.com/api/working-with-extensions/publishing-extension#get-a-personal-access-token)
2. In GitLab unter **Settings → CI/CD → Variables** den Token als `VSCE_PAT` mit **Masked and hidden**, **Protected** und dem Environment-Scope `vscode-marketplace` hinterlegen. [Geschützte CI/CD-Variablen](https://docs.gitlab.com/ci/variables/#protect-a-cicd-variable)
3. In GitLab unter **Settings → Repository → Protected tags** das Muster `v*` für die Release-Verantwortlichen schützen. Danach einen neuen Release-Tag wie `v0.6.0` auf dem gewünschten Commit setzen. [Geschützte Tags](https://docs.gitlab.com/user/project/protected_tags/)

Der Marketplace-Job benötigt Zugriff auf den internen npm-Cache für `@vscode/vsce` und auf den Visual Studio Marketplace. Für bereits veröffentlichte Versionsnummern ist ein neuer Tag mit höherer Versionsnummer vorgesehen.

## Updates

Auf GitLab Pages liefert `latest.vsix` immer die höchste veröffentlichte Version. VS Code installiert die heruntergeladene Datei über **Extensions: Install from VSIX…** oder **`code --install-extension PFAD_ZUR_DATEI`**. Für ein bestimmtes Profil kann die CLI zusätzlich `--profile "LilyPond – Partiturassistent"` erhalten. [VSIX-Installation in VS Code](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_install-from-a-vsix)

In der Befehlspalette fragt **LilyPond-Assistent: Nach Updates suchen** die Release-Information auf GitLab Pages ab und bietet bei einer höheren Version den Download an. Optional aktiviert `lilypondAssistent.checkUpdatesOnActivation` dieselbe Prüfung einmal beim Aktivieren des Assistenten. Native automatische Erweiterungsupdates setzen einen Marketplace voraus. [Erweiterungsupdates in VS Code](https://code.visualstudio.com/docs/configure/extensions/extension-marketplace#_extension-auto-update)

Die aktuelle Erweiterungs-ID lautet `gpesos.lilypond-assistent`. Wer eine frühere Ausgabe unter einem anderen Publisher installiert hat, installiert die aktuelle VSIX einmal separat und deaktiviert die frühere Ausgabe im verwendeten Profil. Die vorhandenen `lilypondAssistent.*`-Einstellungen können weiterverwendet werden.

## Verwendung

Das Notensymbol in der VS-Code-Aktivitätsleiste öffnet **LilyPond** mit den Bereichen **Partituren** und **Bearbeiten**. Die Befehle sind auch über die Befehlspalette unter **LilyPond-Assistent** verfügbar.

- **Partituren** zeigt die Projektordner und ihre `.ly`-Dateien. Direkt nach jeder Partitur stehen bei vorhandenen Ausgaben die ausklappbaren Zeilen **PDF** und **MIDI**. Dateien mit gemeinsamem Namensanfang werden dem längsten passenden Partiturnamen zugeordnet. PDFs öffnen sich in VS Code, MIDIs in der Standardanwendung des Systems. Ist die Übersicht sichtbar, folgt ihre Auswahl beim Tabwechsel der aktiven LilyPond-Datei im Editor.
- Das Blatt mit Plus am Projektordner startet **Neue Partitur**. Wähle vorher eine Partitur oder einen Ordner mit Partituren aus, um eine Variante anzulegen. Bei mehreren Partituren im Ordner wählst du zuerst die Vorlage für den Titel. Die neue Datei bekommt den bestehenden Titel und das eingegebene Suffix und wird im selben Ordner erstellt. Wenn der Titel als einfacher Text fehlt, dient der Dateiname als Grundlage. Ohne passende Auswahl entsteht die Partitur direkt im Projektordner.
- **Bearbeiten** richtet sich nach der gewählten Partitur im Browser oder nach der aktiven LilyPond-Datei, wenn im Browser keine Partitur ausgewählt ist. **Umbrüche konfigurieren** fragt Taktabstand, Verschiebungen und Raster ab und trägt die Einstellungen in eine standardisierte Partitur ein.
- **Wiederholungen übernehmen** schlägt `\repeat volta` mit oder ohne `\alternative` für andere Stimmen und die zugeordneten Liedtexte vor. LilyPond bestimmt die Positionen. Du wählst aus, welche Stellen denselben Text und dieselben Noten wiederholen sollen. Der Assistent prüft die geänderte Fassung vor dem Einfügen.
- **Tonart und Tempo abgleichen** schlägt `\key`- und `\tempo`-Angaben an der passenden musikalischen Position vor. Bereits über einen gemeinsam eingebundenen Block gesetzte Angaben werden nicht zusätzlich eingefügt.
- Ein Backslash in einem Notenblock ruft Vorschläge aus anderen Stimmen für denselben Takt ab. Mit **Ctrl+Leertaste** lässt sich die Liste nach dem Backslash erneut öffnen. Die Wiederholungsvorlage enthält die Durchgangszahl und gegebenenfalls die alternativen Endungen.
- **Taktnummern im Editor ein-/ausblenden** führt LilyPond für den aktuellen Editorstand aus. Bei zugeordneten Noten- und Liedtextzeilen erscheint etwa `Takt 2` oder `Takte 2–4`. Die Anzeige gilt für die Hauptdatei und für Stellen, denen LilyPond beim Rendern einen Takt zuordnet. Nach einer Änderung verschwindet die Anzeige und kann neu berechnet werden.

- **Neue Partitur** fragt Titel, Besetzung, Klavier, Strophen, Tonart, Taktart und Tempo ab. Als Besetzung stehen S, SA, SMA, SSAA, SAB, SMTB, SATB und SSATB sowie eine freie Auswahl mit Solostimmen, geteiltem Alt bis Alt IV und gemeinsamer Männerstimme zur Verfügung. `ly-noten` und `ly-text` ergänzen einzelne Blöcke.
- **Stimmen hinzufügen** und **Stimmen entfernen** ändern die Besetzung einer Assistentenpartitur. Neue Stimmen lassen sich in ihrer Rubrik platzieren. Beim Entfernen kannst du entweder nur die Ausgabe ändern oder auch die zugehörigen Definitionen aus der Datei nehmen. Gemeinsam genutzte Definitionen bleiben erhalten.
- **Tonhöhe der Partitur ändern** fragt Ausgangs- und Zieltonart ab. Die Tonart lässt sich für PDF und MIDI allein oder zusammen mit den Noten ändern. **Transponierte Ausgabe erstellen** erzeugt PDF und MIDI in einem neuen Ordner oder ersetzt eine ausgewählte Variante.
- **Partitur standardisieren / Format aktualisieren** ordnet vorhandene Definitionen zu und wendet die Einstellung `lilypondAssistent.partLayout` an. Die Partitur speichert diese Anordnung im Kopfkommentar. Nach der LilyPond-Prüfung übernimmt die Standardfassung den aktuellen Dateinamen. Die Originalfassung liegt daneben als `*-prvious.ly`, bei Namenskollisionen als `*-prvious-2.ly` usw.
- **Partitur veröffentlichen** schreibt die Gesamt-PDF und die MIDI-Datei neben die Partitur. Die gemeinsame Übebibliothek erzeugt die Gesamtdateien und bei aktivierten Übeausgaben auch Übe-PDFs und Übe-MIDIs. Die Erweiterung sucht nach `Bibliothek/rehearsal-tools.ily`. Ein individueller Pfad lässt sich unter `lilypondAssistent.rehearsalLibrary` einstellen.

Die gemeinsame Übebibliothek meldet Abweichungen zwischen Stimmen beim Rendern im LilyPond-Protokoll. Die automatische Übernahme unterstützt eindeutig zuordenbare Volta-Blöcke mit alternativen Endungen. Verschachtelte Wiederholungen und unterschiedliche Texte pro Durchgang können eine manuelle Bearbeitung erfordern. Langfassungen entstehen bei Wiederholungen und verwenden das eingestellte Umbruchraster. [Dokumentation zu Wiederholungen und Liedtext](../Bibliothek/README-rehearsal-tools.md#mehrere-strophen)

Für einen lokalen VSIX-Build vom Repository-Stamm aus `python3 ci/package_vsix.py` ausführen. Die Datei entsteht im Verzeichnis `dist/`. Der Build verwendet die Python-Standardbibliothek.

## Lizenz

Der LilyPond-Assistent steht unter der [MIT-Lizenz](LICENSE). Der Lizenztext ist auch in der VSIX enthalten.
