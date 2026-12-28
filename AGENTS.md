# Arbeitsanweisungen

## Allgemeine Regeln für den Clusterbetrieb

Lies bei Änderungen an CI/CD, Paketquellen, Container-Images, Helm-Charts, Releases oder Argo CD die [zentralen Regeln im GitLab-Profil](../../gitlab-profile/AGENTS.md) und verwende die dort verlinkten Vorgaben und Skills. Bei einem einzelnen Checkout stehen die Regeln im [GitLab-Profil auf GitLab](https://gitlab.git.hc01.goeppel.eu/gpesos/gitlab-profile/-/blob/main/AGENTS.md).

# LilyPond-Assistent für VS Code

- Neue oder umbenannte Funktionen zur Bearbeitung und Ausgabe von Partituren in der Befehlsliste von `extension/package.json` und im Panel **Bearbeiten** in `extension/sidebar.js` erfassen.
- Aktionen im Panel müssen auf die ausgewählte LilyPond-Partitur im Partitur-Browser oder, ohne passende Auswahl, auf die aktive LilyPond-Datei angewendet werden.
- Formatänderungen müssen weiterhin vorhandene Assistentenpartituren lesen können. Stichproben mit bestehenden Partituren unterschiedlicher Besetzung sind für Änderungen an Übernahme und Ausgabe vorgesehen.
