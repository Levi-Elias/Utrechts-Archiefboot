/**
 * kaart.js — Module voor de interactieve Leaflet-kaart en vaarroute langs de Oudegracht
 */
function escapeHtml(tekst) {
  return String(tekst).replace(/[&<>"']/g, (teken) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[teken]));
}

const KaartManager = {
  map: null,
  locaties: [],
  markers: [],
  routeLine: null,
  huidigeIndex: 0,

  async init() {
    const container = document.getElementById('map-container');
    if (!container || typeof L === 'undefined') {
      console.warn('Leaflet niet beschikbaar of map-container ontbreekt');
      return;
    }

    try {
      const resp = await fetch('data/locaties.json');
      if (resp.ok) {
        this.locaties = await resp.json();
      }
    } catch (e) {
      console.warn('Kon locaties.json niet inladen voor de kaart:', e);
    }

    this.initMap();
    this.drawRoute();
    this.createMarkers();
    this.bindEvents();

    // Activeer initieel de eerste locatie (Gaardbrug)
    this.setActiveLocation(0, false);
  },

  initMap() {
    // Kaart centreren op het traject van de Oudegracht (Gaardbrug naar Stadhuisbrug)
    this.map = L.map('map-container', {
      zoomControl: true,
      attributionControl: false,
      scrollWheelZoom: true,
      touchZoom: true
    }).setView([52.0903, 5.1204], 17);

    // OpenStreetMap tegels met subtiele museumstijl
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      minZoom: 15
    }).addTo(this.map);

    // Na container resize herberekenen
    setTimeout(() => {
      if (this.map) this.map.invalidateSize();
    }, 200);
  },

  drawRoute() {
    if (!this.map || !this.locaties || this.locaties.length === 0) return;

    // Coördinaten langs de vaarroute van Gaardbrug naar Stadhuisbrug
    const routeCoords = this.locaties.map(loc => [loc.latitude, loc.longitude]);

    // Okergele stippellijn conform HUA huisstijl
    this.routeLine = L.polyline(routeCoords, {
      color: '#bb9d00',
      weight: 4,
      opacity: 0.85,
      dashArray: '8, 8',
      lineCap: 'round'
    }).addTo(this.map);

    // Zorg dat de gehele route netjes in het kaartvlak past met wat padding
    this.map.fitBounds(this.routeLine.getBounds(), {
      padding: [25, 25]
    });
  },

  createMarkers() {
    if (!this.map || !this.locaties) return;

    this.locaties.forEach((loc, index) => {
      // Bepaal marker label: '1', '1a', '1b', '2', etc.
      const match = loc.titel ? loc.titel.match(/^([0-9]+[a-z]?)/i) : null;
      const labelText = match ? match[1] : `${index + 1}`;

      // Custom HTML DivIcon met nummering en HUA styling
      const customIcon = L.divIcon({
        className: 'hua-map-marker',
        html: `<span>${labelText}</span>`,
        iconSize: [28, 28],
        iconAnchor: [14, 14]
      });

      const marker = L.marker([loc.latitude, loc.longitude], {
        icon: customIcon,
        title: loc.naam
      }).addTo(this.map);

      // Subtiele tooltip bij hover / touch
      marker.bindTooltip(`<strong>${escapeHtml(loc.naam)}</strong>`, {
        className: 'hua-tooltip',
        direction: 'top',
        offset: [0, -14]
      });

      // Klik / touch op marker: selecteer deze locatie
      marker.on('click', () => {
        this.onMarkerClick(index);
      });

      this.markers.push(marker);
    });
  },

  bindEvents() {
    // Synchronisatie-event: wanneer video of knoppen een locatie selecteren
    window.addEventListener('select-location', (e) => {
      if (e.detail && typeof e.detail.index === 'number') {
        this.setActiveLocation(e.detail.index, true);
      }
    });

    // Resize event
    window.addEventListener('resize', () => {
      if (this.map) this.map.invalidateSize();
    });
  },

  onMarkerClick(index) {
    this.setActiveLocation(index, true);

    // Zend signaal uit naar VideoManager en InfoManager
    const loc = this.locaties[index];
    if (loc && typeof loc.videoTijd === 'number' && typeof VideoManager !== 'undefined') {
      VideoManager.seekTo(loc.videoTijd);
    }

    window.dispatchEvent(new CustomEvent('select-location', {
      detail: { index: index, locatie: loc }
    }));
  },

  setActiveLocation(index, panToMarker = true) {
    if (index < 0 || index >= this.locaties.length) return;
    this.huidigeIndex = index;

    // Update marker styling (active class toevoegen/verwijderen)
    this.markers.forEach((m, i) => {
      const el = m.getElement();
      if (el) {
        if (i === index) {
          el.classList.add('active');
        } else {
          el.classList.remove('active');
        }
      }
    });

    // Pan kaart soepel naar de actieve marker
    if (panToMarker && this.map && this.locaties[index]) {
      const loc = this.locaties[index];
      this.map.panTo([loc.latitude, loc.longitude], {
        animate: true,
        duration: 0.6
      });
    }
  }
};
