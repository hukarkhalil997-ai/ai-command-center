# AI Command Center

Eine lokale, datenschutzfreundliche Multi-KI-Steuerzentrale im Browser (`http://127.0.0.1:47891`), die **LM Studio** (lokale KI), **Codex CLI**, **Claude Code CLI**, **ChatGPT Chat & Claude Chat** (manuelle strategische Übergabe), **Git-Worktrees**, **VS Code** und optional **Obsidian** über einen zentralen Master-Chat koordiniert.

> **Wichtiger Hinweis zur Nutzung eigener Konten:**
> Dieses Repository enthält **keine Zugangsdaten, keine API-Schlüssel, keine privaten Chats und keine fremden Konten**. Jede Nutzerin und jeder Nutzer betreibt das AI Command Center vollständig lokal auf dem eigenen Rechner mit den **eigenen** Konten (z. B. eigenes ChatGPT-/Codex-Konto, eigenes Claude-/Claude-Code-Konto) sowie einer **eigenen** lokalen LM-Studio-Instanz.

## Funktionen

- **Zentraler Master-Chat im Browser** mit Projektwechsel, dauerhaften SQLite-Chatverläufen, Codeblöcken (mit Kopier-Button), Dateianhängen und gespeicherten Master-Prompts.
- **Lokale KI mit LM Studio** (`http://127.0.0.1:1234/v1`, z. B. `qwen3.5-4b`): Denkmodus, Automatik-Einordnung, Auftragsvorbereitung, Berichtauswertung und optionaler Bedarfsstart/Nachladen nach Idle-Entladung.
- **Koordinierte Programmierung mit Codex & Claude Code**:
  - Einzelbetrieb, gemeinsamer Team-Modus, Review-Modus und Automatik-Modus.
  - Getrennte Git-Worktrees pro Teilaufgabe, parallele Bearbeitung, gegenseitige Reviews und Korrekturschleife.
  - Automatischer Entwicklerwechsel bei erreichtem Nutzungslimit oder Nichtverfügbarkeit eines Anbieters.
- **Echte Live-Aktivität (Prozess-Streaming)**: Echtzeit-Stream (NDJSON) aller CLI-Ereignisse, gelesenen/bearbeiteten Dateien, Befehle, Tests, Commits und Obsidian-Übergaben – dauerhaft pro Auftrag gespeichert und mit automatischer Maskierung von Geheimnissen und personenbezogenen Daten.
- **Vollständige Auftragssteuerung**: Auftragswarteschlange, Pause, Fortsetzen, Stoppen, einzelne Agenten pausieren, Zusatzanweisungen und kontrollierte Wiederaufnahme nach Dienstneustart.
- **Strategische Ebene (ChatGPT Chat & Claude Chat)**: Strukturierte manuelle Übergabeentwürfe mit Ein-Klick-Kopie, Rückübernahme der Antwort und optionaler Ablage in Obsidian (ohne inoffizielle Webseitenautomatisierung und ohne zusätzliche API-Kosten).
- **Sicherheits- & Integrationsgrenzen**: Strikte Loopback-Bindung (`127.0.0.1`), Token- und Origin-Prüfung, Read-only-Sandbox für CLIs, Pfad- und Geheimnisfilter sowie isolierte Testprofile vor jeder Quellcode-Integration.

## Voraussetzungen

- **Node.js >= 24** (nutzt integriertes `node:sqlite` – keine externen Runtime-Abhängigkeiten erforderlich)
- **Git**
- Optional je nach gewünschter Nutzung:
  - **LM Studio** (lokaler Server unter `http://127.0.0.1:1234/v1` mit einem lokalen Modell wie `qwen3.5-4b`)
  - **Codex CLI** (mit eigener ChatGPT-Anmeldung)
  - **Claude Code CLI** (mit eigener Claude-Anmeldung)
  - **Visual Studio Code** & **Obsidian**
  - **PowerShell 7** (für Windows-Startskript und Einrichtung)

## Schnellstart

1. **Repository klonen**:
   ```bash
   git clone https://github.com/hukarkhalil997-ai/ai-command-center.git
   cd ai-command-center
   ```

2. **Eigene lokale Konfiguration anlegen**:
   - Kopiere `settings.example.json` nach `settings.local.json` (wird von `.gitignore` ignoriert) und trage deine eigenen lokalen Pfade und dein Zielprojekt ein, **oder**
   - nutze unter Windows PowerShell 7 das Einrichtungsskript:
     ```powershell
     pwsh -NoProfile -File .\init.ps1 -ProjectPath "C:\Pfad\zu\deinem\git-projekt" -ProjectName "Mein Projekt" -NoShortcut
     ```

3. **Eigene KI-Anbieter lokal anmelden** (falls Programmiermodus genutzt wird):
   - **Codex**: `codex login` (über dein eigenes ChatGPT-Konto)
   - **Claude Code**: `claude auth login` oder `.\CLAUDE-ANMELDEN.ps1` (über dein eigenes Claude-Konto)
   - **LM Studio**: Lokalen Server auf `http://127.0.0.1:1234/v1` starten und gewünschtes lokales Modell laden.

4. **Server starten**:
   - Direkt mit Node.js:
     ```bash
     npm start
     ```
   - Oder unter Windows komfortabel inkl. Token-Übergabe im Browser:
     ```powershell
     pwsh -NoProfile -File .\START-AI-COMMAND-CENTER.ps1
     ```

5. **Tests ausführen**:
   ```bash
   node --test test/*.test.mjs
   ```

## Datenschutz & Sicherheit

- Alle lokalen Chats, Prompts, Auftragsdaten und der lokale Zugriffsmarker (`access-token`) liegen ausschließlich im lokalen Ordner `private/` (ausgeschlossen in `.gitignore`).
- Die Anwendung akzeptiert ausschließlich lokale Loopback-Anfragen mit gültigem `X-ACC-Token` und passendem `Origin`-Header.
- Geheimnisse (API-Keys, Tokens, Private Keys, Passwörter) sowie E-Mail-Adressen und IBANs werden vor Speicherung im Live-Protokoll maskiert.

## Weiterentwicklung & Lizenz

Dieses Projekt steht unter der **[MIT-Lizenz](LICENSE)**. Du darfst es frei nutzen, anpassen, erweitern und weiterentwickeln. Hinweise für Beiträge findest du in [CONTRIBUTING.md](CONTRIBUTING.md).
