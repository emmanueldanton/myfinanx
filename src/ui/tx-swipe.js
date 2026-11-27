// ═══ Actions d'une ligne de transaction : glisser vers la gauche ou toucher les trois points ═══
// Les deux gestes révèlent les mêmes boutons « Modifier » et « Supprimer » derrière la ligne.

export const ACTIONS_W = 168;   // largeur des deux boutons révélés (2 × 84 px)
const LOCK = 8;                 // déplacement minimal avant de décider horizontal ou vertical

export function clampOffset(x) { return Math.max(-ACTIONS_W, Math.min(0, x)); }

// Position finale décidée au lâcher : il suffit de parcourir 40 % du chemin pour ouvrir comme pour refermer
export function shouldOpen(wasOpen, dx) {
  const final = clampOffset((wasOpen ? -ACTIONS_W : 0) + dx);
  return final <= -ACTIONS_W * (wasOpen ? 0.6 : 0.4);
}

let _open = null;   // .txw actuellement ouverte

function _setOpen(w, open) {
  if (!w) return;
  w.classList.toggle('open', open);
  const row = w.querySelector('.txi');
  if (row) row.style.transform = '';
  w.querySelectorAll('.txa button').forEach(b => { b.tabIndex = open ? 0 : -1; });
  w.querySelector('.txa')?.setAttribute('aria-hidden', open ? 'false' : 'true');
  w.querySelector('.txmore')?.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) { if (_open && _open !== w) _setOpen(_open, false); _open = w; }
  else if (_open === w) _open = null;
}

export function closeOpenRow() { if (_open) _setOpen(_open, false); }

export function initTxSwipe(list, { onEdit, onDelete }) {
  if (!list || list.dataset.swipe) return;
  list.dataset.swipe = '1';

  let t = null;          // geste en cours
  let suppressClick = false;

  list.addEventListener('touchstart', e => {
    const w = e.target.closest('.txw');
    if (!w || e.target.closest('.txa')) { t = null; return; }
    const p = e.touches[0];
    t = { w, x0: p.clientX, y0: p.clientY, dir: null, wasOpen: w.classList.contains('open'), dx: 0 };
  }, { passive: true });

  list.addEventListener('touchmove', e => {
    if (!t) return;
    const p = e.touches[0];
    const dx = p.clientX - t.x0, dy = p.clientY - t.y0;
    if (!t.dir) {
      if (Math.abs(dx) < LOCK && Math.abs(dy) < LOCK) return;
      t.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
      if (t.dir === 'h') { t.w.classList.add('dragging'); if (_open && _open !== t.w) _setOpen(_open, false); }
    }
    if (t.dir !== 'h') return;
    e.preventDefault();
    t.dx = dx;
    t.w.querySelector('.txi').style.transform = `translateX(${clampOffset((t.wasOpen ? -ACTIONS_W : 0) + dx)}px)`;
  }, { passive: false });

  const end = () => {
    if (!t) return;
    if (t.dir === 'h') {
      t.w.classList.remove('dragging');
      _setOpen(t.w, shouldOpen(t.wasOpen, t.dx));
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 350);
    }
    t = null;
  };
  list.addEventListener('touchend', end);
  list.addEventListener('touchcancel', end);

  list.addEventListener('click', e => {
    if (suppressClick) { e.stopPropagation(); return; }
    const w = e.target.closest('.txw');
    if (!w) return;
    const id = w.dataset.id;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'more') { _setOpen(w, !w.classList.contains('open')); return; }
    if (act === 'edit') { _setOpen(w, false); onEdit(id); return; }
    if (act === 'del')  { _setOpen(w, false); onDelete(id); return; }
    // Toucher une ligne : referme d'abord une ligne ouverte, sinon ouvre la fiche
    if (_open) { closeOpenRow(); return; }
    onEdit(id);
  });

  list.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeOpenRow(); return; }
    if (e.key === 'Enter' && e.target.classList.contains('txi')) onEdit(e.target.closest('.txw').dataset.id);
  });

  // Toucher ailleurs dans l'application referme la ligne ouverte
  document.addEventListener('click', e => { if (_open && !_open.contains(e.target)) closeOpenRow(); }, true);
}
