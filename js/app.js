/**
 * app.js — Hoofdapplicatie coördinator
 */
document.addEventListener('DOMContentLoaded', () => {
  console.log('Utrechts Archiefboot applicatie gestart.');

  // Initialiseer videomanager (Fase 1)
  if (typeof VideoManager !== 'undefined') {
    VideoManager.init();
  }

  // Initialiseer kaart & info managers (placeholders voor vervolgfases)
  if (typeof KaartManager !== 'undefined') {
    KaartManager.init();
  }
  if (typeof InfoManager !== 'undefined') {
    InfoManager.init();
  }
});
