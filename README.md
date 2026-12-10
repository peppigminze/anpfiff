# anpfiff

Teams fair einteilen, einen Spielplan erstellen, Resultate eintragen und die Tabelle live mitverfolgen. Für Volleyball-Training, Turniere, Gaming-Abende und den Sportunterricht.

**Öffnen:** https://peppigminze.github.io/anpfiff/ (sobald GitHub Pages aktiviert ist, siehe unten)

Kein Konto, kein Server, keine externen Dateien. Alle Daten bleiben im Browser. Teilen geht trotzdem: Der aktuelle Stand steckt komplett im Link.

## Starten

```bash
python3 -m http.server 8080   # dann http://localhost:8080
```

## Funktionen

**Spieler**
- Name, Stärke (1–5 Sterne) und optional eine Rolle (z. B. Zuspiel, Libero, Torwart, Duelist)
- Anwesenheit pro Person umschalten („wer ist heute da?“), alle/niemand auf einmal
- Liste einfügen: eine Person pro Zeile, optional `Name, Stärke, Rolle`
- Bearbeiten, Löschen mit Rückgängig, Sortierung nach Name, Stärke oder Anwesenheit
- Beispiel-Daten für den schnellen Einstieg

**Teams**
- Nach Anzahl Teams (2–8) oder Spielern pro Team
- Fair: Stärke-Summen so nah wie möglich, Rollen gleichmässig verteilt, Abwechslung zur letzten Einteilung
- „Neu mischen“ liefert jedes Mal eine andere, ebenso faire Variante
- Antippen und verschieben oder tauschen, Personen mit der Nadel in einem Team fixieren
- Teams umbenennen, als Text für den Chat kopieren, Ausgeglichenheits-Anzeige

**Spielplan & Tabelle**
- Jeder gegen jeden (Kreis-Methode), optional Hin- und Rückrunde
- Mehrere Felder: Spiele laufen parallel, kein Team spielt zweimal im selben Durchgang, Pausen werden angezeigt
- Heim/Auswärts ausgeglichen
- Aus eingeteilten Teams oder mit festen Teamnamen (eines pro Zeile)
- Resultate direkt eintragen, die Tabelle rechnet live mit
- Tabelle mit Punkten (Sieg/Unentschieden/Niederlage einstellbar), Differenz, erzielten Toren/Punkten und direktem Vergleich

**Spieluhr**
- Vorgaben von 3 bis 30 Minuten, ±1 Minute, Pause, Zurücksetzen
- Anpfiff-Triller beim Start, optionales Halbzeitsignal, Schlusshupe und Vibration
- Läuft weiter, wenn du den Bereich wechselst oder die Seite neu lädst; hält den Bildschirm wach (Wake Lock, wo verfügbar)
- Vollbild-Modus, Tastatur: Leertaste = Start/Pause, R = Zurücksetzen

**Optik „Flutlicht“**
- Stadion bei Nacht: Nachtblau, Signalorange und Flutlicht-Weiss
- Oswald (schmale Anzeigetafel-Schrift) für Überschriften, Tabs und die Uhr, Sora für Fliesstext
- Teams tragen klassische Trikotfarben: Rot, Blau, Gelb, Grün, Weiss, Lila, Türkis, Pink

**Teilen**
- Link mit Spielern, Teams, Spielplan und Resultaten (Base64 im `#`-Teil der URL, es wird nichts hochgeladen)
- Wer den Link öffnet, kann die Daten übernehmen oder seine eigenen behalten

## Wie die faire Einteilung funktioniert

`js/logic.js → makeTeams()` startet 40-mal mit einem Schlangen-Draft (nach Stärke, mit etwas Zufall) und verbessert jede Einteilung per lokaler Suche: Es werden so lange Personen zwischen Teams getauscht, bis kein Tausch die Kosten mehr senkt. Die Kosten setzen sich zusammen aus

- der quadrierten Abweichung jeder Team-Stärke vom Sollwert (Teamgrösse × Durchschnitt),
- der ungleichen Verteilung jeder Rolle,
- einem kleinen Malus für Paare, die schon bei der letzten Einteilung zusammen waren.

Aus den besten Lösungen wird zufällig eine gewählt. Fixierte Personen werden nie verschoben.

## Struktur

```
index.html        Bereiche (Tabs), Dialoge, Icons
css/base.css      Farbpalette „Flutlicht“ (CSS-Variablen), Schriften, Bausteine
css/style.css     Layout
js/main.js        Oberfläche: Spieler, Teams, Spielplan, Tabelle, Uhr, Teilen
js/logic.js       reine Logik: faire Teams, Jeder-gegen-jeden, Felder, Tabelle, Teilen-Format
js/audio.js       WebAudio-Synth (Triller, Hupe, Klicks)
js/ui.js          DOM-Helfer, Dialoge mit Fokusfalle, Toasts
js/store.js       Speicher (localStorage, Präfix anpfiff:)
tests/            Logik-Tests (node --test)
```

## Tests

```bash
npm test
```

Browser-Smoke-Test (spielt die wichtigsten Abläufe auf Desktop und Handy durch und schlägt bei Konsolenfehlern fehl):

```bash
npm i --no-save playwright && npx playwright install chromium
python3 -m http.server 8080 &
node tools/smoke.mjs http://localhost:8080/
```

Mit `?debug` in der URL stellt die Seite einen kleinen Test-Hook bereit (`window.__anpfiff`), sonst ändert sich nichts.

## GitHub Pages

Einmalig unter **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)`** aktivieren. Die Hub-Seite [peppigminze.com](https://peppigminze.com) findet das Projekt danach automatisch (Vorschaubild: `preview.png`).
