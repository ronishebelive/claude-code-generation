import { catalog, starter, sharedStarter, defaultIdeas, exampleIds } from './catalog.js';
import { renderExplore, renderExploreResults, renderFeed, renderShared, renderAlbum } from './views.js';
import { renderDialog } from './dialogs.js';
import { icon, star, escapeHTML as esc, formatDate, assetURL } from './ui.js';
import { createStore } from './store.js';
import { suggestSteps } from './assistant.js';

const app = document.querySelector('#app');
const dialog = document.querySelector('#app-dialog');
const toast = document.querySelector('#toast');
const sources = new Map(catalog.map(dream => [dream.id, dream]));
// Where people open the board; an invite adds #join-<code> to it.
const pageLink = 'https://claude.ai/artifact/6NcP6Gn18QC1D2wUPektRe';
const defaultCover = 'assets/vision-6.webp';
const routes = [
  { id: 'vision', title: 'לוח החזון', icon: 'grid' },
  { id: 'explore', title: 'לגלות חלומות', short: 'לגלות', icon: 'compass' },
  { id: 'shared', title: 'רשימות', icon: 'users' },
  { id: 'feed', title: 'פיד השראה', short: 'השראה', icon: 'heart' },
  { id: 'album', title: 'הגשמות', icon: 'trophy' }
];
const renderers = { vision: renderVision, explore: renderExplore, shared: renderShared, feed: renderFeed, album: renderAlbum };
const store = createStore({
  demoSharedIds: new Set(sharedStarter.map(dream => dream.id)),
  fallback: () => {
    const withSource = entry => ({ ...sources.get(entry.sourceId), ...entry });
    return { dreams: starter.map(withSource), shared: sharedStarter.map(withSource), sharedName: '', interests: [] };
  },
  onChange: next => {
    data = next;
    refresh();
  },
  onStatus: status => {
    if (status === 'cloud') store.user?.isOwner?.().then(answer => { isOwner = Boolean(answer); }, () => {});
    refresh();
  },
  onWriteError: code => notify(code === 'quota_exceeded'
    ? 'נגמר המקום לשמירה בחשבון, אז השינויים נשמרים בינתיים בדפדפן הזה.'
    : 'לא הצלחנו לשמור בחשבון, אז השינויים נשמרים בינתיים בדפדפן הזה.'),
});
const saveProblems = {
  connecting: 'רגע, הלוח שלך עוד נטען. אפשר לנסות שוב בעוד שנייה.',
  'too-large': 'התמונות גדולות מדי לשמירה. אפשר לבחור פחות תמונות.',
  'local-full': 'השמירה במכשיר לא הצליחה. כדאי לנסות עם תמונות קטנות יותר או לבדוק שהאחסון בדפדפן זמין.',
};
let data = store.data;
let pendingJoin = '';
let isOwner = false;
const people = new Map();
let page = route();
let modal = null;
let opener = null;
let toastTimer;
let announcement = '';
let busy = false;
const filters = { query: '', category: '', showInterests: false, arranging: false, board: '', showAllDreams: false };

function persist(patch) {
  const next = { ...data, ...patch };
  const result = store.save(next);
  if (result !== 'ok') {
    notify(saveProblems[result]);
    return false;
  }
  data = next;
  return true;
}

function route() {
  const hash = location.hash.slice(1);
  const join = hash.match(/^join-([a-z0-9]{4,24})$/i);
  if (join) {
    pendingJoin = join[1].toLowerCase();
    return 'shared';
  }
  return Object.hasOwn(renderers, hash) ? hash : 'vision';
}

// Changes page without the hashchange handler closing an open dialog.
function showPage(target) {
  if (page !== target) {
    page = target;
    filters.arranging = false;
    location.hash = target;
    window.scrollTo(0, 0);
  }
  render();
}

function currentBoard() {
  const boards = data.boards ?? [];
  return boards.find(board => board.id === filters.board) ?? boards[0] ?? null;
}

function boardOf(dream) {
  return dream?.boardId ? (data.boards ?? []).find(board => board.id === dream.boardId) ?? null : null;
}

// Names are looked up every time they are shown and never saved.
function who(id, skipMe = false) {
  if (id && id === store.uid) return skipMe ? '' : 'אני';
  return people.get(id) || 'מישהו מהלוח';
}

let peopleAsked = '';
async function resolvePeople() {
  const userSpace = store.user;
  if (!store.sharing || typeof userSpace?.profiles !== 'function') return;
  const ids = new Set();
  for (const board of data.boards ?? []) if (!board.private) for (const id of board.members ?? []) ids.add(id);
  for (const dream of data.shared ?? []) {
    if (dream.addedBy) ids.add(dream.addedBy);
    for (const step of dream.steps ?? []) if (step.by) ids.add(step.by);
  }
  ids.delete(store.uid);
  const list = [...ids].sort();
  const key = list.join(',');
  if (!list.length || key === peopleAsked) return;
  peopleAsked = key;
  try {
    const profiles = await userSpace.profiles(list);
    let changed = false;
    for (const id of list) {
      const name = profiles?.[id]?.name || '';
      if (name && people.get(id) !== name) {
        people.set(id, name);
        changed = true;
      }
    }
    if (changed) refresh();
  } catch {
    // Names stay generic.
  }
}

function joinModal(code = '') {
  if (store.sharing) return { kind: 'board-join', code };
  return { kind: 'board-join', unavailable: store.readOnly ? 'read-only' : 'signed-out' };
}

function checkJoin() {
  if (!pendingJoin || store.status === 'connecting' || dialog.open) return;
  const code = pendingJoin;
  pendingJoin = '';
  showModal(joinModal(code), '[name="code"]');
}

function navLinks(mobile) {
  return routes.map(item => `<a href="#${item.id}" ${page === item.id ? 'aria-current="page"' : ''}>
    ${icon(item.icon, mobile ? 21 : 18)}<span>${mobile ? item.short ?? item.title : item.title}</span>
  </a>`).join('');
}

function render() {
  document.querySelector('#site-header').innerHTML = `<div class="header-inner container">
    <a class="brand" href="#vision" aria-label="יום אחד, לוח החזון">
      <span class="brand-mark">${star}</span><span>יום אחד<span class="brand-dot">.</span></span>
    </a>
    <nav class="desktop-nav" aria-label="ניווט ראשי">${navLinks(false)}</nav>
    <div class="header-actions">
      <claude-comment></claude-comment>
      <claude-share></claude-share>
      <button class="button primary header-add" type="button" data-action="add">${icon('plus', 18)} <span>חלום חדש</span></button>
    </div>
  </div>`;
  document.querySelector('#mobile-nav').innerHTML = navLinks(true);
  const waiting = store.loading && (page === 'shared' || page === 'album');
  const state = { ...data, ...filters, sharing: store.sharing, readOnly: store.readOnly, who };
  app.innerHTML = '<div id="reminders"></div>' + (waiting ? loadingView() : renderers[page](state));
  renderReminders();
  resolvePeople();
  checkJoin();
}

function loadingView() {
  return `<section class="sv-page"><div class="sv-empty">
    <span class="sv-empty-icon">${icon('clock')}</span>
    <h2>טוענים את החלומות שלך…</h2>
  </div></section>`;
}

// Re-render after data arrives from elsewhere, keeping what is being typed.
function refresh() {
  const active = document.activeElement;
  const typing = active && app.contains(active) && (active.id || active.name) && typeof active.value === 'string'
    ? { id: active.id, name: active.name, value: active.value, start: active.selectionStart, end: active.selectionEnd }
    : null;
  const wish = app.querySelector('[name="wish"]')?.value;
  render();
  const wishField = app.querySelector('[name="wish"]');
  if (wish && wishField) wishField.value = wish;
  if (!typing) return;
  const field = typing.id ? document.getElementById(typing.id) : app.querySelector(`[name="${typing.name}"]`);
  if (!field) return;
  field.value = typing.value;
  field.focus({ preventScroll: true });
  try {
    field.setSelectionRange(typing.start, typing.end);
  } catch {
    // Not a text field.
  }
}

function go(target) {
  closeDialog(false);
  if (page === target) {
    render();
    return;
  }
  location.hash = target;
}

window.addEventListener('hashchange', () => {
  const next = route();
  if (next === page) {
    checkJoin();
    return;
  }
  closeDialog(false);
  page = next;
  filters.arranging = false;
  render();
  window.scrollTo(0, 0);
  app.focus({ preventScroll: true });
});

function localDay() {
  const now = new Date();
  const pad = number => String(number).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function overdue(dream) {
  return Boolean(dream.due && dream.due < localDay() && dream.continuedDue !== dream.due);
}

function saveNote() {
  const notes = {
    cloud: [icon('checkCircle', 16), 'הלוח נשמר בחשבון Claude שלך ומחכה לך בכל מכשיר שמחובר אליו.'],
    connecting: [icon('clock', 16), 'מתחברים לשמירה בחשבון…'],
    local: ['', 'הלוח נשמר בדפדפן הזה בלבד.'],
  };
  const [mark, text] = notes[store.status];
  return `<p class="save-note">${mark}${text}</p>`;
}

function examplesNote(active, dismissed) {
  if (dismissed || !active.some(dream => exampleIds.has(dream.id))) return '';
  return `<div class="examples-note">
    <p>החלומות שכאן הם דוגמאות להתחלה. אפשר להשאיר את מה שמדבר אליך ולפנות את השאר.</p>
    <div class="examples-actions">
      <button class="button secondary" type="button" data-action="clear-examples">פינוי הדוגמאות</button>
      <button class="examples-keep" type="button" data-action="keep-examples">להשאיר אותן</button>
    </div>
  </div>`;
}

function renderVision({ dreams, arranging, examplesDismissed }) {
  const active = dreams.filter(dream => !dream.achieved);
  const count = active.length === 1 ? 'חלום אחד בדרך להגשמה' : `${active.length} חלומות בדרך להגשמה`;
  return `<section class="hero" aria-labelledby="welcome-title">
    <div class="hero-copy">
      <h1 id="welcome-title">מה תמיד חלמת <em>לעשות?</em></h1>
      <div class="hero-actions">
        <form class="wish-form" data-form="wish">
          <input name="wish" aria-label="מה תמיד חלמת לעשות?" placeholder="לכתוב את החלום שלי…" maxlength="140" required>
          <button type="submit" title="המשך עם החלום שלי" aria-label="המשך עם החלום שלי">${icon('arrowLeft', 19)}</button>
        </form>
        <a class="button hero-discover" href="#explore">${icon('compass', 18)} בואו לגלות חלומות</a>
      </div>
    </div>
  </section>
  <section class="board" aria-labelledby="board-title">
    ${store.loading ? `<div class="board-heading"><div><h2 id="board-title">לוח החזון שלי</h2></div></div>
      <div class="board-loading" role="status">${icon('clock', 20)} טוענים את החלומות שלך…</div>` : `
    <div class="board-heading">
      <div>
        <h2 id="board-title">לוח החזון שלי</h2>
        <p>${count}</p>
      </div>
      <div class="board-tools">
        ${arranging ? '' : `<button class="button secondary" type="button" data-action="import-list" data-value="vision">${icon('upload', 18)} ייבוא מקובץ</button>`}
        ${active.length > 1 ? `<button class="button secondary arrange" type="button" data-action="arrange" aria-pressed="${arranging}">${icon(arranging ? 'check' : 'sort', 18)} ${arranging ? 'סיום סידור' : 'סידור החלומות'}</button>` : ''}
      </div>
    </div>
    ${arranging ? '<p class="arrange-help">החצים מאפשרים להזיז כל חלום מקום אחד בלוח.</p>' : examplesNote(active, examplesDismissed)}
    ${active.length ? `<div class="vision-grid">${active.map((dream, index) => boardCard(dream, index, active.length, arranging)).join('')}
      <button class="new-tile" type="button" data-action="add"><span>${icon('plus', 25)}</span> יש לי עוד חלום</button></div>` : `
      <div class="board-empty"><span>${star}</span><h3>איזה חלום ייכנס ללוח שלך?</h3><a class="button primary" href="#explore">לגלות חלומות ${icon('arrowLeft', 18)}</a></div>`}`}
    ${saveNote()}
  </section>`;
}

function boardCard(dream, index, count, arranging) {
  const duePassed = overdue(dream);
  return `<article class="vision-card">
    <button class="vision-open" type="button" data-action="detail" data-id="${esc(dream.id)}" aria-label="פתיחת החלום: ${esc(dream.title)}">
      <span class="vision-photo">
        <img src="${esc(assetURL(dream.image))}" alt="" ${index > 2 ? 'loading="lazy"' : ''} style="object-position:${esc(dream.position || 'center')}">
        <span class="vision-top"><span class="vision-category">${esc(dream.category || 'חלום אישי')}</span><span class="vision-arrow">${icon('arrowLeft', 18)}</span></span>
        <span class="vision-name">${esc(dream.title)}</span>
      </span>
      <span class="vision-foot">
        <span class="${duePassed ? 'date-passed' : ''}">${icon('calendar', 16)} ${duePassed ? 'תאריך היעד עבר' : esc(formatDate(dream.due) || 'עוד בלי תאריך')}</span>
        ${dream.completed ? `<span>${icon('checkCircle', 16)} ${dream.completed === 1 ? 'פעולה אחת הושלמה' : `${dream.completed} פעולות הושלמו`}</span>` : ''}
      </span>
    </button>
    ${arranging ? `<div class="arrange-actions">
      <button class="button secondary" data-action="move" data-id="${esc(dream.id)}" data-value="-1" type="button" ${index === 0 ? 'disabled' : ''}>${icon('up', 16)} קודם</button>
      <button class="button secondary" data-action="move" data-id="${esc(dream.id)}" data-value="1" type="button" ${index === count - 1 ? 'disabled' : ''}>${icon('down', 16)} אחר כך</button>
    </div>` : ''}
  </article>`;
}

function reminders() {
  return ['dreams', 'shared'].flatMap(key => data[key]
    .filter(dream => !dream.achieved && dream.reminder && dream.reminder !== dream.dismissedReminder && new Date(dream.reminder).getTime() <= Date.now())
    .map(dream => ({ ...dream, isShared: key === 'shared' })));
}

function renderReminders() {
  const container = document.querySelector('#reminders');
  const due = reminders();
  const signature = due.map(dream => `${dream.id}:${dream.reminder}`).join('|');
  if (!container || container.dataset.signature === signature) return;
  container.dataset.signature = signature;
  container.innerHTML = due.map(dream => `<aside class="reminder-banner" aria-label="תזכורת לחלום">
    <span class="reminder-bell">${icon('bell', 20)}</span>
    <button type="button" class="reminder-open" data-action="detail" data-id="${esc(dream.id)}" ${dream.isShared ? 'data-scope="shared"' : ''}>
      תזכורת לחלום <strong>${esc(dream.title)}</strong>
    </button>
    <button type="button" class="icon-button" aria-label="סגירת תזכורת" data-action="dismiss-reminder" data-id="${esc(dream.id)}" ${dream.isShared ? 'data-scope="shared"' : ''}>${icon('x', 17)}</button>
  </aside>`).join('');
  if (signature && signature !== announcement) notify('יש לך תזכורת לחלום');
  announcement = signature;
}

function notify(message) {
  window.clearTimeout(toastTimer);
  toast.classList.remove('visible');
  let outlet = toast;
  if (dialog.open) {
    outlet = dialog.querySelector('.dialog-toast') ?? document.createElement('div');
    outlet.className = 'dialog-toast';
    outlet.setAttribute('role', 'status');
    if (!outlet.isConnected) dialog.append(outlet);
  }
  outlet.innerHTML = `<span>${icon('checkCircle', 20)}</span>${esc(message)}`;
  outlet.classList.add('visible');
  toastTimer = window.setTimeout(() => outlet.classList.remove('visible'), 4100);
}

function updateDream(id, shared, patch) {
  const key = shared ? 'shared' : 'dreams';
  return persist({ [key]: data[key].map(dream => dream.id === id ? { ...dream, ...patch } : dream) });
}

function showModal(config, nextFocus) {
  if (!dialog.open) opener = document.activeElement;
  modal = config;
  dialog.innerHTML = renderDialog(modal);
  if (!dialog.open) {
    dialog.showModal();
    document.body.classList.add('dialog-open');
  }
  dialog.querySelector(nextFocus ?? '#dialog-title')?.focus({ preventScroll: true });
  dialog.scrollTop = 0;
}

function closeDialog(restore = true) {
  if (!dialog.open) return;
  dialog.close();
  document.body.classList.remove('dialog-open');
  modal = null;
  if (restore && opener?.isConnected) opener.focus({ preventScroll: true });
  if (restore && !opener?.isConnected) app.focus({ preventScroll: true });
  opener = null;
}

function detail(id, shared = false, focus) {
  const dream = data[shared ? 'shared' : 'dreams'].find(entry => entry.id === id);
  if (dream) showModal({ kind: 'detail', dream, shared, overdue: overdue(dream), board: shared ? boardOf(dream) : null, who }, focus);
}

function moveDream(id, distance) {
  const active = data.dreams.filter(dream => !dream.achieved);
  const current = active.findIndex(dream => dream.id === id);
  const next = active[current + distance];
  if (!next) return;
  const dreams = [...data.dreams];
  const currentIndex = dreams.indexOf(active[current]);
  const nextIndex = dreams.indexOf(next);
  [dreams[currentIndex], dreams[nextIndex]] = [dreams[nextIndex], dreams[currentIndex]];
  if (persist({ dreams })) {
    render();
    const moves = app.querySelectorAll('.arrange-actions button:not(:disabled)');
    Array.from(moves).find(button => button.dataset.id === id && Number(button.dataset.value) === distance)?.focus();
  }
}

let ideasRequest = null;
let shownIdeas = [];

function ideaContext() {
  if (modal?.dream) {
    const { dream } = modal;
    return { title: dream.title, category: dream.category, due: dream.due, done: (dream.steps ?? []).map(step => step.text) };
  }
  return {
    title: dialog.querySelector('[name="title"]')?.value.trim() || '',
    category: modal?.source?.category,
    due: dialog.querySelector('[name="due"]')?.value || '',
  };
}

function showIdeas(panel, ideas, label, more = false) {
  panel.removeAttribute('aria-busy');
  panel.querySelector('[data-ideas-label]').textContent = label;
  panel.querySelector('[data-idea-options]').innerHTML = ideas.map(idea =>
    `<button class="button secondary idea-option" type="button" data-action="pick-idea" data-value="${esc(idea)}">${esc(idea)}</button>`
  ).join('');
  panel.querySelector('[data-action="more-ideas"]').hidden = !more;
}

async function loadIdeas(fresh = false) {
  const panel = dialog.querySelector('[data-ideas]');
  if (!panel || panel.hidden) return;
  const ready = modal.source?.ideas ?? modal.dream?.ideas ?? defaultIdeas;
  const context = ideaContext();
  if (!context.title) {
    showIdeas(panel, ready, 'הצעות מוכנות. אחרי שכותבים את שם החלום אפשר לקבל הצעות שמתאימות לו.');
    return;
  }
  // A dream from the catalog comes with its own first steps: show them at once,
  // and ask Claude only for other ideas.
  if (!fresh && modal.source?.ideas && context.title === modal.source.title) {
    shownIdeas = [...modal.source.ideas];
    showIdeas(panel, modal.source.ideas, 'צעדים ראשונים לחלום הזה', true);
    return;
  }
  const request = {};
  ideasRequest = request;
  panel.setAttribute('aria-busy', 'true');
  panel.querySelector('[data-ideas-label]').textContent = 'מחפשים צעדים קטנים לחלום הזה…';
  panel.querySelector('[data-idea-options]').innerHTML = '';
  panel.querySelector('[data-action="more-ideas"]').hidden = true;
  const result = await suggestSteps({ ...context, avoid: fresh ? shownIdeas : [] }, { fresh });
  if (ideasRequest !== request || !panel.isConnected || panel.hidden) return;
  if (Array.isArray(result)) {
    shownIdeas = fresh ? [...shownIdeas, ...result] : result;
    showIdeas(panel, result, 'הצעות של Claude לחלום הזה', true);
    return;
  }
  const label = !result ? 'הצעות מוכנות לבחירה'
    : result.error === 'rate_limited' ? 'יש עומס כרגע. בינתיים, הצעות מוכנות:'
    : 'לא הצלחנו להביא הצעות חדשות. בינתיים, הצעות מוכנות:';
  showIdeas(panel, ready, label, Boolean(result));
}

function toggleIdeas() {
  const panel = dialog.querySelector('[data-ideas]');
  if (!panel) return;
  panel.hidden = !panel.hidden;
  dialog.querySelector('[data-action="ideas"]')?.setAttribute('aria-expanded', String(!panel.hidden));
  ideasRequest = null;
  if (panel.hidden) return;
  shownIdeas = [];
  loadIdeas();
}

const actions = {
  add: () => showModal({ kind: 'add' }),
  choose: ({ id }) => {
    const source = sources.get(id);
    if (source) showModal({ kind: 'add', source });
  },
  detail: ({ id, scope }) => detail(id, scope === 'shared'),
  close: () => closeDialog(),
  arrange: () => {
    filters.arranging = !filters.arranging;
    render();
    app.querySelector('.arrange')?.focus();
  },
  move: ({ id, value }) => moveDream(id, Number(value)),
  category: ({ value }) => {
    filters.category = value;
    app.querySelectorAll('[data-action="category"]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.value === value)));
    document.querySelector('#catalog-results').innerHTML = renderExploreResults({ ...data, ...filters });
  },
  'more-dreams': () => {
    const before = app.querySelectorAll('#catalog-results .sv-dream-card').length;
    filters.showAllDreams = true;
    document.querySelector('#catalog-results').innerHTML = renderExploreResults({ ...data, ...filters });
    app.querySelectorAll('#catalog-results .sv-dream-card .sv-card-button')[before]?.focus({ preventScroll: true });
  },
  'toggle-interests': () => {
    filters.showInterests = !filters.showInterests;
    render();
    app.querySelector('[data-action="toggle-interests"]')?.focus({ preventScroll: true });
  },
  interest: ({ value }) => {
    const interests = data.interests.includes(value) ? data.interests.filter(item => item !== value) : [...data.interests, value];
    if (persist({ interests })) {
      render();
      Array.from(app.querySelectorAll('[data-action="interest"]')).find(button => button.dataset.value === value)?.focus({ preventScroll: true });
    }
  },
  'shared-add': () => showModal({ kind: 'add', shared: true, board: store.sharing ? currentBoard() : null }),
  board: ({ id }) => {
    filters.board = id;
    render();
    Array.from(app.querySelectorAll('[data-action="board"]')).find(button => button.dataset.id === id)?.focus({ preventScroll: true });
  },
  'board-create': ({ value }) => {
    const closed = value === 'private';
    const first = !(data.boards ?? []).some(board => !board.private);
    showModal({ kind: 'board-create', private: closed, name: !closed && first ? data.sharedName : '' }, '[name="boardName"]');
  },
  'board-join': () => showModal(joinModal(), '[name="code"]'),
  'board-invite': () => {
    const board = currentBoard();
    if (board && !board.private) showModal({ kind: 'board-invite', board, link: `${pageLink}#join-${board.code}`, owner: isOwner });
  },
  'board-settings': () => {
    const board = (modal?.board && (data.boards ?? []).find(entry => entry.id === modal.board.id)) || currentBoard();
    if (board) showModal({ kind: 'board-settings', board, who, creator: board.createdBy === store.uid });
  },
  'board-leave': () => showModal({ ...modal, kind: 'board-confirm', confirm: 'leave' }),
  'board-delete': () => showModal({ ...modal, kind: 'board-confirm', confirm: 'delete' }),
  'board-confirm': () => {
    const { board, confirm } = modal;
    const done = confirm === 'leave' && !board.private ? store.leaveBoard(board.id) : store.deleteBoard(board.id);
    if (!done) {
      notify('לא הצלחנו לשמור את השינוי. אפשר לנסות שוב.');
      return;
    }
    data = store.data;
    filters.board = '';
    closeDialog(false);
    render();
    app.focus({ preventScroll: true });
    notify(board.private ? 'הרשימה נמחקה' : confirm === 'leave' ? 'יצאת מהלוח' : 'הלוח נמחק');
  },
  'copy-link': () => {
    const field = dialog.querySelector('[name="invite-link"]');
    if (!field) return;
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(field.value))
      .then(() => notify('הקישור הועתק'), () => {
        field.focus();
        field.select();
        notify('אפשר להעתיק את הקישור המסומן');
      });
  },
  'import-list': ({ value }) => {
    const targets = importTargets();
    const target = value || (page === 'shared' && store.sharing ? currentBoard()?.id : 'vision');
    showModal({ kind: 'import', targets, target: targets.some(entry => entry.id === target) ? target : 'vision' });
  },
  'shared-create': () => showModal({ kind: 'shared-create', name: data.sharedName }),
  ideas: toggleIdeas,
  'more-ideas': () => loadIdeas(true),
  edit: () => showModal({ ...modal, kind: 'edit' }),
  delete: () => showModal({ ...modal, kind: 'delete' }),
  'clear-examples': () => {
    const dreams = data.dreams.filter(dream => !exampleIds.has(dream.id) || dream.achieved || dream.steps?.length);
    if (persist({ dreams, examplesDismissed: true })) {
      render();
      notify(dreams.length ? 'הדוגמאות פונו מהלוח' : 'הלוח פנוי לחלומות שלך');
    }
  },
  'keep-examples': () => {
    if (persist({ examplesDismissed: true })) render();
  },
  'pick-idea': ({ value }) => {
    const field = dialog.querySelector('[name="action"]');
    if (field) {
      field.value = value;
      field.focus();
    }
  },
  'back-detail': () => detail(modal.dream.id, modal.shared),
  reminder: () => showModal({ ...modal, kind: 'reminder' }),
  reschedule: () => showModal({ ...modal, kind: 'reschedule' }),
  fulfill: () => showModal({ ...modal, kind: 'fulfill' }),
  discard: () => showModal({ ...modal, kind: 'discard' }),
  'dismiss-reminder': ({ id, scope }) => {
    const dream = data[scope === 'shared' ? 'shared' : 'dreams'].find(entry => entry.id === id);
    if (dream && updateDream(id, scope === 'shared', { dismissedReminder: dream.reminder })) renderReminders();
  },
  'clear-reminder': () => {
    const { dream, shared } = modal;
    if (updateDream(dream.id, shared, { reminder: '', dismissedReminder: '' })) {
      render();
      detail(dream.id, shared);
      notify('התזכורת הוסרה');
    }
  },
  complete: () => {
    const { dream, shared } = modal;
    const step = { text: dream.action, date: localDay(), ...(shared && store.sharing ? { by: store.uid } : {}) };
    const steps = [...(dream.steps ?? []), step];
    if (dream.action && updateDream(dream.id, shared, { completed: (dream.completed || 0) + 1, action: '', steps })) {
      render();
      detail(dream.id, shared, '[name="action"]');
      notify('הפעולה הושלמה. עכשיו אפשר לבחור את הבאה.');
    }
  },
  continue: () => {
    const { dream, shared } = modal;
    if (updateDream(dream.id, shared, { continuedDue: dream.due })) {
      render();
      detail(dream.id, shared);
      notify('ממשיכים עם החלום');
    }
  },
  'confirm-discard': () => {
    const key = modal.shared ? 'shared' : 'dreams';
    const deleted = modal.kind === 'delete';
    if (persist({ [key]: data[key].filter(dream => dream.id !== modal.dream.id) })) {
      closeDialog();
      render();
      notify(deleted ? 'החלום נמחק' : 'החלום הוסר מהרשימה');
    }
  }
};

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (button && !busy) actions[button.dataset.action]?.(button.dataset);
});

dialog.addEventListener('cancel', event => {
  event.preventDefault();
  closeDialog();
});
dialog.addEventListener('click', event => {
  if (event.target === dialog) closeDialog();
});

app.addEventListener('input', event => {
  if (event.target.id !== 'catalog-search') return;
  filters.query = event.target.value;
  document.querySelector('#catalog-results').innerHTML = renderExploreResults({ ...data, ...filters });
});

dialog.addEventListener('input', event => {
  if (event.target.name === 'lines') updateImportCount();
});

dialog.addEventListener('change', async event => {
  const input = event.target;
  if (input.name === 'file' && modal?.kind === 'import') {
    const file = input.files[0];
    const label = dialog.querySelector('[data-import-file]');
    const field = dialog.querySelector('[name="lines"]');
    if (!file || !field) return;
    if (file.size > 1_000_000) {
      input.value = '';
      notify('הקובץ גדול מדי. אפשר לבחור קובץ טקסט קטן יותר.');
      return;
    }
    try {
      const text = await readTextFile(file);
      if (!input.isConnected || input.files[0] !== file) return;
      const titles = parseList(text, /\.csv$/i.test(file.name) || file.type === 'text/csv');
      field.value = titles.join('\n');
      field.setCustomValidity('');
      label.textContent = titles.length ? `\u2068${file.name}\u2069 · ${titles.length === 1 ? 'חלום אחד' : `${titles.length} חלומות`}${titles.length === maxImport ? ' (עד 100 בפעם אחת)' : ''}` : `\u2068${file.name}\u2069 · לא נמצאו שורות`;
      updateImportCount();
    } catch {
      input.value = '';
      notify('לא הצלחנו לקרוא את הקובץ. אפשר לנסות קובץ טקסט אחר.');
    }
    return;
  }
  if (input.name === 'images') {
    const label = dialog.querySelector('[data-memory-file-count]');
    const count = input.files.length;
    label.textContent = count === 1 ? 'נבחרה תמונה אחת' :
      count ? `נבחרו ${count} תמונות` : 'בחירת תמונות מהטלפון או מהמחשב';
    return;
  }
  if (input.name !== 'image') return;
  const preview = dialog.querySelector('[data-image-preview]');
  if (!preview) return;
  try {
    const file = input.files[0];
    if (file) {
      const canvas = await shrinkImage(file);
      if (input.isConnected && input.files[0] === file) preview.src = canvas.toDataURL('image/webp', 0.8);
    } else {
      preview.src = assetURL(modal.source?.image || modal.dream?.image || defaultCover);
    }
  } catch {
    input.value = '';
    notify('לא הצלחנו לקרוא את התמונה. אפשר לבחור קובץ תמונה אחר.');
  }
});

async function shrinkImage(file, maxSide = 960) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const factor = Math.min(maxSide / Math.max(image.width, image.height), 1);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * factor));
    canvas.height = Math.max(1, Math.round(image.height * factor));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Photos on a shared board go to the page's file store when it can take them.
// Everything else stays inside the person's own records, smaller to fit there:
// the page's files can be listed by its owner and editors, so a private photo
// (or anyone's but the owner's own) does not go there.
async function storeImage(file, board = null) {
  const useFiles = board ? !board.private : isOwner;
  if (useFiles && store.canUpload()) {
    const canvas = await shrinkImage(file, 1280);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (blob) {
      try {
        return await store.uploadImage(blob);
      } catch {
        // Fall back to keeping the photo inline.
      }
    }
  }
  const canvas = await shrinkImage(file, store.status === 'cloud' ? 720 : 960);
  return canvas.toDataURL('image/webp', 0.8);
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? `dream-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const maxImport = 100;
const normalized = value => String(value ?? '').replace(/[\s"'״׳.,!?־-]+/g, ' ').trim().toLowerCase();
const catalogByTitle = new Map(catalog.map(dream => [normalized(dream.title), dream]));

// One dream per line. Numbering, bullets and checkboxes at the start of a line
// are dropped; in a CSV file only the first column counts.
function parseList(text, csv = false) {
  const seen = new Set();
  const titles = [];
  for (const raw of text.split(/\r\n|\r|\n/)) {
    let line = raw;
    if (csv) line = line.match(/^\s*"((?:[^"]|"")*)"/)?.[1]?.replace(/""/g, '"') ?? line.split(',')[0];
    line = line.split('\t')[0]
      .replace(/^\s*(?:[-*+•·▪◦●○–—]|\(?\d{1,3}[.)\]:]|\[[ xX✓✔]?\])\s*/u, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    const key = normalized(line);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    titles.push(line);
    if (titles.length === maxImport) break;
  }
  return titles;
}

async function readTextFile(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Older Hebrew files from Windows.
    return new TextDecoder('windows-1255').decode(bytes);
  }
}

function importedDream(title, board, addedAt) {
  const source = catalogByTitle.get(normalized(title));
  return {
    id: newId(), sourceId: source?.id, title, category: source?.category ?? 'חלום אישי',
    image: source?.image ?? defaultCover, position: source?.position, ideas: source?.ideas,
    due: '', action: '', completed: 0,
    ...(board ? { boardId: board.id, addedBy: store.uid, addedAt, scope: board.private ? undefined : 'joint' } : {})
  };
}

function importTargets() {
  const targets = [{ id: 'vision', label: 'לוח החזון שלי' }];
  if (store.sharing) {
    for (const board of data.boards ?? []) targets.push({ id: board.id, label: board.private ? `${board.name} (רשימה פרטית)` : `${board.name} (לוח משותף)` });
  }
  return targets;
}

function updateImportCount() {
  const label = dialog.querySelector('[data-import-count]');
  const field = dialog.querySelector('[name="lines"]');
  if (!label || !field) return;
  const count = parseList(field.value).length;
  label.textContent = count === 0 ? 'הוספת החלומות' : count === 1 ? 'הוספת חלום אחד' : `הוספת ${count} חלומות`;
}

const forms = {
  wish: ({ text }) => showModal({ kind: 'add', title: text('wish') }),
  add: async ({ text, formData, current }) => {
    const { source, shared } = current;
    const uploaded = formData.get('image');
    const board = shared ? current.board ?? null : null;
    const image = uploaded?.size ? await storeImage(uploaded, board) : source?.image ?? defaultCover;
    if (modal !== current) return;
    const key = shared ? 'shared' : 'dreams';
    const dream = {
      id: newId(), sourceId: source?.id, title: text('title'), category: source?.category ?? 'חלום אישי',
      image, position: uploaded?.size ? undefined : source?.position, ideas: source?.ideas,
      due: text('due'), action: text('action'), completed: 0,
      scope: shared && !board?.private ? text('scope') || 'joint' : undefined,
      ...(board ? { boardId: board.id, addedBy: store.uid, addedAt: Date.now() } : {})
    };
    if (persist({ [key]: [dream, ...data[key]] })) {
      if (board) filters.board = board.id;
      go(shared ? 'shared' : 'vision');
      window.scrollTo(0, 0);
      notify(board?.private ? 'חלום חדש נוסף לרשימה' : 'חלום חדש נוסף ללוח');
    }
  },
  next: ({ text, current }) => {
    const { dream, shared } = current;
    if (updateDream(dream.id, shared, { action: text('action'), scope: shared && !boardOf(dream)?.private ? text('scope') || dream.scope : undefined })) {
      render();
      detail(dream.id, shared);
      notify('הפעולה הבאה נשמרה');
    }
  },
  reminder: ({ text, current }) => {
    const { dream, shared } = current;
    if (updateDream(dream.id, shared, { reminder: text('reminder'), dismissedReminder: '' })) {
      render();
      detail(dream.id, shared);
      notify(new Date(text('reminder')).getTime() <= Date.now() ? 'התזכורת מופיעה עכשיו באפליקציה' : 'התזכורת נשמרה באפליקציה');
    }
  },
  reschedule: ({ text, current }) => {
    const { dream, shared } = current;
    if (updateDream(dream.id, shared, { due: text('due'), continuedDue: '' })) {
      render();
      detail(dream.id, shared);
      notify('תאריך היעד עודכן');
    }
  },
  fulfill: async ({ text, formData, current }) => {
    const { dream, shared } = current;
    const memoryImages = [];
    for (const file of formData.getAll('images').filter(file => file.size)) memoryImages.push(await storeImage(file, boardOf(dream)));
    if (modal !== current) return;
    if (updateDream(dream.id, shared, {
      achieved: true, achievedDate: text('achievedDate'), story: text('story'), memoryImages, memoryImage: memoryImages[0]
    })) {
      go('album');
      notify('איזה רגע! החלום עבר לאלבום ההגשמות');
    }
  },
  edit: async ({ text, formData, current }) => {
    const { dream, shared } = current;
    const uploaded = formData.get('image');
    const image = uploaded?.size ? await storeImage(uploaded, boardOf(dream)) : '';
    if (modal !== current) return;
    const patch = { title: text('title'), category: text('category') || dream.category };
    if (image) Object.assign(patch, { image, position: undefined });
    if (dream.achieved) {
      Object.assign(patch, { achievedDate: text('achievedDate'), story: text('story') });
    } else {
      const due = text('due');
      Object.assign(patch, { due, action: text('action'), continuedDue: due === dream.due ? dream.continuedDue : '' });
    }
    if (updateDream(dream.id, shared, patch)) {
      render();
      detail(dream.id, shared);
      notify('השינויים נשמרו');
    }
  },
  'board-create': ({ text, current }) => {
    const name = text('boardName');
    const id = current.private ? store.createPrivateList(name) : store.createBoard(name);
    if (!id) {
      notify('לא הצלחנו לפתוח את הלוח כרגע. אפשר לנסות שוב.');
      return;
    }
    data = store.data;
    filters.board = id;
    showPage('shared');
    if (current.private) {
      closeDialog(false);
      notify('הרשימה הפרטית נפתחה');
      return;
    }
    actions['board-invite']();
    notify('הלוח נפתח. עכשיו אפשר להזמין אליו אנשים.');
  },
  'board-join': async ({ text, current }) => {
    const field = dialog.querySelector('[name="code"]');
    const answer = await store.joinBoard(text('code'));
    if (modal !== current) return;
    if (answer.result === 'joined' || answer.result === 'already') {
      data = store.data;
      filters.board = answer.id;
      closeDialog(false);
      showPage('shared');
      notify(answer.result === 'joined' ? `הצטרפת ללוח ${answer.name}` : 'הלוח הזה כבר אצלך');
    } else if (answer.result === 'not-found') {
      field?.setCustomValidity('לא מצאנו לוח עם הקוד הזה. כדאי לבדוק שהוא הועתק עד הסוף.');
      field?.reportValidity();
    } else {
      notify('לא הצלחנו לבדוק את הקוד כרגע. אפשר לנסות שוב בעוד רגע.');
    }
  },
  'board-rename': ({ text, current }) => {
    const { board } = current;
    if (!store.renameBoard(board.id, text('boardName'))) {
      notify('לא הצלחנו לשמור את השם. אפשר לנסות שוב.');
      return;
    }
    data = store.data;
    render();
    actions['board-settings']();
    notify(board.private ? 'שם הרשימה עודכן' : 'שם הלוח עודכן');
  },
  'import-list': ({ formData, current }) => {
    const target = String(formData.get('target') || 'vision');
    const board = target === 'vision' ? null : (data.boards ?? []).find(entry => entry.id === target);
    const key = board ? 'shared' : 'dreams';
    const existing = new Set(data[key].filter(dream => !board || dream.boardId === board.id).map(dream => normalized(dream.title)));
    const titles = parseList(String(formData.get('lines') ?? ''));
    const fresh = titles.filter(title => !existing.has(normalized(title)));
    if (!titles.length) {
      const field = dialog.querySelector('[name="lines"]');
      field?.setCustomValidity('לא מצאנו שורות עם חלומות. כל חלום צריך להיות בשורה משלו.');
      field?.reportValidity();
      return;
    }
    if (!fresh.length) {
      notify('כל החלומות ברשימה כבר נמצאים שם');
      return;
    }
    const now = Date.now();
    const dreams = fresh.map((title, index) => importedDream(title, board, now - index));
    if (modal !== current || !persist({ [key]: [...dreams, ...data[key]] })) return;
    closeDialog(false);
    if (board) filters.board = board.id;
    showPage(board ? 'shared' : 'vision');
    const skipped = titles.length - fresh.length;
    const added = dreams.length === 1 ? 'חלום אחד נוסף.' : `${dreams.length} חלומות נוספו.`;
    const repeated = skipped === 1 ? ' חלום אחד כבר היה שם ולא נוסף שוב.' : skipped ? ` ${skipped} כבר היו שם ולא נוספו שוב.` : ' לכל חלום אפשר לבחור עכשיו צעד ראשון.';
    notify(added + repeated);
  },
  'shared-create': ({ text }) => {
    const sharedName = text('sharedName');
    const shared = data.sharedName ? data.shared : data.shared.filter(dream => dream.achieved || !sharedStarter.some(sample => sample.id === dream.id));
    if (persist({ sharedName, shared })) {
      go('shared');
      notify('הרשימה המשותפת נשמרה');
    }
  }
};

document.addEventListener('submit', async event => {
  const form = event.target;
  const handler = forms[form.dataset.form];
  if (!handler) return;
  event.preventDefault();
  if (busy) return;
  for (const field of Array.from(form.elements)) {
    if (field.required && typeof field.value === 'string' && !field.value.trim()) {
      field.setCustomValidity('כדאי למלא את השדה כדי להמשיך');
      field.reportValidity();
      return;
    }
  }
  const formData = new FormData(form);
  const submit = event.submitter || form.querySelector('button[type="submit"]');
  busy = true;
  if (submit) submit.disabled = true;
  try {
    await handler({ text: name => String(formData.get(name) ?? '').trim(), formData, current: modal });
  } catch {
    notify('לא הצלחנו לשמור. אם הוספת תמונה, אפשר לנסות תמונה אחרת.');
  } finally {
    if (submit) submit.disabled = false;
    busy = false;
  }
});

document.addEventListener('input', event => {
  if (event.target.validity?.customError) event.target.setCustomValidity('');
});
window.addEventListener('focus', renderReminders);
window.setInterval(renderReminders, 15000);
render();
