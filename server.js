#!/usr/bin/env node
/**
 * Utrechts Archiefboot — mini-CMS
 * Statische server + beheer-API voor de tentoonstellingssite.
 * Start met: node server.js (alleen Node.js 18+, geen pakketten nodig).
 */
'use strict';

const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const ROOT = __dirname;
const DATA_BESTAND = path.join(ROOT, 'data', 'locaties.json');
const UPLOAD_MAP = path.join(ROOT, 'assets', 'uploads');
const CONFIG_BESTAND = path.join(ROOT, 'cms.config.json');

const SESSIE_DUUR_MS = 12 * 60 * 60 * 1000;
const MAX_LOGIN_POGINGEN = 5;
const LOGIN_BLOK_MS = 60 * 1000;
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const TOEGESTANE_EXTENSIES = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8'
};

/* ---------------------------------------------------------------------------
   Configuratie
   --------------------------------------------------------------------------- */

function genereerWachtwoord() {
  return crypto.randomBytes(9).toString('base64url');
}

// Zet een wachtwoord om naar een hash met een eigen salt.
// Het wachtwoord zelf wordt dus nooit in het bestand bewaard.
function maakWachtwoordHash(wachtwoord) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(wachtwoord), salt, 64).toString('hex');
  return salt + ':' + hash;
}

function laadConfig() {
  const envWachtwoord = process.env.CMS_WACHTWOORD || '';
  let cfg = null;

  if (!fs.existsSync(CONFIG_BESTAND)) {
    // Eerste start: maak een nieuw bestand met alleen een hash.
    const wachtwoord = envWachtwoord || genereerWachtwoord();
    cfg = { poort: 8080, wachtwoordHash: maakWachtwoordHash(wachtwoord) };
    fs.writeFileSync(CONFIG_BESTAND, JSON.stringify(cfg, null, 2) + '\n', 'utf8');

    console.log('');
    console.log('  Eerste start: cms.config.json aangemaakt.');
    if (envWachtwoord) {
      console.log('  Wachtwoord ingesteld via CMS_WACHTWOORD.');
    } else {
      console.log(`  Wachtwoord voor het CMS: ${wachtwoord}`);
    }
    console.log('  (Het wachtwoord wordt alleen als hash opgeslagen.)');
    console.log('');
  } else {
    try {
      cfg = JSON.parse(fs.readFileSync(CONFIG_BESTAND, 'utf8'));
    } catch {
      console.error('cms.config.json is ongeldig. Herstel of verwijder het bestand en start opnieuw.');
      process.exit(1);
    }

    // Oud bestand met een leesbaar wachtwoord: meteen omzetten naar een hash.
    if (!cfg.wachtwoordHash && cfg.wachtwoord) {
      cfg.wachtwoordHash = maakWachtwoordHash(cfg.wachtwoord);
      delete cfg.wachtwoord;
      fs.writeFileSync(CONFIG_BESTAND, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
      console.log('  Wachtwoord in cms.config.json omgezet naar een hash.');
    }
  }

  const wachtwoordHash = envWachtwoord ? maakWachtwoordHash(envWachtwoord) : cfg.wachtwoordHash;
  if (!wachtwoordHash) {
    console.error('Geen CMS-wachtwoord ingesteld. Verwijder cms.config.json of zet CMS_WACHTWOORD.');
    process.exit(1);
  }

  return {
    poort: Number(process.env.PORT || cfg.poort || 8080),
    wachtwoordHash
  };
}

const config = laadConfig();

/* ---------------------------------------------------------------------------
   Sessies en inlogbeveiliging
   --------------------------------------------------------------------------- */

const sessies = new Map();
const loginPogingen = new Map();

function ipVan(req) {
  return req.socket.remoteAddress || 'onbekend';
}

// Komt de bezoeker via HTTPS binnen? Lokaal niet, maar achter
// een reverse proxy (Caddy/nginx) zie je dat aan x-forwarded-proto.
function isHttps(req) {
  return Boolean(req.socket.encrypted) || req.headers['x-forwarded-proto'] === 'https';
}

// Bouw de sessiecookie. Bij HTTPS zetten we er "Secure" bij,
// zodat de browser hem alleen via HTTPS verstuurt.
function maakSessieCookie(req, token, maxAgeSeconden) {
  const delen = [
    'cms_sessie=' + token,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + maxAgeSeconden
  ];
  if (isHttps(req)) delen.push('Secure');
  return delen.join('; ');
}

// Deze headers beschermen de site tegen veelvoorkomende aanvallen.
// De kaart gebruikt tegels van OpenStreetMap, die staan daarom in img-src.
function zetVeiligheidsHeaders(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; " +
      "img-src 'self' data: https://*.tile.openstreetmap.org; " +
      "style-src 'self' 'unsafe-inline'; " +
      "script-src 'self'; " +
      "media-src 'self'; " +
      "font-src 'self'; " +
      "connect-src 'self'; " +
      "frame-ancestors 'none'; " +
      "base-uri 'self'; " +
      "form-action 'self'; " +
      "object-src 'none'"
  );

  // HSTS alleen als de site echt via HTTPS draait.
  if (isHttps(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

function maakSessie() {
  const token = crypto.randomBytes(24).toString('base64url');
  sessies.set(token, Date.now() + SESSIE_DUUR_MS);
  return token;
}

function leesCookies(header) {
  const resultaat = {};
  if (!header) return resultaat;
  for (const deel of header.split(';')) {
    const idx = deel.indexOf('=');
    if (idx === -1) continue;
    const naam = deel.slice(0, idx).trim();
    try {
      resultaat[naam] = decodeURIComponent(deel.slice(idx + 1).trim());
    } catch {
      resultaat[naam] = '';
    }
  }
  return resultaat;
}

function sessieToken(req) {
  return leesCookies(req.headers.cookie).cms_sessie || '';
}

function isIngelogd(req) {
  const token = sessieToken(req);
  if (!token) return false;
  const verloopt = sessies.get(token);
  if (!verloopt) return false;
  if (Date.now() > verloopt) {
    sessies.delete(token);
    return false;
  }
  return true;
}

// Controleer het ingevulde wachtwoord met de opgeslagen hash.
function wachtwoordKlopt(invoer) {
  const delen = String(config.wachtwoordHash).split(':');
  const salt = delen[0];
  const opgeslagen = Buffer.from(delen[1] || '', 'hex');
  if (!salt || opgeslagen.length === 0) return false;

  const berekend = crypto.scryptSync(String(invoer), salt, 64);
  if (berekend.length !== opgeslagen.length) return false;
  return crypto.timingSafeEqual(berekend, opgeslagen);
}

function isGeblokkeerd(ip) {
  const staat = loginPogingen.get(ip);
  return Boolean(staat && staat.geblokkeerdTot && Date.now() < staat.geblokkeerdTot);
}

function registreerMislukking(ip) {
  const staat = loginPogingen.get(ip) || { aantal: 0, geblokkeerdTot: 0 };
  staat.aantal += 1;
  if (staat.aantal >= MAX_LOGIN_POGINGEN) {
    staat.geblokkeerdTot = Date.now() + LOGIN_BLOK_MS;
    staat.aantal = 0;
  }
  loginPogingen.set(ip, staat);
}

function zelfdeOorsprong(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

/* ---------------------------------------------------------------------------
   Hulpjes
   --------------------------------------------------------------------------- */

function stuurJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

function stuurTekst(res, status, tekst) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(tekst);
}

function leesBody(req, max) {
  return new Promise((resolve, reject) => {
    const delen = [];
    let grootte = 0;
    let teGroot = false;

    req.on('data', (chunk) => {
      if (teGroot) return;
      grootte += chunk.length;
      if (grootte > max) {
        teGroot = true;
        req.pause();
        reject(Object.assign(new Error('Aanvraag is te groot.'), { code: 'TE_GROOT' }));
        return;
      }
      delen.push(chunk);
    });
    req.on('end', () => {
      if (!teGroot) resolve(Buffer.concat(delen));
    });
    req.on('error', (err) => {
      if (!teGroot) reject(err);
    });
  });
}

async function leesJson(req, max) {
  const buf = await leesBody(req, max);
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return null;
  }
}

function veiligeBestandsnaam(naam) {
  const ext = path.extname(String(naam)).toLowerCase();
  if (!TOEGESTANE_EXTENSIES.has(ext)) return null;

  const basis = path.basename(String(naam), path.extname(String(naam)))
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'foto';

  return { basis, ext };
}

// Controleer of het bestand écht een afbeelding is door naar de eerste
// bytes te kijken. Zo kan iemand geen script verstoppen in een .jpg-bestand.
function isEchteAfbeelding(buffer, ext) {
  if (buffer.length < 12) return false;

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isGif =
    buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38;
  const isWebp =
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50;

  if (ext === '.jpg' || ext === '.jpeg') return isJpeg;
  if (ext === '.png') return isPng;
  if (ext === '.gif') return isGif;
  if (ext === '.webp') return isWebp;
  return false;
}

function valideerLocaties(locaties) {
  if (!Array.isArray(locaties)) {
    return { fout: 'De inhoud moet een lijst met locaties zijn.' };
  }

  const ids = new Set();
  const schoon = [];

  for (let i = 0; i < locaties.length; i++) {
    const loc = locaties[i];
    const nr = i + 1;

    if (!loc || typeof loc !== 'object' || Array.isArray(loc)) {
      return { fout: `Locatie ${nr} is ongeldig.` };
    }

    const id = typeof loc.id === 'string' ? loc.id.trim() : '';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      return { fout: `Locatie ${nr} heeft een ongeldig id.` };
    }
    if (ids.has(id)) {
      return { fout: `Id "${id}" komt dubbel voor.` };
    }
    ids.add(id);

    const naam = typeof loc.naam === 'string' ? loc.naam.trim() : '';
    if (!naam) return { fout: `Locatie ${nr} mist een naam.` };

    const titel = typeof loc.titel === 'string' ? loc.titel.trim() : '';
    if (!titel) return { fout: `Locatie ${nr} mist een titel.` };

    const beschrijving = typeof loc.beschrijving === 'string' ? loc.beschrijving.trim() : '';

    if (typeof loc.latitude !== 'number' || !Number.isFinite(loc.latitude) || loc.latitude < -90 || loc.latitude > 90) {
      return { fout: `De breedtegraad van "${naam}" is ongeldig.` };
    }
    if (typeof loc.longitude !== 'number' || !Number.isFinite(loc.longitude) || loc.longitude < -180 || loc.longitude > 180) {
      return { fout: `De lengtegraad van "${naam}" is ongeldig.` };
    }

    const videoTijd = typeof loc.videoTijd === 'number' && Number.isFinite(loc.videoTijd) && loc.videoTijd >= 0 ? loc.videoTijd : 0;

    const afbeeldingen = Array.isArray(loc.afbeeldingen) ? loc.afbeeldingen : [];
    const schoneAfbeeldingen = [];
    for (const afb of afbeeldingen) {
      if (!afb || typeof afb !== 'object') {
        return { fout: `Een foto van "${naam}" is ongeldig.` };
      }
      const bestand = typeof afb.bestand === 'string' ? afb.bestand.trim() : '';
      if (!/^assets\/[A-Za-z0-9._\/-]+$/.test(bestand) || bestand.includes('..')) {
        return { fout: `Een fotopad van "${naam}" is ongeldig.` };
      }
      schoneAfbeeldingen.push({
        bestand,
        bijschrift: typeof afb.bijschrift === 'string' ? afb.bijschrift.trim() : '',
        bron: typeof afb.bron === 'string' ? afb.bron.trim() : ''
      });
    }

    schoon.push({ id, naam, latitude: loc.latitude, longitude: loc.longitude, videoTijd, titel, beschrijving, afbeeldingen: schoneAfbeeldingen });
  }

  return { schoon };
}

async function schrijfLocaties(locaties) {
  const json = JSON.stringify(locaties, null, 2) + '\n';
  const tijdelijk = DATA_BESTAND + '.tmp';
  await fsp.writeFile(tijdelijk, json, 'utf8');
  await fsp.rename(tijdelijk, DATA_BESTAND);
}

/* ---------------------------------------------------------------------------
   API
   --------------------------------------------------------------------------- */

async function inloggen(req, res) {
  if (!zelfdeOorsprong(req)) return stuurJson(res, 403, { fout: 'Ongeldige oorsprong.' });

  const ip = ipVan(req);
  if (isGeblokkeerd(ip)) {
    return stuurJson(res, 429, { fout: 'Te veel pogingen. Probeer het over een minuut opnieuw.' });
  }

  let data = null;
  try {
    data = await leesJson(req, 10 * 1024);
  } catch {
    return stuurJson(res, 413, { fout: 'Aanvraag is te groot.' });
  }

  if (!data || !wachtwoordKlopt(data.wachtwoord)) {
    registreerMislukking(ip);
    return stuurJson(res, 401, { fout: 'Onjuist wachtwoord.' });
  }

  loginPogingen.delete(ip);
  const token = maakSessie();
  res.setHeader('Set-Cookie', maakSessieCookie(req, token, Math.floor(SESSIE_DUUR_MS / 1000)));
  return stuurJson(res, 200, { ingelogd: true });
}

function uitloggen(req, res) {
  const token = sessieToken(req);
  if (token) sessies.delete(token);
  res.setHeader('Set-Cookie', maakSessieCookie(req, '', 0));
  return stuurJson(res, 200, { uitgelogd: true });
}

async function haalLocaties(req, res) {
  try {
    const inhoud = await fsp.readFile(DATA_BESTAND, 'utf8');
    return stuurJson(res, 200, JSON.parse(inhoud));
  } catch (err) {
    console.error('Kon data/locaties.json niet lezen:', err);
    return stuurJson(res, 500, { fout: 'Kon de inhoud niet laden.' });
  }
}

async function bewaarLocaties(req, res) {
  if (!isIngelogd(req)) return stuurJson(res, 401, { fout: 'Je bent niet ingelogd.' });
  if (!zelfdeOorsprong(req)) return stuurJson(res, 403, { fout: 'Ongeldige oorsprong.' });

  let data;
  try {
    data = await leesJson(req, MAX_JSON_BYTES);
  } catch (err) {
    if (err.code === 'TE_GROOT') return stuurJson(res, 413, { fout: 'De inhoud is te groot.' });
    throw err;
  }

  const resultaat = valideerLocaties(data);
  if (resultaat.fout) return stuurJson(res, 400, { fout: resultaat.fout });

  try {
    await schrijfLocaties(resultaat.schoon);
  } catch (err) {
    console.error('Kon data/locaties.json niet schrijven:', err);
    return stuurJson(res, 500, { fout: 'Opslaan is mislukt.' });
  }

  return stuurJson(res, 200, { opgeslagen: true, aantalLocaties: resultaat.schoon.length });
}

async function uploadFoto(req, res, url) {
  if (!isIngelogd(req)) return stuurJson(res, 401, { fout: 'Je bent niet ingelogd.' });
  if (!zelfdeOorsprong(req)) return stuurJson(res, 403, { fout: 'Ongeldige oorsprong.' });

  const info = veiligeBestandsnaam(url.searchParams.get('naam') || '');
  if (!info) {
    return stuurJson(res, 400, { fout: 'Alleen JPG-, PNG-, WEBP- of GIF-afbeeldingen zijn toegestaan.' });
  }

  let buffer;
  try {
    buffer = await leesBody(req, MAX_UPLOAD_BYTES);
  } catch (err) {
    if (err.code === 'TE_GROOT') return stuurJson(res, 413, { fout: 'Het bestand is te groot (max 20 MB).' });
    throw err;
  }

  if (!buffer.length) return stuurJson(res, 400, { fout: 'Het bestand is leeg.' });

  if (!isEchteAfbeelding(buffer, info.ext)) {
    return stuurJson(res, 400, { fout: 'Dit bestand is geen echte afbeelding. Gebruik JPG, PNG, WEBP of GIF.' });
  }

  await fsp.mkdir(UPLOAD_MAP, { recursive: true });

  let bestandsnaam = '';
  for (let n = 0; n < 1000; n++) {
    bestandsnaam = `${info.basis}${n ? '-' + n : ''}${info.ext}`;
    if (!fs.existsSync(path.join(UPLOAD_MAP, bestandsnaam))) break;
  }

  await fsp.writeFile(path.join(UPLOAD_MAP, bestandsnaam), buffer);
  return stuurJson(res, 201, { bestand: 'assets/uploads/' + bestandsnaam });
}

async function verwijderFoto(req, res, url) {
  if (!isIngelogd(req)) return stuurJson(res, 401, { fout: 'Je bent niet ingelogd.' });
  if (!zelfdeOorsprong(req)) return stuurJson(res, 403, { fout: 'Ongeldige oorsprong.' });

  const invoer = url.searchParams.get('bestand') || '';
  if (!invoer.startsWith('assets/uploads/')) {
    return stuurJson(res, 400, { fout: 'Alleen foto\'s in assets/uploads kunnen worden verwijderd.' });
  }

  const genormaliseerd = path.posix.normalize(invoer);
  if (!genormaliseerd.startsWith('assets/uploads/') || genormaliseerd.includes('..')) {
    return stuurJson(res, 400, { fout: 'Ongeldig fotopad.' });
  }

  const absoluut = path.resolve(ROOT, genormaliseerd);
  if (!absoluut.startsWith(UPLOAD_MAP + path.sep)) {
    return stuurJson(res, 400, { fout: 'Ongeldig fotopad.' });
  }

  try {
    const locaties = JSON.parse(await fsp.readFile(DATA_BESTAND, 'utf8'));
    const inGebruik = locaties.some((loc) => (loc.afbeeldingen || []).some((afb) => afb.bestand === genormaliseerd));
    if (inGebruik) {
      return stuurJson(res, 409, { fout: 'Deze afbeelding wordt nog gebruikt door de website.' });
    }
  } catch {
    // Als het databestand niet leesbaar is, verwijderen we niets.
    return stuurJson(res, 500, { fout: 'Kon niet controleren of de afbeelding nog in gebruik is.' });
  }

  try {
    await fsp.unlink(absoluut);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Kon afbeelding niet verwijderen:', err);
      return stuurJson(res, 500, { fout: 'Verwijderen is mislukt.' });
    }
  }

  return stuurJson(res, 200, { verwijderd: true });
}

async function verwerkApi(req, res, url) {
  const route = `${req.method} ${url.pathname}`;

  if (route === 'POST /api/inloggen') return inloggen(req, res);
  if (route === 'POST /api/uitloggen') return uitloggen(req, res);
  if (route === 'GET /api/sessie') return stuurJson(res, 200, { ingelogd: isIngelogd(req) });
  if (route === 'GET /api/locaties') return haalLocaties(req, res);
  if (route === 'PUT /api/locaties') return bewaarLocaties(req, res);
  if (route === 'POST /api/upload') return uploadFoto(req, res, url);
  if (route === 'DELETE /api/upload') return verwijderFoto(req, res, url);

  return stuurJson(res, 404, { fout: 'Onbekend API-pad.' });
}

/* ---------------------------------------------------------------------------
   Statische bestanden
   --------------------------------------------------------------------------- */

async function serveerBestand(req, res, padnaam) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }

  let uriPad = padnaam === '/' ? '/index.html' : padnaam;
  if (uriPad === '/admin') {
    res.writeHead(301, { Location: '/admin/' });
    res.end();
    return;
  }
  if (uriPad.endsWith('/')) uriPad += 'index.html';

  let gedecodeerd;
  try {
    gedecodeerd = decodeURIComponent(uriPad);
  } catch {
    return stuurTekst(res, 400, 'Ongeldige URL.');
  }

  if (gedecodeerd.includes('\0')) return stuurTekst(res, 400, 'Ongeldige URL.');

  const volledigPad = path.resolve(ROOT, '.' + gedecodeerd);
  if (volledigPad !== ROOT && !volledigPad.startsWith(ROOT + path.sep)) {
    return stuurTekst(res, 403, 'Verboden.');
  }

  const relatief = path.relative(ROOT, volledigPad).split(path.sep);
  if (relatief.some((deel) => deel === '.git' || deel === 'node_modules' || deel.startsWith('.'))) {
    return stuurTekst(res, 403, 'Verboden.');
  }
  if (relatief.length === 1 && relatief[0] === 'cms.config.json') {
    return stuurTekst(res, 403, 'Verboden.');
  }

  let stat;
  try {
    stat = await fsp.stat(volledigPad);
  } catch {
    return stuurTekst(res, 404, 'Niet gevonden.');
  }

  if (stat.isDirectory()) {
    if (!padnaam.endsWith('/')) {
      res.writeHead(301, { Location: padnaam + '/' });
      res.end();
      return;
    }
    return stuurTekst(res, 404, 'Niet gevonden.');
  }

  const ext = path.extname(volledigPad).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cache = ext === '.html' || ext === '.json' ? 'no-store' : 'public, max-age=3600';

  const headers = {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': cache,
    'Accept-Ranges': 'bytes',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  };

  const bereik = req.headers.range;
  if (bereik && /^bytes=\d*-\d*$/.test(bereik)) {
    const [startDeel, eindDeel] = bereik.replace('bytes=', '').split('-');
    let start = startDeel ? parseInt(startDeel, 10) : 0;
    let eind = eindDeel ? parseInt(eindDeel, 10) : stat.size - 1;

    if (Number.isNaN(start) || Number.isNaN(eind) || start > eind || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      res.end();
      return;
    }

    eind = Math.min(eind, stat.size - 1);
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${eind}/${stat.size}`,
      'Content-Length': eind - start + 1
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(volledigPad, { start, end: eind });
    stream.on('error', () => res.destroy());
    stream.pipe(res);
    return;
  }

  res.writeHead(200, headers);

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  const stream = fs.createReadStream(volledigPad);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

/* ---------------------------------------------------------------------------
   Server
   --------------------------------------------------------------------------- */

const server = http.createServer(async (req, res) => {
  try {
    zetVeiligheidsHeaders(req, res);

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (url.pathname.startsWith('/api/')) {
      await verwerkApi(req, res, url);
      return;
    }
    await serveerBestand(req, res, url.pathname);
  } catch (err) {
    console.error('Onverwachte fout:', err);
    if (!res.headersSent) {
      stuurJson(res, 500, { fout: 'Er ging iets mis op de server.' });
    } else {
      res.end();
    }
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Poort ${config.poort} is al in gebruik. Stop het andere programma of kies een andere poort met PORT.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

server.listen(config.poort, () => {
  console.log('');
  console.log('  Utrechts Archiefboot draait.');
  console.log(`  Website : http://localhost:${config.poort}/`);
  console.log(`  CMS     : http://localhost:${config.poort}/admin/`);

  const netwerken = os.networkInterfaces();
  for (const adressen of Object.values(netwerken)) {
    for (const adres of adressen || []) {
      if (adres.family === 'IPv4' && !adres.internal) {
        console.log(`  Netwerk : http://${adres.address}:${config.poort}/admin/`);
      }
    }
  }

  console.log('');
});
