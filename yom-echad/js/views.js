import { catalog, categories, discreetCategories, feed } from './catalog.js';

import { escapeHTML as escape, formatDate as dateLabel, icon as sharedIcon, assetURL } from './ui.js';

const exploreIcons = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  sliders: '<path d="M4 7h9m4 0h3M4 17h3m4 0h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
};

function icon(name) {
  const custom = exploreIcons[name];
  const markup = custom
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${custom}</svg>`
    : sharedIcon(name);
  return `<span class="sv-icon">${markup}</span>`;
}

function photo(url, position, eager = false) {
  if (!url) return `<div class="sv-photo-placeholder">${icon('sparkles')}</div>`;
  const imagePosition = /^[\w .%+-]+$/.test(position || '') ? position : 'center';
  return `<img src="${escape(assetURL(url))}" alt="" style="object-position:${imagePosition}" loading="${eager ? 'eager' : 'lazy'}" decoding="async">`;
}

function intro(title, subtitle, action = '') {
  return `
    <header class="sv-intro">
      <div>
        <h1>${title}</h1>
        <p>${subtitle}</p>
      </div>
      ${action}
    </header>`;
}

function addButton() {
  return `<button class="sv-button sv-button-primary" type="button" data-action="add">
    ${icon('plus')} חלום משלי
  </button>`;
}

function chip(label, value, action, selected) {
  return `<button class="sv-chip${selected ? ' is-active' : ''}" type="button"
    data-action="${action}" data-value="${escape(value)}" aria-pressed="${selected}">
    ${selected && action === 'interest' ? icon('check') : ''}${escape(label)}
  </button>`;
}

function dreamCard(dream, index) {
  return `
    <article class="sv-card sv-dream-card">
      <div class="sv-card-photo">${photo(dream.image, dream.position, index < 4)}</div>
      <div class="sv-card-content">
        <span class="sv-card-category">${escape(dream.category)}</span>
        <h3>${escape(dream.title)}</h3>
        <button class="sv-card-button" type="button" data-action="choose" data-id="${escape(dream.id)}">
          ${icon('plus')} גם אני רוצה
        </button>
      </div>
    </article>`;
}

function searchable(value) {
  return value.toLocaleLowerCase('he-IL').normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\p{P}/gu, ' ')
    .trim();
}

// Words that show the discreet categories in a search, for someone looking for them.
const discreetWords = ['מין', 'מיני', 'מיניות', 'סקס', 'אינטימי', 'אינטימיות'];

function asksForDiscreet(words) {
  return words.some(word => word.length >= 3 && discreetWords.some(key => key.startsWith(word) || word.startsWith(key)));
}

function renderExploreResults(state) {
  const category = state.category || '';
  const interests = state.interests || [];
  const search = searchable(state.query || '');
  const words = search ? search.split(/\s+/) : [];
  // Relatives open this page too: adult dreams wait until someone asks for them.
  const showDiscreet = asksForDiscreet(words);
  const visibleDreams = catalog.filter(dream => {
    if (category && dream.category !== category) return false;
    if (discreetCategories.has(dream.category) && dream.category !== category
      && !interests.includes(dream.category) && !showDiscreet) return false;
    const extra = discreetCategories.has(dream.category) ? ` ${discreetWords.join(' ')}` : '';
    const text = searchable(`${dream.title} ${dream.category}${extra}`);
    return words.every(word => text.includes(word));
  });

  if (!visibleDreams.length) {
    return `<div class="sv-empty">
      <span class="sv-empty-icon">${icon('search')}</span>
      <h2>אין חלומות שתואמים לחיפוש</h2>
      <p>אפשר לשנות את החיפוש או לכתוב חלום משלך.</p>
      ${addButton()}
    </div>`;
  }

  const recommended = search || category ? [] : visibleDreams.filter(dream => interests.includes(dream.category));
  const remaining = recommended.length
    ? visibleDreams.filter(dream => !interests.includes(dream.category))
    : visibleDreams;
  const rest = [...recommended.slice(6), ...remaining];
  // The whole catalog is long: without a search or a category, it opens in pages.
  const shown = search || category || state.showAllDreams ? rest : rest.slice(0, 24);
  const hidden = rest.length - shown.length;
  const note = discreetCategories.has(category) ? `<p class="sv-discreet-note">${icon('lock')}
    <span>חלומות אישיים למבוגרים. חלום שמוסיפים ללוח החזון או לרשימה פרטית סגורה נשאר רק אצלך. בלוח משותף כל החברים רואים אותו.</span></p>` : '';
  return `
    ${note}
    ${recommended.length ? `<div class="sv-results-group">
      <h2 class="sv-results-heading">${icon('sparkles')} רעיונות בשבילך</h2>
      <div class="sv-card-grid">${recommended.slice(0, 6).map(dreamCard).join('')}</div>
    </div>` : ''}
    ${rest.length ? `<div class="sv-results-group">
      <h2 class="sv-results-heading">${search ? 'תוצאות החיפוש' : recommended.length ? 'עוד חלומות לגלות' : escape(category || 'חלומות לגלות')}</h2>
      <div class="sv-card-grid">${shown.map(dreamCard).join('')}</div>
      ${hidden ? `<div class="sv-more-dreams">
        <button class="sv-button sv-button-secondary" type="button" data-action="more-dreams">${icon('plus')} עוד ${hidden} חלומות</button>
      </div>` : ''}
    </div>` : ''}`;
}

function renderExplore(state) {
  const interests = state.interests || [];
  return `
    <section class="sv-page sv-explore" aria-label="מאגר השראה">
      ${intro('מרחב ההשראה', 'חלומות גדולים, קטנים וכל מה שביניהם.', addButton())}
      <div class="sv-explore-tools">
        <div class="sv-search-line">
          <label class="sv-search">
            ${icon('search')} <span class="sv-visually-hidden">חיפוש חלומות</span>
            <input id="catalog-search" type="search" placeholder="חיפוש חלומות" value="${escape(state.query)}" autocomplete="off">
          </label>
          <button class="sv-button sv-button-secondary" type="button" data-action="toggle-interests" aria-expanded="${Boolean(state.showInterests)}" aria-controls="catalog-interests">
            ${icon('sliders')} תחומי עניין
          </button>
        </div>
        <div id="catalog-interests" ${state.showInterests ? '' : 'hidden'} class="sv-interests">
          <h2>מה מדבר אליך?</h2>
          <p>הבחירות יופיעו קודם בהמלצות שלך.</p>
          <div class="sv-interest-chips">
            ${categories.map(category => chip(category, category, 'interest', interests.includes(category))).join('')}
          </div>
        </div>
        <div class="sv-category-scroll">
          <div class="sv-category-list" role="group" aria-label="סינון לפי קטגוריה">
            ${chip('הכול', '', 'category', !state.category)}
            ${categories.map(category => chip(category, category, 'category', state.category === category)).join('')}
          </div>
        </div>
      </div>
      <div id="catalog-results" aria-live="polite">${renderExploreResults(state)}</div>
    </section>`;
}

function renderFeed() {
  return `
    <section class="sv-page sv-feed" aria-label="פיד השראה">
      ${intro('חלומות של אנשים', 'הצצה לחלומות שמתחילים אצל מישהו אחר.')}
      <p class="sv-demo-note">${icon('sparkles')} פיד לדוגמה</p>
      <div class="sv-card-grid sv-feed-grid">
        ${feed.map((entry, index) => {
          const dream = catalog.find(item => item.id === entry.sourceId);
          if (!dream) return '';
          const initial = entry.initial || [...entry.name][0];
          const color = /^#[\da-f]{3,8}$/i.test(entry.color || '') ? entry.color : '#f0dfd6';
          return `<article class="sv-card sv-feed-card">
            <div class="sv-card-photo">${photo(dream.image, dream.position, index < 3)}</div>
            <div class="sv-feed-content">
              <div class="sv-feed-profile">
                <span class="sv-feed-avatar" style="--sv-avatar:${color}" aria-hidden="true">${escape(initial)}</span>
                <span>${escape(entry.name)}</span>
              </div>
              <h2>${escape(dream.title)}</h2>
              <p>${escape(entry.caption)}</p>
              <button class="sv-card-button" type="button" data-action="choose" data-id="${escape(dream.id)}">
                ${icon('plus')} גם אני רוצה
              </button>
            </div>
          </article>`;
        }).join('')}
      </div>
    </section>`;
}

const avatarColors = ['#f3d9c9', '#e9d6ef', '#d5e6dc', '#f5e1a9', '#d6e3f2', '#f2d2dc'];

function avatarColor(id = '') {
  let sum = 0;
  for (const char of String(id)) sum = (sum * 31 + char.charCodeAt(0)) % 9973;
  return avatarColors[sum % avatarColors.length];
}

function sharedCard(dream, who, closed = false) {
  const scope = dream.scope === 'personal' ? 'פעולה אישית' : 'פעולה משותפת';
  const by = who && dream.addedBy ? who(dream.addedBy, true) : '';
  return `
    <article class="sv-card sv-shared-card">
      <div class="sv-card-photo">${photo(dream.image, dream.position)}</div>
      <div class="sv-card-content">
        <span class="sv-card-category">${closed
          ? `${icon('lock')} ${escape(dream.category || 'חלום אישי')}`
          : `${icon(dream.scope === 'personal' ? 'heart' : 'users')} ${scope}`}</span>
        <h2>${escape(dream.title)}</h2>
        ${dream.due ? `<span class="sv-card-date">${icon('calendar')} ${escape(dateLabel(dream.due))}</span>` : ''}
        ${by ? `<span class="sv-card-by">נוסף על ידי ${escape(by)}</span>` : ''}
      </div>
      <button class="sv-image-card" type="button" data-action="detail" data-id="${escape(dream.id)}" data-scope="shared"
        aria-label="${escape(dream.title)}"></button>
    </article>`;
}

function sharedGrid(dreams, who, closed = false) {
  return dreams.length
    ? `<div class="sv-card-grid sv-shared-grid">${dreams.map(dream => sharedCard(dream, who, closed)).join('')}</div>`
    : `<div class="sv-empty">
        <span class="sv-empty-icon">${icon(closed ? 'lock' : 'users')}</span>
        <h2>${closed ? 'מה ייכנס לרשימה הזאת?' : 'על מה אתם חולמים ביחד?'}</h2>
        <p>אפשר להתחיל בחלום אחד ובפעולה קטנה שתקרב אליו.</p>
      </div>`;
}

// Without an account to share through, "together" is a list kept on this device.
function renderLocalShared(state) {
  const shared = (state.shared || []).filter(dream => !dream.achieved);
  return `
    <section class="sv-page sv-shared" aria-label="חלומות משותפים">
      ${intro('חלומות ביחד', 'רשימת חלומות עם האנשים שתרצו להגשים איתם.',
        `<button class="sv-button sv-button-secondary" type="button" data-action="shared-create">
          ${icon('users')} יצירת רשימה משותפת
        </button>`)}
      <div class="sv-sharing-banner">
        <div class="sv-sharing-mark" aria-hidden="true">${icon('users')}</div>
        <div class="sv-sharing-copy">
          <p>רשימה משותפת · נשמרת בדפדפן הזה בלבד</p>
          <h2>${escape(state.sharedName || 'החלומות שלנו')}</h2>
        </div>
        <button class="sv-button sv-button-primary" type="button" data-action="shared-add">
          ${icon('plus')} הוספת חלום
        </button>
      </div>
      ${sharedGrid(shared, null)}
      <p class="sv-board-note">${state.readOnly
        ? 'כדי לשתף לוח עם אנשים אחרים צריך הרשאת עריכה לעמוד הזה.'
        : 'לוחות ששותפים לכמה אנשים עובדים כשפותחים את העמוד דרך Claude, עם חשבון מחובר.'}</p>
    </section>`;
}

function members(board, who) {
  const ids = [...new Set(board.members || [])];
  return `<ul class="sv-members" aria-label="מי בלוח">${ids.map(id => {
    const name = who(id);
    return `<li><span class="sv-feed-avatar" style="--sv-avatar:${avatarColor(id)}" aria-hidden="true">${escape(name.slice(0, 1))}</span>${escape(name)}</li>`;
  }).join('')}</ul>`;
}

function boardStart(primary = true) {
  return `<div class="sv-board-start">
    <button class="sv-button ${primary ? 'sv-button-primary' : 'sv-button-secondary'}" type="button" data-action="board-create">${icon('users')} לוח משותף חדש</button>
    <button class="sv-button sv-button-secondary" type="button" data-action="board-create" data-value="private">${icon('lock')} רשימה פרטית סגורה</button>
    <button class="sv-button sv-button-secondary" type="button" data-action="board-join">${icon('key')} יש לי קוד הצטרפות</button>
  </div>`;
}

const listsIntro = subtitle => intro('הרשימות שלי', subtitle);

function renderBoards(state) {
  const boards = state.boards || [];
  const board = boards.find(entry => entry.id === state.board) || boards[0];
  if (!board) {
    const waiting = state.legacyShared?.length || 0;
    return `
      <section class="sv-page sv-shared" aria-label="חלומות משותפים">
        ${listsIntro('לוחות משותפים עם האנשים הקרובים לך, ורשימות פרטיות שסגורות לכל השאר.')}
        <div class="sv-empty">
          <span class="sv-empty-icon">${icon('users')}</span>
          <h2>עם מי תרצו לחלום ביחד?</h2>
          <p>פותחים לוח משותף ושולחים קישור למי שרוצים, וכל אחד מוסיף מהמכשיר שלו. מה שרק שלך נכנס לרשימה פרטית סגורה.</p>
          ${boardStart()}
          ${waiting ? `<p class="sv-board-note">${waiting === 1 ? 'החלום מהרשימה המשותפת הקודמת יעבור' : `${waiting} החלומות מהרשימה המשותפת הקודמת יעברו`} ללוח הראשון שייפתח.</p>` : ''}
        </div>
      </section>`;
  }
  const dreams = (state.shared || []).filter(dream => dream.boardId === board.id && !dream.achieved);
  const count = new Set(board.members || []).size;
  return `
    <section class="sv-page sv-shared" aria-label="חלומות משותפים">
      ${listsIntro(board.private ? 'רשימה פרטית סגורה נשמרת רק בחשבון שלך. אף אחד אחר לא יכול לראות אותה.' : 'כל מי שבלוח יכול להוסיף חלומות ולסמן צעדים, כל אחד מהמכשיר שלו.')}
      ${boards.length > 1 ? `<div class="sv-board-chips" role="group" aria-label="הרשימות שלי">${boards.map(entry =>
        `<button class="sv-chip${entry.id === board.id ? ' is-active' : ''}" type="button" data-action="board" data-id="${escape(entry.id)}" aria-pressed="${entry.id === board.id}">${icon(entry.private ? 'lock' : 'users')} ${escape(entry.name)}</button>`).join('')}</div>` : ''}
      <div class="sv-sharing-banner sv-board-banner${board.private ? ' is-private' : ''}">
        <div class="sv-sharing-mark" aria-hidden="true">${icon(board.private ? 'lock' : 'users')}</div>
        <div class="sv-sharing-copy">
          <p>${board.private ? 'רשימה פרטית סגורה · רק לך יש גישה' : `לוח משותף · ${count <= 1 ? 'עוד לא הצטרפו אליו אחרים' : `${count} חברים בלוח`}`}</p>
          <h2>${escape(board.name)}</h2>
          ${board.private ? '' : members(board, state.who)}
        </div>
        <div class="sv-board-actions">
          <button class="sv-button sv-button-primary" type="button" data-action="shared-add">${icon('plus')} הוספת חלום</button>
          ${board.private ? '' : `<button class="sv-button sv-button-secondary" type="button" data-action="board-invite">${icon('link')} הזמנה</button>`}
          <button class="sv-button sv-button-secondary" type="button" data-action="import-list">${icon('upload')} ייבוא מקובץ</button>
          <button class="sv-button sv-button-secondary sv-board-icon" type="button" data-action="board-settings" aria-label="${board.private ? 'הגדרות הרשימה' : 'הגדרות הלוח'}" title="${board.private ? 'הגדרות הרשימה' : 'הגדרות הלוח'}">${icon('settings')}</button>
        </div>
      </div>
      ${sharedGrid(dreams, board.private ? null : state.who, board.private)}
      <div class="sv-board-more">${boardStart(false)}</div>
    </section>`;
}

function renderShared(state) {
  return state.sharing ? renderBoards(state) : renderLocalShared(state);
}

function albumCard(dream, isShared) {
  const date = dateLabel(dream.achievedDate);
  const memoryImage = dream.memoryImages?.[0] || dream.memoryImage;
  return `
    <article class="sv-card sv-album-card">
      <div class="sv-card-photo">${photo(memoryImage || dream.image, memoryImage ? undefined : dream.position)}</div>
      <div class="sv-card-content">
        ${date ? `<span class="sv-card-category">${icon('calendar')} ${escape(date)}</span>` : ''}
        <h2>${escape(dream.title)}</h2>
        ${dream.story ? `<span class="sv-album-story">${escape(dream.story)}</span>` : ''}
      </div>
      <button class="sv-image-card" type="button" data-action="detail" data-id="${escape(dream.id)}"
        ${isShared ? 'data-scope="shared"' : ''} aria-label="${escape(dream.title)}"></button>
    </article>`;
}

function renderAlbum(state) {
  const personal = (state.dreams || []).filter(dream => dream.achieved).slice().reverse();
  const shared = (state.shared || []).filter(dream => dream.achieved).slice().reverse();
  const achievedCards = [...personal.map(dream => albumCard(dream, false)), ...shared.map(dream => albumCard(dream, true))];
  return `
    <section class="sv-page sv-album" aria-label="אלבום ההגשמות">
      ${intro('אלבום ההגשמות', 'רגעים שפעם היו רק חלום.')}
      ${achievedCards.length
        ? `<div class="sv-card-grid sv-album-grid">${achievedCards.join('')}</div>`
        : `<div class="sv-empty">
            <span class="sv-empty-icon">${icon('image')}</span>
            <h2>כאן יישמרו החלומות שהגשמת</h2>
            <p>כשתסמנו ״הגשמתי!״, החלום יופיע כאן עם הזיכרונות שבחרתם לשמור.</p>
          </div>`}
    </section>`;
}

export { renderExploreResults, renderExplore, renderFeed, renderShared, renderAlbum };
