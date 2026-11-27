// ═══ Actions d'une ligne ou d'une carte : glisser vers la gauche ou toucher les trois points ═══
// Sert aux dépenses, aux revenus, aux postes du budget et aux objectifs.
// Balisage attendu :
//   .swr[data-id]                 enveloppe
//     .swr-acts > button[data-act="edit"|"del"]   actions cachées derrière
//     .swr-front                  la ligne visible, qui glisse
//       button.swr-more[data-act="more"]          les trois points

export const ACTIONS_W = 168;   // largeur par défaut des deux boutons révélés (2 × 84 px)
const LOCK = 8;                 // déplacement minimal avant de décider horizontal ou vertical
const GHOST_MS = 350;           // un glissement est suivi d'un faux « clic » qu'on ignore

export function clampOffset(x, w = ACTIONS_W) { return Math.max(-w, Math.min(0, x)); }

// Au lâcher : il suffit de parcourir 40 % du chemin pour ouvrir comme pour refermer
export function shouldOpen(wasOpen, dx, w = ACTIONS_W) {
  const final = clampOffset((wasOpen ? -w : 0) + dx, w);
  return final <= -w * (wasOpen ? 0.6 : 0.4);
}

let _open = null;        // .swr actuellement ouverte (une seule dans toute l'application)
let _ghost = null;       // { front, until } : faux clic à ignorer après un glissement

function _current() {
  if (_open && !_open.isConnected) _open = null;   // la liste a été redessinée entre-temps
  return _open;
}

// Largeur réellement révélée : celle des boutons, sans la marge qui passe sous l'arrondi d'une carte
function _width(w) {
  const a = w.querySelector('.swr-acts');
  if (!a) return ACTIONS_W;
  return (a.offsetWidth - (parseFloat(getComputedStyle(a).paddingLeft) || 0)) || ACTIONS_W;
}

function _setOpen(w, open) {
  if (!w) return;
  const cur = _current();
  if (open && cur && cur !== w) _setOpen(cur, false);
  w.classList.toggle('open', open);
  const front = w.querySelector('.swr-front');
  if (front) front.style.transform = open ? `translateX(${-_width(w)}px)` : '';
  w.querySelectorAll('.swr-acts button').forEach(b => { b.tabIndex = open ? 0 : -1; });
  w.querySelector('.swr-acts')?.setAttribute('aria-hidden', open ? 'false' : 'true');
  w.querySelector('.swr-more')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) _open = w; else if (_open === w) _open = null;
}

export function closeOpenRow() { const cur = _current(); if (cur) _setOpen(cur, false); }

// Toucher en dehors de la ligne ouverte la referme. Si ce toucher tombe sur une autre
// ligne, il ne fait que refermer : on l'arrête avant qu'il n'ouvre une fiche.
let _docBound = false;
function _bindDocument() {
  if (_docBound) return;
  _docBound = true;
  document.addEventListener('click', e => {
    const cur = _current();
    if (!cur || cur.contains(e.target)) return;
    closeOpenRow();
    if (e.target.closest('.swr') && !e.target.closest('[data-act]')) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeOpenRow(); });
}

export function initRowSwipe(container, { onOpen, onEdit, onDelete }) {
  if (!container || container.dataset.swipe) return;
  container.dataset.swipe = '1';
  _bindDocument();

  let t = null;   // geste en cours

  container.addEventListener('touchstart', e => {
    const w = e.target.closest('.swr');
    if (!w || e.target.closest('.swr-acts')) { t = null; return; }
    const p = e.touches[0];
    t = { w, x0: p.clientX, y0: p.clientY, dir: null, wasOpen: w.classList.contains('open'), dx: 0, W: _width(w) };
  }, { passive: true });

  container.addEventListener('touchmove', e => {
    if (!t) return;
    const p = e.touches[0];
    const dx = p.clientX - t.x0, dy = p.clientY - t.y0;
    if (!t.dir) {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
      // Vertical, ou vers la droite sur une ligne fermée : on laisse le navigateur faire
      if (Math.abs(dy) >= Math.abs(dx) || (!t.wasOpen && dx > 0)) { t = null; return; }
      t.dir = 'h';
      t.w.classList.add('dragging');
      const cur = _current();
      if (cur && cur !== t.w) _setOpen(cur, false);
    }
    if (e.cancelable) e.preventDefault();
    t.dx = dx;
    t.w.querySelector('.swr-front').style.transform = `translateX(${clampOffset((t.wasOpen ? -t.W : 0) + dx, t.W)}px)`;
  }, { passive: false });

  const end = () => {
    if (!t) return;
    if (t.dir === 'h') {
      t.w.classList.remove('dragging');
      _setOpen(t.w, shouldOpen(t.wasOpen, t.dx, t.W));
      _ghost = { front: t.w.querySelector('.swr-front'), until: Date.now() + GHOST_MS };
    }
    t = null;
  };
  container.addEventListener('touchend', end);
  container.addEventListener('touchcancel', end);

  container.addEventListener('click', e => {
    const w = e.target.closest('.swr');
    if (!w || !container.contains(w)) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    // Seul le faux clic qui suit un glissement est ignoré, jamais un vrai toucher sur une action
    if (!act && _ghost && Date.now() < _ghost.until && _ghost.front.contains(e.target)) { _ghost = null; return; }
    const id = w.dataset.id;
    if (act === 'more') {
      const opening = !w.classList.contains('open');
      _setOpen(w, opening);
      if (opening) w.querySelector('.swr-acts button')?.focus({ preventScroll: true });
      return;
    }
    if (act === 'edit') { _setOpen(w, false); onEdit(id, w); return; }
    if (act === 'del')  { _setOpen(w, false); onDelete(id, w); return; }
    if (w.classList.contains('open')) { _setOpen(w, false); return; }
    onOpen(id, w);
  });

  container.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList.contains('swr-front')) {
      e.preventDefault();
      onOpen(e.target.closest('.swr').dataset.id, e.target.closest('.swr'));
    }
  });
}

// Morceaux de balisage partagés par les listes
const ED_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const DL_ICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';

export const SWR_ACTS = `<div class="swr-acts" aria-hidden="true">
  <button type="button" class="swr-ed" data-act="edit" tabindex="-1">${ED_ICO}Modifier</button>
  <button type="button" class="swr-dl" data-act="del" tabindex="-1">${DL_ICO}Supprimer</button>
</div>`;

export const SWR_MORE = '<button type="button" class="swr-more" data-act="more" aria-label="Actions" aria-expanded="false"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg></button>';
