// ═══ Transactions UI — dépenses + revenus ponctuels (onglet Dépenses) ═══
import { loadRules, saveRules, makeRule, activeRuleFor, generateDue } from '../recurring.js';
import { store }      from '../store.js';
import { bridgeSave } from '../data-bridge.js';
import { uid, esc, parseAmt, fmtDate, catIco, CAT_COLORS, CATS_E, CATS_I, todayISO, focusOnDesktop } from '../utils.js';
import { fmt, fmtInput, fromDisplay, getActiveCurrency } from '../currency.js';
import { showSuccessToast, showUndoToast } from './toast.js';
import { announceCrossing } from './category-toast.js';
import { buildCorpus, frequentExpenses, matchDescriptions, guessCategory } from './expense-intel.js';
import { initTxSwipe } from './tx-swipe.js';

let _txType      = 'expense';
let _getYM       = () => { const n = new Date(); return [n.getFullYear(), n.getMonth()]; };
let _searchQuery = '';
let _filterCat   = '';
let _lastState   = null;
let _catTouched  = false;   // l'utilisateur a choisi la catégorie à la main → ne plus la deviner

// ── Init ──────────────────────────────────────────────────────────

export function initTransactionsUI(getYM) {
  _getYM = getYM;
  window.addTx        = addTx;
  window.delTx        = delTx;
  window.setTxType    = setTxType;
  window.updateCatSel = updateCatSel;
  window.searchTx     = searchTx;
  window.filterTxCat  = filterTxCat;
  // Écran dédié Dépense / Revenu (ajout + édition)
  window.openTxScreen     = openTxScreen;
  window.openTxScreenEdit = openTxScreenEdit;
  window.setTxScreenType  = setTxScreenType;
  window.saveTxScreen     = saveTxScreen;
  window.deleteTxFromScreen = deleteTxFromScreen;

  // Glisser une ligne vers la gauche ou toucher ses trois points : Modifier / Supprimer
  initTxSwipe(document.getElementById('txl'), { onEdit: openTxScreenEdit, onDelete: delTx });

  const txDt = document.getElementById('tx-dt');
  if (txDt && !txDt.value) txDt.value = todayISO();
  updateCatSel();

  // Aide à la saisie (auto-complétion + catégorie devinée) sur l'écran d'ajout
  const descEl = document.getElementById('txs-desc');
  if (descEl) {
    descEl.addEventListener('input', _onDescInput);
    descEl.addEventListener('focus', _onDescInput);
    descEl.addEventListener('blur', () => setTimeout(_hideAutocomplete, 120));
  }
  const catEl = document.getElementById('txs-cat');
  if (catEl) catEl.addEventListener('change', () => { _catTouched = true; });
}

// ── Helpers ───────────────────────────────────────────────────────

function _txs() {
  return store.get('mfx_transactions') || [];
}

function _mutate(txs, { announce = true } = {}) {
  const avant = _txs();
  store.set('mfx_transactions', txs);
  const [Y, M] = _getYM();
  bridgeSave(Y, M);
  // Après les toasts existants : celui du palier les remplace (pas sur une annulation)
  if (!announce) return false;
  return announceCrossing(store.get('mfx_budget') ?? {}, avant, txs, Y, M);
}

function _setText(id, v) {
  const el = document.getElementById(id);
  if (el) el.textContent = v;
}

// ── Render ────────────────────────────────────────────────────────

export function searchTx(q) {
  _searchQuery = q.trim().toLowerCase();
  const inp = document.getElementById('tx-search');
  const clr = document.getElementById('tx-search-clear');
  if (inp) inp.value = q;
  if (clr) clr.style.display = _searchQuery ? '' : 'none';
  if (_lastState) renderExpenses(_lastState);
}

export function filterTxCat(cat) {
  _filterCat = _filterCat === cat ? '' : cat; // toggle
  if (_lastState) renderExpenses(_lastState);
}

function _applyFilters(txs) {
  return txs.filter(t => {
    const matchCat = !_filterCat || t.category === _filterCat;
    const matchQ   = !_searchQuery
      || (t.description || '').toLowerCase().includes(_searchQuery)
      || (t.category    || '').toLowerCase().includes(_searchQuery);
    return matchCat && matchQ;
  });
}

function _renderCatPills(txs) {
  const wrap = document.getElementById('tx-cat-pills');
  if (!wrap) return;
  const cats = [...new Set(txs.map(t => t.category).filter(Boolean))].sort();
  if (!cats.length) { wrap.innerHTML = ''; return; }
  wrap.innerHTML = [
    `<button class="tx-cat-pill${!_filterCat ? ' active' : ''}" onclick="filterTxCat('')">Tous</button>`,
    ...cats.map(c =>
      `<button class="tx-cat-pill${_filterCat === c ? ' active' : ''}" data-cat="${esc(c)}" onclick="filterTxCat(this.dataset.cat)">${esc(c)}</button>`
    ),
  ].join('');
}

export function resetTxFilters() {
  _searchQuery = '';
  _filterCat   = '';
  const inp = document.getElementById('tx-search');
  const clr = document.getElementById('tx-search-clear');
  if (inp) inp.value = '';
  if (clr) clr.style.display = 'none';
}

export function renderExpenses(state) {
  _lastState = state;
  const list = document.getElementById('txl');
  if (!list) return;
  const allTxs     = state?.transactions ?? [];
  const filtered   = _applyFilters(allTxs);
  _renderCatPills(allTxs);

  if (!allTxs.length) {
    list.innerHTML = `<div class="empty"><div class="empty-ico"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg></div>Aucune transaction ce mois-ci.</div>`;
    renderCatBk([]);
    return;
  }
  if (!filtered.length) {
    list.innerHTML = `<div class="empty"><div class="empty-ico"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg></div>Aucun résultat pour ce filtre.</div>`;
    return;
  }
  const rules = loadRules();
  list.innerHTML = filtered.map(t => {
    const isE  = t.type !== 'income';
    const col  = isE ? 'var(--red-l)' : 'var(--green)';
    const ibg  = isE ? 'rgba(196,58,58,.14)' : 'rgba(52,211,153,.12)';
    const sign = isE ? '−' : '+';
    const ico  = catIco(t.category, 14);
    return `<div class="txw" data-id="${esc(t.id)}">
      <div class="txa" aria-hidden="true">
        <button type="button" class="txa-ed" data-act="edit" tabindex="-1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>Modifier</button>
        <button type="button" class="txa-dl" data-act="del" tabindex="-1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>Supprimer</button>
      </div>
      <div class="txi" id="txi-${esc(t.id)}" role="button" tabindex="0"
        aria-label="${esc(t.description || '')}, ${esc(sign + ' ' + fmt(t.amountEUR ?? 0))}">
      <div class="txii" style="background:${ibg};color:${col}">${ico}</div>
      <div class="txif">
        <div class="txid">${esc(t.description || '')}</div>
        <div class="txim">
          <span class="cpill">${esc(t.category || '')}</span>
          <span class="txdt">${fmtDate(t.date)}${activeRuleFor(t, rules) ? ' · Répétée' : ''}</span>
        </div>
      </div>
      <div class="txam" style="color:${col}">${sign} ${fmt(t.amountEUR ?? 0)}</div>
      <button type="button" class="txmore" data-act="more" aria-label="Actions" aria-expanded="false"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg></button>
      </div>
    </div>`;
  }).join('');
  renderCatBk(allTxs.filter(t => t.type !== 'income'));
}

export function renderCatBk(expenses) {
  const div = document.getElementById('cat-bk');
  if (!div) return;
  if (!expenses.length) {
    div.innerHTML = `<div class="empty" style="padding:10px"><div class="empty-ico"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/></svg></div>Aucune dépense ce mois-ci</div>`;
    return;
  }
  const bycat = {};
  expenses.forEach(t => { bycat[t.category] = (bycat[t.category] || 0) + (t.amountEUR ?? 0); });
  const tot = Object.values(bycat).reduce((s, v) => s + v, 0);
  div.innerHTML = Object.entries(bycat).sort((a, b) => b[1] - a[1]).map(([c, a]) => {
    const pct = tot > 0 ? Math.round((a / tot) * 100) : 0;
    const cc  = CAT_COLORS[c] || 'var(--pr)';
    const ico = catIco(c, 16);
    return `<div class="depcat">
      <div class="depcat-ico" style="color:${cc};background:color-mix(in srgb, ${cc} 15%, transparent)">${ico}</div>
      <div class="depcat-main">
        <div class="depcat-top"><span class="depcat-name">${esc(c)}</span><span class="depcat-amt">−${fmt(a)}</span></div>
        <div class="depcat-track"><div class="depcat-fill" style="width:${pct}%;background:${cc}"></div></div>
      </div>
      <div class="depcat-pct">${pct}%</div>
    </div>`;
  }).join('');
}

export function updateTracker(state) {
  const budget       = state?.budget ?? { incomes: [], budgetItems: [] };
  const transactions = state?.transactions ?? [];
  const totalR        = (budget.incomes ?? []).reduce((s, r) => s + r.amountEUR, 0);
  const totalPonctuel = transactions.filter(t => t.type === 'income').reduce((s, t) => s + t.amountEUR, 0);
  const totalIncome   = totalR + totalPonctuel;
  const totalE        = transactions.filter(t => t.type !== 'income').reduce((s, t) => s + t.amountEUR, 0);
  const reste         = totalIncome - totalE;
  _setText('tr-b', fmt(totalIncome));
  _setText('tr-t', fmt(totalE));
  const el = document.getElementById('tr-r');
  if (el) { el.textContent = fmt(Math.abs(reste)); el.style.color = reste >= 0 ? 'var(--green)' : 'var(--red-l)'; }
  const bar = document.getElementById('dep-track-fill');
  if (bar) {
    const pct = totalIncome > 0 ? Math.min(100, Math.round((totalE / totalIncome) * 100)) : (totalE > 0 ? 100 : 0);
    bar.style.width = pct + '%';
  }
}

// ── Form helpers ──────────────────────────────────────────────────

export function setTxType(t) {
  _txType = t;
  document.getElementById('ty-e')?.classList.toggle('on', t === 'expense');
  document.getElementById('ty-i')?.classList.toggle('on', t === 'income');
  updateCatSel();
}

export function updateCatSel() {
  const sel = document.getElementById('tx-c');
  if (!sel) return;
  const cats = _txType === 'expense' ? CATS_E : CATS_I;
  sel.innerHTML = cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
}

// ── Mutations ─────────────────────────────────────────────────────

export function addTx() {
  const desc    = document.getElementById('tx-d').value.trim();
  const cat     = document.getElementById('tx-c').value;
  const dispAmt = parseAmt(document.getElementById('tx-a').value);
  const date    = document.getElementById('tx-dt').value || todayISO();
  if (!desc || !dispAmt || dispAmt <= 0) {
    const a = document.getElementById('tx-a');
    a.style.borderColor = 'var(--red)'; a.style.boxShadow = '0 0 0 3px rgba(196,58,58,.2)';
    setTimeout(() => { a.style.borderColor = ''; a.style.boxShadow = ''; }, 1400);
    return;
  }
  const txs = [..._txs()];   // copie : le store garde l'ancienne liste pour le calcul du palier
  txs.unshift({
    id:          uid(),
    description: desc,
    category:    cat,
    amountEUR:   fromDisplay(dispAmt),
    date,
    type:        _txType,
    curCode:     getActiveCurrency().code,
  });
  document.getElementById('tx-d').value = '';
  document.getElementById('tx-a').value = '';
  if (!_mutate(txs)) showSuccessToast('Transaction ajoutée');
}

export function delTx(id) {
  const txs      = _txs();
  const tx       = txs.find(t => t.id === id);
  if (!tx) return;
  const snapshot = [...txs];
  _mutate(txs.filter(t => t.id !== id));
  // Supprimer une opération répétée n'arrête pas la répétition : on le dit
  const suite = activeRuleFor(tx, loadRules()) ? '. La répétition continue' : '';
  showUndoToast(`"${tx.description}" supprimée${suite}`, () => _mutate(snapshot, { announce: false }));
}

// ── Écran dédié Dépense / Revenu (ajout + édition) ────────────────
let _txScrType = 'expense';
let _txEditId  = null;

// Date proposée : aujourd'hui, ou le même jour dans le mois affiché s'il s'agit d'un autre mois
function _defaultDate() {
  const [Y, M] = _getYM();
  const now = new Date();
  if (Y === now.getFullYear() && M === now.getMonth()) return todayISO();
  const d = Math.min(now.getDate(), new Date(Y, M + 1, 0).getDate());
  return `${Y}-${String(M + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function openTxScreen(type) {
  _txEditId  = null;
  _catTouched = false;
  _txScrType = type === 'income' ? 'income' : 'expense';
  buildCorpus();               // rafraîchit le corpus d'aide à la saisie
  setTxScreenType(_txScrType);
  _setVal('txs-desc', '');
  _setVal('txs-amt', '');
  _setVal('txs-date', _defaultDate());
  _setText('txs-title', _txScrType === 'income' ? 'Nouveau revenu' : 'Nouvelle dépense');
  _setText('txs-save-lbl', 'Ajouter');
  _setSaveIcon('add');
  const del = document.getElementById('txs-del');
  if (del) del.hidden = true;
  const sym = document.getElementById('txs-cur-sym');
  if (sym) sym.textContent = getActiveCurrency().symbol;
  _hideAutocomplete();
  _renderFreqChips();
  window.openScreen?.('screen-tx');
  focusOnDesktop('txs-desc');
}

export function openTxScreenEdit(id) {
  const tx = _txs().find(t => t.id === id);
  if (!tx) return;
  _txEditId  = id;
  _catTouched = true;          // en édition on ne devine pas la catégorie
  _txScrType = tx.type === 'income' ? 'income' : 'expense';
  setTxScreenType(_txScrType, tx.category);
  _setVal('txs-desc', tx.description || '');
  _setVal('txs-amt', tx.amountEUR != null ? fmtInput(tx.amountEUR) : '');
  _setVal('txs-date', tx.date || todayISO());
  _setText('txs-title', 'Modifier la transaction');
  _setText('txs-save-lbl', 'Enregistrer');
  _setSaveIcon('save');
  const del = document.getElementById('txs-del');
  if (del) del.hidden = false;
  const sym = document.getElementById('txs-cur-sym');
  if (sym) sym.textContent = getActiveCurrency().symbol;
  _hideAutocomplete();
  _renderFreqChips();          // masquées en édition
  window.openScreen?.('screen-tx');
}

// ── Aide à la saisie : puces fréquentes, auto-complétion, catégorie devinée ──
function _applyItem(it, setAmount) {
  const desc = document.getElementById('txs-desc');
  const cat  = document.getElementById('txs-cat');
  const amt  = document.getElementById('txs-amt');
  if (desc) desc.value = it.desc;
  if (cat && it.cat && [...cat.options].some(o => o.value === it.cat)) {
    cat.value = it.cat;
    _catTouched = true;
  }
  if (amt && setAmount && it.amount != null) { amt.value = fmtInput(it.amount); window.fitAmount?.(amt); }
  _hideAutocomplete();
  amt?.focus();
}

function _renderFreqChips() {
  const wrap = document.getElementById('txs-freq');
  if (!wrap) return;
  const items = (_txScrType === 'expense' && !_txEditId) ? frequentExpenses(6) : [];
  if (!items.length) { wrap.innerHTML = ''; wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  wrap.innerHTML = '<div class="txs-freq-lbl">Fréquents</div><div class="txs-freq-row"></div>';
  const row = wrap.querySelector('.txs-freq-row');
  items.forEach(it => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'txs-chip';
    b.innerHTML = `<span class="txs-chip-d">${esc(it.desc)}</span><span class="txs-chip-a">${fmt(it.amount)}</span>`;
    b.addEventListener('click', () => _applyItem(it, true));
    row.appendChild(b);
  });
}

function _onDescInput() {
  const desc = document.getElementById('txs-desc');
  if (!desc) return;
  const v = desc.value;
  // Catégorie devinée (tant que l'utilisateur n'y a pas touché)
  if (!_catTouched && _txScrType === 'expense') {
    const g = guessCategory(v);
    const cat = document.getElementById('txs-cat');
    if (g && cat && [...cat.options].some(o => o.value === g)) cat.value = g;
  }
  // Auto-complétion du libellé (dépenses uniquement)
  const ac = document.getElementById('txs-ac');
  if (!ac) return;
  const matches = _txScrType === 'expense' ? matchDescriptions(v, 5) : [];
  if (!matches.length) { _hideAutocomplete(); return; }
  ac.innerHTML = '';
  matches.forEach(m => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'txs-ac-item';
    b.innerHTML = `<span class="txs-ac-d">${esc(m.desc)}</span><span class="txs-ac-c">${esc(m.cat)}</span>`;
    // mousedown : agit avant le blur du champ
    b.addEventListener('mousedown', e => {
      e.preventDefault();
      const amt = document.getElementById('txs-amt');
      _applyItem(m, !amt || !amt.value);
    });
    ac.appendChild(b);
  });
  ac.classList.add('open');
}

function _hideAutocomplete() {
  const ac = document.getElementById('txs-ac');
  if (ac) { ac.classList.remove('open'); ac.innerHTML = ''; }
}

const _TX_ICO = {
  expense: '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/></svg>',
  income:  '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>',
};

export function setTxScreenType(t, keepCat) {
  _txScrType = t === 'income' ? 'income' : 'expense';
  document.getElementById('txs-ty-e')?.classList.toggle('on', _txScrType === 'expense');
  document.getElementById('txs-ty-i')?.classList.toggle('on', _txScrType === 'income');
  // Hero : couleur, icône et libellé selon le type
  const hero = document.getElementById('txs-hero');
  if (hero) {
    hero.classList.toggle('is-expense', _txScrType === 'expense');
    hero.classList.toggle('is-income',  _txScrType === 'income');
  }
  const heroIco = document.getElementById('txs-hero-ico');
  if (heroIco) heroIco.innerHTML = _TX_ICO[_txScrType];
  _setText('txs-hero-lbl', _txScrType === 'income' ? 'Montant du revenu' : 'Montant de la dépense');
  _syncRepField();
  const sel = document.getElementById('txs-cat');
  if (sel) {
    const cats = _txScrType === 'expense' ? CATS_E : CATS_I;
    const prev = keepCat || sel.value;
    sel.innerHTML = cats.map(c => `<option value="${esc(c)}"${c === prev ? ' selected' : ''}>${esc(c)}</option>`).join('');
  }
  // Les raccourcis et l'auto-complétion ne concernent que les dépenses
  _renderFreqChips();
  _hideAutocomplete();
  // Raccourci « scanner un ticket » : nouvelle dépense seulement
  const scan = document.getElementById('txs-scan');
  if (scan) scan.hidden = _txScrType !== 'expense' || !!_txEditId;
}

const _REP_LABELS = { once: 'Une seule fois', week: 'Chaque semaine', month: 'Chaque mois', quarter: 'Chaque trimestre' };

// Champ « Répéter » : dépense nouvelle (toutes les fréquences) ou opération d'une
// répétition active (sa fréquence ou « Une seule fois » pour l'arrêter) ; masqué sinon.
function _syncRepField() {
  const field = document.getElementById('txs-rep-field');
  const sel   = document.getElementById('txs-rep');
  if (!field || !sel) return;
  let keys = null, value = 'once';
  if (_txScrType === 'expense') {
    if (!_txEditId) {
      keys = ['once', 'week', 'month', 'quarter'];
    } else {
      const rule = activeRuleFor(_txs().find(t => t.id === _txEditId), loadRules());
      if (rule) { keys = [rule.freq, 'once']; value = rule.freq; }
    }
  }
  field.hidden = !keys;
  if (!keys) { sel.innerHTML = ''; return; }
  sel.innerHTML = keys.map(k => `<option value="${k}">${_REP_LABELS[k]}</option>`).join('');
  sel.value = value;
}

export function saveTxScreen() {
  const desc = (document.getElementById('txs-desc')?.value || '').trim();
  const cat  = document.getElementById('txs-cat')?.value || '';
  const amt  = fromDisplay(parseAmt(document.getElementById('txs-amt')?.value || ''));
  const date = document.getElementById('txs-date')?.value || todayISO();
  if (!desc || !amt || amt <= 0) {
    const a = document.getElementById('txs-amt');
    if (a) { a.classList.add('invalid'); setTimeout(() => a.classList.remove('invalid'), 1400); }
    return;
  }
  const repField = document.getElementById('txs-rep-field');
  const freq = repField && !repField.hidden ? (document.getElementById('txs-rep')?.value || 'once') : 'once';
  const rules = loadRules();
  const txs = [..._txs()];   // copie : jamais de mutation de la liste du store
  if (_txEditId) {
    const i = txs.findIndex(t => t.id === _txEditId);
    if (i >= 0) {
      txs[i] = { ...txs[i], description: desc, category: cat, amountEUR: amt, date, type: _txScrType };
      // « Une seule fois » sur une opération répétée : la répétition s'arrête
      const rule = activeRuleFor(txs[i], rules);
      if (rule && freq === 'once') { rule.active = false; saveRules(rules); }
    }
  } else {
    const tx = {
      id: uid(), description: desc, category: cat, amountEUR: amt,
      date, type: _txScrType, curCode: getActiveCurrency().code,
    };
    if (_txScrType === 'expense' && freq !== 'once') {
      const rule = makeRule(tx, freq);
      tx.recurId = rule.id;
      saveRules([...rules, rule]);
    }
    txs.unshift(tx);
  }
  const palier = _mutate(txs);
  window.closeScreen?.();
  // Répétition créée avec une date passée : les occurrences échues sont rattrapées tout de suite
  const rattrapees = (!_txEditId && txs[0]?.recurId) ? generateDue(todayISO(), _getYM()) : 0;
  if (rattrapees) showSuccessToast(rattrapees === 1 ? 'Répétition créée, 1 opération rattrapée' : `Répétition créée, ${rattrapees} opérations rattrapées`);
  else if (!palier) showSuccessToast(_txEditId ? 'Transaction modifiée' : 'Transaction ajoutée');
  _txEditId = null;
}

// Suppression depuis l'écran d'édition (annulable via le toast)
export function deleteTxFromScreen() {
  if (!_txEditId) return;
  const id = _txEditId;
  _txEditId = null;
  window.closeScreen?.();
  delTx(id);
}

// Icône du bouton principal : « + » pour ajouter, coche pour enregistrer une modification
function _setSaveIcon(kind) {
  const svg = document.querySelector('#screen-tx .scr-save svg');
  if (svg) svg.innerHTML = kind === 'save'
    ? '<polyline points="20 6 9 17 4 12"/>'
    : '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>';
}

function _setVal(id, v) { const el = document.getElementById(id); if (el) el.value = v; }
