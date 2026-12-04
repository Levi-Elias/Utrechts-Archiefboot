/**
 * infopaneel.js — Module voor informatiepaneel, fotogalerij / slideshow en zoom lightbox
 */
const InfoManager = {
  locaties: [],
  huidigeLocatieIndex: 0,
  galleryOffset: 0,
  maxVisibleThumbs: 3,

  // DOM elementen
  elTitle: null,
  elDesc: null,
  elStep: null,
  elGallery: null,
  btnGalleryPrev: null,
  btnGalleryNext: null,

  // Lightbox elementen
  modal: null,
  modalImg: null,
  modalCaption: null,

  async init() {
    this.elTitle = document.getElementById('info-title');
    this.elDesc = document.getElementById('info-desc');
    this.elStep = document.getElementById('info-step');
    this.elGallery = document.getElementById('media-gallery');
    this.btnGalleryPrev = document.getElementById('gallery-prev');
    this.btnGalleryNext = document.getElementById('gallery-next');

    this.modal = document.getElementById('image-modal');
    this.modalImg = document.getElementById('modal-img');
    this.modalCaption = document.getElementById('modal-caption');

    this.bindEvents();

    try {
      const resp = await fetch('data/locaties.json');
      if (resp.ok) {
        this.locaties = await resp.json();
        this.renderLocatie(0);
      }
    } catch (e) {
      console.warn('Kon locaties.json niet inladen via fetch:', e);
    }
  },

  bindEvents() {
    // Slideshow knopjes
    if (this.btnGalleryPrev) {
      this.btnGalleryPrev.addEventListener('click', (e) => {
        e.stopPropagation();
        this.slideGallery(-1);
      });
    }
    if (this.btnGalleryNext) {
      this.btnGalleryNext.addEventListener('click', (e) => {
        e.stopPropagation();
        this.slideGallery(1);
      });
    }

    // Modal sluiten bij klik
    if (this.modal) {
      this.modal.addEventListener('click', () => {
        this.closeModal();
      });
    }

    // Sluiten met Escape toets
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.closeModal();
    });

    // Luister naar custom video event
    window.addEventListener('select-location', (e) => {
      if (e.detail && typeof e.detail.index === 'number') {
        this.renderLocatie(e.detail.index);
      }
    });
  },

  renderLocatie(index) {
    if (!this.locaties || !this.locaties[index]) return;
    this.huidigeLocatieIndex = index;
    this.galleryOffset = 0;
    const loc = this.locaties[index];

    if (this.elStep) this.elStep.textContent = `Locatie ${index + 1} van ${this.locaties.length}`;
    if (this.elTitle) this.elTitle.textContent = loc.titel || loc.naam;
    if (this.elDesc) this.elDesc.textContent = loc.beschrijving || '';

    this.renderGallery(loc.afbeeldingen || []);
  },

  renderGallery(afbeeldingen) {
    if (!this.elGallery) return;
    this.elGallery.innerHTML = '';

    const totaal = afbeeldingen.length;
    const hasSlideshow = totaal > this.maxVisibleThumbs;

    // Toon / verberg navigatieknoppen
    if (this.btnGalleryPrev) {
      this.btnGalleryPrev.style.display = hasSlideshow ? 'flex' : 'none';
      this.btnGalleryPrev.style.opacity = this.galleryOffset > 0 ? '1' : '0.35';
    }
    if (this.btnGalleryNext) {
      this.btnGalleryNext.style.display = hasSlideshow ? 'flex' : 'none';
      this.btnGalleryNext.style.opacity = (this.galleryOffset + this.maxVisibleThumbs < totaal) ? '1' : '0.35';
    }

    // Bepaal zichtbare subset
    const zichtbaar = hasSlideshow 
      ? afbeeldingen.slice(this.galleryOffset, this.galleryOffset + this.maxVisibleThumbs)
      : afbeeldingen;

    zichtbaar.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'gallery-thumb-card';
      card.title = 'Tik om foto te vergroten';

      const zoom = document.createElement('span');
      zoom.className = 'zoom-hint';
      zoom.textContent = '🔍 zoom';

      const img = document.createElement('img');
      img.src = item.bestand;
      img.alt = item.bijschrift || 'Archieffoto';
      img.loading = 'lazy';

      const cap = document.createElement('div');
      cap.className = 'thumb-caption';
      cap.textContent = item.bijschrift || item.bron || 'Archiefbeeld';

      card.appendChild(zoom);
      card.appendChild(img);
      card.appendChild(cap);

      // Klikgedrag: open groter in modal
      card.addEventListener('click', () => {
        const huidigeLocatie = this.locaties[this.huidigeLocatieIndex];
        this.openModal(item.bestand, item.bijschrift || (huidigeLocatie && huidigeLocatie.naam));
      });

      this.elGallery.appendChild(card);
    });
  },

  slideGallery(dir) {
    const loc = this.locaties[this.huidigeLocatieIndex];
    if (!loc || !loc.afbeeldingen) return;
    const maxOffset = Math.max(0, loc.afbeeldingen.length - this.maxVisibleThumbs);
    this.galleryOffset = Math.max(0, Math.min(maxOffset, this.galleryOffset + dir));
    this.renderGallery(loc.afbeeldingen);
  },

  openModal(src, caption) {
    if (!this.modal || !this.modalImg) return;
    this.modalImg.src = src;
    if (this.modalCaption) this.modalCaption.textContent = caption || '';
    this.modal.classList.add('active');
    this.modal.setAttribute('aria-hidden', 'false');
  },

  closeModal() {
    if (!this.modal) return;
    this.modal.classList.remove('active');
    this.modal.setAttribute('aria-hidden', 'true');
  }
};
