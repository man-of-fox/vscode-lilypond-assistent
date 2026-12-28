# Vorlagenformat und Übernahme

## Aufbau

Die Vorlage beginnt mit Kopfzeile und den gemeinsamen Angaben zu Tonart, Taktart und Tempo. Die Stimmen folgen in der Reihenfolge Solo, Sopran, Mezzosopran, Alt, Männerstimme, Tenor, Bass und Klavier. Bei neuen Stücken steht der Text unmittelbar hinter dem zugehörigen Notenblock. Hinter der Zeile `% LilyPond-Assistent: Ausgabe (automatisch erzeugt)` steht der Aufruf der gemeinsamen Bibliothek mit der Besetzung. Die Bibliothek erzeugt das Layout, MIDI mit aufgelösten Wiederholungen und bei Bedarf die Übedateien. Sonderoptionen für das Stück können oberhalb des Markers gesetzt werden. [Bibliotheksdokumentation](../../Bibliothek/README-rehearsal-tools.md)

Beim Hinzufügen einer Stimme in einer neuen Partitur erhält sie die gemeinsamen Angaben aus der Vorlage. In einer übernommenen Partitur bekommt eine neu hinzugefügte Stimme ihren Schlüssel und einen Platzhalter. Die passenden Takt-, Tonart- oder Tempoangaben können anschließend aus den vorhandenen Stimmen übernommen werden.

## Bestehende Partitur umstellen

1. Die aktuelle UTF-8-Datei speichern und **Partitur standardisieren** aufrufen.
2. Zielstimmen auswählen und jeder Zielstimme eine vorhandene Notenvariable zuordnen. Beim Klavier werden beide Hände einzeln zugeordnet. Die Textvariablen in der gewünschten Strophenreihenfolge auswählen. Eine gemeinsame Textvariable kann mehreren Stimmen zugeordnet werden.
3. Die Stimmzuordnung in der Zusammenfassung prüfen. Nach der Bestätigung baut LilyPond die Standardfassung zur Probe. Bei Erfolg ersetzt sie die aktuelle Datei. Die vollständige Originalfassung bleibt als `<Stück>-prvious.ly` im Stückordner.

Die Übernahme referenziert die vorhandenen Definitionen unter ihren Originalnamen, damit Abhängigkeiten wie `\global`, Satzzeichen in Texten, Wiederholungen und relative Tonhöhen erhalten bleiben. Die vorhandenen Definitionen stehen weiterhin in ihrer ursprünglichen Reihenfolge. Alte Ausgabeblöcke wie `\score`, `\book`, `\paper` und erkannte Übeaufrufe werden durch die Standardausgabe ersetzt. Layout, das direkt in den Notenblöcken steckt, bleibt Teil der Musikdefinition.

Die Auswahl berücksichtigt benannte Noten- und Textblöcke in der Hauptdatei. Inline-Stimmen, ausschließlich in Includes definierte Stimmen, beliebige Scheme-Ausgabekonstruktionen sowie Begleitspuren für Dynamik oder Akkorde benötigen eine eigene Zuordnung oder Vorarbeit. Eine Datei mit mehreren Sätzen lässt sich je Satz in eine Standardpartitur überführen, indem jeweils dessen Variablen ausgewählt werden. Tempo und Seitenbild der neuen Übeausgaben können von alten Sonderausgaben abweichen.

Frühere Assistentenpartituren können über denselben Befehl auf den kompakten Bibliotheksaufruf umgestellt werden. Der Assistent übernimmt dabei ihre vorhandene Stimmzuordnung.

## Chorbesetzungen

SAB und SMTB bilden unter anderem dreistimmige Sätze und einen Chor mit Mezzosopran, Tenor und Bass ab. SSATB bietet zwei Sopranstimmen. Über die freie Besetzung lassen sich zusätzlich Solo nach Stimmlage, Alt I bis IV, Tenor I und II sowie eine gemeinsame Männerstimme auswählen.

Für die Übernahme können die Noten- und Liedtextnamen getrennt gewählt werden. Namensvorschläge berücksichtigen typische Namen wie `scoreAVerseAltoVoiceIV`, `altoSoloVoice` oder `maennerVerse`. Jede gewählte Stimme erhält im Standardlayout ein eigenes System. Historische Sonderausgaben, etwa farbig hervorgehobene Varianten, bleiben in der Originalfassung verfügbar.

## Transposition

Das Intervall besteht aus zwei absoluten LilyPond-Tönen in der Notensprache der Datei. `c d` verschiebt um einen Ganzton aufwärts. `c c'` verschiebt um eine Oktave. Die Noteingabe einschließlich `\relative` und die Texte bleiben editierbar. Der Assistent verwendet das Intervall auf den musikalischen Ausdrücken für Partitur und Übeausgaben. Ein leeres Intervall setzt die Einstellung zurück. [LilyPond-Notation für Transposition](https://lilypond.org/doc/v2.26/Documentation/notation/changing-multiple-pitches#transpose)

Der Ausgabebefehl baut dieselbe Standardpartitur mit einem separat gewählten Intervall in einem neuen Ordner. Das gewählte Intervall bezieht sich auf die eingegebenen Noten.
