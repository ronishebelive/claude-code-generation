import { escapeHTML as esc, formatDate, icon, assetURL } from './ui.js';
import { categories } from './catalog.js';

const fallbackCover = 'assets/vision-6.webp';

function shell(title, content, options = {}) {
  const container = options.form ? 'form' : 'div';
  return `<${container} class="dream-dialog${options.immersive ? ' dream-dialog--immersive' : ''}"${options.form ? ` data-form="${options.form}"` : ''}>
    <button type="button" class="dream-dialog__close" data-action="close" aria-label="סגירה">${icon('x', 19)}</button>
    ${options.image ?? ''}
    <div class="dream-dialog__content">
      ${options.eyebrow ? `<div class="dream-dialog__eyebrow">${options.eyebrow}</div>` : ''}
      <h2 id="dialog-title" class="dream-dialog__title" tabindex="-1">${esc(title)}</h2>
      ${options.caption ? `<p class="dream-dialog__caption">${esc(options.caption)}</p>` : ''}
      ${content}
    </div>
  </${container}>`;
}

function cover(src, { position, alt = '', upload = false } = {}) {
  return `<div class="dream-dialog__cover">
    <img src="${esc(assetURL(src || fallbackCover))}" alt="${esc(alt)}"${position ? ` style="object-position:${esc(position)}"` : ''}${upload ? ' data-image-preview' : ''}>
    ${upload ? `<label class="dream-dialog__cover-upload">
      ${icon('upload', 15)} <span>העלאת תמונה</span>
      <input class="dream-dialog__file" type="file" name="image" accept="image/*">
    </label>` : ''}
  </div>`;
}

function field(label, markup) {
  return `<label class="dream-dialog__field"><span>${esc(label)}</span>${markup}</label>`;
}

function scopePicker(scope = 'joint') {
  return `<fieldset class="dream-dialog__scope">
    <legend>למי הפעולה?</legend>
    <div class="dream-dialog__scope-options">
      <label><input type="radio" name="scope" value="joint"${scope === 'joint' ? ' checked' : ''}><span>משותפת</span></label>
      <label><input type="radio" name="scope" value="personal"${scope === 'personal' ? ' checked' : ''}><span>אישית</span></label>
    </div>
  </fieldset>`;
}

function submit(label, iconName) {
  return `<button type="submit" class="button primary dream-dialog__submit">${iconName ? icon(iconName, 18) : ''}${esc(label)}</button>`;
}

function action(label, name, iconName, className = 'dream-dialog__quiet') {
  return `<button type="button" class="${className}" data-action="${name}">${iconName ? icon(iconName, 17) : ''}${esc(label)}</button>`;
}

function suggestions() {
  return `<div class="dream-dialog__ideas">
    <button type="button" class="dream-dialog__idea-toggle" data-action="ideas" aria-expanded="false" aria-controls="dialog-ideas">${icon('sparkles', 17)}תני לי רעיונות</button>
    <div id="dialog-ideas" class="dream-dialog__idea-panel" data-ideas hidden>
      <p data-ideas-label aria-live="polite"></p>
      <div class="dream-dialog__idea-options" data-idea-options></div>
      <button type="button" class="dream-dialog__quiet" data-action="more-ideas" hidden>${icon('sparkles', 16)}רעיונות אחרים</button>
    </div>
  </div>`;
}

// A dream on a board other people see, as opposed to one of the person's own lists.
const together = ({ shared, board }) => Boolean(shared && !board?.private);

function addDialog({ source, title, shared, board }) {
  return shell(board?.private ? 'חלום חדש לרשימה' : shared ? 'חלום משותף חדש' : 'מוסיפים חלום', `
    <div class="dream-dialog__form">
      ${field('שם החלום', `<input name="title" required maxlength="120" value="${esc(title ?? source?.title ?? '')}" placeholder="מה תמיד חלמת לעשות?">`)}
      ${field('תאריך יעד להגשמה', '<input name="due" type="date" required>')}
      ${field('מה הדבר הראשון שאעשה כדי להגשים אותו?', '<textarea name="action" required maxlength="500" rows="2" placeholder="מספיק צעד אחד קטן…"></textarea>')}
      ${suggestions()}
      ${together({ shared, board }) ? scopePicker() : ''}
      ${submit(board?.private ? 'מוסיפים לרשימה' : shared ? 'מוסיפים ללוח המשותף' : 'מוסיפים לחלומות שלי', 'plus')}
    </div>`, { form: 'add', image: cover(source?.image, { position: source?.position, upload: true }), caption: board?.name });
}

function completedLabel(count) {
  if (count === 1) return 'פעולה אחת הושלמה';
  return `${count || 0} פעולות הושלמו`;
}

function reminderLabel(value) {
  const [date, time] = value.split('T');
  return `${formatDate(date)}${time ? ` · ${time.slice(0, 5)}` : ''}`;
}

function stepsList(steps, who) {
  return `<ol class="dream-dialog__steps-list">${steps.map(step => {
    const note = [who && step.by ? who(step.by) : '', step.date ? formatDate(step.date, { month: 'short', day: 'numeric' }) : ''].filter(Boolean).join(' · ');
    return `<li><span>${esc(step.text)}</span>${note ? `<small>${esc(note)}</small>` : ''}</li>`;
  }).join('')}</ol>`;
}

function stepsSection(steps, title, who) {
  if (!steps?.length) return '';
  return `<details class="dream-dialog__steps">
    <summary>${icon('checkCircle', 17)} ${esc(title)} <span>(${steps.length})</span><span class="dream-dialog__chevron">${icon('chevronDown', 16)}</span></summary>
    ${stepsList(steps, who)}
  </details>`;
}

function eyebrowFor({ dream, shared, board }) {
  if (board?.private) return `${icon('lock', 17)} ${esc(board.name)}`;
  if (shared) return `${icon('users', 17)} ${esc(board?.name || 'חלום משותף')}`;
  return esc(dream.category || '');
}

function addedBy({ dream, who, ...modal }) {
  if (!together(modal) || !who || !dream.addedBy) return '';
  return `<div>${icon('users', 18)}<span>נוסף על ידי</span><strong>${esc(who(dream.addedBy))}</strong></div>`;
}

function achievedDialog(modal) {
  const { dream } = modal;
  const uniqueImages = [...new Set([...(dream.memoryImages ?? []), dream.memoryImage].filter(Boolean))];
  const [coverImage, ...otherImages] = uniqueImages;
  return shell(dream.title, `
    <div class="dream-dialog__facts">
      ${dream.achievedDate ? `<div>${icon('calendar', 18)}<span>תאריך ההגשמה</span><strong>${esc(formatDate(dream.achievedDate))}</strong></div>` : ''}
      <div>${icon('checkCircle', 18)}<strong>${esc(completedLabel(dream.completed))}</strong></div>
      ${addedBy(modal)}
    </div>
    ${dream.story ? `<div class="dream-dialog__story"><h3>הסיפור שלי</h3><p>${esc(dream.story)}</p></div>` : ''}
    ${stepsSection(dream.steps, 'הדרך לשם', together(modal) && modal.who)}
    ${otherImages.length ? `<div class="dream-dialog__memory-images">${otherImages.map((image, index) => `<img src="${esc(assetURL(image))}" alt="תמונה ${index + 2} מהגשמת החלום" loading="lazy">`).join('')}</div>` : ''}
    <div class="dream-dialog__detail-footer">
      <div class="dream-dialog__actions">${action('עריכה', 'edit', 'pencil')}</div>
    </div>`, {
    image: cover(coverImage || dream.image, {
      position: coverImage ? undefined : dream.position,
      alt: coverImage ? 'תמונה מהגשמת החלום' : '',
    }),
    eyebrow: `${icon('trophy', 17)} חלום שהוגשם${modal.shared && modal.board ? ` · ${esc(modal.board.name)}` : ''}`,
    immersive: true,
  });
}

function activeDialog(modal) {
  const { dream, overdue } = modal;
  const shared = together(modal);
  return shell(dream.title, `
    <div class="dream-dialog__facts">
      <div>${icon('calendar', 18)}<span>תאריך יעד</span><strong>${esc(formatDate(dream.due) || 'עוד לא נקבע')}</strong></div>
      <div>${icon('checkCircle', 18)}<strong>${esc(completedLabel(dream.completed))}</strong></div>
      ${dream.reminder ? `<div>${icon('bell', 18)}<span>תזכורת</span><strong>${esc(reminderLabel(dream.reminder))}</strong></div>` : ''}
      ${addedBy(modal)}
    </div>
    ${overdue ? `<section class="dream-dialog__overdue">
      <h3>${icon('clock', 17)} תאריך היעד חלף</h3>
      <div class="dream-dialog__actions">
        ${action('דוחים את היעד', 'reschedule')}
        ${action('ממשיכים עם החלום', 'continue')}
        ${action('מוותרים על החלום', 'discard', '', 'dream-dialog__quiet dream-dialog__quiet--muted')}
      </div>
    </section>` : ''}
    ${dream.action ? `<section class="dream-dialog__next">
      <div class="dream-dialog__next-label">${icon('target', 17)} הפעולה הנוכחית${shared ? `<span class="dream-dialog__scope-tag">${dream.scope === 'personal' ? 'אישית' : 'משותפת'}</span>` : ''}</div>
      <p>${esc(dream.action)}</p>
      ${action('עשיתי את זה!', 'complete', 'check', 'button primary dream-dialog__submit')}
    </section>` : `<section class="dream-dialog__next">
      <div class="dream-dialog__next-label">${icon('target', 17)} הפעולה הבאה</div>
      <form class="dream-dialog__form" data-form="next">
        ${field('מה אעשה עכשיו?', '<textarea name="action" required maxlength="500" rows="2" placeholder="הצעד הבא שלי…"></textarea>')}
        ${suggestions()}
        ${shared ? scopePicker(dream.scope) : ''}
        ${submit('שמירת הפעולה הבאה', 'check')}
      </form>
    </section>`}
    ${stepsSection(dream.steps, 'הדרך עד עכשיו', shared && modal.who)}
    <div class="dream-dialog__detail-footer">
      <div class="dream-dialog__actions">
        ${action(dream.reminder ? 'עריכת תזכורת' : 'הגדרת תזכורת', 'reminder', 'bell')}
        ${overdue ? '' : action('שינוי תאריך', 'reschedule', 'calendar')}
        ${action('עריכה', 'edit', 'pencil')}
      </div>
      ${action('הגשמתי!', 'fulfill', 'trophy', 'button secondary dream-dialog__fulfill')}
    </div>`, {
    image: cover(dream.image, { position: dream.position }),
    eyebrow: eyebrowFor(modal),
    immersive: true,
  });
}

function reminderDialog(dream) {
  return shell('תזכורת לחלום', `
    <form class="dream-dialog__form" data-form="reminder">
      ${field('מתי להזכיר?', `<input name="reminder" type="datetime-local" value="${esc(dream.reminder ?? '')}" required>`)}
      <p class="dream-dialog__hint">התזכורת תופיע בתוך האפליקציה.</p>
      ${submit('שמירת התזכורת', 'bell')}
      <div class="dream-dialog__actions">
        ${action('חזרה לחלום', 'back-detail')}
        ${dream.reminder ? action('הסרת תזכורת', 'clear-reminder', '', 'dream-dialog__quiet dream-dialog__quiet--muted') : ''}
      </div>
    </form>`, { eyebrow: icon('bell', 22), caption: dream.title });
}

function rescheduleDialog(dream) {
  return shell('תאריך יעד חדש', `
    <form class="dream-dialog__form" data-form="reschedule">
      ${field('מתי מתאים לך להגשים את החלום?', `<input name="due" type="date" value="${esc(dream.due)}" required>`)}
      ${submit('שמירת התאריך', 'calendar')}
      ${action('חזרה לחלום', 'back-detail')}
    </form>`, { eyebrow: icon('calendar', 23), caption: dream.title });
}

function fulfillDialog(dream) {
  return shell('הגשמת חלום!', `
    <form class="dream-dialog__form" data-form="fulfill">
      ${field('מתי זה קרה? (לא חובה)', '<input name="achievedDate" type="date">')}
      ${field('הסיפור שלי (לא חובה)', '<textarea name="story" maxlength="2000" rows="3" placeholder="מה אשמח לזכור מהרגע הזה?"></textarea>')}
      <label class="dream-dialog__memory-upload">${icon('image', 21)}
        <span><strong>תמונות מהחלום (לא חובה)</strong><small data-memory-file-count>בחירת תמונות מהטלפון או מהמחשב</small></span>
        <input class="dream-dialog__file" name="images" type="file" accept="image/*" multiple>
      </label>
      ${submit('שמירה באלבום ההגשמות', 'trophy')}
      ${action('חזרה לחלום', 'back-detail')}
    </form>`, { eyebrow: icon('trophy', 25), caption: dream.title });
}

function discardDialog(dream, remove = false) {
  return shell(remove ? 'למחוק את החלום?' : 'לוותר על החלום?', `
    <p class="dream-dialog__hint">${remove
      ? 'החלום, הצעדים והזיכרונות שלו יימחקו. אי אפשר לשחזר אותם אחר כך.'
      : 'אם בוחרים לוותר, החלום יוסר מלוח החזון.'}</p>
    <div class="dream-dialog__actions dream-dialog__actions--confirm">
      ${action('חזרה לחלום', 'back-detail', '', 'button secondary')}
      ${action(remove ? 'מחיקה' : 'מוותרים על החלום', 'confirm-discard', '', 'button primary')}
    </div>`, { caption: dream.title });
}

function editDialog(dream) {
  const options = [...new Set([...categories, 'חלום אישי', dream.category].filter(Boolean))];
  return shell('עריכת החלום', `
    <div class="dream-dialog__form">
      ${field('שם החלום', `<input name="title" required maxlength="120" value="${esc(dream.title)}">`)}
      ${field('קטגוריה', `<select name="category">${options.map(option =>
        `<option${option === (dream.category || 'חלום אישי') ? ' selected' : ''}>${esc(option)}</option>`).join('')}</select>`)}
      ${dream.achieved
        ? `${field('מתי זה קרה?', `<input name="achievedDate" type="date" value="${esc(dream.achievedDate ?? '')}">`)}
          ${field('הסיפור שלי', `<textarea name="story" maxlength="2000" rows="3">${esc(dream.story ?? '')}</textarea>`)}`
        : `${field('תאריך יעד', `<input name="due" type="date" value="${esc(dream.due ?? '')}">`)}
          ${field('הפעולה הנוכחית', `<textarea name="action" maxlength="500" rows="2" placeholder="אפשר להשאיר ריק ולבחור אחר כך">${esc(dream.action ?? '')}</textarea>`)}`}
      ${submit('שמירת השינויים', 'check')}
      <div class="dream-dialog__actions">
        ${action('חזרה לחלום', 'back-detail')}
        ${action('מחיקת החלום', 'delete', '', 'dream-dialog__quiet dream-dialog__quiet--muted')}
      </div>
    </div>`, { form: 'edit', image: cover(dream.image, { position: dream.position, upload: true }) });
}

function sharedCreateDialog(name) {
  return shell('לוח חלומות משותף', `
    <form class="dream-dialog__form" data-form="shared-create">
      ${field('שם הלוח המשותף', `<input name="sharedName" value="${esc(name ?? '')}" placeholder="למשל: החלומות שלי ושל נועה" maxlength="80" required>`)}
      <p class="dream-dialog__hint">בשלב הזה הלוח נשמר רק אצלך ועוד לא נשלח לאף אחד.</p>
      ${submit('שמירת הלוח', 'users')}
    </form>`, { eyebrow: icon('users', 24) });
}

function boardCreateDialog({ private: closed, name }) {
  return shell(closed ? 'רשימה פרטית סגורה' : 'לוח משותף חדש', `
    <form class="dream-dialog__form" data-form="board-create">
      ${field(closed ? 'שם הרשימה' : 'שם הלוח', `<input name="boardName" value="${esc(name ?? '')}" placeholder="${closed ? 'למשל: רק שלי, החלומות לשנה הבאה' : 'למשל: החלומות שלנו, המשפחה'}" maxlength="60" required>`)}
      <p class="dream-dialog__hint">${closed
        ? 'הרשימה נשמרת בחלק הפרטי של החשבון שלך. אי אפשר להזמין אליה אנשים, ואף אחד אחר לא יכול לראות אותה.'
        : 'אחרי שהלוח נפתח אפשר לשלוח קישור לאנשים שרוצים לחלום איתם ביחד.'}</p>
      ${submit(closed ? 'פתיחת הרשימה' : 'פתיחת הלוח', closed ? 'lock' : 'users')}
    </form>`, { eyebrow: icon(closed ? 'lock' : 'users', 24) });
}

function boardInviteDialog({ board, link, owner }) {
  const message = `בואו לחלום איתי ביחד בלוח "${board.name}": ${link}`;
  return shell('הזמנה ללוח', `
    <ol class="invite-steps">
      <li>
        <strong>לשתף את העמוד עם הרשאת עריכה</strong>
        <span>${owner
          ? 'בכפתור השיתוף שבראש העמוד מוסיפים את כתובת המייל של מי שמזמינים ובוחרים הרשאת עריכה. בלי הרשאת עריכה אפשר רק להסתכל.'
          : 'רק הבעלים של העמוד יכולים לשתף אותו. כדאי לבקש מהם להוסיף את מי שמזמינים, עם הרשאת עריכה.'}</span>
      </li>
      <li>
        <strong>לשלוח את קישור ההצטרפות</strong>
        <span>מי שפותח את הקישור מצטרף ללוח בלחיצה אחת.</span>
        <div class="invite-link">
          <input name="invite-link" value="${esc(link)}" readonly dir="ltr" aria-label="קישור ההצטרפות">
          <button type="button" class="button secondary" data-action="copy-link">${icon('copy', 17)} העתקה</button>
        </div>
        <a class="button secondary invite-whatsapp" href="${esc(`https://wa.me/?text=${encodeURIComponent(message)}`)}" target="_blank" rel="noopener">${icon('send', 17)} שליחה בוואטסאפ</a>
        <span class="invite-code">אפשר גם להקליד את הקוד: <strong dir="ltr">${esc(board.code)}</strong></span>
      </li>
    </ol>
    <p class="dream-dialog__hint">הלוח מופיע רק למי שהצטרף אליו, אבל זו לא נעילה מאובטחת. לדברים רגישים עדיף רשימה פרטית סגורה.</p>`,
  { eyebrow: icon('link', 24), caption: board.name });
}

function boardJoinDialog({ code, unavailable }) {
  if (unavailable) {
    return shell('הצטרפות ללוח משותף', `
      <p class="dream-dialog__hint">${unavailable === 'read-only'
        ? 'כדי להצטרף ללוח צריך הרשאת עריכה לעמוד הזה. אפשר לבקש מהבעלים של העמוד לשתף אותו איתך עם הרשאת עריכה, ואז לפתוח שוב את הקישור.'
        : 'לוחות משותפים עובדים כשפותחים את העמוד דרך Claude, עם חשבון מחובר. אחרי ההתחברות אפשר לפתוח שוב את הקישור.'}</p>
      ${action('הבנתי', 'close', '', 'button primary dream-dialog__submit')}`, { eyebrow: icon('key', 24) });
  }
  return shell('הצטרפות ללוח משותף', `
    <form class="dream-dialog__form" data-form="board-join">
      ${field('קוד ההצטרפות', `<input name="code" value="${esc(code ?? '')}" required maxlength="24" dir="ltr" autocomplete="off" autocapitalize="off" spellcheck="false">`)}
      <p class="dream-dialog__hint">את הקוד מקבלים ממי שפתח את הלוח, בתוך קישור ההזמנה או בנפרד.</p>
      ${submit('הצטרפות ללוח', 'users')}
    </form>`, { eyebrow: icon('key', 24) });
}

function boardSettingsDialog({ board, who, creator }) {
  const closed = board.private;
  const ids = [...new Set(board.members ?? [])];
  const muted = 'dream-dialog__quiet dream-dialog__quiet--muted';
  return shell(closed ? 'הגדרות הרשימה' : 'הגדרות הלוח', `
    <form class="dream-dialog__form" data-form="board-rename">
      ${field(closed ? 'שם הרשימה' : 'שם הלוח', `<input name="boardName" value="${esc(board.name)}" maxlength="60" required>`)}
      ${submit('שמירת השם', 'check')}
    </form>
    ${closed ? '<p class="dream-dialog__hint board-private-note">רשימה פרטית סגורה: רק לך יש גישה אליה.</p>' : `<div class="board-members">
      <h3>מי בלוח</h3>
      <ul>${ids.map(id => `<li>${esc(who(id))}</li>`).join('')}</ul>
    </div>`}
    <div class="dream-dialog__actions">
      ${closed ? action('מחיקת הרשימה', 'board-delete', '', muted) : `${action('יציאה מהלוח', 'board-leave', '', muted)}
        ${creator || ids.length <= 1 ? action('מחיקת הלוח', 'board-delete', '', muted) : ''}`}
    </div>`, { eyebrow: icon(closed ? 'lock' : 'settings', 24), caption: board.name });
}

function boardConfirmDialog({ board, confirm }) {
  const [title, text, label] = board.private
    ? ['למחוק את הרשימה?', 'הרשימה וכל החלומות שבה יימחקו. אי אפשר לשחזר אותם.', 'מחיקה']
    : confirm === 'delete'
      ? ['למחוק את הלוח?', 'הלוח וכל החלומות שבו יימחקו אצל כל מי שבלוח. אי אפשר לשחזר אותם.', 'מחיקה']
      : ['לצאת מהלוח?', 'הלוח והחלומות שבו יישארו אצל שאר החברים. אפשר לחזור אליו בעזרת קוד ההצטרפות.', 'יציאה מהלוח'];
  return shell(title, `
    <p class="dream-dialog__hint">${text}</p>
    <div class="dream-dialog__actions dream-dialog__actions--confirm">
      ${action('חזרה', 'board-settings', '', 'button secondary')}
      ${action(label, 'board-confirm', '', 'button primary')}
    </div>`, { caption: board.name });
}

function importDialog({ targets, target }) {
  return shell('ייבוא רשימה מקובץ', `
    <form class="dream-dialog__form" data-form="import-list">
      <label class="dream-dialog__memory-upload">${icon('upload', 21)}
        <span><strong>בחירת קובץ טקסט</strong><small data-import-file>קובץ שבו כל חלום כתוב בשורה משלו</small></span>
        <input class="dream-dialog__file" name="file" type="file" accept=".txt,.text,.md,.csv,text/plain,text/markdown,text/csv">
      </label>
      ${field('החלומות, כל אחד בשורה משלו', '<textarea name="lines" rows="7" maxlength="20000" required placeholder="ללמוד לרקוד טנגו&#10;לטייל ביפן&#10;לכתוב ספר"></textarea>')}
      <p class="dream-dialog__hint">אפשר גם להדביק כאן רשימה, ולערוך אותה לפני ההוספה. מספרים ותבליטים בתחילת שורה יורדים לבד.</p>
      ${targets.length > 1
        ? field('לאן להוסיף?', `<select name="target">${targets.map(entry => `<option value="${esc(entry.id)}"${entry.id === target ? ' selected' : ''}>${esc(entry.label)}</option>`).join('')}</select>`)
        : `<input type="hidden" name="target" value="${esc(targets[0]?.id ?? 'vision')}">`}
      <button type="submit" class="button primary dream-dialog__submit">${icon('plus', 18)}<span data-import-count>הוספת החלומות</span></button>
    </form>`, { eyebrow: icon('upload', 24) });
}

function renderDialog(modal) {
  switch (modal.kind) {
    case 'add': return addDialog(modal);
    case 'detail': return modal.dream.achieved ? achievedDialog(modal) : activeDialog(modal);
    case 'reminder': return reminderDialog(modal.dream);
    case 'reschedule': return rescheduleDialog(modal.dream);
    case 'fulfill': return fulfillDialog(modal.dream);
    case 'discard': return discardDialog(modal.dream);
    case 'delete': return discardDialog(modal.dream, true);
    case 'edit': return editDialog(modal.dream);
    case 'shared-create': return sharedCreateDialog(modal.name);
    case 'board-create': return boardCreateDialog(modal);
    case 'board-invite': return boardInviteDialog(modal);
    case 'board-join': return boardJoinDialog(modal);
    case 'board-settings': return boardSettingsDialog(modal);
    case 'board-confirm': return boardConfirmDialog(modal);
    case 'import': return importDialog(modal);
    default: return '';
  }
}

export { renderDialog };
