/* סעיף עמותה (21.10.2026) — בדיקות.
   הרצה:  node tools/test-assoc-section-2026-10-21.js

   מה יכול להישבר כאן בשקט:
     1. שם הקובץ — ספטמבר חייב להישאר כמו שהיה, אוקטובר חייב "מספר + שם".
     2. השדה לא ברשימת היתר אחת מארבע (לקוח / שרת / כללים / קריאה)
        → נכתב ונמחק בסנכרון הבא, או שכל עריכת פרטים נדחית.
     3. שינוי סעיף לא מעדכן את שם הקובץ בדרייב (txReceiptSync לא נקרא).
     4. לקוח ישן (בלי השדה) מוחק ערך קיים בגיליון. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let pass = 0, fail = 0;
const ok = (n, c, x) => c ? (pass++, console.log('  ✓ ' + n))
                          : (fail++, console.log('  ✗ ' + n + (x ? '  → ' + x : '')));
const section = t => console.log('\n' + t);
const ROOT = path.join(__dirname, '..');
const DS = fs.readFileSync(path.join(ROOT, 'js', 'data', 'dataService.js'), 'utf8');
const SH = fs.readFileSync(path.join(ROOT, 'js', 'data', 'sheets.js'), 'utf8');
const EX = fs.readFileSync(path.join(ROOT, 'js', 'screens', 'expenses.js'), 'utf8');
const CODE = fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8');
const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');

function env(opts) {
  opts = opts || {};
  const log = [];
  const sb = { console: { log() {}, error() {}, warn() {} } };
  sb.window = sb;
  sb.setTimeout = setTimeout; sb.clearTimeout = clearTimeout;
  sb.setInterval = () => 0; sb.clearInterval = () => {};
  sb.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  sb.document = { addEventListener() {}, querySelector: () => null, getElementById: () => null,
                  createElement: () => ({ style: {}, addEventListener() {}, appendChild() {} }),
                  head: { appendChild() {} }, body: { appendChild() {} }, hidden: false };
  sb.navigator = { onLine: true }; sb.addEventListener = () => {}; sb.location = { href: 'https://x/' };
  const rows = (opts.rows || []).slice();
  sb.CBA = {
    esc: s => String(s), isSuper: true, perms: ['תקציב'], user: { familyId: '1' },
    mock: { transactions: rows, categories: [{ id: 'גינון', name: 'גינון' }, { id: 'תרבות ילדים', name: 'תרבות ילדים' }],
            years: { 'תשפ"ז': { transactions: rows } }, yearList: ['תשפ"ז'],
            currentYear: 'תשפ"ז', _settings: { 'שנה נוכחית': 'תשפ"ז' }, _source: 'sheets' },
    sheets: { markDirty() {}, clearDirty() {}, get: (p, cb) => { cb && cb({ ok: true }); },
              push: (a, p, cb) => { log.push('push:' + a); if (cb) cb({ ok: true }); },
              isConnected: () => true },
    ui: { toast() {} },
    fb: {
      authReady: cb => cb({ uid: 'u' }), ensureDb: cb => cb(null),
      flag: (k, d) => (opts.flags && k in opts.flags) ? opts.flags[k] : d,
      serverNow: () => 'TS',
      nextId: (key, cb) => cb(null, 99),
      createDoc: (c, id, data, cb) => { sb.__doc = data; cb(null); },
      mergeDoc: (c, id, f, cb) => { log.push('merge:' + id); sb.__patch = f; cb(null); },
      deleteDoc: (c, id, cb) => cb(null), updateDoc: (c, id, f, cb) => cb(null)
    }
  };
  vm.createContext(sb);
  vm.runInContext(DS, sb);
  return { sb, log, D: sb.CBA.data };
}
const wait = () => new Promise(r => setTimeout(r, 30));
const base = { id: 1, year: 'תשפ"ז', date: '2026-10-05', supplier: 'גל גינון', amount: 1200,
               categoryId: 'גינון', expenseType: 'supplier', description: 'גיזום', status: 'submitted', familyId: '3' };

(async () => {

section('1. הרשימה');
{
  const { D } = env();
  const L = D.getAssocSections();
  ok('12 סעיפים בדיוק כמו בתמונה', L.length === 12, String(L.length));
  ok('קודים ייחודיים', new Set(L.map(a => a.code)).size === 12);
  ok('701651 = פלמחים הוצאות גינון', D.assocSectionName('701651') === 'פלמחים הוצאות גינון');
  ok('701665 = עמדות טעינה (כולל המקף, כמו במקור)', D.assocSectionName('701665') === 'פלמחים-הוצאות עמדות טעינה חשמליות');
  ok('קוד שמגיע כמספר מהגיליון עדיין מזוהה', D.assocSectionName(701664) === 'פלמחים הוצאות אינטרנט');
  ok('קוד לא מוכר → ריק', D.assocSectionName('123') === '');
}

section('2. 🔴 שם הקובץ — לפני ואחרי אוקטובר');
{
  const { D } = env();
  const sep = D.receiptFileName(Object.assign({}, base, { month: '2026-09', assocSection: '701651' }));
  ok('🔴 ספטמבר — ללא שינוי: הסעיף של CBA', /מתקציב: גינון פירוט/.test(sep), sep);
  const oct = D.receiptFileName(Object.assign({}, base, { month: '2026-10', assocSection: '701651' }));
  ok('🔴 אוקטובר — מספר + שם', oct.indexOf('מתקציב: 701651 פלמחים הוצאות גינון פירוט: גיזום') !== -1, oct);
  ok('ושום זכר לסעיף של CBA', oct.indexOf('מתקציב: גינון') === -1, oct);
  const none = D.receiptFileName(Object.assign({}, base, { month: '2026-11', assocSection: '' }));
  ok('אוקטובר+ בלי סעיף → "טרם שויך"', /מתקציב: טרם שויך פירוט/.test(none), none);
  const noMonth = D.receiptFileName(Object.assign({}, base, { month: '', date: '2026-10-02', assocSection: '701653' }));
  ok('בלי חודש הגשה — לפי תאריך הרכישה', noMonth.indexOf('701653 פלמחים ארועי תרבות') !== -1, noMonth);
  const nextYear = D.receiptFileName(Object.assign({}, base, { month: '2027-03', assocSection: '701660' }));
  ok('ממשיך גם בשנה הבאה', nextYear.indexOf('701660 פלמחים הוצאות שונות') !== -1, nextYear);
  ok('הגבול: 2026-09 לא, 2026-10 כן',
     !D.assocApplies({ month: '2026-09' }) && D.assocApplies({ month: '2026-10' }));
}

section('3. חובה לאישור מאוקטובר');
{
  const { D } = env();
  ok('אוקטובר בלי סעיף עמותה → חסר',
     D.missingApprovalFields(Object.assign({}, base, { month: '2026-10' })).indexOf('סעיף עמותה') !== -1);
  ok('אוקטובר עם סעיף → לא חסר',
     D.missingApprovalFields(Object.assign({}, base, { month: '2026-10', assocSection: '701651' })).indexOf('סעיף עמותה') === -1);
  ok('🔴 ספטמבר → לא נדרש (לא חוסם אישורים ישנים)',
     D.missingApprovalFields(Object.assign({}, base, { month: '2026-09' })).indexOf('סעיף עמותה') === -1);
}

section('4. הצעה חכמה');
{
  const rows = [
    Object.assign({}, base, { id: 1, month: '2026-09', assocSection: '701652' }),
    Object.assign({}, base, { id: 2, month: '2026-10', assocSection: '701651' }),
    Object.assign({}, base, { id: 3, month: '2026-10', categoryId: 'תרבות ילדים', assocSection: '701654' }),
    Object.assign({}, base, { id: 4, month: '2026-10', assocSection: '' })
  ];
  const { D } = env({ rows });
  const s = D.suggestAssocSection('גינון');
  ok('🔴 הבחירה האחרונה לאותו סעיף מנצחת', s && s.code === '701651', JSON.stringify(s));
  ok('תרבות ילדים → 701654', (D.suggestAssocSection('תרבות ילדים') || {}).code === '701654');
  ok('סעיף בלי היסטוריה → אין הצעה', D.suggestAssocSection('אחר') === null);
  ok('לא מציע לתנועה את עצמה', (D.suggestAssocSection('תרבות ילדים', rows[2])) === null);
}

section('5. 🔴 Firestore — המסמך ועריכת פרטים');
{
  const e = env({ flags: { budgetTxFromFirestore: true } });
  e.D.addTransaction(Object.assign({}, base, { id: undefined, month: '2026-10', assocSection: '701651' }));
  await wait();
  ok('המסמך נושא "סעיף עמותה"', e.sb.__doc && e.sb.__doc['סעיף עמותה'] === '701651', JSON.stringify(e.sb.__doc));
  ok('ושם הקובץ במסמך הוא של העמותה', /701651 פלמחים הוצאות גינון/.test(e.sb.__doc['שם קובץ קבלה']));
}
{
  const rows = [Object.assign({}, base, { id: 7, month: '2026-10', status: 'ready', receiptUrl: 'https://drive.google.com/file/d/ABCDEFGHIJKLMNOP/view' })];
  const e = env({ flags: { budgetTxFromFirestore: true }, rows });
  e.D.updateTransaction(7, { assocSection: '701657' });
  await wait();
  ok('עדכון → merge ל-Firestore', e.log.indexOf('merge:תשפ"ז__7') !== -1, JSON.stringify(e.log));
  ok('הפאטץ\' נושא את הסעיף ואת השם החדש',
     e.sb.__patch['סעיף עמותה'] === '701657' && /701657 פלמחים הוצאות ניקיון/.test(e.sb.__patch['שם קובץ קבלה']),
     JSON.stringify(e.sb.__patch));
  ok('🔴 ושם הקבלה בדרייב מתעדכן (txReceiptSync)', e.log.indexOf('push:txReceiptSync') !== -1, JSON.stringify(e.log));
}
{
  /* תיקון אגב: שיוך סעיף תקציבי בלבד (גם לפני אוקטובר) משנה את השם — הקובץ חייב להתעדכן */
  const rows = [Object.assign({}, base, { id: 8, month: '2026-09', categoryId: '', receiptUrl: 'https://drive.google.com/file/d/ABCDEFGHIJKLMNOP/view' })];
  const e = env({ flags: { budgetTxFromFirestore: true }, rows });
  e.D.updateTransaction(8, { categoryId: 'גינון' });
  await wait();
  ok('🔴 שיוך סעיף תקציבי באישור מעדכן גם את הקובץ בדרייב', e.log.indexOf('push:txReceiptSync') !== -1, JSON.stringify(e.log));
}
{
  const rows = [Object.assign({}, base, { id: 9, month: '2026-10', assocSection: '701651', receiptUrl: 'https://drive.google.com/file/d/ABCDEFGHIJKLMNOP/view' })];
  const e = env({ flags: { budgetTxFromFirestore: true }, rows });
  e.D.updateTransaction(9, { buyer: 'אותו שם' });
  await wait();
  ok('שינוי שלא נוגע בשם — בלי קריאה מיותרת ל-Apps Script', e.log.indexOf('push:txReceiptSync') === -1, JSON.stringify(e.log));
}

section('6. 🔴 ארבע רשימות ההיתר');
const between = (src, a, b) => { const i = src.indexOf(a); return i === -1 ? '' : src.slice(i, src.indexOf(b, i)); };
ok('לקוח: TX_DETAIL_FIELDS', /var TX_DETAIL_FIELDS = \[[^\]]*"סעיף עמותה"/.test(DS));
ok('שרת: BTX_ALLOWED_COLS', /var BTX_ALLOWED_COLS = \[[\s\S]*?'סעיף עמותה'[\s\S]*?\];/.test(CODE) &&
   between(CODE, 'var BTX_ALLOWED_COLS', '];').indexOf("'סעיף עמותה'") !== -1);
ok('כללים: txAllowedFields', between(RULES, 'function txAllowedFields', '}').indexOf("'סעיף עמותה'") !== -1);
ok('🔴 כללים: txDetailsUpdateOk (אחרת כל עריכת פרטים נדחית)',
   between(RULES, 'function txDetailsUpdateOk', 'match /budgetTx').indexOf("'סעיף עמותה'") !== -1);
ok('קריאה: KNOWN_TX_HEADERS (אחרת נבלע ב-customFields)', /KNOWN_TX_HEADERS = \[[^\]]*"סעיף עמותה"/.test(SH));
ok('קריאה: toTx ממלא assocSection', /assocSection: String\(row\["סעיף עמותה"\]/.test(SH));

section('7. 🔴 השרת: לקוח ישן לא מוחק ערך קיים');
{
  const fn = between(CODE, 'function saveTransactionRow_', 'var n = Math.max(sh.getLastRow() - 1, 0);');
  ok('הסעיף נכתב רק כשהלקוח שלח אותו', /hasOwnProperty\.call\(t, 'assocSection'\)/.test(fn), fn.slice(0, 80));
  ok('ואינו בתוך האובייקט הקבוע (שהיה כותב ריק)', !/'סעיף עמותה': String\(t\.assocSection/.test(fn));
  ok('העמודה נוצרת רק כשיש ערך', /indexOf\('סעיף עמותה'\) === -1 && String\(t\.assocSection/.test(fn));
  const mir = between(CODE, 'function btxMirrorYear_', 'function btxMirrorToSheet_');
  ok('🔴 המראה יוצרת את העמודה (אחרת btxPushRows_ מוחק את הערך)', /setValue\('סעיף עמותה'\)/.test(mir));
}

section('8. המסכים');
ok('מגירה: בורר + נשמר ב"שמור"', /data-field="assocSection"/.test(EX) && /assocSection: state\.assocSection \|\| ""/.test(EX));
ok('חלון הסיווג: חוסם אישור בלי סעיף מאוקטובר', /assocNeed && !assoc/.test(EX));
ok('תור אישורים: כפתור "אשר" תלוי גם בסעיף עמותה', /canOk\(cat, assoc\)/.test(EX));
ok('באנר השלמה + חלון שיוך מרוכז', /function txOpenAssocFill/.test(EX) && /\$\{txAssocBannerHTML\(\)\}/.test(EX));
ok('🔴 בחירה ידנית לא נדרסת כשמחליפים סעיף תקציבי', /state\.assocSection && !state\._assocAuto\)+ return/.test(EX));

console.log('\n' + (fail ? '❌' : '✓') + '  ' + pass + ' עברו, ' + fail + ' נכשלו');
process.exit(fail ? 1 : 0);
})();
