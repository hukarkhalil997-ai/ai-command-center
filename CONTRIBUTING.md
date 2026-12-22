# Mitwirken (Contributing)

Weiterentwicklungen, Fehlerbehebungen und Verbesserungen am AI Command Center sind herzlich willkommen.

## Grundsätze

1. **Keine Zugangsdaten oder privaten Daten committen** – `settings.local.json`, `private/` und persönliche Notizen bleiben strikt lokal und sind über `.gitignore` ausgeschlossen.
2. **Eigene Konten nutzen** – Jeder Entwickler verwendet ausschließlich seine eigenen lokalen Modelle (z. B. LM Studio) sowie seine eigenen offiziellen CLI-Anmeldungen (Codex / ChatGPT, Claude Code / Claude).
3. **Sicherheitsgrenzen erhalten** – Bestehende Pfadgrenzen, Geheimnis-Redaktion, Loopback-Bindung (`127.0.0.1`), Origin-/Token-Prüfung und Integrationssperren vor Quellcode-Merges dürfen nicht umgangen oder abgeschwächt werden.
4. **Tests vor jedem Pull Request ausführen**:

```bash
node --test test/*.test.mjs
```

Alle automatisierten Tests müssen vollständig bestehen (`pass 17, fail 0`).

## Lizenz

Mit dem Einreichen eines Pull Requests erklärst du dich einverstanden, dass deine Beiträge unter der [MIT-Lizenz](LICENSE) dieses Projekts veröffentlicht werden.
