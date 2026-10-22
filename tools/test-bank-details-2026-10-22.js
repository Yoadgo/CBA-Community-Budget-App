/* פרטי בנק בתשלום לספק (22.10.26).
   הרצה:  node tools/test-bank-details-2026-10-22.js

   🔴 הבאג: תושב (או מנהל) הזין בנק + סניף + מספר חשבון, ונשמר רק
   מספר/שם הבנק. מסלול Firestore כתב לעמודה "בנק" את bankName בלבד —
   הסניף והחשבון נזרקו בשקט. מסלול Apps Script הישן של התושב איחד
   נכון, ולכן הבאג הופיע רק אחרי המעבר ל-Firestore.

   מה המארז מוודא:
     1. bankJoin / bankSplit — הלוך-חזור יציב, בלי "בנק בנק".
     2. הוספת מנהל דרך Firestore — שלושת השדות במסמך.
     3. בקשת תושב דרך Firestore — שלושת השדות במסמך.
     4. קריאה (toTx) מפרקת את התא בחזרה לשלושה שדות.
     5. השרת (bankJoin_ ב-Code.gs) מחזיר בדיוק את אותו טקסט כמו הלקוח. */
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
const CODE = fs.readFileSync(path.join(ROOT, 'apps-script', 'Code.gs'), 'utf8');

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
  sb.CBA = {
    esc: s => String(s), isSuper: true, perms: ['תקציב'], user: { familyId: '1' },
    mock: { transactions: [], categories: [], years: {}, yearList: ['תשפ"ז'],
            currentYear: 'תשפ"ז', _settings: { 'שנה נוכחית': 'תשפ"ז' }, _source: 'sheets' },
    sheets: { markDirty() {}, clearDirty() {}, get: (p, cb) => { cb && cb({ ok: true }); },
              push: (a, p, cb) => { log.push('push:' + a); sb.__push = p; if (cb) cb({ ok: true }); },
              postReadProgress: (a, p, prog, cb) => { log.push('post:' + a); sb.__post = p;
                cb({ ok: true, url: 'https://drive/x', fileName: 'f', familyId: '3' }); },
              isConnected: () => true },
    ui: { toast() {} },
    fb: {
      authReady: cb => cb({ uid: 'u' }),
      ensureDb: cb => cb(null),
      flag: (k, d) => (opts.flags && k in opts.flags) ? opts.flags[k] : d,
      serverNow: () => 'SERVER_TS',
      nextId: (key, cb) => cb(null, 77),
      createDoc: (c, id, data, cb) => { log.push('create:' + id); sb.__doc = data; cb(null); },
      mergeDoc: (c, id, f, cb) => { sb.__patch = f; cb(null); },
      deleteDoc: (c, id, cb) => cb(null),
      updateDoc: (c, id, f, cb) => cb(null)
    }
  };
  vm.createContext(sb);
  vm.runInContext(DS, sb);
  return { sb, log, D: sb.CBA.data, C: sb.CBA };
}
const wait = () => new Promise(r => setTimeout(r, 30));

/* bankJoin_ מהשרת — חילוץ שתי הפונקציות והרצה */
const gsSb = {};
vm.createContext(gsSb);
{
  const a = CODE.indexOf('function bankStrip_(');
  const b = CODE.indexOf('function saveTransactionRow_(');
  vm.runInContext(CODE.slice(a, b), gsSb);
}

(async () => {
  const { C } = env();
  const FULL = 'בנק 12 סניף 768 חשבון 521548';

  section('1. bankJoin / bankSplit');
  ok('שלושה שדות → תא אחד', C.bankJoin({ bankName: '12', bankBranch: '768', bankAccount: '521548' }) === FULL,
     C.bankJoin({ bankName: '12', bankBranch: '768', bankAccount: '521548' }));
  const sp = C.bankSplit(FULL);
  ok('תא אחד → שלושה שדות', sp.bankName === '12' && sp.bankBranch === '768' && sp.bankAccount === '521548',
     JSON.stringify(sp));
  ok('🔴 הלוך-חזור יציב (לא "בנק בנק")', C.bankJoin(C.bankSplit(FULL)) === FULL);
  ok('🔴 תא מאוחד בתוך bankName בלבד — יוצא זהה', C.bankJoin({ bankName: FULL }) === FULL);
  ok('שם בנק עם "בנק" בהתחלה לא מוכפל',
     C.bankJoin({ bankName: 'בנק הפועלים', bankBranch: '600', bankAccount: '1234' }) === 'בנק הפועלים סניף 600 חשבון 1234',
     C.bankJoin({ bankName: 'בנק הפועלים', bankBranch: '600', bankAccount: '1234' }));
  ok('סניף/חשבון שכבר מתחילים בתווית לא מוכפלים',
     C.bankJoin({ bankName: '10', bankBranch: 'סניף 800', bankAccount: 'חשבון 55' }) === 'בנק 10 סניף 800 חשבון 55');
  ok('רק מספר בנק → "בנק 12"', C.bankJoin({ bankName: '12' }) === 'בנק 12');
  ok('בלי בנק, רק סניף+חשבון', C.bankJoin({ bankBranch: '1', bankAccount: '2' }) === 'סניף 1 חשבון 2');
  ok('הכל ריק → מחרוזת ריקה', C.bankJoin({}) === '' && C.bankJoin({ bankName: '  ' }) === '');
  const sp2 = C.bankSplit('לאומי');
  ok('תא ישן בלי תוויות — כולו שם הבנק', sp2.bankName === 'לאומי' && !sp2.bankBranch && !sp2.bankAccount, JSON.stringify(sp2));
  const sp3 = C.bankSplit('סניף 768 חשבון 5');
  ok('תא שמתחיל ב"סניף"', sp3.bankName === '' && sp3.bankBranch === '768' && sp3.bankAccount === '5', JSON.stringify(sp3));
  ok('"בנקאות" לא נחתך', C.bankSplit('בנקאות ישראל').bankName === 'בנקאות ישראל');
  ok('מילוי AI שהכניס הכל לשדה הבנק — מפורק',
     C.bankJoin({ bankName: 'בנק לאומי סניף 902 חשבון 33441' }) === 'בנק לאומי סניף 902 חשבון 33441');

  section('2. 🔴 הוספת מנהל דרך Firestore');
  {
    const e = env({ flags: { budgetTxFromFirestore: true } });
    e.D.addTransaction({ amount: 300, supplier: 'גנן', expenseType: 'supplier', familyId: '3', month: '2026-10',
                         date: '2026-10-20', bankName: '12', bankBranch: '768', bankAccount: '521548' });
    await wait();
    ok('🔴 המסמך מכיל בנק+סניף+חשבון', e.sb.__doc && e.sb.__doc['בנק'] === FULL, e.sb.__doc && e.sb.__doc['בנק']);
    ok('ושם הקבלה כולל אותם פעם אחת',
       /בנק 12 סניף 768 חשבון 521548$/.test(e.sb.__doc['שם קובץ קבלה']) && !/בנק בנק/.test(e.sb.__doc['שם קובץ קבלה']),
       e.sb.__doc['שם קובץ קבלה']);
  }
  {
    const e = env({ flags: { budgetTxFromFirestore: false } });
    e.D.addTransaction({ amount: 1, supplier: 's', bankName: '12', bankBranch: '768', bankAccount: '521548' });
    await wait();
    ok('מסלול Apps Script שולח את שלושת השדות לשרת',
       e.sb.__push && e.sb.__push.tx && e.sb.__push.tx.bankBranch === '768' && e.sb.__push.tx.bankAccount === '521548');
  }

  section('2ב. 🔴 עריכת שורה קיימת (המקרה של יועד, 22.10.26)');
  {
    const e = env({ flags: { budgetTxFromFirestore: true } });
    e.C.mock.transactions.push({ id: 5, year: 'תשפ"ז', amount: 900, supplier: 'אורות', expenseType: 'supplier',
                                 status: 'submitted', source: 'resident', familyId: '3', month: '2026-10',
                                 bankName: '', bankBranch: '', bankAccount: '' });
    e.D.updateTransaction(5, { bankName: '12', bankBranch: '768', bankAccount: '521548' });
    await wait();
    ok('🔴 העדכון ל-Firestore מכיל בנק+סניף+חשבון', e.sb.__patch && e.sb.__patch['בנק'] === FULL,
       e.sb.__patch && e.sb.__patch['בנק']);
  }

  section('3. 🔴 בקשת תושב דרך Firestore');
  {
    const e = env({ flags: { budgetTxFromFirestore: true } });
    e.D.submitReceipt({ amount: 80, supplier: 'ספק', expenseType: 'supplier', familyId: '3', buyer: 'x',
                        description: 'd', bankName: '12', bankBranch: '768', bankAccount: '521548' }, function () {});
    await wait();
    ok('🔴 המסמך מכיל בנק+סניף+חשבון', e.sb.__doc && e.sb.__doc['בנק'] === FULL, e.sb.__doc && e.sb.__doc['בנק']);
    ok('והשדות נשלחו גם להעלאת הקבלה (לשם הקובץ)', e.sb.__post && e.sb.__post.bankAccount === '521548');
    const t = e.C.mock.transactions[e.C.mock.transactions.length - 1];
    ok('והעותק על המסך מחזיק את שלושתם', t && t.bankBranch === '768' && t.bankAccount === '521548');
  }

  section('4. קריאה — toTx מפרק את התא');
  ok('toTx משתמש ב-CBA.bankSplit', /CBA\.bankSplit\(bank\)/.test(SH));
  ok('ושלושת השדות נלקחים מהפירוק',
     /bankName: bankParts\.bankName, bankBranch: bankParts\.bankBranch, bankAccount: bankParts\.bankAccount/.test(SH));
  {
    const i = SH.indexOf('function toTx(');
    const j = SH.indexOf('\n  }\n', i) + 4;
    const sb = { CBA: { bankSplit: C.bankSplit }, KNOWN_TX_HEADERS: [], TYPE_MAP: {}, SOURCE_MAP: {},
                 normDate: s => String(s || ''), num: Number, parseStatus: () => ({ status: 'paid', note: '' }) };
    vm.createContext(sb);
    vm.runInContext(SH.slice(i, j), sb);
    const t = sb.toTx({ 'בנק': FULL, 'מזהה': 1 }, 'תשפ"ז');
    ok('🔴 בפועל: שורה מהגיליון חוזרת עם שלושת השדות',
       t.bankName === '12' && t.bankBranch === '768' && t.bankAccount === '521548', JSON.stringify([t.bankName, t.bankBranch, t.bankAccount]));
    const sb2 = Object.assign({}, sb, { CBA: {} });
    vm.createContext(sb2);
    vm.runInContext(SH.slice(i, j), sb2);
    ok('בלי dataService — נפילה בטוחה (כל התא ב-bankName)', sb2.toTx({ 'בנק': FULL }, 'y').bankName === FULL);
  }

  section('5. 🔴 השרת והלקוח מסכימים');
  const cases = [
    { bankName: '12', bankBranch: '768', bankAccount: '521548' },
    { bankName: FULL },
    { bankName: 'בנק הפועלים', bankBranch: '600', bankAccount: '1234' },
    { bankName: '10', bankBranch: 'סניף 800', bankAccount: 'חשבון 55' },
    { bankName: '12' }, { bankBranch: '1', bankAccount: '2' }, {}, { bankName: 'בנק לאומי סניף 902 חשבון 33441' }
  ];
  const diff = cases.filter(c => gsSb.bankJoin_(c) !== C.bankJoin(c));
  ok('bankJoin_ (Code.gs) === bankJoin (לקוח) בכל המקרים', diff.length === 0,
     diff.map(c => gsSb.bankJoin_(c) + ' ≠ ' + C.bankJoin(c)).join(' | '));
  ok('saveTransactionRow_ כותב דרך bankJoin_', /'בנק': bankJoin_\(t\)/.test(CODE));
  ok('submitReceipt_ מאחד דרך bankJoin_', /if \(body\.expenseType === 'supplier'\) bankFull = bankJoin_\(body\);/.test(CODE));
  ok('uploadReceiptOnly_ — שם הקובץ כולל סניף וחשבון',
     /var bankFull = body\.expenseType === 'supplier' \? bankJoin_\(body\) : '';/.test(CODE));
  ok('לא נשאר "בנק": t.bankName בודד', !/'בנק': t\.bankName/.test(CODE) && !/"בנק": String\(t\.bankName/.test(DS));

  console.log('\n' + (fail ? '✗' : '✓') + ' ' + pass + ' עברו · ' + fail + ' נכשלו');
  process.exit(fail ? 1 : 0);
})();
