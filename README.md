# Utrechts Archiefboot

Interactieve tentoonstellingssite over de Oudegracht, met een klein CMS waarmee de locaties en foto's beheerd kunnen worden zonder te coderen.

Planning: https://trello.com/b/NH8xaBEE/utrechts-archiefboot

## Website en CMS starten

De site laadt de inhoud uit `data/locaties.json` en moet daarom via een (lokale) server draaien. Er zijn geen npm-pakketten nodig; Node.js 18 of nieuwer is genoeg.

```bash
node server.js
```

- Website: http://localhost:8080/
- CMS: http://localhost:8080/admin/

Bij de eerste start maakt de server `cms.config.json` aan met een willekeurig wachtwoord. Dat wachtwoord wordt één keer in de terminal getoond. In het bestand staat daarna alleen een hash (met salt), nooit het wachtwoord zelf. Een bestaand bestand met een leesbaar wachtwoord wordt bij de start automatisch omgezet. Wijzigen kan met de omgevingsvariabele `CMS_WACHTWOORD` (die heeft voorrang). Een andere poort kies je met `PORT`.

## Draaien met Docker Desktop

Je hebt alleen Docker Desktop nodig; Node.js installeren is niet nodig.

1. Start Docker Desktop.
2. Kopieer `.env.example` naar `.env` en kies een eigen wachtwoord:
   - Windows (PowerShell): `Copy-Item .env.example .env`
   - macOS/Linux: `cp .env.example .env`
3. Start de site:
   ```bash
   docker compose up -d --build
   ```
4. Open http://localhost:8080/ en http://localhost:8080/admin/ (inloggen met het wachtwoord uit `.env`).

Handig om te weten:

- `data/locaties.json` en `assets/uploads/` blijven in je projectmap staan (bind mounts). Wat je in het CMS opslaat, zie je dus direct terug in de map en andersom.
- Draait er al iets op poort 8080 (bijvoorbeeld `node server.js`), stop dat of zet `APP_PORT=8081` in `.env`.
- Logs bekijken: `docker compose logs -f`. Stoppen: `docker compose down`.
- Na een wijziging in de code: `docker compose up -d --build`.
- Publiceer je de site op een server, zet dan een reverse proxy met HTTPS ervoor (die `X-Forwarded-Proto: https` doorgeeft). De container zelf luistert gewoon op poort 8080.

## CMS gebruiken

1. Open `/admin/` en log in met het wachtwoord.
2. Kies links een locatie of voeg een nieuwe toe.
3. Rechts pas je de naam, titel, beschrijving, het moment in de film, de positie op de kaart en de foto's aan. Foto's sleep je er niet heen; je kiest ze met "Foto's toevoegen" en ze worden direct geüpload.
4. Klik op **Wijzigingen opslaan**. Daarna ziet de website de aanpassing direct na verversen.

Wijzigingen komen in `data/locaties.json`; nieuwe foto's in `assets/uploads/`. Verwijderde uploads worden pas van de schijf gehaald nadat je hebt opgeslagen en als ze nergens meer gebruikt worden.

## Publiceren

- Draai de site op een host met Node.js 18+ of achter een reverse proxy.
- Zorg dat `data/` en `assets/uploads/` schrijfbaar zijn voor de server.
- Gebruik bij een publieke site HTTPS (bijvoorbeeld via een reverse proxy die `X-Forwarded-Proto: https` meestuurt). Dan krijgt het sessiecookie automatisch `Secure` en stuurt de server HSTS mee. Het cookie is altijd HttpOnly en SameSite=Lax.
- De server stuurt standaard beschermende headers mee (CSP, X-Frame-Options, nosniff, Referrer-Policy).
- Uploads worden gecontroleerd op bestandstype en op de eerste bytes, zodat een neppe `.jpg` geweigerd wordt.
- Maak regelmatig een backup van `data/locaties.json` en `assets/uploads/`.
- `cms.config.json` staat in `.gitignore`; zet in productie liever `PORT` en `CMS_WACHTWOORD` als omgevingsvariabelen.

## Bestanden

- `index.html`, `css/`, `js/`, `data/`, `assets/` — de website
- `server.js` — statische server en CMS-API (geen externe pakketten)
- `admin/` — het beheerpaneel in HUA-huisstijl
