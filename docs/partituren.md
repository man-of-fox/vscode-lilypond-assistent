# Vorlagenformat und Übernahme

## Aufbau

Neue Partituren verwenden Namen wie `laGlobal`, `laSoprano` und `laSopranoTextA`. Die erste Zeile ist ein LilyPond-Kommentar mit der Zuordnung, der Variablenanordnung und der Version des Assistenten. Bei neu erstellten Partituren stehen dort auch die ursprüngliche Tonart, Taktart und das Tempo. Die musikalischen Angaben für den Druck und die MIDI-Ausgabe stehen in den LilyPond-Definitionen.

Die Einstellung `lilypondAssistent.partLayout` bietet drei Anordnungen.

- `paired` setzt den Text unmittelbar hinter die zugehörige Stimme.
- `musicFirst` setzt alle Notenblöcke vor die Texte.
- `lyricsFirst` setzt alle Textblöcke vor die Noten.

Die Einstellung gilt für neue Partituren und über **Partitur standardisieren / Format aktualisieren** für vorhandene. Beim Hinzufügen liest der Assistent die gespeicherte Anordnung aus der Partitur. Innerhalb der Rubriken Solo, Chor und Instrumente können neue Stimmen am Anfang, am Ende oder einzeln vor einer vorhandenen Stimme stehen. Beim Entfernen können die Definitionen optional gelöscht werden. Referenzierte oder gemeinsam genutzte Definitionen bleiben erhalten.

Der Abschnitt hinter `% LilyPond-Assistent: Ausgabe (automatisch erzeugt)` enthält den Aufruf der gemeinsamen Bibliothek. Stückbezogene Optionen lassen sich oberhalb des Markers in `laOptions` definieren. [Bibliotheksdokumentation](../../Bibliothek/README-rehearsal-tools.md)

## Bestehende Partitur umstellen

1. Die aktuelle UTF-8-Datei speichern und **Partitur standardisieren / Format aktualisieren** aufrufen.
2. Zielstimmen auswählen und jeder Zielstimme eine vorhandene Notenvariable zuordnen. Beim Klavier werden beide Hände einzeln zugeordnet. Die Textvariablen in der gewünschten Strophenreihenfolge auswählen. Eine gemeinsame Textvariable kann mehreren Stimmen zugeordnet werden.
3. Die Stimmzuordnung in der Zusammenfassung prüfen. Nach der Bestätigung baut LilyPond die Standardfassung zur Probe. Bei Erfolg ersetzt sie die aktuelle Datei. Die vollständige Originalfassung bleibt als `<Stück>-prvious.ly` im Stückordner.

Die Übernahme referenziert die vorhandenen Definitionen unter ihren Originalnamen, damit Abhängigkeiten wie `\global`, Satzzeichen in Texten, Wiederholungen und relative Tonhöhen erhalten bleiben. Der Assistent ordnet die zugewiesenen Definitionen nach der gewählten Anordnung, sofern ihre Abhängigkeiten das erlauben. Bei früheren Assistentenfassungen kürzt er die generierten Variablennamen, sofern sie eindeutig sind. Alte Ausgabeblöcke wie `\score`, `\book`, `\paper` und erkannte Übeaufrufe werden durch die Standardausgabe ersetzt. Layout, das direkt in den Notenblöcken steckt, bleibt Teil der Musikdefinition.

Die Auswahl berücksichtigt benannte Noten- und Textblöcke in der Hauptdatei. Inline-Stimmen, ausschließlich in Includes definierte Stimmen, beliebige Scheme-Ausgabekonstruktionen sowie Begleitspuren für Dynamik oder Akkorde benötigen eine eigene Zuordnung oder Vorarbeit. Eine Datei mit mehreren Sätzen lässt sich je Satz in eine Standardpartitur überführen, indem jeweils dessen Variablen ausgewählt werden. Tempo und Seitenbild der neuen Übeausgaben können von alten Sonderausgaben abweichen.

Frühere Assistentenpartituren können über denselben Befehl auf den kompakten Bibliotheksaufruf umgestellt werden. Der Assistent übernimmt dabei ihre vorhandene Stimmzuordnung.

## Chorbesetzungen

SAB und SMTB bilden unter anderem dreistimmige Sätze und einen Chor mit Mezzosopran, Tenor und Bass ab. SSATB bietet zwei Sopranstimmen. Über die freie Besetzung lassen sich zusätzlich Solo nach Stimmlage, Alt I bis IV, Tenor I und II sowie eine gemeinsame Männerstimme auswählen.

Für die Übernahme können die Noten- und Liedtextnamen getrennt gewählt werden. Namensvorschläge berücksichtigen typische Namen wie `scoreAVerseAltoVoiceIV`, `altoSoloVoice` oder `maennerVerse`. Jede gewählte Stimme erhält im Standardlayout ein eigenes System. Historische Sonderausgaben, etwa farbig hervorgehobene Varianten, bleiben in der Originalfassung verfügbar.

## Transposition

**Tonhöhe der Partitur ändern** fragt zuerst die Ausgangs- und dann die Zieltonart ab. **Nur Vorzeichen anpassen (Noten belassen)** ändert die Tonart bei gleichbleibenden Tonhöhen. **Noten transponieren und Vorzeichen anpassen** wendet das Intervall auf die Noten an und setzt die Tonart. LilyPond wendet beides beim Rendern an. Die Noten im Quelltext bleiben in ihrer ursprünglichen Schreibweise. Bereits vorhandene Einstellungen lassen sich im ersten Auswahldialog zurücksetzen.

**Transponierte Ausgabe erstellen** baut mit einer separat ausgewählten Zieltonart. Du kannst einen weiteren Ausgabeordner anlegen oder einen bestehenden auswählen und dessen PDFs und MIDIs ersetzen. Die Auswahl bezieht sich auf die Noten im Quelltext. [LilyPond-Notation für Transposition](https://lilypond.org/doc/v2.26/Documentation/notation/changing-multiple-pitches#transpose)
