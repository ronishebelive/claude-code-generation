// Next-step ideas written by Claude for one dream. Works only inside a Claude
// artifact; everywhere else (and when the viewer declines) it returns null and
// the page falls back to the ready-made ideas.

let samplePromise;
let unavailable = false;
const permanent = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);

function getSample() {
  samplePromise ??= typeof globalThis.claude?.use === 'function'
    ? globalThis.claude.use('sample').catch(() => null)
    : Promise.resolve(null);
  return samplePromise;
}

function prompt({ title, category, due, done, current, avoid }) {
  const list = items => items.length ? items.map(item => `- ${item}`).join('\n') : '- אין';
  return `תפקידך: לעזור למשתמשת באפליקציה "יום אחד", לוח חלומות בעברית, לבחור את הצעד הקטן הבא בדרך לחלום.

החלום: ${title}
קטגוריה: ${category || 'חלום אישי'}
תאריך יעד: ${due || 'לא נקבע'}
צעדים שכבר עשתה:
${list(done)}
${current ? `הצעד שהיא עובדת עליו עכשיו: ${current}\n` : ''}הצעות שכבר ראתה (לא לחזור עליהן):
${list(avoid)}

כתבי 3 הצעות לצעד הבא. כל הצעה:
- פעולה אחת קטנה וקונקרטית שאפשר לעשות השבוע, בין 10 דקות לשעה.
- ממשיכה את מה שכבר נעשה ולא חוזרת עליו.
- נפתחת בשם פועל, כמו "לבדוק", "לכתוב", "לשאול".
- עד 12 מילים, בעברית פשוטה ומדוברת. בלי מקף ארוך, בלי סימני קריאה ובלי עצות כלליות.
שלוש ההצעות שונות זו מזו: למשל אחת שאוספת מידע, אחת של עשייה, ואחת שמערבת אדם אחר.

החזירי רק JSON בצורה: {"ideas": ["...", "...", "..."]}`;
}

// Resolves to an array of ideas, null when Claude is not available here,
// or {error} with the reason a call failed.
export async function suggestSteps(context, { fresh = false } = {}) {
  if (unavailable) return null;
  const sample = await getSample();
  if (!sample) return null;
  try {
    const value = await sample.json(prompt({ done: [], avoid: [], ...context }), {
      modelTier: 'quick',
      ...(fresh ? { cache: false } : {}),
    });
    const ideas = (Array.isArray(value) ? value : value?.ideas ?? [])
      .map(idea => String(idea ?? '').replace(/\s+/g, ' ').trim())
      .filter(idea => idea && idea.length <= 160)
      .slice(0, 3);
    return ideas.length ? ideas : { error: 'empty_completion' };
  } catch (error) {
    if (permanent.has(error?.code)) {
      unavailable = true;
      return null;
    }
    return { error: error?.code || 'upstream_error' };
  }
}
