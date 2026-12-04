'use strict';

/*
 * cms.js — beheerpaneel voor de Utrechts Archiefboot
 * Leest en schrijft dezelfde data/locaties.json als de website.
 */
(() => {
  const CENTRUM = [52.0903, 5.1204];
  const BRON_STANDAARD = 'Het Utrechts Archief';

  const state = {
    locaties: [],
    actief: null,
    vuil: false,
    opslaanBezig: false,
    uploadBezig: false,
    laatstOpgeslagen: null,
    verwijderdeUploads: new Set(),
    kaart: null,
    marker: null
  };

  const dom = {};
  let meldingTimer = null;
  let bevestigResolve = null;

  document.addEventListener('DOMContentLoaded', start);

  function start() {
    verzamelDom();
    koppelEvents();
    controleerSessie();
  }

  function $(id) {
    return document.getElementById(id);
  }

  function verzamelDom() {
    dom.laadScherm = $('laad-scherm');
    dom.loginScherm = $('login-scherm');
    dom.loginForm = $('login-form');
    dom.wachtwoord = $('wachtwoord');
    dom.loginFout = $('login-fout');
    dom.loginKnop = $('login-knop');

    dom.cmsScherm = $('cms-scherm');
    dom.uitlogKnop = $('btn-uitloggen');
    dom.nieuweKnop = $('btn-nieuwe-locatie');
    dom.lijst = $('locatie-lijst');

    dom.editorLeeg = $('editor-leeg');
    dom.form = $('locatie-form');
    dom.status = $('opslaan-status');
    dom.opslaanKnop = $('btn-opslaan');

    dom.fotoLijst = $('foto-lijst');
    dom.fotoInput = $('foto-input');
    dom.uploadLabel = $('upload-label');

    dom.melding = $('melding');
    dom.bevestigModal = $('bevestig-modal');
    dom.bevestigTitel = $('bevestig-titel');
    dom.bevestigTekst = $('bevestig-tekst');
    dom.bevestigJa = $('bevestig-ja');
    dom.bevestigNee = $('bevestig-nee');

    dom.velden = {
      naam: dom.form.elements.naam,
      titel: dom.form.elements.titel,
      beschrijving: dom.form.elements.beschrijving,
      videoTijd: dom.form.elements.videoTijd,
      latitude: dom.form.elements.latitude,
      longitude: dom.form.elements.longitude
    };
  }

  function koppelEvents() {
    dom.loginForm.addEventListener('submit', inloggen);
    dom.uitlogKnop.addEventListener('click', uitloggen);
    dom.nieuweKnop.addEventListener('click', nieuweLocatie);
    dom.lijst.addEventListener('click', verwerkLijstKlik);

    dom.form.addEventListener('submit', (event) => {
      event.preventDefault();
      bewaar();
    });
    dom.form.addEventListener('input', verwerkFormInput);
    dom.form.addEventListener('change', verwerkFormChange);

    dom.fotoLijst.addEventListener('click', verwerkFotoKlik);
    dom.fotoLijst.addEventListener('input', verwerkFotoInput);
    dom.fotoInput.addEventListener('change', verwerkBestandskeuze);

    dom.bevestigJa.addEventListener('click', () => sluitBevestig(true));
    dom.bevestigNee.addEventListener('click', () => sluitBevestig(false));
    dom.bevestigModal.addEventListener('click', (event) => {
      if (event.target === dom.bevestigModal) sluitBevestig(false);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !dom.bevestigModal.hidden) {
        sluitBevestig(false);
      }
    });

    window.addEventListener('beforeunload', (event) => {
      if (state.vuil) {
        event.preventDefault();
        event.returnValue = '';
      }
    });
  }

  /* -------------------------------------------------------------------------
     Sessie en laden
     ------------------------------------------------------------------------- */

  async function controleerSessie() {
    try {
      const resp = await fetch('/api/sessie', { cache: 'no-store' });
      const data = await resp.json();
      if (data.ingelogd) {
        await toonCms();
      } else {
        toonLogin();
      }
    } catch {
      toonLogin('Kon geen verbinding maken met de server.');
    } finally {
      dom.laadScherm.hidden = true;
    }
  }

  async function inloggen(event) {
    event.preventDefault();
    const wachtwoord = dom.wachtwoord.value;
    if (!wachtwoord) return;

    dom.loginKnop.disabled = true;
    verbergLoginFout();

    try {
      const resp = await fetch('/api/inloggen', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ wachtwoord })
      });
      const data = await resp.json().catch(() => ({}));

      if (!resp.ok) {
        toonLoginFout(data.fout || 'Inloggen is mislukt.');
        dom.wachtwoord.select();
        return;
      }

      dom.loginForm.reset();
      await toonCms();
    } catch {
      toonLoginFout('Kon geen verbinding maken met de server.');
    } finally {
      dom.loginKnop.disabled = false;
    }
  }

  async function uitloggen() {
    if (state.vuil) {
      const bevestigd = await bevestig(
        'Uitloggen',
        'Er zijn niet-opgeslagen wijzigingen. Weet je zeker dat je wilt uitloggen?',
        'Uitloggen'
      );
      if (!bevestigd) return;
    }

    try {
      await fetch('/api/uitloggen', { method: 'POST' });
    } catch {
      // De sessie verloopt vanzelf; dit is niet blokkerend.
    }

    state.locaties = [];
    state.actief = null;
    state.vuil = false;
    state.laatstOpgeslagen = null;
    state.verwijderdeUploads.clear();
    dom.loginForm.reset();
    verbergLoginFout();
    toonLogin();
  }

  function toonLogin(bericht) {
    dom.cmsScherm.hidden = true;
    dom.loginScherm.hidden = false;
    dom.uitlogKnop.hidden = true;

    if (bericht) {
      toonLoginFout(bericht);
    } else {
      verbergLoginFout();
    }

    setTimeout(() => dom.wachtwoord.focus(), 50);
  }

  function toonLoginFout(tekst) {
    dom.loginFout.textContent = tekst;
    dom.loginFout.hidden = false;
  }

  function verbergLoginFout() {
    dom.loginFout.hidden = true;
    dom.loginFout.textContent = '';
  }

  async function toonCms() {
    dom.loginScherm.hidden = true;
    dom.laadScherm.hidden = true;
    dom.cmsScherm.hidden = false;
    dom.uitlogKnop.hidden = false;

    if (!state.locaties.length) {
      await laadLocaties();
      return;
    }

    renderLijst();
    if (state.actief !== null && state.locaties[state.actief]) {
      selecteer(state.actief);
    } else if (state.locaties.length) {
      selecteer(0);
    } else {
      toonLeegEditor();
    }
  }

  async function laadLocaties() {
    try {
      const resp = await fetch('/api/locaties', { cache: 'no-store' });
      if (!resp.ok) throw new Error('Kon de inhoud niet laden.');
      const data = await resp.json();
      if (!Array.isArray(data)) throw new Error('Onverwacht antwoord van de server.');

      state.locaties = data;
      state.vuil = false;
      renderLijst();

      if (state.locaties.length) {
        selecteer(0);
      } else {
        toonLeegEditor();
      }
    } catch (err) {
      toonMelding(err.message || 'Kon de inhoud niet laden.', 'fout');
      toonLogin('Kon de inhoud niet laden. Log opnieuw in.');
    }
  }

  /* -------------------------------------------------------------------------
     Locatielijst
     ------------------------------------------------------------------------- */

  function renderLijst() {
    dom.lijst.innerHTML = '';

    if (!state.locaties.length) {
      const leeg = document.createElement('li');
      leeg.className = 'lijst-leeg';
      leeg.textContent = 'Nog geen locaties. Voeg de eerste toe.';
      dom.lijst.appendChild(leeg);
      return;
    }

    state.locaties.forEach((loc, index) => {
      dom.lijst.appendChild(maakLijstItem(loc, index));
    });
  }

  function maakLijstItem(loc, index) {
    const li = document.createElement('li');
    li.className = 'locatie-item' + (index === state.actief ? ' actief' : '');
    li.dataset.index = String(index);

    const kies = document.createElement('button');
    kies.type = 'button';
    kies.className = 'locatie-kies';
    kies.dataset.actie = 'kies';

    const eersteFoto = (loc.afbeeldingen || [])[0];
    if (eersteFoto) {
      const img = document.createElement('img');
      img.className = 'locatie-foto';
      img.src = '../' + eersteFoto.bestand;
      img.alt = '';
      img.loading = 'lazy';
      kies.appendChild(img);
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'locatie-foto-placeholder';
      kies.appendChild(placeholder);
    }

    const badge = document.createElement('span');
    badge.className = 'locatie-badge';
    badge.textContent = nummerVan(loc, index);

    const namen = document.createElement('span');
    namen.className = 'locatie-namen';

    const kop = document.createElement('span');
    kop.className = 'locatie-kop';
    kop.textContent = loc.naam || 'Naamloze locatie';

    const sub = document.createElement('span');
    sub.className = 'locatie-sub';
    const aantal = (loc.afbeeldingen || []).length;
    sub.textContent = aantal === 0 ? 'geen foto’s' : aantal === 1 ? '1 foto' : `${aantal} foto’s`;

    namen.append(kop, sub);
    kies.append(badge, namen);

    const acties = document.createElement('span');
    acties.className = 'locatie-acties';

    const omhoog = maakActieknop('omhoog', '▲', 'Naar boven verplaatsen');
    omhoog.disabled = index === 0;

    const omlaag = maakActieknop('omlaag', '▼', 'Naar beneden verplaatsen');
    omlaag.disabled = index === state.locaties.length - 1;

    const verwijder = maakActieknop('verwijder', '×', 'Locatie verwijderen');
    verwijder.classList.add('verwijder');

    acties.append(omhoog, omlaag, verwijder);
    li.append(kies, acties);
    return li;
  }

  function maakActieknop(actie, tekst, titel) {
    const knop = document.createElement('button');
    knop.type = 'button';
    knop.className = 'actieknop';
    knop.dataset.actie = actie;
    knop.title = titel;
    knop.setAttribute('aria-label', titel);
    knop.textContent = tekst;
    return knop;
  }

  function verwerkLijstKlik(event) {
    const knop = event.target.closest('[data-actie]');
    if (!knop) return;

    const item = knop.closest('.locatie-item');
    if (!item) return;

    const index = Number(item.dataset.index);
    const actie = knop.dataset.actie;

    if (actie === 'kies') selecteer(index);
    else if (actie === 'omhoog') verplaats(index, -1);
    else if (actie === 'omlaag') verplaats(index, 1);
    else if (actie === 'verwijder') verwijderLocatie(index);
  }

  function selecteer(index) {
    if (index < 0 || index >= state.locaties.length) return;
    state.actief = index;
    renderLijst();
    dom.editorLeeg.hidden = true;
    dom.form.hidden = false;
    vulFormulier();
  }

  function nieuweLocatie() {
    const nummer = state.locaties.length + 1;
    state.locaties.push({
      id: 'locatie-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
      naam: 'Nieuwe locatie',
      latitude: CENTRUM[0],
      longitude: CENTRUM[1],
      videoTijd: 0,
      titel: `${nummer}. Nieuwe locatie`,
      beschrijving: '',
      afbeeldingen: []
    });

    markeerGewijzigd();
    renderLijst();
    selecteer(state.locaties.length - 1);
    dom.velden.naam.focus();
    dom.velden.naam.select();
  }

  function verplaats(index, richting) {
    const doel = index + richting;
    if (doel < 0 || doel >= state.locaties.length) return;

    const [item] = state.locaties.splice(index, 1);
    state.locaties.splice(doel, 0, item);

    if (state.actief === index) state.actief = doel;
    else if (state.actief === doel) state.actief = index;

    markeerGewijzigd();
    renderLijst();
  }

  async function verwijderLocatie(index) {
    if (state.locaties.length <= 1) {
      toonMelding('Er moet minstens één locatie blijven.', 'fout');
      return;
    }

    const loc = state.locaties[index];
    const bevestigd = await bevestig(
      'Locatie verwijderen',
      `Weet je zeker dat je “${loc.naam}” en de bijbehorende foto’s uit de route wilt verwijderen?`,
      'Verwijderen'
    );
    if (!bevestigd) return;

    const overige = state.locaties.filter((_, i) => i !== index);
    for (const foto of loc.afbeeldingen || []) {
      const nogGebruikt = overige.some((andere) => andere.afbeeldingen.some((afb) => afb.bestand === foto.bestand));
      if (!nogGebruikt && foto.bestand.startsWith('assets/uploads/')) {
        state.verwijderdeUploads.add(foto.bestand);
      }
    }

    state.locaties.splice(index, 1);
    state.actief = Math.min(index, state.locaties.length - 1);
    markeerGewijzigd();
    selecteer(state.actief);
  }

  function toonLeegEditor() {
    state.actief = null;
    dom.form.hidden = true;
    dom.editorLeeg.hidden = false;
    renderLijst();
  }

  /* -------------------------------------------------------------------------
     Formulier
     ------------------------------------------------------------------------- */

  function vulFormulier() {
    const loc = state.locaties[state.actief];
    if (!loc) {
      toonLeegEditor();
      return;
    }

    dom.velden.naam.value = loc.naam;
    dom.velden.titel.value = loc.titel;
    dom.velden.beschrijving.value = loc.beschrijving;
    dom.velden.videoTijd.value = secondeNaarLabel(loc.videoTijd || 0);
    dom.velden.latitude.value = loc.latitude;
    dom.velden.longitude.value = loc.longitude;

    renderFotos();
    initialiseerKaart();

    setTimeout(() => {
      if (!state.kaart) return;
      state.kaart.invalidateSize();
      werkKaartBij(false);
    }, 60);

    werkStatusBij();
  }

  function verwerkFormInput(event) {
    const veld = event.target;
    if (!veld.name || state.actief === null) return;
    const loc = state.locaties[state.actief];
    if (!loc) return;

    if (veld.name === 'naam') {
      loc.naam = veld.value;
      renderLijst();
      markeerGewijzigd();
    } else if (veld.name === 'titel') {
      loc.titel = veld.value;
      renderLijst();
      markeerGewijzigd();
    } else if (veld.name === 'beschrijving') {
      loc.beschrijving = veld.value;
      markeerGewijzigd();
    }
  }

  function verwerkFormChange(event) {
    const veld = event.target;
    if (!veld.name || state.actief === null) return;
    const loc = state.locaties[state.actief];
    if (!loc) return;

    if (veld.name === 'videoTijd') {
      const seconden = parseerTijd(veld.value);
      if (seconden === null) {
        veld.value = secondeNaarLabel(loc.videoTijd);
        toonMelding('Gebruik mm:ss, bijvoorbeeld 01:25.', 'fout');
        return;
      }
      loc.videoTijd = seconden;
      veld.value = secondeNaarLabel(seconden);
      markeerGewijzigd();
      return;
    }

    if (veld.name === 'latitude' || veld.name === 'longitude') {
      const waarde = Number(String(veld.value).replace(',', '.'));
      const min = veld.name === 'latitude' ? -90 : -180;
      const max = veld.name === 'latitude' ? 90 : 180;

      if (!Number.isFinite(waarde) || waarde < min || waarde > max) {
        veld.value = loc[veld.name];
        toonMelding('Ongeldige coördinaat.', 'fout');
        return;
      }

      loc[veld.name] = waarde;
      werkKaartBij(true);
      markeerGewijzigd();
    }
  }

  function commitVelden() {
    if (state.actief === null) return null;
    const loc = state.locaties[state.actief];
    if (!loc) return null;

    loc.naam = dom.velden.naam.value.trim();
    loc.titel = dom.velden.titel.value.trim();
    loc.beschrijving = dom.velden.beschrijving.value.trim();

    const seconden = parseerTijd(dom.velden.videoTijd.value);
    if (seconden === null) {
      dom.velden.videoTijd.focus();
      return 'Gebruik bij “Moment in de film” mm:ss, bijvoorbeeld 01:25.';
    }
    loc.videoTijd = seconden;
    dom.velden.videoTijd.value = secondeNaarLabel(seconden);

    const lat = Number(String(dom.velden.latitude.value).replace(',', '.'));
    const lng = Number(String(dom.velden.longitude.value).replace(',', '.'));

    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      dom.velden.latitude.focus();
      return 'De breedtegraad is ongeldig.';
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      dom.velden.longitude.focus();
      return 'De lengtegraad is ongeldig.';
    }

    loc.latitude = lat;
    loc.longitude = lng;
    return null;
  }

  function valideer() {
    for (let i = 0; i < state.locaties.length; i++) {
      const loc = state.locaties[i];
      if (!String(loc.naam || '').trim()) {
        return { index: i, veld: 'naam', bericht: `Locatie ${i + 1} heeft nog geen naam.` };
      }
      if (!String(loc.titel || '').trim()) {
        return { index: i, veld: 'titel', bericht: `Locatie ${i + 1} heeft nog geen titel.` };
      }
      if (!Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) {
        return { index: i, veld: 'latitude', bericht: `De coördinaten van “${loc.naam}” zijn ongeldig.` };
      }
    }
    return null;
  }

  async function bewaar() {
    if (state.opslaanBezig) return;

    const commitFout = commitVelden();
    if (commitFout) {
      toonMelding(commitFout, 'fout');
      return;
    }

    for (const loc of state.locaties) {
      loc.naam = String(loc.naam || '').trim();
      loc.titel = String(loc.titel || '').trim();
      loc.beschrijving = String(loc.beschrijving || '').trim();
      for (const afb of loc.afbeeldingen || []) {
        afb.bijschrift = String(afb.bijschrift || '').trim();
        afb.bron = String(afb.bron || '').trim();
      }
    }

    const fout = valideer();
    if (fout) {
      selecteer(fout.index);
      const veld = dom.velden[fout.veld];
      if (veld) veld.focus();
      toonMelding(fout.bericht, 'fout');
      return;
    }

    state.opslaanBezig = true;
    werkStatusBij();
    dom.opslaanKnop.disabled = true;

    try {
      const resp = await fetch('/api/locaties', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state.locaties)
      });

      if (resp.status === 401) {
        toonLogin('Je sessie is verlopen. Log opnieuw in en sla daarna opnieuw op.');
        return;
      }

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data.fout || 'Opslaan is mislukt.');
      }

      state.vuil = false;
      state.laatstOpgeslagen = new Date();

      if (state.actief !== null) {
        dom.velden.naam.value = state.locaties[state.actief].naam;
        dom.velden.titel.value = state.locaties[state.actief].titel;
        dom.velden.beschrijving.value = state.locaties[state.actief].beschrijving;
      }
      renderLijst();

      toonMelding('Wijzigingen opgeslagen.');
      await verwerkVerwijderdeUploads();
    } catch (err) {
      toonMelding(err.message || 'Opslaan is mislukt.', 'fout');
    } finally {
      state.opslaanBezig = false;
      dom.opslaanKnop.disabled = false;
      werkStatusBij();
    }
  }

  function markeerGewijzigd() {
    if (state.vuil) return;
    state.vuil = true;
    werkStatusBij();
  }

  function werkStatusBij() {
    dom.status.classList.remove('nadruk');

    if (state.opslaanBezig) {
      dom.status.textContent = 'Bezig met opslaan…';
      dom.status.classList.add('nadruk');
      return;
    }

    if (state.vuil) {
      dom.status.textContent = 'Niet-opgeslagen wijzigingen';
      dom.status.classList.add('nadruk');
      return;
    }

    dom.status.textContent = state.laatstOpgeslagen
      ? `Opgeslagen om ${tijdLabel(state.laatstOpgeslagen)}`
      : 'Alle wijzigingen opgeslagen';
  }

  async function verwerkVerwijderdeUploads() {
    const paden = Array.from(state.verwijderdeUploads);
    state.verwijderdeUploads.clear();

    for (const pad of paden) {
      try {
        await fetch(`/api/upload?bestand=${encodeURIComponent(pad)}`, { method: 'DELETE' });
      } catch {
        // Het bestand blijft dan staan; dat is niet schadelijk.
      }
    }
  }

  /* -------------------------------------------------------------------------
     Foto's
     ------------------------------------------------------------------------- */

  function renderFotos() {
    const loc = state.locaties[state.actief];
    dom.fotoLijst.innerHTML = '';

    if (!loc || !(loc.afbeeldingen || []).length) {
      const leeg = document.createElement('p');
      leeg.className = 'foto-leeg';
      leeg.textContent = 'Nog geen foto’s bij deze locatie.';
      dom.fotoLijst.appendChild(leeg);
      return;
    }

    loc.afbeeldingen.forEach((foto, index) => {
      const kaart = document.createElement('div');
      kaart.className = 'foto-kaart';
      kaart.dataset.index = String(index);

      const beeld = document.createElement('div');
      beeld.className = 'foto-beeld';

      const img = document.createElement('img');
      img.src = '../' + foto.bestand;
      img.alt = foto.bijschrift || 'Foto';
      img.loading = 'lazy';

      const nummer = document.createElement('span');
      nummer.className = 'foto-nr';
      nummer.textContent = String(index + 1);

      beeld.append(img, nummer);

      const bijschrift = maakFotoVeld('Bijschrift', foto.bijschrift, 'bijschrift');
      const bron = maakFotoVeld('Bron', foto.bron, 'bron');

      const acties = document.createElement('div');
      acties.className = 'foto-acties';

      const links = maakFotoKnop('links', '←', 'Naar links', index === 0);
      const rechts = maakFotoKnop('rechts', '→', 'Naar rechts', index === loc.afbeeldingen.length - 1);
      const verwijder = maakFotoKnop('verwijder', 'Verwijderen', 'Foto verwijderen', false, 'gevaar');

      acties.append(links, rechts, verwijder);
      kaart.append(beeld, bijschrift, bron, acties);
      dom.fotoLijst.appendChild(kaart);
    });
  }

  function maakFotoVeld(labelTekst, waarde, veldnaam) {
    const label = document.createElement('label');
    label.className = 'foto-veld';

    const span = document.createElement('span');
    span.textContent = labelTekst;

    const input = document.createElement('input');
    input.type = 'text';
    input.value = waarde || '';
    input.dataset.veld = veldnaam;
    input.maxLength = 300;

    label.append(span, input);
    return label;
  }

  function maakFotoKnop(actie, tekst, titel, uitgeschakeld, extraClass) {
    const knop = document.createElement('button');
    knop.type = 'button';
    knop.className = 'foto-knop' + (extraClass ? ' ' + extraClass : '');
    knop.dataset.actie = actie;
    knop.title = titel;
    knop.setAttribute('aria-label', titel);
    knop.textContent = tekst;
    knop.disabled = Boolean(uitgeschakeld);
    return knop;
  }

  function verwerkFotoKlik(event) {
    const knop = event.target.closest('button[data-actie]');
    if (!knop) return;

    const kaart = knop.closest('.foto-kaart');
    if (!kaart) return;

    const index = Number(kaart.dataset.index);
    const actie = knop.dataset.actie;

    if (actie === 'links') verplaatsFoto(index, -1);
    else if (actie === 'rechts') verplaatsFoto(index, 1);
    else if (actie === 'verwijder') verwijderFoto(index);
  }

  function verwerkFotoInput(event) {
    const input = event.target.closest('input[data-veld]');
    if (!input || state.actief === null) return;

    const kaart = input.closest('.foto-kaart');
    if (!kaart) return;

    const loc = state.locaties[state.actief];
    const foto = loc && loc.afbeeldingen[Number(kaart.dataset.index)];
    if (!foto) return;

    foto[input.dataset.veld] = input.value;
    markeerGewijzigd();
  }

  function verplaatsFoto(index, richting) {
    if (state.actief === null) return;
    const loc = state.locaties[state.actief];
    if (!loc) return;

    const doel = index + richting;
    if (doel < 0 || doel >= loc.afbeeldingen.length) return;

    const [foto] = loc.afbeeldingen.splice(index, 1);
    loc.afbeeldingen.splice(doel, 0, foto);

    markeerGewijzigd();
    renderFotos();
  }

  async function verwijderFoto(index) {
    if (state.actief === null) return;
    const loc = state.locaties[state.actief];
    if (!loc || !loc.afbeeldingen[index]) return;

    const foto = loc.afbeeldingen[index];
    const bevestigd = await bevestig(
      'Foto verwijderen',
      'Deze foto wordt uit deze locatie verwijderd. De website gebruikt hem daarna niet meer.',
      'Verwijderen'
    );
    if (!bevestigd) return;

    loc.afbeeldingen.splice(index, 1);

    const nogGebruikt = state.locaties.some((andere) => andere.afbeeldingen.some((afb) => afb.bestand === foto.bestand));
    if (!nogGebruikt && foto.bestand.startsWith('assets/uploads/')) {
      state.verwijderdeUploads.add(foto.bestand);
    }

    markeerGewijzigd();
    renderFotos();
    renderLijst();
  }

  async function verwerkBestandskeuze() {
    if (state.uploadBezig || state.actief === null) return;

    const bestanden = Array.from(dom.fotoInput.files || []);
    dom.fotoInput.value = '';
    if (!bestanden.length) return;

    const doelIndex = state.actief;
    state.uploadBezig = true;
    dom.uploadLabel.textContent = 'Bezig met uploaden…';
    let toegevoegd = 0;

    try {
      for (const bestand of bestanden) {
        const loc = state.locaties[doelIndex];
        if (!loc) break;

        if (!bestand.type || !bestand.type.startsWith('image/')) {
          toonMelding(`${bestand.name} is geen afbeelding.`, 'fout');
          continue;
        }

        if (bestand.size > 20 * 1024 * 1024) {
          toonMelding(`${bestand.name} is groter dan 20 MB.`, 'fout');
          continue;
        }

        toonMelding(`Uploaden: ${bestand.name}…`);

        try {
          const resp = await fetch(`/api/upload?naam=${encodeURIComponent(bestand.name)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: bestand
          });

          if (resp.status === 401) {
            toonLogin('Je sessie is verlopen. Log opnieuw in en probeer het nog eens.');
            return;
          }

          const data = await resp.json().catch(() => ({}));
          if (!resp.ok || !data.bestand) {
            throw new Error(data.fout || 'Uploaden is mislukt.');
          }

          loc.afbeeldingen.push({
            bestand: data.bestand,
            bijschrift: bestand.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '),
            bron: BRON_STANDAARD
          });

          state.verwijderdeUploads.delete(data.bestand);
          toegevoegd += 1;
          markeerGewijzigd();
          renderFotos();
          renderLijst();
        } catch (err) {
          toonMelding(`${bestand.name}: ${err.message}`, 'fout');
        }
      }

      if (toegevoegd > 0) {
        toonMelding(`${toegevoegd === 1 ? 'Foto toegevoegd' : toegevoegd + ' foto’s toegevoegd'}. Vergeet niet op te slaan.`);
      }
    } finally {
      state.uploadBezig = false;
      dom.uploadLabel.textContent = 'Foto’s toevoegen';
    }
  }

  /* -------------------------------------------------------------------------
     Kaart
     ------------------------------------------------------------------------- */

  function initialiseerKaart() {
    const container = $('mini-kaart');
    if (!container || state.kaart) return;

    if (typeof L === 'undefined') {
      container.textContent = 'Kaart kon niet worden geladen.';
      return;
    }

    state.kaart = L.map(container, {
      zoomControl: true
    }).setView(CENTRUM, 16);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      minZoom: 12,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    }).addTo(state.kaart);

    state.marker = L.circleMarker(CENTRUM, {
      radius: 9,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#bb9d00',
      fillOpacity: 1
    }).addTo(state.kaart);

    state.kaart.on('click', (event) => {
      if (state.actief === null) return;
      const loc = state.locaties[state.actief];
      if (!loc) return;

      loc.latitude = Math.round(event.latlng.lat * 100000) / 100000;
      loc.longitude = Math.round(event.latlng.lng * 100000) / 100000;
      dom.velden.latitude.value = loc.latitude;
      dom.velden.longitude.value = loc.longitude;

      werkKaartBij(false);
      markeerGewijzigd();
    });
  }

  function werkKaartBij(pan) {
    if (!state.kaart || !state.marker || state.actief === null) return;
    const loc = state.locaties[state.actief];
    if (!loc || !Number.isFinite(loc.latitude) || !Number.isFinite(loc.longitude)) return;

    const coord = [loc.latitude, loc.longitude];
    state.marker.setLatLng(coord);

    if (pan) {
      state.kaart.panTo(coord);
    } else {
      state.kaart.setView(coord, Math.max(state.kaart.getZoom() || 16, 16), { animate: false });
    }
  }

  /* -------------------------------------------------------------------------
     Bevestigen en meldingen
     ------------------------------------------------------------------------- */

  function bevestig(titel, tekst, knopTekst) {
    dom.bevestigTitel.textContent = titel;
    dom.bevestigTekst.textContent = tekst;
    dom.bevestigJa.textContent = knopTekst || 'Verwijderen';
    dom.bevestigModal.hidden = false;
    setTimeout(() => dom.bevestigJa.focus(), 20);

    return new Promise((resolve) => {
      bevestigResolve = resolve;
    });
  }

  function sluitBevestig(waarde) {
    if (!bevestigResolve) return;
    dom.bevestigModal.hidden = true;
    const resolve = bevestigResolve;
    bevestigResolve = null;
    resolve(waarde);
  }

  function toonMelding(tekst, soort) {
    dom.melding.textContent = tekst;
    dom.melding.className = 'melding' + (soort ? ' ' + soort : '');
    dom.melding.hidden = false;

    clearTimeout(meldingTimer);
    meldingTimer = setTimeout(() => {
      dom.melding.hidden = true;
    }, soort === 'fout' ? 6000 : 3500);
  }

  /* -------------------------------------------------------------------------
     Hulpjes
     ------------------------------------------------------------------------- */

  function nummerVan(loc, index) {
    const match = String(loc.titel || '').match(/^\s*(\d+[a-zA-Z]?)/);
    return match ? match[1] : String(index + 1);
  }

  function secondeNaarLabel(seconden) {
    const totaal = Math.max(0, Math.floor(Number(seconden) || 0));
    const minuten = Math.floor(totaal / 60);
    const rest = totaal % 60;
    return `${String(minuten).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
  }

  function parseerTijd(tekst) {
    const invoer = String(tekst || '').trim();
    if (/^\d{1,4}$/.test(invoer)) return Number(invoer);

    const match = invoer.match(/^(\d{1,3}):([0-5]?\d)$/);
    if (match) return Number(match[1]) * 60 + Number(match[2]);

    return null;
  }

  function tijdLabel(datum) {
    return datum.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  }
})();
