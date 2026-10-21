/* מסך "ניהול הוצאות" — ספר ההוצאות השוטף.
   סרגל דביק (סינון + חיפוש + סיכום + הוספה), טבלה עם מיון לפי כל עמודה,
   זרימת סטטוסים (הוגשה→אושר→הועבר להנה"ח→שולם), ו-drawer־טופס להוספה/עריכה
   הכולל: סוג תשלום (החזר לדייר / תשלום לספק) + פרטי בנק, כפתור העתקת שם קובץ,
   כפתור סריקת AI (בשלב זה placeholder), ותצוגה מקדימה של הקבלה. */
window.CBA = window.CBA || {};
CBA.screens = CBA.screens || {};

var txFilters = { year: "", month: "", category: "", status: "", source: "", type: "", search: "" };
// ברירת מחדל: לפי חודש הגשה (החדש ביותר למעלה), ובתוך אותו חודש — מהחדש לישן
// (ראה טיפול מיוחד ב-txSortRows). לחיצה על כותרת עמודה אחרת עדיין ממיינת לפי
// אותה עמודה בלבד, כרגיל.
var txSort = { col: "month", dir: -1 };
var txView = "all";      // תצוגה: all | pending | gardening | over | c:<id>
var txSelected = {};     // מזהי שורות שנבחרו לפעולה גורפת
var txCustomViews = [];  // תצוגות שמורות מותאמות אישית (סינון שמור)
var txViewSeq = 0;
var txPresetCategory = null;  // סעיף שנבחר מראש (כשמגיעים מהחלקה על כרטיס תקציב)
var txFiltersOpen = false;    // האם גיליון הסינון התחתון (מובייל) פתוח
var txScrollTop = 0;          // מיקום גלילה בתוך רשימת הטבלה, נשמר בין רינדורים
var txWinScrollY = 0;         // מיקום גלילת העמוד (מובייל — הרשימה לא גוללת בנפרד)
/* EXB6 (גל 9, 1.10.26) — השורה הפתוחה במובייל ("שנה:מזהה"), כדי שרענון שקט לא יקפל אותה. */
var txOpenMKey = null;
/* EXB5 (גל 9, 1.10.26) — תנועות השנה המוצגת (Set), לזיהוי שורה שמגיעה משנה אחרת. */
var txLocal = null;

// אייקון "יש הערה" קטן — מוצג ליד תגית הסטטוס כשיש הערת בדיקה (tooltip מציג את הטקסט)
var TX_NOTE_ICO = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16v12H8l-4 4V4z"/><path d="M8 8h8M8 11h5"/></svg>';

// אייקון "תצוגה מקדימה" (עין) — מוצג בשורה רק כשיש קבלה מצורפת (2026-08-06)
var TX_PEEK_ICO = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';

// עמודות תקניות "הניתנות להסתרה/שינוי שם" דרך "ניהול עמודות" (סעיף 6, 2026-08-06).
// width תואם בדיוק לרוחב הקבוע בעבר ב-css (.tx-head, .tx-row) — עכשיו הרוחב
// מחושב דינמית (ר' txGridColsCss) כדי לתמוך בהסתרה/הוספת עמודות מותאמות אישית.
// סטטוס+פעולות נשארים קבועים בסוף השורה תמיד, לא חלק מהרשימה הזו (ר' txRowHTML).
var TX_STD_COLS = [
  { key: "month",    label: "חודש הגשה",   width: "72px",  get: function (t) { return t.month || ""; } },
  { key: "date",     label: "תאריך רכישה", width: "90px",  get: function (t) { return t.date || ""; } },
  // רוחבי רוכש/סעיף צומצמו (2026-08-06) כדי לפנות מקום לכפתורי הפעולות משמאל
  { key: "buyer",    label: "רוכש",        width: "0.8fr", get: function (t) { return t.buyer || ""; } },
  { key: "supplier", label: "ספק / נמען",  width: "1.1fr", get: function (t) { return t.supplier || ""; } },
  // תיאור ההוצאה — בין הספק לסעיף התקציבי (לבקשת יועד, 2026-08-06). הערך כבר
  // נקרא מעמודת "תיאור" בגיליון (ר' toTx ב-sheets.js), פשוט לא הוצג עד עכשיו.
  { key: "description", label: "תיאור",    width: "1.3fr", get: function (t) { return t.description || ""; } },
  { key: "category", label: "סעיף",        width: "0.8fr", get: function (t) { return CBA.data.categoryName(t.categoryId); } },
  { key: "amount",   label: "סכום",        width: "100px", get: function (t) { return t.amount || 0; } }
];
// כל העמודות (כולל סטטוס) — משמש רק לחיפוש עמודת המיון הנוכחית (txSortRows),
// לא לרינדור (סטטוס מרונדר בנפרד, קבוע, ר' txRowHTML).
var TX_COLS = TX_STD_COLS.concat([{ key: "status", label: "סטטוס", get: function (t) { return t.status || ""; } }]);

function txColumnConfig() { return (CBA.data && CBA.data.getColumnConfig && CBA.data.getColumnConfig()) || { hidden: [], labels: {}, custom: [] }; }
function txHiddenStdCols() { return txColumnConfig().hidden || []; }
function txCustomCols() { return txColumnConfig().custom || []; }
function txColLabel(c) { return (txColumnConfig().labels || {})[c.key] || c.label; }
function txVisibleStdCols() {
  var hidden = txHiddenStdCols();
  return TX_STD_COLS.filter(function (c) { return hidden.indexOf(c.key) === -1; });
}
function txVisibleCustomCols() {
  var hidden = txHiddenStdCols();
  return txCustomCols().filter(function (c) { return hidden.indexOf(c.key) === -1; });
}
// --tx-cols דינמי: 32px (צ'קבוקס) + 30px (תצוגה מקדימה של קבלה) + עמודות תקניות
// גלויות + עמודות מותאמות (כולן 1fr) + 168px (סטטוס, קבוע) + 250px (פעולות, קבוע).
function txGridColsCss() {
  var mid = txVisibleStdCols().map(function (c) { return c.width; })
    .concat(txVisibleCustomCols().map(function () { return "1fr"; }));
  /* צפיפות (30.9.26): עמודות קבועות גדלות עם הגופן במחשב (--fs), אחרת סכומים נחתכים */
  return ("32px 30px " + mid.join(" ") + (mid.length ? " " : "") + "142px 196px")
    .replace(/(\d+)px/g, "calc($1px * var(--fs, 1))");
}

CBA.screens.expenses = {
  title: "ניהול הוצאות",

  render(container, opts) {
    // נשמר לפני שה-innerHTML נדרס, ומוחזר בסוף (ר' ההערה למטה)
    const prevList = container.querySelector(".tx-list");
    if (prevList) txScrollTop = prevList.scrollTop;
    txWinScrollY = window.scrollY || 0;
    /* EXB6 (גל 9, 1.10.26) — כניסה אמיתית למסך (לא רענון שקט ולא ציור אחרי פעולה) מתחילה בלי שורה פתוחה. */
    if (!prevList && !((opts && opts.silent) || CBA.renderSilent)) txOpenMKey = null;

    const all = txSource();   /* EXB5 (גל 9, 1.10.26) — "ממתינות" וסינון לשנה אחרת רואים את כל השנים שנטענו */
    const rows = txSortRows(txApplyFilters(all));
    const total = rows.reduce(function (s, t) { return s + (t.amount || 0); }, 0);
    const selCount = txSelCount();
    const selectable = rows.filter(function (t) { return !txForeign(t); });
    const allChecked = selectable.length > 0 && selectable.every(function (t) { return txSelected[t.id]; });
    /* A0 — הסרגל נבנה אחרי חישוב prevList/EXB6 (שבודקים main ריק). בלי canopy.js: body = container. */
    const bar = txShell(container);
    const body = bar ? bar.body : container;

    body.innerHTML = `
      <div class="tx-views">
        ${txViewTab("all", "הכל")}
        ${txViewTab("pending", "ממתינות לאישור")}
        ${txViewTab("gardening", "גינון בלבד")}
        ${txViewTab("over", "חריגות")}
        ${txCustomViews.map(txCustomTab).join("")}
        <button class="tx-view tx-view--add" data-save-view title="שמור את הסינון הנוכחי כתצוגה">+ שמור תצוגה</button>
        <!-- בדיקת החזרים (PHASE 4.2) — היעד יושב כאן ולא בבר הניווט בכוונה:
             הוא פעולה חודשית על ההוצאות, לא מודול בפני עצמו, וזה המסך שממנו
             מגיעים אליו. ר' js/screens/reconcile.js -->
        <button class="tx-view tx-view--rec" data-goto-reconcile title="השוואת רשימת התשלומים של העמותה מול הבקשות שאושרו">בדיקת החזרים</button>
      </div>
      ${txQueueBannerHTML()}
      ${txAssocBannerHTML()}

      <div class="tx-bar">
        <div class="tx-filters">
          <div class="tx-selects">
            <select class="year-select" data-f="year">${txYearOptions(txAllLoaded())}</select>
            <select class="year-select" data-f="month">${txMonthOptions(all)}</select>
            <select class="year-select" data-f="category">${txCatOptions()}</select>
            <select class="year-select" data-f="status">${txStatusOptions()}</select>
            <select class="year-select" data-f="type">${txTypeOptions()}</select>
            <select class="year-select" data-f="source">${txSourceOptions()}</select>
            <button type="button" class="btn-primary btn-sm tx-sheet-apply" data-close-filters>הצג תוצאות</button>
          </div>
          <input class="tx-search" data-f="search" placeholder="חיפוש רוכש / ספק / תיאור" value="${CBA.esc(txFilters.search)}">
          <button type="button" class="tx-filter-btn" data-open-filters aria-label="סינון">סינון</button>
        </div>
        <div class="tx-actions">
          <div class="tx-summary"><span>סה״כ מסונן</span> <b>${CBA.formatILS(total)}</b> <span class="tx-summary__count">· ${rows.length} תנועות</span></div>
          <button class="btn-ghost btn-sm" data-manage-cols title="הצג/הסתר/שנה שם עמודות, או הוסף עמודה מותאמת אישית">⚙ עמודות</button>
          ${bar ? "" : '<button class="btn-primary btn-sm tx-add-inline" data-add-tx>+ הוספת הוצאה</button>'}
        </div>
      </div>

      ${selCount ? txBulkBar(selCount) : ""}

      <div class="card tx-card" style="--tx-cols: ${txGridColsCss()}">
        <div class="tx-head">
          <div class="tx-check"><input type="checkbox" data-check-all ${allChecked ? "checked" : ""}></div>
          <div></div>
          ${txVisibleStdCols().map(function (c) { return txHeadCell({ key: c.key, label: txColLabel(c) }); }).join("")}
          ${txVisibleCustomCols().map(function (c) { return '<div class="tx-sort tx-sort--static" data-custom-col="' + CBA.esc(c.key) + '">' + CBA.esc(c.label) + '</div>'; }).join("")}
          ${txHeadCell({ key: "status", label: "סטטוס" })}
          <div></div>
        </div>
        <div class="tx-list">
          ${rows.length ? rows.map(txRowHTML).join("") : txEmptyState(all.length)}
        </div>
      </div>

      ${txMobileList(rows, all.length)}
      <button class="tx-fab" data-add-fab aria-label="הוספת הוצאה">+</button>
    `;

    // שחזור מיקום הגלילה (2026-08-06 — תיקון באג): כל פעולה בשורה מפעילה
    // render() מחדש, וה-innerHTML החדש איפס את הגלילה לראש הרשימה. מי שאישר
    // הוצאה בתחתית הטבלה "נזרק" חזרה למעלה. עכשיו המיקום נשמר ומוחזר.
    const listEl = container.querySelector(".tx-list");
    if (listEl && txScrollTop) listEl.scrollTop = txScrollTop;
    if (txWinScrollY) window.scrollTo(0, txWinScrollY);
    txScrollTop = 0; txWinScrollY = 0;

    txBind(container);
    txUpdateBar(bar);
    // מעדכן מיד את פעמון ההתרעות + תגית הטאב (ולא מחכה למחזור הרענון התקופתי) —
    // render() נקרא מחדש אחרי כל פעולה במסך הזה (אישור/דחייה/לבדיקה/שמירה/מחיקה).
    if (window.CBA.refreshAlerts) window.CBA.refreshAlerts();
  }
};

/* A0/A1 (אושר ע"י יועד 30.9.26, ספר האבנים) — סרגל הניהול הדק של "הוצאות".
   • "ממתינות לאישור" — אותו מונה של הפעמון ושל מסך התקציב (pendingApprovalCount,
     כל השנים שנטענו); לחיצה = הלשונית "ממתינות לאישור" (txView = "pending"),
     ומנקה מסנן סטטוס סותר (למשל "הועבר להנה"ח") כדי שהרשימה לא תצא ריקה.
   • "ממתינות לתשלום · ₪X" — סטטוס "ready" (הועבר להנה"ח = אושר וממתין לתשלום)
     **בשנה המוצגת** (30.9.26, יועד: "רוב הנתונים ימקדו בשנה הנוכחית", וההיסטוריה
     נגישה — מסנן "כל השנים"). כך המונה והרשימה אחרי הלחיצה תמיד מסכימים.
     לחיצה = מסנן הסטטוס הקיים על "הועבר להנה"ח" (ובתצוגת "הכל", אחרת החיתוך ריק).
   • "+ הוספת הוצאה" עבר מהשורה שמעל הטבלה לסרגל — אותה פעולה (txOpenDrawer).
   "⚙ עמודות", מיון, בחירה מרובה והכפתור הצף במובייל נשארים בגוף המסך. */
var TX_BAR_ICO = '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>';
function txShell(container) {
  if (!CBA.canopy || !CBA.canopy.shell) return null;
  const sh = CBA.canopy.shell(container, { key: "expenses", dom: "bud", ico: TX_BAR_ICO, title: "הוצאות",
    pills: [{ id: "tx-p-pending", k: "ממתינות לאישור" }, { id: "tx-p-topay", k: "ממתינות לתשלום" }],
    act: { id: "tx-bar-add", label: "הוספת הוצאה" } });
  if (sh.fresh) {
    sh.bar.querySelector("#tx-p-pending").addEventListener("click", function () {
      /* סטטוס שנבחר במסנן (למשל "הועבר להנה"ח" מהמונה השני) היה מרוקן את התצוגה —
         המונה מבטיח "מה שממתין לאישור", ולכן מסנן סטטוס שאינו הוגשה/בבדיקה מתנקה */
      if (txFilters.status && txFilters.status !== "submitted" && txFilters.status !== "review") txFilters.status = "";
      txView = "pending"; txSelected = {};
      CBA.screens.expenses.render(container);
    });
    sh.bar.querySelector("#tx-p-topay").addEventListener("click", function () {
      txFilters.status = "ready";
      txFilters.year = "";   // השנה המוצגת — כמו המונה
      if (txView !== "all") txView = "all";
      txSelected = {};
      CBA.screens.expenses.render(container);
    });
    sh.bar.querySelector("#tx-bar-add").addEventListener("click", function () { txOpenDrawer(container, null); });
  }
  return sh;
}
function txToPay() {
  let count = 0, amount = 0;
  CBA.data.getTransactions().forEach(function (t) {   // השנה המוצגת בלבד (ר' למעלה)
    if (t.status !== "ready") return;
    count++;
    amount += Number(t.amount) || 0;
  });
  return { count: count, amount: amount };
}
function txUpdateBar(sh) {
  if (!sh) return;
  const pend = CBA.data.pendingApprovalCount ? CBA.data.pendingApprovalCount().count : null;
  const pay = txToPay();
  CBA.canopy.pill(sh.bar, "tx-p-pending", pend);
  CBA.canopy.pill(sh.bar, "tx-p-topay", pay.count,
    "ממתינות לתשלום" + (pay.count ? " · " + CBA.formatILSWhole(pay.amount) : ""));
}

/* נקודת כניסה מבחוץ: מעבר למסך ההוצאות ופתיחת טופס הוספה עם סעיף ממולא מראש.
   בשימוש ההחלקה על כרטיס תקציב במובייל ("הוסף הוצאה לסעיף זה"). */
/* מעבר מהדשבורד לתצוגת "ממתינות לאישור" */
CBA.screens.expenses.showPending = function () {
  txView = "pending"; txSelected = {};
  if (CBA.navigate) CBA.navigate("expenses");
};

/* נקודת כניסה מהחיפוש הגלובלי (2026-08-25): מנקה את כל הסינון הקיים ומחיל
   סינון אחד — סעיף או טקסט חופשי — כדי שהתוצאה שנלחצה בחיפוש תהיה בדיוק מה
   שרואים על המסך, בלי שריד של סינון קודם שיסתיר אותה. */
CBA.screens.expenses.focusSearch = function (opts) {
  txView = "all";
  txSelected = {};
  txFilters = { year: "", month: "", category: "", status: "", source: "", type: "", search: "" };
  if (opts && opts.category) txFilters.category = opts.category;
  if (opts && opts.text) txFilters.search = String(opts.text);
  if (CBA.navigate) CBA.navigate("expenses");
};

CBA.screens.expenses.openAddForCategory = function (catId) {
  if (CBA.navigate) CBA.navigate("expenses");
  /* 8.10.26 — החלון של מסך ההוצאות (ר' mountScreenRoot ב-app.js), לא #app-main עצמו. */
  var container = (CBA.screenRoot && CBA.screenRoot()) || document.getElementById("app-main");
  if (!container) return;
  txPresetCategory = catId || null;
  txOpenDrawer(container, null);
  txPresetCategory = null;
};

/* EXB5 (גל 9, 1.10.26) — מקור השורות: השנה המוצגת, אלא בתצוגת "ממתינות" או כשסוננה שנה אחרת — אז כל השנים שנטענו.
   ⚠️ שורה משנה אחרת היא לקריאה בלבד כאן: updateTransaction ו-find לפי מזהה עובדים רק על השנה המוצגת, והמזהים אינם ייחודיים בין שנים.
   לכן במקום פעולות היא מקבלת "מעבר לשנה". */
function txAllLoaded() { return CBA.data.getAllTransactions ? CBA.data.getAllTransactions() : CBA.data.getTransactions(); }
function txWide() {
  const cur = String(CBA.data.getCurrentYear() || "");
  return !!CBA.data.getAllTransactions && (txView === "pending" || (!!txFilters.year && txFilters.year !== cur));
}
function txSource() {
  const local = CBA.data.getTransactions();
  txLocal = new Set(local);
  return txWide() ? CBA.data.getAllTransactions() : local;
}
function txForeign(t) { return !!txLocal && !txLocal.has(t); }
function txYearTag(t) { return txWide() && t.year ? `<span class="badge-src">${CBA.esc(String(t.year))}</span>` : ""; }
function txGotoYear(container, y) {
  if (CBA.data.setCurrentYear(y) !== y) { CBA.ui.toast("לא הצלחנו לעבור ל-" + y, "error"); return; }
  if (CBA.refreshHeaderYear) CBA.refreshHeaderYear();
  txSelected = {};
  // כמו החלפת שנה מהכותרת (switchViewYear ב-app.js): ציור דרך הניווט, שגם זוכר את השנה
  if (CBA.navigate) CBA.navigate("expenses"); else CBA.screens.expenses.render(container);
}
function txForeignActions(t, cls) {
  return `<button class="${cls}" data-goto-year="${CBA.esc(String(t.year))}" title="הפעולות זמינות בשנה של הבקשה">מעבר ל-${CBA.esc(String(t.year))}</button>`;
}

function txSelCount() { return Object.keys(txSelected).filter(function (k) { return txSelected[k]; }).length; }
function txViewTab(key, label) { return `<button class="tx-view${txView === key ? " is-active" : ""}" data-view="${key}">${label}</button>`; }
function txCustomTab(v) { return `<button class="tx-view${txView === "c:" + v.id ? " is-active" : ""}" data-cview="${v.id}">${CBA.esc(v.name)}<span class="tx-view__x" data-del-cview="${v.id}">×</span></button>`; }
function txBulkBar(n) {
  const catOpts = CBA.data.getCategories().map(function (c) { return `<option value="${CBA.esc(c.id)}">${CBA.esc(c.name)}</option>`; }).join("");
  return `
    <div class="tx-bulk">
      <span class="tx-bulk__count">${n} נבחרו</span>
      <button class="btn-approve" data-bulk="approve">סמן מוכן לתשלום</button>
      <span class="tx-bulk__cat">שנה סעיף: <select class="year-select" data-bulk-cat>${catOpts}</select><button class="btn-ghost btn-sm" data-bulk="category">החל</button></span>
      <button class="btn-ghost btn-sm btn-danger" data-bulk="delete">מחק</button>
      <button class="btn-ghost btn-sm" data-bulk="clear">נקה בחירה</button>
    </div>`;
}
function txEmptyState(totalCount) {
  const ico = '<svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="#D1D5DB" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><path d="M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M14 2v5h5"/><path d="M8.5 12.5h7M8.5 16h4.5"/></svg>';
  if (totalCount === 0) {
    return `<div class="tx-empty"><div class="tx-empty__ico">${ico}</div>
      <div class="tx-empty__title">עדיין אין הוצאות</div>
      <div class="tx-empty__sub">הוסף את ההוצאה הראשונה כדי להתחיל.</div>
      <button class="btn-primary btn-sm" data-add-tx>+ הוסף הוצאה ראשונה</button></div>`;
  }
  return `<div class="tx-empty"><div class="tx-empty__ico">${ico}</div>
    <div class="tx-empty__title">לא נמצאו הוצאות</div>
    <div class="tx-empty__sub">אין תנועות התואמות לסינון או לחיפוש.</div>
    <button class="btn-ghost btn-sm" data-clear-filters>נקה סינון</button></div>`;
}

/* --- כותרת עמודה עם מיון --- */
function txHeadCell(col) {
  const active = txSort.col === col.key;
  const arrow = active ? (txSort.dir === 1 ? " ▲" : " ▼") : "";
  return `<div class="tx-sort${active ? " is-active" : ""}" data-sort="${col.key}">${col.label}${arrow}</div>`;
}

/* --- תצוגות שמורות --- */
function txCategoryGroup(catId) {
  const c = CBA.data.findCategory(catId);
  return c ? c.group : "";
}
function txOverCats() {
  return CBA.data.getBudgetRows().filter(function (r) { return r.remaining < 0; }).map(function (r) { return r.id; });
}
function txMatchesView(t) {
  if (txView === "pending") return t.status === "submitted" || t.status === "review";
  if (txView === "gardening") return txCategoryGroup(t.categoryId) === "gardening";
  if (txView === "over") return txOverCats().indexOf(t.categoryId) !== -1;
  return true;
}

/* תיוג חכם: הסעיף השכיח ביותר עבור ספק/רוכש חוזר */
function txSuggestCategory(name) {
  name = (name || "").trim();
  if (name.length < 2) return null;
  const counts = {};
  CBA.data.getTransactions().forEach(function (t) {
    const key = t.supplier || t.buyer || "";
    if (key && (key === name || key.indexOf(name) !== -1 || name.indexOf(key) !== -1)) {
      counts[t.categoryId] = (counts[t.categoryId] || 0) + 1;
    }
  });
  let best = null, bestN = 0;
  Object.keys(counts).forEach(function (k) { if (counts[k] > bestN) { bestN = counts[k]; best = k; } });
  if (!best) return null;
  return { catId: best, catName: CBA.data.categoryName(best), n: bestN };
}

/* --- סינון + מיון --- */
function txApplyFilters(list) {
  const f = txFilters;
  const q = (f.search || "").trim();
  return list.filter(function (t) {
    if (!txMatchesView(t)) return false;
    if (f.year && t.year !== f.year) return false;
    if (f.month && t.month !== f.month) return false;
    if (f.category && t.categoryId !== f.category) return false;
    if (f.status && t.status !== f.status) return false;
    if (f.source && t.source !== f.source) return false;
    if (f.type && CBA.data.expenseTypeOf(t) !== f.type) return false;
    if (q) {
      const hay = (t.buyer || "") + " " + (t.supplier || "") + " " + (t.description || "");
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
}
function txSortRows(list) {
  const dir = txSort.dir;
  // מיון מורכב לעמודת "חודש הגשה": קודם לפי החודש עצמו, ובתוך אותו חודש — לפי
  // תאריך רכישה, ובתוך אותו תאריך — לפי מזהה (הכי חדש קודם). זו גם ברירת המחדל
  // של המסך וגם מה שקורה אם לוחצים על כותרת "חודש הגשה" (אותה עמודה בדיוק).
  if (txSort.col === "month") {
    return list.slice().sort(function (a, b) {
      const ma = a.month || "", mb = b.month || "";
      if (ma !== mb) return ma.localeCompare(mb, "he") * dir;
      const da = a.date || "", db = b.date || "";
      if (da !== db) return da.localeCompare(db, "he") * dir;
      return ((a.id || 0) - (b.id || 0)) * dir;
    });
  }
  const col = TX_COLS.find(function (c) { return c.key === txSort.col; }) || TX_COLS[1];
  return list.slice().sort(function (a, b) {
    const va = col.get(a), vb = col.get(b);
    if (typeof va === "number" && typeof vb === "number") return (va - vb) * dir;
    return String(va).localeCompare(String(vb), "he") * dir;
  });
}

/* --- אפשרויות סינון --- */
function txYearOptions(list) {
  const years = {};
  list.forEach(function (t) { if (t.year) years[t.year] = true; });
  /* 30.9.26 — "" הוא השנה המוצגת בלבד (txSource), לא "כל השנים" כפי שנכתב.
     הרשימה מתמקדת בשנה הנוכחית; ההיסטוריה — בבחירת שנה קודמת כאן. */
  const cur = String(CBA.data.getCurrentYear() || "");
  delete years[cur];
  return `<option value="">${CBA.esc(cur ? cur + " · השנה" : "השנה המוצגת")}</option>` + Object.keys(years).sort().reverse().map(function (y) {
    return `<option value="${CBA.esc(y)}"${txFilters.year === y ? " selected" : ""}>${CBA.esc(y)}</option>`;
  }).join("");
}
function txMonthOptions(list) {
  const months = {};
  list.forEach(function (t) { if (t.month) months[t.month] = true; });
  const keys = Object.keys(months).sort().reverse();
  return `<option value="">כל החודשים</option>` + keys.map(function (m) {
    return `<option value="${m}"${txFilters.month === m ? " selected" : ""}>${txMonthLabel(m)}</option>`;
  }).join("");
}
// עיצוב "חודש הגשה" בעברית (למשל "אוגוסט 2026") — היה מוצג כ-MM/YYYY גולמי,
// לא ברור לתושבים/מנהל. ר' CBA.data.hebrewMonth (2026-08-06).
function txMonthLabel(m) { return CBA.data.hebrewMonth(m); }
function txCatOptions() {
  return `<option value="">כל הסעיפים</option>` + CBA.data.getCategories().map(function (c) {
    return `<option value="${CBA.esc(c.id)}"${txFilters.category === c.id ? " selected" : ""}>${CBA.esc(c.name)}</option>`;
  }).join("");
}
function txStatusOptions() {
  let html = `<option value="">כל הסטטוסים</option>`;
  CBA.data.statusList().forEach(function (k) {
    html += `<option value="${k}"${txFilters.status === k ? " selected" : ""}>${CBA.data.statusMeta(k).label}</option>`;
  });
  return html;
}
function txSourceOptions() {
  const opts = [["", "כל המקורות"], ["admin", "מנהל"], ["resident", "תושב"]];
  return opts.map(function (o) {
    return `<option value="${o[0]}"${txFilters.source === o[0] ? " selected" : ""}>${o[1]}</option>`;
  }).join("");
}
function txTypeOptions() {
  let html = `<option value="">כל הסוגים</option>`;
  CBA.data.expenseTypeList().forEach(function (e) {
    html += `<option value="${e.key}"${txFilters.type === e.key ? " selected" : ""}>${CBA.esc(e.label)}</option>`;
  });
  return html;
}

/* --- שורת תנועה --- */
// תא עמודה תקנית בודדת בטבלת ניהול ההוצאות — משמש גם ב-txRowHTML וגם (בעתיד)
// בכל מקום אחר שצריך את אותה תצוגה בדיוק, כדי לא לשכפל את הלוגיקה.
function txStdCellHTML(key, t) {
  switch (key) {
    case "month": return txMonthLabel(t.month || "");
    case "date": return CBA.esc(CBA.data.hebrewDateShort(t.date || ""));
    case "buyer": return CBA.esc(t.buyer || "");
    case "supplier": return CBA.esc(t.supplier || "");
    case "description": return CBA.esc(t.description || "");
    case "category": return CBA.esc(CBA.data.categoryName(t.categoryId));
    case "amount": return CBA.formatILS(t.amount || 0);
    default: return "";
  }
}
/* גל 11 — "?" (העבר לבדיקה) על שורה "הועבר להנה"ח": המעבר הזה אינו חוקי בכללי
   Firestore (txLegalStep) ובהחלה בשרת (BTX_STEPS_), ולכן הסטטוס הוצג כ"בבדיקה"
   וחזר בשקט ברענון. מוצג רק כשהשינוי באמת יישמר: "הוגשה", או "הועבר להנה"ח"
   כשהכתיבה ל-Firestore כבויה (אז השורה נשמרת כולה ב-Apps Script) — אותו תנאי
   בדיוק כמו בחסימת המעבר במגירה (EXB2). */
function txCanReview(t) {
  if (t.status === "submitted") return true;
  return t.status === "ready" && !!(CBA.mock && CBA.mock._txFsOn === false);
}
function txRowHTML(t) {
  const pending = t.status === "submitted";
  const s = CBA.data.statusMeta(t.status);
  const src = t.source === "resident" ? "תושב" : "מנהל";
  const typ = CBA.data.expenseTypeShort(CBA.data.expenseTypeOf(t));
  const next = CBA.data.statusNext(t.status);
  // מי מוצג מתי (2026-08-06): "בדיקה" רלוונטי רק כשעוד לא בבדיקה ולא נסגר;
  // "דחה" זמין בכל שלב שלפני "שולם" — כולל אחרי ההעברה להנה"ח, לבקשת יועד.
  const canReview = txCanReview(t);
  const canReject = t.status === "submitted" || t.status === "review" || t.status === "ready";
  const stdCells = txVisibleStdCols().map(function (c) {
    // התיאור והספק נחתכים בשורה אחת — title מציג את הטקסט המלא בריחוף
    const raw = (c.key === "description" ? (t.description || "") : c.key === "supplier" ? (t.supplier || "") : "");
    const ttl = raw ? ' title="' + CBA.esc(raw) + '"' : "";
    return '<div class="tx-c' + (c.key === "amount" ? " tx-c--amount" : c.key === "description" ? " tx-c--desc" : "") + '"' + ttl + '>' + txStdCellHTML(c.key, t) + '</div>';
  }).join("");
  const customCells = txVisibleCustomCols().map(function (c) {
    return '<div class="tx-c">' + CBA.esc((t.customFields && t.customFields[c.key]) || "") + '</div>';
  }).join("");
  /* EXB5 (גל 9, 1.10.26) — שורה משנה אחרת: בלי בחירה, קבלה לפי קישור (לא לפי מזהה), ובמקום פעולות — מעבר לשנה. */
  const foreign = txForeign(t);
  const sel = !foreign && txSelected[t.id];
  const peekBtn = !t.receiptUrl ? "" : foreign
    ? `<button class="tx-peek" data-peek-url="${CBA.esc(t.receiptUrl)}" data-peek-title="${CBA.esc(t.supplier || t.buyer || "קבלה")}" title="תצוגה מקדימה של הקבלה" aria-label="תצוגה מקדימה של הקבלה">${TX_PEEK_ICO}</button>`
    : `<button class="tx-peek" data-peek="${t.id}" title="תצוגה מקדימה של הקבלה" aria-label="תצוגה מקדימה של הקבלה">${TX_PEEK_ICO}</button>`;
  return `
    <div class="tx-row${pending ? " is-pending" : ""}${sel ? " is-selected" : ""}" data-tx="${t.id}"${foreign ? ` data-foreign-year="${CBA.esc(String(t.year))}"` : ""}>
      <div class="tx-check"><input type="checkbox" data-check="${t.id}" ${sel ? "checked" : ""}${foreign ? " disabled" : ""}></div>
      <div class="tx-c tx-c--peek">${peekBtn}</div>
      ${stdCells}
      ${customCells}
      <div class="tx-c tx-c--status">
        <span class="badge badge--${s.cls}">${s.label}</span>
        ${t.reviewNote ? `<span class="tx-note-ico" title="${CBA.esc(t.reviewNote)}">${TX_NOTE_ICO}</span>` : ""}
        <span class="badge-src">${typ}</span>
        ${txYearTag(t)}
      </div>
      <!-- כפתורים מפורשים, בלי תפריט (2026-08-06, לבקשת יועד): פעולה ראשית
           בטקסט מלא ללא שבירת שורה, ולידה "?" לסימון בדיקה ו-"✕" למחיקה. -->
      <div class="tx-c--actions">${foreign ? txForeignActions(t, "btn-ghost btn-sm") : `
        ${next ? `<button class="btn-approve" data-advance="${t.id}">${s.next}</button>` : ""}
        ${canReject ? `<button class="btn-reject" data-reject="${t.id}">דחה</button>` : ""}
        ${canReview ? `<button class="tx-ico-btn tx-ico-btn--review" data-review="${t.id}" title="העבר לבדיקה" aria-label="העבר לבדיקה">?</button>` : ""}
        <button class="tx-ico-btn tx-ico-btn--del" data-del-tx="${t.id}" title="מחק" aria-label="מחק">✕</button>`}
      </div>
    </div>`;
}

/* --- רשימת מובייל (מוצגת רק במסך צר; הטבלה מוסתרת שם) --- */
function txMobileList(rows, totalCount) {
  const body = rows.length ? rows.map(txMRowHTML).join("") : txEmptyState(totalCount);
  return `<div class="tx-mlist">${body}</div>`;
}
function txMRowHTML(t) {
  const pending = t.status === "submitted";
  const s = CBA.data.statusMeta(t.status);
  const src = t.source === "resident" ? "תושב" : "מנהל";
  const typ = CBA.data.expenseTypeShort(CBA.data.expenseTypeOf(t));
  const next = CBA.data.statusNext(t.status);
  // מי מוצג מתי (2026-08-06): "בדיקה" רלוונטי רק כשעוד לא בבדיקה ולא נסגר;
  // "דחה" זמין בכל שלב שלפני "שולם" — כולל אחרי ההעברה להנה"ח, לבקשת יועד.
  const canReview = txCanReview(t);
  const canReject = t.status === "submitted" || t.status === "review" || t.status === "ready";
  const title = t.supplier || t.buyer || "(ללא ספק)";
  /* EXB5 (גל 9, 1.10.26) — בתצוגה חוצת-שנים השנה מוצגת בכל שורה */
  const meta = CBA.data.hebrewDate(t.date || "") + " · " + CBA.data.categoryName(t.categoryId) + (txWide() && t.year ? " · " + t.year : "");
  const foreign = txForeign(t);
  /* EXB6 (גל 9, 1.10.26) — שחזור השורה הפתוחה אחרי ציור מחדש */
  const mkey = String(t.year || "") + ":" + t.id;
  const open = txOpenMKey === mkey;
  return `
    <div class="tx-mrow${pending ? " is-pending" : ""}${open ? " is-open" : ""}" data-tx="${t.id}" data-mkey="${CBA.esc(mkey)}">
      <button type="button" class="tx-mcard" data-tx-toggle="${t.id}">
        <span class="tx-mcard__main">
          <span class="tx-mcard__title">${CBA.esc(title)}</span>
          <span class="tx-mcard__meta">${CBA.esc(meta)}</span>
        </span>
        <span class="tx-mcard__side">
          <span class="tx-mcard__amount">${CBA.formatILS(t.amount || 0)}</span>
          <span class="badge badge--${s.cls}">${s.label}</span>
        </span>
        <span class="tx-mcard__chev" aria-hidden="true">⌄</span>
      </button>
      <div class="tx-mdetails"${open ? "" : " hidden"}>
        <div class="tx-md__grid">
          <div><span class="tx-md__k">רוכש</span><span class="tx-md__v">${CBA.esc(t.buyer || "—")}</span></div>
          <div><span class="tx-md__k">חודש הגשה</span><span class="tx-md__v">${CBA.esc(txMonthLabel(t.month || "") || "—")}</span></div>
          <div><span class="tx-md__k">מקור</span><span class="tx-md__v">${src}</span></div>
          <div><span class="tx-md__k">סוג</span><span class="tx-md__v">${CBA.esc(CBA.data.expenseTypeLabel(CBA.data.expenseTypeOf(t)))}</span></div>
          <div><span class="tx-md__k">תיאור</span><span class="tx-md__v">${CBA.esc(t.description || "—")}</span></div>
          ${txVisibleCustomCols().map(function (c) {
            const v = (t.customFields && t.customFields[c.key]) || "";
            return v ? `<div><span class="tx-md__k">${CBA.esc(c.label)}</span><span class="tx-md__v">${CBA.esc(v)}</span></div>` : "";
          }).join("")}
          ${t.reviewNote ? `<div class="tx-md--wide"><span class="tx-md__k">הערת בדיקה</span><span class="tx-md__v">${CBA.esc(t.reviewNote)}</span></div>` : ""}
          ${t.receiptUrl ? `<div class="tx-md--wide"><span class="tx-md__k">קבלה</span><button type="button" class="tx-receipt tx-receipt--btn" ${foreign ? `data-peek-url="${CBA.esc(t.receiptUrl)}" data-peek-title="${CBA.esc(title)}"` : `data-peek="${t.id}"`}>${TX_PEEK_ICO} תצוגה מקדימה</button></div>` : ""}
        </div>
        <div class="tx-md__actions">${foreign ? txForeignActions(t, "btn-ghost btn-sm") : `
          ${next ? `<button class="btn-approve" data-advance="${t.id}">${s.next}</button>` : ""}
          ${canReview ? `<button class="btn-ghost btn-sm" data-review="${t.id}">לבדיקה</button>` : ""}
          ${canReject ? `<button class="btn-ghost btn-sm btn-danger" data-reject="${t.id}">דחה</button>` : ""}
          <button class="btn-ghost btn-sm" data-medit="${t.id}">עריכה</button>
          <button class="btn-ghost btn-sm btn-danger" data-del-tx="${t.id}">מחיקה</button>`}
        </div>
      </div>
    </div>`;
}

/* --- גיליון סינון תחתון (מובייל) --- */
function txApplyFiltersOpenState(container) {
  const sel = container.querySelector(".tx-selects");
  if (!sel) return;
  sel.classList.add("is-open");
  if (!document.getElementById("tx-sheet-bd")) {
    const bd = document.createElement("div");
    bd.id = "tx-sheet-bd"; bd.className = "tx-sheet-backdrop";
    document.body.appendChild(bd);
    bd.addEventListener("click", txCloseFilters);
  }
}
function txRemoveSheetBackdrop() { const bd = document.getElementById("tx-sheet-bd"); if (bd) bd.remove(); }
function txOpenFilters(container) { txFiltersOpen = true; txApplyFiltersOpenState(container); }
function txCloseFilters() {
  txFiltersOpen = false;
  document.querySelectorAll(".tx-selects.is-open").forEach(function (s) { s.classList.remove("is-open"); });
  txRemoveSheetBackdrop();
}

/* --- אירועים --- */
function txBind(container) {
  container.querySelectorAll("[data-f]").forEach(function (el) {
    const ev = el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(ev, function () {
      txFilters[el.dataset.f] = el.value;
      if (txView.indexOf("c:") === 0) txView = "all";
      if (ev === "input") txRerenderList(container);
      else CBA.screens.expenses.render(container);
    });
  });
  container.querySelectorAll("[data-view]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      txView = btn.dataset.view; txSelected = {};
      CBA.screens.expenses.render(container);
    });
  });
  container.querySelectorAll("[data-cview]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      if (e.target.closest("[data-del-cview]")) return;
      const v = txCustomViews.find(function (x) { return x.id === btn.dataset.cview; });
      if (v) { txFilters = Object.assign({}, v.filters); txView = "c:" + v.id; txSelected = {}; }
      CBA.screens.expenses.render(container);
    });
  });
  container.querySelectorAll("[data-del-cview]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      const id = btn.dataset.delCview;
      txCustomViews = txCustomViews.filter(function (x) { return x.id !== id; });
      if (txView === "c:" + id) txView = "all";
      CBA.screens.expenses.render(container);
    });
  });
  const qBtn = container.querySelector("[data-open-queue]");
  if (qBtn) qBtn.addEventListener("click", function () { txOpenQueue(container); });
  const aBtn = container.querySelector("[data-open-assoc]");
  if (aBtn) aBtn.addEventListener("click", function () { txOpenAssocFill(container); });
  const recBtn = container.querySelector("[data-goto-reconcile]");
  if (recBtn) recBtn.addEventListener("click", function () { CBA.navigate("reconcile"); });
  const saveViewBtn = container.querySelector("[data-save-view]");
  // (2026-08-19, ממצא 2.6) כל החלונות במסך הזה עברו מ-window.* ל-CBA.ui —
  // אותה שפה ויזואלית כמו שאר האפליקציה, ובלי לחסום את הדפדפן.
  if (saveViewBtn) saveViewBtn.addEventListener("click", function () {
    CBA.ui.prompt("התצוגה תשמור את הסינון הנוכחי כדי שתוכלו לחזור אליו בלחיצה אחת.",
      { title: "שמירת תצוגה", placeholder: "למשל: גינון בלבד", okText: "שמור תצוגה" }
    ).then(function (name) {
      if (name === null || !String(name).trim()) return;
      const v = { id: "v" + (++txViewSeq), name: String(name).trim(), filters: Object.assign({}, txFilters) };
      txCustomViews.push(v); txView = "c:" + v.id;
      CBA.screens.expenses.render(container);
    });
  });
  container.querySelectorAll("[data-sort]").forEach(function (h) {
    h.addEventListener("click", function () {
      const k = h.dataset.sort;
      if (txSort.col === k) txSort.dir = -txSort.dir;
      else { txSort.col = k; txSort.dir = (k === "amount" || k === "date" || k === "month") ? -1 : 1; }
      CBA.screens.expenses.render(container);
    });
  });
  const addBtn = container.querySelector(".tx-actions [data-add-tx]");
  if (addBtn) addBtn.addEventListener("click", function () { txOpenDrawer(container, null); });
  const colsBtn = container.querySelector("[data-manage-cols]");
  if (colsBtn) colsBtn.addEventListener("click", function () { txOpenColumnManager(container); });

  const checkAll = container.querySelector("[data-check-all]");
  if (checkAll) checkAll.addEventListener("change", function () {
    txSortRows(txApplyFilters(CBA.data.getTransactions())).forEach(function (t) { txSelected[t.id] = checkAll.checked; });
    CBA.screens.expenses.render(container);
  });
  container.querySelectorAll("[data-bulk]").forEach(function (btn) {
    btn.addEventListener("click", function () { txBulkAction(container, btn.dataset.bulk); });
  });

  // גיליון סינון תחתון (מובייל): פתיחה, סגירה, ושחזור מצב פתוח אחרי ציור מחדש
  const openF = container.querySelector("[data-open-filters]");
  if (openF) openF.addEventListener("click", function () { txOpenFilters(container); });
  container.querySelectorAll("[data-close-filters]").forEach(function (b) { b.addEventListener("click", txCloseFilters); });
  if (txFiltersOpen) txApplyFiltersOpenState(container); else txRemoveSheetBackdrop();

  // כפתור + מרחף (FAB) — הוספת הוצאה מהירה במובייל
  const fab = container.querySelector(".tx-fab");
  if (fab) fab.addEventListener("click", function () { txCloseFilters(); txOpenDrawer(container, null); });

  txBindRows(container);
}
function txBindRows(container) {
  const list = container.querySelector(".tx-list");

  // אקורדיון במובייל: לחיצה על שורה מרחיבה פרטים (וסוגרת שורות אחרות)
  container.querySelectorAll("[data-tx-toggle]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const row = btn.closest(".tx-mrow"); if (!row) return;
      const det = row.querySelector(".tx-mdetails");
      const isOpen = row.classList.contains("is-open");
      container.querySelectorAll(".tx-mrow.is-open").forEach(function (r) {
        r.classList.remove("is-open");
        const d = r.querySelector(".tx-mdetails"); if (d) d.setAttribute("hidden", "");
      });
      if (!isOpen) { row.classList.add("is-open"); if (det) det.removeAttribute("hidden"); }
      txOpenMKey = isOpen ? null : (row.dataset.mkey || null);   /* EXB6 (גל 9, 1.10.26) */
    });
  });
  /* EXB5 (גל 9, 1.10.26) — "מעבר ל-<שנה>" בשורה משנה אחרת */
  container.querySelectorAll("[data-goto-year]").forEach(function (btn) {
    btn.addEventListener("click", function (e) { e.stopPropagation(); txGotoYear(container, btn.dataset.gotoYear); });
  });
  container.querySelectorAll("[data-medit]").forEach(function (btn) {
    btn.addEventListener("click", function (e) { e.stopPropagation(); txOpenDrawer(container, parseInt(btn.dataset.medit, 10)); });
  });

  container.querySelectorAll(".tx-row").forEach(function (row) {
    row.addEventListener("click", function (e) {
      if (e.target.closest(".tx-check") || e.target.closest("[data-advance]") || e.target.closest("[data-del-tx]")) return;
      /* EXB5 (גל 9, 1.10.26) — שורה משנה אחרת לא פותחת מגירה לפי מזהה (עלול להיות מזהה של תנועה אחרת בשנה המוצגת) */
      if (row.dataset.foreignYear) return;
      txOpenDrawer(container, parseInt(row.dataset.tx, 10));
    });
  });
  container.querySelectorAll("[data-check]").forEach(function (cb) {
    cb.addEventListener("change", function (e) {
      e.stopPropagation();
      txSelected[parseInt(cb.dataset.check, 10)] = cb.checked;
      CBA.screens.expenses.render(container);
    });
  });
  container.querySelectorAll("[data-advance]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      const t = CBA.data.getTransactions().find(function (x) { return x.id === parseInt(btn.dataset.advance, 10); });
      if (!t) return;
      const n = CBA.data.statusNext(t.status);
      if (!n) return;
      /* ============================================================================
       *  🔴 אישור = סיווג בתקציב, ותו לא   (2026-09-17, ממצא 08 — החלטת יועד)
       * ----------------------------------------------------------------------------
       *  **מה היה:** "אשר → הנה"ח" היא הפעולה התכופה ביותר של הגזבר, והיא
       *  נוסחה ככפתור ישיר — אבל בפועל, אם חסר ולו שדה אחד, היא פתחה
       *  **מגירת עריכה מלאה**: סעיף, תת-סעיף, מקור, סטטוס, מועד החזר,
       *  פעולות קבלה ו"אפשרויות מתקדמות". בקשת תושב מגיעה תמיד בלי סעיף,
       *  ולכן זה קרה כמעט תמיד.
       *
       *  **מה יועד ביקש, מילה במילה:** "אשר אמור להעביר להנהלת חשבונות,
       *  מבחינתי שפשוט יפתח רק חלון של סיווג בתקציב אבל בכל מקרה שאחריו
       *  יעבור לסטטוס עבר להנהלת חשבונות."
       *
       *  ולכן: חלון אחד, שדה אחד (ותת-סעיף רשות), והסטטוס מתקדם **תמיד**.
       *  ⚠️ **שדות חסרים אחרים אינם חוסמים יותר** — הם מוצגים כהערה בתוך
       *     החלון ולא כשער. זו הכרעה של יועד ולא השמטה: הגזבר משלים אותם
       *     בהנהלת החשבונות, והחסימה כאן רק דחפה אותו למגירה שלמה.
       * ========================================================================== */
      if (t.status === "submitted" || t.status === "review") {
        txOpenClassifyModal(container, t);
        return;
      }
      // יציאה מ"בבדיקה" מוחקת את הערת הבדיקה — היא שייכת לסטטוס הזה בלבד
      CBA.data.updateTransaction(t.id, n === "review" ? { status: n } : { status: n, reviewNote: "" });
      CBA.screens.expenses.render(container);
    });
  });
  container.querySelectorAll("[data-peek]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();   // לא לפתוח את חלון העריכה בלחיצה על העין
      txOpenPeek(CBA.data.getTransactions().find(function (x) { return x.id === parseInt(btn.dataset.peek, 10); }));
    });
  });
  container.querySelectorAll("[data-review]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      const t = CBA.data.getTransactions().find(function (x) { return x.id === parseInt(btn.dataset.review, 10); });
      if (!t) return;
      CBA.ui.prompt("ההערה תוצג לתושב יחד עם הסטטוס, כדי שיידע מה חסר.",
        { title: "למה ההוצאה עוברת לבדיקה?", value: t.reviewNote || "", okText: "העבר לבדיקה" }
      ).then(function (note) {
        if (note === null) return;   // בוטל
        CBA.data.updateTransaction(t.id, { status: "review", reviewNote: String(note).trim() });
        CBA.screens.expenses.render(container);
      });
    });
  });
  container.querySelectorAll("[data-reject]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      /* EXB3 (גל 9, 1.10.26) — דחייה שולחת מייל מיד, לכן אישור + סיבה (רשות). סטטוס והערה בכתיבה אחת: זה "סטטוס בלבד" (txStatusOnly מתיר reviewNote), והערת בדיקה אינה שדה פרטים. */
      const rid = parseInt(btn.dataset.reject, 10);
      CBA.ui.prompt("התושב יקבל מייל על הדחייה. הסיבה (רשות) תוצג לו יחד עם הסטטוס.",
        { title: "לדחות את הבקשה?", placeholder: "סיבת הדחייה (רשות)", okText: "דחייה", danger: true }
      ).then(function (reason) {
        if (reason === null) return;   // בוטל
        CBA.data.updateTransaction(rid, { status: "rejected", reviewNote: String(reason).trim() });
        CBA.screens.expenses.render(container);
      });
    });
  });
  container.querySelectorAll("[data-del-tx]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      CBA.ui.confirm("התנועה תימחק מהגיליון. אי אפשר לשחזר אותה מכאן.",
        { title: "למחוק את התנועה?", okText: "מחק", danger: true }
      ).then(function (ok) {
        if (!ok) return;
        CBA.data.deleteTransaction(parseInt(btn.dataset.delTx, 10));
        CBA.screens.expenses.render(container);
        CBA.ui.toast("התנועה נמחקה");
      });
    });
  });
  if (list) {
    list.querySelectorAll("[data-add-tx]").forEach(function (b) { b.addEventListener("click", function () { txOpenDrawer(container, null); }); });
    list.querySelectorAll("[data-clear-filters]").forEach(function (b) {
      b.addEventListener("click", function () {
        txFilters = { year: "", month: "", category: "", status: "", source: "", type: "", search: "" }; txView = "all";
        CBA.screens.expenses.render(container);
      });
    });
  }
}
function txBulkAction(container, action) {
  const ids = Object.keys(txSelected).filter(function (k) { return txSelected[k]; }).map(function (k) { return parseInt(k, 10); });
  if (action === "clear") { txSelected = {}; }
  else if (action === "approve") {
    const items = ids.map(function (id) { return CBA.data.getTransactions().find(function (x) { return x.id === id; }); }).filter(Boolean);
    const blocked = [];
    /* EXB1 (גל 9, 1.10.26) — מאשרים רק הגשה/בבדיקה. "שולם"/"נדחה" לא חוזרים ל"מוכן" (ולא נשלח מייל נוסף); "מוכן" מדולג בשקט. */
    const untouched = [];
    let approved = 0;
    items.forEach(function (t) {
      if (t.status === "paid" || t.status === "rejected") { untouched.push(t); return; }
      if (t.status !== "submitted" && t.status !== "review") return;
      const missing = CBA.data.missingApprovalFields(t);
      /* EXB1 (גל 9, 1.10.26) — סעיף חובה כמו בחלון הסיווג; "סעיף תקציבי" כבר נבדק ב-missingApprovalFields ומדווח כ"חסר: סעיף". */
      if (missing.length) { blocked.push({ t: t, missing: missing.map(function (m) { return m === "סעיף תקציבי" ? "סעיף" : m; }) }); return; }
      CBA.data.updateTransaction(t.id, { status: "ready", reviewNote: "" });
      approved++;
    });
    txSelected = {};
    if (blocked.length || untouched.length) {
      const lines = blocked.map(function (b) {
        return "• " + (b.t.supplier || b.t.buyer || ("#" + b.t.id)) + " — חסר: " + b.missing.join(", ");
      });
      const same = untouched.map(function (t) {
        return "• " + (t.supplier || t.buyer || ("#" + t.id)) + " — " + CBA.data.statusMeta(t.status).label;
      });
      CBA.ui.alert(approved + " מתוך " + items.length + ' אושרו להנה"ח.' +
        (blocked.length ? "\n" + blocked.length + " לא אושרו כי חסרים בהן פרטים:\n" + lines.join("\n") : "") +
        (untouched.length ? "\n" + untouched.length + " לא שונו (כבר שולמו/נדחו):\n" + same.join("\n") : ""));
    }
  }
  else if (action === "delete") {
    // (2026-08-19, ממצא 2.6) מחיקה מרובה — הפעולה ההרסנית ביותר בטבלה.
    // הועברה למודל אדום של האפליקציה, עם ציון מספר התנועות בכותרת.
    if (!ids.length) return;
    CBA.ui.confirm(ids.length + " התנועות יימחקו מהגיליון. אי אפשר לשחזר אותן מכאן.",
      { title: "למחוק " + ids.length + " תנועות?", okText: "מחק הכול", danger: true }
    ).then(function (ok) {
      if (!ok) return;
      ids.forEach(function (id) { CBA.data.deleteTransaction(id); });
      txSelected = {};
      CBA.screens.expenses.render(container);
      CBA.ui.toast(ids.length + " תנועות נמחקו");
    });
    return;
  }
  else if (action === "category") {
    const sel = container.querySelector("[data-bulk-cat]");
    if (sel && sel.value) { ids.forEach(function (id) { CBA.data.updateTransaction(id, { categoryId: sel.value }); }); txSelected = {}; }
  }
  CBA.screens.expenses.render(container);
}
function txRerenderList(container) {
  const all = txSource();   /* EXB5 (גל 9, 1.10.26) */
  const rows = txSortRows(txApplyFilters(all));
  const total = rows.reduce(function (s, t) { return s + (t.amount || 0); }, 0);
  const list = container.querySelector(".tx-list");
  if (list) list.innerHTML = rows.length ? rows.map(txRowHTML).join("") : txEmptyState(all.length);
  const mlist = container.querySelector(".tx-mlist");
  if (mlist) mlist.outerHTML = txMobileList(rows, all.length);
  const sum = container.querySelector(".tx-summary");
  if (sum) sum.innerHTML = `<span>סה״כ מסונן</span> <b>${CBA.formatILS(total)}</b> <span class="tx-summary__count">· ${rows.length} תנועות</span>`;
  txBindRows(container);
}

/* חודש הגשה כברירת מחדל: מה-20 בחודש ואילך — עוברים לחודש הבא.
   (למשל 21 באוגוסט => חודש הגשה ספטמבר.) */
function txDefaultSubmissionMonth() {
  const now = new Date();
  let y = now.getFullYear(), m = now.getMonth(); // m: 0-11
  if (now.getDate() >= 20) { m += 1; if (m > 11) { m = 0; y += 1; } }
  return y + "-" + String(m + 1).padStart(2, "0");
}

/* --- drawer טופס הוספה/עריכה --- */

// autocomplete כללי לשדה טקסט מול רשימת תושבים (CBA.data.residentPickerOptions):
// מציג רשימת התאמות חיה מתחת לשדה, ובבחירה קובע גם את הטקסט וגם state.familyId
// (המזהה הקבוע היציב) — כדי שהקישור למשפחה יירשם מיד בזמן ההזנה, לכל סוגי
// ההוצאה (החזר לדייר / תשלום לספק / כללי), לא רק בהחזר כמו קודם. 2026-08-06.
function txWireAutocomplete(form, state, residentOptions, fieldKey, onPick) {
  const input = form.querySelector('[data-ac="' + fieldKey + '"]');
  const list = form.querySelector('[data-ac-list="' + fieldKey + '"]');
  if (!input || !list) return;
  function render(q) {
    const query = (q || "").trim();
    if (!query) { list.hidden = true; list.innerHTML = ""; return; }
    /* מזהים כל אפשרות לפי המיקום שלה ברשימה ולא לפי rid (תיקון באג 2026-08-06):
       שני בני זוג באותו בית חולקים את אותו "מזהה קבוע", ולכן חיפוש לפי rid החזיר
       תמיד את הראשון אלפביתית — בחירה ב"אורטל כהן" הפכה ל"אבירם כהן". */
    const matches = residentOptions
      .map(function (o, i) { return { o: o, i: i }; })
      .filter(function (x) { return x.o.label.indexOf(query) !== -1; })
      .slice(0, 8);
    if (!matches.length) { list.hidden = true; list.innerHTML = ""; return; }
    list.innerHTML = matches.map(function (x) {
      return '<div class="ac-item" data-ac-idx="' + x.i + '">' + CBA.esc(x.o.label) + '</div>';
    }).join("");
    list.hidden = false;
  }
  input.addEventListener("input", function () {
    state.familyId = ""; // הקלדה ידנית מבטלת קישור קודם עד שתיבחר התאמה מהרשימה
    render(input.value);
  });
  input.addEventListener("focus", function () { if (input.value) render(input.value); });
  input.addEventListener("blur", function () { setTimeout(function () { list.hidden = true; }, 150); });
  list.addEventListener("mousedown", function (e) {
    const item = e.target.closest("[data-ac-idx]");
    if (!item) return;
    e.preventDefault();
    const opt = residentOptions[parseInt(item.dataset.acIdx, 10)];
    if (opt) {
      input.value = opt.label;
      state.familyId = opt.rid;
      if (onPick) onPick(opt);
    }
    list.hidden = true;
  });
}

// מזהה הקובץ מתוך קישור Google Drive (תומך בשני הפורמטים ש-Apps Script/משתמשים
// עשויים להפיק: .../file/d/<id>/view וגם .../open?id=<id>). משמש גם לתצוגה
// המקדימה המוטמעת וגם (בעתיד) להחלפת/מחיקת הקובץ הישן ב-Drive.
function driveFileId(url) {
  if (!url) return null;
  const m = /\/file\/d\/([a-zA-Z0-9_-]+)/.exec(url) || /[?&]id=([a-zA-Z0-9_-]+)/.exec(url);
  return m ? m[1] : null;
}

/* תצוגה מקדימה מהירה של קבלה מתוך שורה בטבלה (2026-08-06, לבקשת יועד) —
   חלונית קופצת קלה, בלי לפתוח את חלון העריכה המלא. משתמשת באותה לוגיקה
   כמו התצוגה שבתוך החלון: Drive מוצג ב-iframe, תמונה רגילה כ-<img>. */
function txClosePeek() {
  const el = document.getElementById("tx-peek-overlay");
  if (el) el.remove();
  document.removeEventListener("keydown", txPeekEsc);
}
function txPeekEsc(e) { if (e.key === "Escape") txClosePeek(); }
function txOpenPeek(t) {
  if (!t || !t.receiptUrl) return;
  txOpenPeekUrl(t.receiptUrl, t.supplier || t.buyer || "קבלה");
}
/* פתיחת תצוגה מקדימה מכתובת בלבד — כדי שכל מקום באפליקציה שמציג קבלה
   (כולל אזור התושב) יוכל להשתמש באותה חלונית במקום לפתוח טאב חדש. */
/* (2026-08-24 — תיקון אבטחה, שלב 2) קבצי הקבלות ב-Drive כבר לא משותפים
   ל"כל מי שיש לו הקישור", ולכן הדפדפן לא יכול למשוך אותם ישירות. במקום זה
   מבקשים את הקובץ מהשרת (CBA.data.getReceipt), שבודק הרשאה — מנהל תקציב
   ומעלה, או המשפחה שהגישה את הקבלה — ומגיש אותו. קישור שאינו קובץ Drive
   (למשל קישור חיצוני שהודבק ידנית בשדה "קישור לקבלה") ממשיך כמו קודם. */
function txReceiptBodyHTML(res) {
  if (!res || !res.ok) {
    return '<div class="peek__empty">' + CBA.esc((res && res.error) || "לא הצלחנו לטעון את הקבלה") + '</div>';
  }
  if (/^image\//i.test(res.mimeType)) return '<img class="peek__img" src="' + res.url + '" alt="קבלה">';
  if (/pdf/i.test(res.mimeType))       return '<iframe class="peek__frame" src="' + res.url + '" title="תצוגת קבלה"></iframe>';
  return '<div class="peek__empty">הקובץ אינו תמונה או PDF — אפשר לפתוח אותו בחלון חדש.</div>';
}
function txOpenPeekUrl(url, title) {
  if (!url) return;
  txClosePeek();
  const id = driveFileId(url);
  const isImg = !id && /\.(png|jpe?g|gif|webp)$/i.test(url);
  const wrap = document.createElement("div");
  wrap.id = "tx-peek-overlay";
  wrap.className = "peek-backdrop";
  wrap.innerHTML =
    '<div class="peek" role="dialog" aria-label="תצוגה מקדימה של הקבלה">' +
      '<div class="peek__head">' +
        '<span class="peek__title">' + CBA.esc(title || "קבלה") + '</span>' +
        '<a class="peek__open" href="#" target="_blank" rel="noopener" hidden>פתח בחלון חדש</a>' +
        '<button class="peek__x" aria-label="סגור">×</button>' +
      '</div>' +
      '<div class="peek__slot">' +
        (id
          ? CBA.skel.img()
          : isImg
            ? '<img class="peek__img" src="' + CBA.esc(url) + '" alt="קבלה">'
            : '<div class="peek__empty">לא ניתן להציג תצוגה מקדימה לקישור הזה</div>') +
      '</div>' +
    '</div>';
  document.body.appendChild(wrap);
  wrap.addEventListener("click", function (e) { if (e.target === wrap) txClosePeek(); });
  wrap.querySelector(".peek__x").addEventListener("click", txClosePeek);
  document.addEventListener("keydown", txPeekEsc);

  const slot = wrap.querySelector(".peek__slot");
  const openLink = wrap.querySelector(".peek__open");
  if (!id) { openLink.href = url; openLink.hidden = false; return; }

  CBA.data.getReceipt(id, function (res) {
    // ייתכן שהחלונית נסגרה בינתיים, או שנפתחה קבלה אחרת — לא כותבים ל-DOM מת
    if (!wrap.isConnected) return;
    slot.innerHTML = txReceiptBodyHTML(res);
    if (res && res.ok) { openLink.href = res.url; openLink.hidden = false; }
  });
}

/* חשיפה גלובלית + מאזין אחד לכל האפליקציה: כל אלמנט עם data-peek-url ייפתח
   כתצוגה מקדימה במקום לנווט לטאב חדש (2026-08-06, לבקשת יועד). */
window.CBA = window.CBA || {};
CBA.openReceiptPreview = txOpenPeekUrl;
document.addEventListener("click", function (e) {
  const el = e.target.closest && e.target.closest("[data-peek-url]");
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  txOpenPeekUrl(el.dataset.peekUrl, el.dataset.peekTitle || "קבלה");
});

/* --- "ניהול עמודות" (סעיף 6, 2026-08-06): הצג/הסתר עמודות תקניות, שנה את שם
   התצוגה שלהן, והוסף/הסר עמודות מותאמות אישית. נשמר בגיליון (לא רק במכשיר הזה)
   דרך CBA.data.saveColumnConfig — ר' Code.gs saveColumnConfig_. חלון עצמאי, לא
   קשור ל-drawer העריכה (יכולים להיסגר זה בלי להשפיע על זה). */
function txCloseColumnManager() {
  const el = document.getElementById("cba-colmgr");
  if (el) el.remove();
}
/* EXB4 (גל 9, 1.10.26) — localCfg: הפתיחה מחדש אחרי הוספה/הסרה של עמודה מקבלת את הטיוטה המקומית ולא קוראת שוב את השמור. */
function txOpenColumnManager(container, localCfg) {
  txCloseColumnManager();
  const cfg = localCfg || txColumnConfig();
  const hiddenSet = {};
  (cfg.hidden || []).forEach(function (k) { hiddenSet[k] = true; });

  const stdRows = TX_STD_COLS.map(function (c) {
    const lbl = (cfg.labels || {})[c.key] || "";
    return '<div class="colmgr-row">' +
      '<label class="colmgr-check"><input type="checkbox" data-col-visible="' + CBA.esc(c.key) + '"' + (hiddenSet[c.key] ? "" : " checked") + '> ' + CBA.esc(c.label) + '</label>' +
      '<input class="field-input colmgr-label" type="text" data-col-label="' + CBA.esc(c.key) + '" value="' + CBA.esc(lbl) + '" placeholder="שם תצוגה (ברירת מחדל: ' + CBA.esc(c.label) + ')">' +
      '</div>';
  }).join("");
  const customRows = (cfg.custom || []).map(function (c) {
    return '<div class="colmgr-row">' +
      '<label class="colmgr-check"><input type="checkbox" data-col-visible="' + CBA.esc(c.key) + '"' + (hiddenSet[c.key] ? "" : " checked") + '> ' + CBA.esc(c.label) + ' <span class="colmgr-tag">מותאם אישית</span></label>' +
      '<button type="button" class="btn-ghost btn-sm btn-danger" data-remove-custom-col="' + CBA.esc(c.key) + '">הסר</button>' +
      '</div>';
  }).join("");

  const overlay = document.createElement("div");
  overlay.id = "cba-colmgr";
  overlay.innerHTML = `
    <div class="drawer-backdrop" data-colmgr-close></div>
    <aside class="drawer drawer--narrow" role="dialog" aria-label="ניהול עמודות">
      <div class="drawer__head">
        <div class="drawer__title">ניהול עמודות הטבלה</div>
        <button class="drawer__close" data-colmgr-close aria-label="סגור">×</button>
      </div>
      <div class="drawer__body">
        <div class="colmgr-hint">בטל סימון כדי להסתיר עמודה מהטבלה, ושנה את שם התצוגה שלה (ריק = ברירת המחדל). המידע עצמו תמיד נשאר בגיליון.</div>
        ${stdRows}
        ${customRows ? '<div class="colmgr-sep">עמודות מותאמות אישית</div>' + customRows : ""}
        <button type="button" class="btn-ghost btn-sm" data-add-custom-col style="margin-top:12px;">+ הוסף עמודה מותאמת אישית</button>
      </div>
      <div class="drawer__actions">
        <button class="btn-primary" data-save-cols>שמור</button>
        <button class="btn-ghost" data-colmgr-close>ביטול</button>
      </div>
    </aside>`;
  document.body.appendChild(overlay);
  overlay.querySelectorAll("[data-colmgr-close]").forEach(function (el) { el.addEventListener("click", txCloseColumnManager); });
  /* EXB4 (גל 9, 1.10.26) — קורא את הסימונים/השמות שבחלון לתוך הטיוטה, כדי שגם הם לא יאבדו בפתיחה מחדש. */
  function readDraft() {
    const newHidden = [];
    const newLabels = {};
    overlay.querySelectorAll("[data-col-visible]").forEach(function (cb) {
      if (!cb.checked) newHidden.push(cb.dataset.colVisible);
    });
    overlay.querySelectorAll("[data-col-label]").forEach(function (inp) {
      const v = inp.value.trim();
      if (v) newLabels[inp.dataset.colLabel] = v;
    });
    cfg.hidden = newHidden; cfg.labels = newLabels;
  }

  const addCustomBtn = overlay.querySelector("[data-add-custom-col]");
  if (addCustomBtn) addCustomBtn.addEventListener("click", function () {
    CBA.ui.prompt("העמודה תיווצר בטאב התנועות בגיליון ותהיה זמינה לכל התנועות.",
      { title: "עמודה חדשה", placeholder: "שם העמודה", okText: "הוסף עמודה" }
    ).then(function (raw) {
      const name = (raw === null ? "" : String(raw)).trim();
      if (!name) return;
      const clash = TX_STD_COLS.some(function (c) { return c.key === name || c.label === name; }) ||
        (cfg.custom || []).some(function (c) { return c.key === name; });
      if (clash) { CBA.ui.alert('כבר קיימת עמודה בשם "' + name + '".'); return; }
      readDraft();
      cfg.custom = (cfg.custom || []).concat([{ key: name, label: name }]);
      txOpenColumnManager(container, cfg); // רינדור מחדש — עדיין לא נשמר עד "שמור" (EXB4: עם הטיוטה)
    });
  });
  overlay.querySelectorAll("[data-remove-custom-col]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      const key = btn.dataset.removeCustomCol;
      CBA.ui.confirm("הנתונים שכבר הוזנו בעמודה הזו נשארים בגיליון — רק התצוגה משתנה.",
        { title: 'להסיר את העמודה "' + key + '"?', okText: "הסר" }
      ).then(function (ok) {
        if (!ok) return;
        readDraft();
        cfg.custom = (cfg.custom || []).filter(function (c) { return c.key !== key; });
        txOpenColumnManager(container, cfg);   // EXB4 (גל 9, 1.10.26) — עם הטיוטה
      });
    });
  });
  const saveBtn = overlay.querySelector("[data-save-cols]");
  if (saveBtn) saveBtn.addEventListener("click", function () {
    readDraft();
    const newConfig = { hidden: cfg.hidden, labels: cfg.labels, custom: cfg.custom || [] };
    CBA.data.saveColumnConfig(newConfig, function () {});
    txCloseColumnManager();
    CBA.screens.expenses.render(container);
  });
}

/* אפשרויות בורר "תת-סעיף" (סעיף 5, 2026-08-10) — תלוי בסעיף התקציבי הנבחר:
   תת-הסעיפים המתוכננים שלו (אם יש) + "— ללא —" + "+ צור תת-סעיף חדש" ליצירה
   בזמן אמת. אם selectedId לא נמצא ברשימה הנוכחית (למשל תת-סעיף שנמחק/שונה
   שם אחרי שהתנועה כבר שויכה אליו) — לא נבחרת אף אופציה, כלומר "— ללא —"
   בפועל (בדיוק הכוונה: תנועה כזו מוצגת כ"לא משויך", בלי לאבד את הערך הישן
   בפועל ב-state עד שהמנהל ישמור בפירוש). */
function txSubItemOptions(categoryId, selectedId) {
  const items = CBA.data.getCategoryItems(categoryId);
  const known = items.some(function (it) { return it.id === selectedId; });
  const opts = items.map(function (it) {
    return `<option value="${CBA.esc(it.id)}"${it.id === selectedId ? " selected" : ""}>${CBA.esc(it.name)}</option>`;
  }).join("");
  return `<option value=""${(!selectedId || !known) ? " selected" : ""}>— ללא —</option>` + opts +
    `<option value="__new__">+ צור תת-סעיף חדש</option>`;
}

/* ============================================================================
 *  סעיף עמותה (21.10.2026, הכרעת יועד)
 * ----------------------------------------------------------------------------
 *  חלוקה פנימית של העמותה, בנוסף לסעיף התקציבי. נכנס לשם קובץ הקבלה מחודש
 *  הגשה אוקטובר 2026, וחובה לאישור מאותו חודש. מוצע אוטומטית לפי הבחירה
 *  האחרונה לאותו סעיף תקציבי (CBA.data.suggestAssocSection) — ותמיד ניתן
 *  לשינוי. ⚠️ ערך שאינו ברשימה נשאר כאפשרות, כדי שלא יימחק בשקט בשמירה.
 * ========================================================================== */
function txAssocOptions(sel) {
  sel = String(sel == null ? "" : sel);
  const list = CBA.data.getAssocSections();
  const known = !sel || list.some(function (a) { return a.code === sel; });
  return '<option value=""' + (sel ? "" : " selected") + '>— בחרו סעיף עמותה —</option>' +
    (known ? "" : '<option value="' + CBA.esc(sel) + '" selected>' + CBA.esc(sel) + '</option>') +
    list.map(function (a) {
      return '<option value="' + CBA.esc(a.code) + '"' + (a.code === sel ? " selected" : "") + '>' +
        CBA.esc(a.code + " · " + a.name) + '</option>';
    }).join("");
}
/* השורה הקטנה מתחת לבורר: למה הוא מלא, או שהוא עוד לא בתחולה. */
function txAssocHintText(t, auto) {
  if (!CBA.data.assocApplies(t)) return "נכנס לשם הקובץ מחודש הגשה אוקטובר 2026";
  return auto ? "✨ מולא לפי הבחירה הקודמת בסעיף הזה — אפשר לשנות" : "";
}
/* מילוי אוטומטי: רק כשהשדה ריק או שהוא עצמו מולא אוטומטית קודם. */
function txAssocAutoFill(t, skip) {
  const sg = CBA.data.suggestAssocSection(t.categoryId, skip);
  return sg ? sg.code : "";
}

/* חלון הסיווג. ר' הבלוק הארוך ליד [data-advance].
   ⚠️ מבוסס על `CBA.ui.dialog` הקיים ולא על מודל חדש — אותו מנעול מיקוד,
      אותו Escape, אותו עיצוב. */
function txOpenClassifyModal(container, t) {
  var cats = CBA.data.getCategories();
  var curCat = t.categoryId || (cats[0] || {}).id;
  var catOpts = cats.map(function (c) {
    return '<option value="' + CBA.esc(c.id) + '"' +
      (c.id === curCat ? " selected" : "") + '>' + CBA.esc(c.name) + '</option>';
  }).join("");
  /* ⚠️ **בלי "+ צור תת-סעיף חדש"** (בניגוד ל-`txSubItemOptions` שבמגירה):
     יצירת תת-סעיף היא זרימה משלה, וחלון שכל תפקידו להיות קצר אינו
     המקום לפתוח אותה. מי שצריך תת-סעיף חדש עושה זאת במגירת העריכה. */
  function subOpts(catId, sel) {
    var items = CBA.data.getCategoryItems(catId) || [];
    var known = items.some(function (it) { return it.id === sel; });
    return '<option value=""' + ((!sel || !known) ? " selected" : "") + '>— ללא —</option>' +
      items.map(function (it) {
        return '<option value="' + CBA.esc(it.id) + '"' +
          (it.id === sel ? " selected" : "") + '>' + CBA.esc(it.name) + '</option>';
      }).join("");
  }
  /* הערה ולא שער — ר' ההסבר למעלה. "סעיף תקציבי" מוחרג כי הוא בדיוק
     מה שהחלון הזה בא למלא, והצגתו כחסר הייתה רעש. */
  var missing = (CBA.data.missingApprovalFields(t) || [])
                  .filter(function (m) { return m !== "סעיף תקציבי"; });
  var who = CBA.esc(t.supplier || t.buyer || ("#" + t.id));
  var amount = (Number(t.amount) > 0) ? CBA.formatILS(t.amount) : "בלי סכום";
  /* סעיף עמותה (21.10.26) — "סעיף עמותה" מוחרג מ"חסר עדיין" כי יש לו שדה כאן. */
  missing = missing.filter(function (m) { return m !== "סעיף עמותה"; });
  var assocNeed = CBA.data.assocApplies(t);
  var assocAuto = !t.assocSection;
  var curAssoc = t.assocSection || txAssocAutoFill({ categoryId: curCat }, t);
  if (!curAssoc) assocAuto = false;

  CBA.ui.dialog({
    title: "סיווג בתקציב",
    message: who + " · " + amount,
    sticky: true,
    okText: 'אישור והעברה להנה"ח',
    cancelText: "ביטול",
    html:
      '<div class="form-grid">' +
        '<div class="form-field form-field--wide"><label>סעיף תקציבי</label>' +
          '<select class="field-input" id="txc-cat">' + catOpts + '</select></div>' +
        '<div class="form-field form-field--wide"><label>תת-סעיף (רשות)</label>' +
          '<select class="field-input" id="txc-sub">' + subOpts(curCat, t.subItemId) + '</select></div>' +
        '<div class="form-field form-field--wide"><label>סעיף עמותה' + (assocNeed ? '' : ' (רשות)') + '</label>' +
          '<select class="field-input" id="txc-assoc">' + txAssocOptions(curAssoc) + '</select>' +
          '<div class="tx-assoc-hint" id="txc-assoc-hint">' + CBA.esc(txAssocHintText(t, assocAuto)) + '</div></div>' +
      '</div>' +
      (missing.length
        ? '<div class="form-block__warn" style="margin-top:10px">חסר עדיין: ' +
            CBA.esc(missing.join(", ")) + ' — אפשר להשלים אחר כך בעריכה.</div>'
        : ""),
    onMount: function (wrap) {
      var cat = wrap.querySelector("#txc-cat"), sub = wrap.querySelector("#txc-sub");
      var asl = wrap.querySelector("#txc-assoc"), ah = wrap.querySelector("#txc-assoc-hint");
      /* תת-הסעיפים תלויים בסעיף — בלי זה נשארת רשימה של הסעיף הקודם. */
      cat.addEventListener("change", function () {
        sub.innerHTML = subOpts(cat.value, "");
        if (!asl.value || assocAuto) {
          var v = txAssocAutoFill({ categoryId: cat.value }, t);
          asl.innerHTML = txAssocOptions(v);
          assocAuto = !!v;
          ah.textContent = txAssocHintText(t, assocAuto);
        }
      });
      asl.addEventListener("change", function () {
        assocAuto = false; ah.textContent = txAssocHintText(t, false); ah.classList.remove("is-bad");
      });
    },
    onOk: function (wrap, close) {
      var cat = wrap.querySelector("#txc-cat").value;
      var sub = wrap.querySelector("#txc-sub").value;
      var assoc = wrap.querySelector("#txc-assoc").value;
      if (!cat) return;                       /* אין סעיף — אין אישור */
      if (assocNeed && !assoc) {              /* מאוקטובר — חובה (21.10.26) */
        var ahb = wrap.querySelector("#txc-assoc-hint");
        ahb.textContent = "חובה מחודש הגשה אוקטובר 2026 — בחרו סעיף עמותה";
        ahb.classList.add("is-bad");
        wrap.querySelector("#txc-assoc").focus();
        return;
      }
      close(true);
      /* 🔴🔴 **שתי כתיבות ולא אחת** (21.9, דיווח #10 — באג שלי מגל 2).
         `updateTransaction` בוחר מסלול לפי השדות: `txStatusOnly` מתיר **רק**
         `status` ו-`reviewNote`, וכל השאר נופל למסלול הפרטים —
         **שאינו כותב סטטוס בכלל**, כי `txDetailsUpdateOk` בכללי האבטחה
         אוסר לשנות 'סטטוס' בעדכון פרטים. ארבעה שדות ביחד גרמו
         לסטטוס להשתנות על המסך בלבד ולחזור ברענון הבא.
         ⚠️ **הסדר אינו שרירותי: קודם הסיווג, אז הסטטוס.** אם השנייה
            תיפול, ההוצאה נשארת "ממתינה" עם סעיף — מצב שאפשר
            לתקן. ההפך היה מעביר להנה"ח בלי סעיף תקציבי.
         ⚠️ `reviewNote` מתנקה עם הסטטוס ולא לפניו — הערת הבדיקה
            שייכת לסטטוס "בבדיקה", ושניהם נעים באותה כתיבה. */
      CBA.data.updateTransaction(t.id, { categoryId: cat, subItemId: sub || "", assocSection: assoc || "" });
      CBA.data.updateTransaction(t.id, { status: "ready", reviewNote: "" });
      CBA.ui.toast('הועבר להנה"ח');
      CBA.screens.expenses.render(container);
    }
  });
}

/* ============================================================================
 *  EXA1 (גל 13, אושר 1.10.26 לפי הסקיצה) — "תור אישורים"
 * ----------------------------------------------------------------------------
 *  בקשה אחת בכל פעם: הסיווג מימין, הקבלה משמאל, "אשר ← הבאה". הסעיף מוצע
 *  מראש מאותו ניחוש של טופס העריכה (txSuggestCategory) — ותמיד ניתן לשינוי.
 *  🔑 **אין כאן פעולה חדשה.** אישור = אותן שתי כתיבות של חלון הסיווג (קודם
 *     סעיף, אז סטטוס — ר' txOpenClassifyModal), "לבדיקה…"/"דחייה…" = אותם
 *     חלונות סיבה של השורה, ולכן אותם מיילים לתושב.
 *  ⚠️ רק השנה המוצגת: שורה משנה אחרת היא לקריאה בלבד במסך הזה (EXB5) —
 *     הבאנר אומר כמה כאלה יש, והן נשארות ברשימה.
 * ========================================================================== */
function txPendingLocal() {
  return CBA.data.getTransactions().filter(function (t) { return t.status === "submitted" || t.status === "review"; })
    .sort(function (a, b) { return String(a.date || "").localeCompare(String(b.date || "")) || (a.id - b.id); });
}
function txQueueBannerHTML() {
  if (txView !== "pending") return "";
  const n = txPendingLocal().length;
  if (!n) return "";
  return '<div class="txq-banner"><span><b>' + n + '</b> ' + (n === 1 ? "בקשה ממתינה" : "בקשות ממתינות") +
    ' לאישור בשנה המוצגת — אחת אחרי השנייה, עם הקבלה ליד.</span>' +
    '<button type="button" class="btn-primary btn-sm" data-open-queue>מעבר לתור אישורים</button></div>';
}
/* ============================================================================
 *  השלמת סעיף עמותה (21.10.2026) — הוצאות מאוקטובר שכבר אושרו בלי סעיף עמותה
 * ----------------------------------------------------------------------------
 *  בקשות ממתינות מקבלות את הסעיף באישור (התור/חלון הסיווג), ולכן כאן רק מה
 *  שכבר עבר: "הועבר להנה"ח" ו"שולם". רשימה אחת, כל שורה עם בורר שכבר מולא
 *  בהצעה. שמירה = עדכון השורה, ושם הקבלה ב-Drive מתעדכן אחריה (txReceiptSync).
 *  ⚠️ רק השנה המוצגת — updateTransaction עובד על התנועות שעל המסך.
 * ========================================================================== */
function txAssocMissing() {
  return CBA.data.getTransactions().filter(function (t) {
    return (t.status === "ready" || t.status === "paid") &&
      CBA.data.assocApplies(t) && !CBA.data.assocSectionName(t.assocSection);
  }).sort(function (a, b) { return String(a.month || "").localeCompare(String(b.month || "")) || (a.id - b.id); });
}
function txAssocBannerHTML() {
  const n = txAssocMissing().length;
  if (!n) return "";
  return '<div class="txq-banner"><span><b>' + n + '</b> ' + (n === 1 ? "הוצאה שאושרה" : "הוצאות שאושרו") +
    ' מאוקטובר בלי סעיף עמותה — העמותה לא תדע מאיזה תקציב להוריד.</span>' +
    '<button type="button" class="btn-primary btn-sm" data-open-assoc>שיוך סעיף עמותה</button></div>';
}
function txOpenAssocFill(container) {
  const rows = txAssocMissing();
  if (!rows.length) { CBA.ui.toast("אין הוצאות שחסר להן סעיף עמותה"); return; }
  const html = '<div class="txa-list">' + rows.map(function (t) {
    const v = txAssocAutoFill(t, t);
    return '<div class="txa-row">' +
      '<div class="txa-row__who"><b>' + CBA.esc(t.supplier || t.buyer || ("#" + t.id)) + '</b> · ' +
        (Number(t.amount) > 0 ? CBA.formatILS(t.amount) : "בלי סכום") +
        '<small>' + CBA.esc(t.month || "") + ' · ' + CBA.esc(CBA.data.categoryName(t.categoryId)) +
        (t.description ? ' · ' + CBA.esc(t.description) : '') + '</small></div>' +
      '<select class="field-input" data-txa-id="' + CBA.esc(String(t.id)) + '" data-txa-cat="' + CBA.esc(t.categoryId || "") + '"' +
        (v ? ' data-auto="1"' : '') + '>' + txAssocOptions(v) + '</select>' +
    '</div>';
  }).join("") + '</div>' +
  '<p class="form-hint">✨ מולא מראש לפי הבחירה האחרונה לאותו סעיף תקציבי. בחירה בשורה אחת ממלאת גם שורות ריקות מאותו סעיף. שם הקבלה בדרייב יתעדכן אחרי השמירה.</p>';
  CBA.ui.dialog({
    title: "שיוך סעיף עמותה",
    message: rows.length + (rows.length === 1 ? " הוצאה" : " הוצאות") + " מאוקטובר שאושרו בלי סעיף עמותה",
    sticky: true,
    okText: "שמירה",
    cancelText: "ביטול",
    html: html,
    onMount: function (wrap) {
      wrap.querySelectorAll("[data-txa-id]").forEach(function (sel) {
        sel.addEventListener("change", function () {
          delete sel.dataset.auto;
          if (!sel.value) return;
          wrap.querySelectorAll('[data-txa-cat="' + sel.dataset.txaCat + '"]').forEach(function (o) {
            if (o !== sel && (!o.value || o.dataset.auto)) { o.innerHTML = txAssocOptions(sel.value); o.dataset.auto = "1"; }
          });
        });
      });
    },
    onOk: function (wrap, close) {
      let n = 0;
      wrap.querySelectorAll("[data-txa-id]").forEach(function (sel) {
        if (!sel.value) return;
        const id = Number(sel.dataset.txaId);
        const t = CBA.data.getTransactions().find(function (x) { return x.id === id || String(x.id) === sel.dataset.txaId; });
        if (!t || t.assocSection === sel.value) return;
        CBA.data.updateTransaction(t.id, { assocSection: sel.value });
        n++;
      });
      close(true);
      CBA.ui.toast(n ? ("שויכו " + n + (n === 1 ? " הוצאה" : " הוצאות") + " · שמות הקבצים בדרייב מתעדכנים") : "לא נבחר אף סעיף");
      CBA.screens.expenses.render(container);
    }
  });
}

function txOpenQueue(container) {
  /* אובייקטי השורות עצמם (לא מזהים) — המצב נקרא מהם בכל ציור. */
  const ids = txPendingLocal();
  if (!ids.length) { CBA.ui.toast("אין בקשות ממתינות בשנה המוצגת"); return; }
  let i = 0, nOk = 0, nRev = 0, nRej = 0, busy = false;
  const ov = document.createElement("div");
  ov.className = "txq";
  ov.setAttribute("role", "dialog");
  ov.setAttribute("aria-modal", "true");
  ov.setAttribute("aria-label", "תור אישורים");
  document.body.appendChild(ov);
  document.body.classList.add("txq-open");
  function live(t) { return t && (t.status === "submitted" || t.status === "review") ? t : null; }
  function left() { return ids.filter(function (id, k) { return k >= i && live(id); }).length; }
  function close() {
    document.removeEventListener("keydown", onKey, true);
    ov.remove();
    document.body.classList.remove("txq-open");
    CBA.screens.expenses.render(container);
  }
  function catOptions(sel) {
    return '<option value=""' + (sel ? "" : " selected") + '>— בחרו סעיף —</option>' +
      CBA.data.getCategories().map(function (c) {
        return '<option value="' + CBA.esc(c.id) + '"' + (c.id === sel ? " selected" : "") + '>' + CBA.esc(c.name) + '</option>';
      }).join("");
  }
  function subOptions(catId, sel) {
    const items = catId ? (CBA.data.getCategoryItems(catId) || []) : [];
    return '<option value="">— ללא —</option>' + items.map(function (it) {
      return '<option value="' + CBA.esc(it.id) + '"' + (it.id === sel ? " selected" : "") + '>' + CBA.esc(it.name) + '</option>';
    }).join("");
  }
  function head() {
    const n = left();
    return '<div class="txq__bar"><b>תור אישורים</b>' +
      (n ? '<span class="txq__pill">' + n + ' ממתינות</span>' : '') +
      '<button type="button" class="txq__x" data-q="exit">יציאה מהתור</button></div>';
  }
  function finish() {
    ov.innerHTML = head() + '<div class="txq__done"><div class="txq__done-ico">✓</div>' +
      '<h3>סיימת את התור</h3><p>' + nOk + ' אושרו להנה"ח' + (nRev ? ' · ' + nRev + ' לבדיקה' : '') + (nRej ? ' · ' + nRej + ' נדחו' : '') + '</p>' +
      '<button type="button" class="btn-primary" data-q="exit">חזרה לרשימה</button></div>';
    const b = ov.querySelector(".txq__done .btn-primary"); if (b) b.focus();
  }
  function draw() {
    while (i < ids.length && !live(ids[i])) i++;
    if (i >= ids.length) { finish(); return; }
    const t = live(ids[i]);
    const sug = !t.categoryId ? txSuggestCategory(t.supplier || t.buyer) : null;
    const cat = t.categoryId || (sug ? sug.catId : "");
    const missing = (CBA.data.missingApprovalFields(t) || []).filter(function (m) { return m !== "סעיף תקציבי" && m !== "סעיף עמותה"; });
    /* סעיף עמותה (21.10.26) — מוצע לפי הסעיף, חובה מאוקטובר */
    const assocNeed = CBA.data.assocApplies(t);
    let assocAuto = !t.assocSection;
    const assoc = t.assocSection || txAssocAutoFill({ categoryId: cat }, t);
    if (!assoc) assocAuto = false;
    const canOk = function (c, a) { return !!c && (!assocNeed || !!a); };
    const total = ids.length, pos = Math.min(i + 1, total);
    function kv(k, v) { return v ? '<span>' + k + '</span><b>' + CBA.esc(v) + '</b>' : ''; }
    ov.innerHTML = head() +
      '<div class="txq__in">' +
        '<div class="txq__prog">בקשה ' + pos + ' מתוך ' + total + '<span class="txq__trk"><i style="width:' + Math.round(100 * (pos - 1) / total) + '%"></i></span></div>' +
        '<div class="txq__split">' +
          '<section class="txq__pnl">' +
            '<h3>' + CBA.esc(t.supplier || t.buyer || ("#" + t.id)) + ' · ' + (Number(t.amount) > 0 ? CBA.formatILS(t.amount) : "בלי סכום") + '</h3>' +
            '<div class="txq__kv">' +
              kv("רוכש", t.buyer) + kv("תאריך רכישה", t.date) + kv("חודש הגשה", t.month) +
              kv("סוג", CBA.data.expenseTypeLabel(CBA.data.expenseTypeOf(t))) + kv("תיאור", t.description) +
            '</div>' +
            (t.status === "review" && t.reviewNote ? '<div class="txq__note">הערת בדיקה קודמת: ' + CBA.esc(t.reviewNote) + '</div>' : '') +
            '<label class="txq__f"><span>סעיף תקציבי' + (sug && cat === sug.catId ? ' <em>✨ מוצע לפי ' + sug.n + ' הוצאות קודמות</em>' : '') + '</span>' +
              '<select class="field-input" data-q-cat>' + catOptions(cat) + '</select></label>' +
            '<label class="txq__f"><span>תת-סעיף (רשות)</span><select class="field-input" data-q-sub>' + subOptions(cat, t.subItemId) + '</select></label>' +
            '<label class="txq__f"><span>סעיף עמותה' + (assocNeed ? '' : ' (רשות)') + '</span><select class="field-input" data-q-assoc>' + txAssocOptions(assoc) + '</select>' +
              '<span class="tx-assoc-hint" data-q-assoc-hint>' + CBA.esc(txAssocHintText(t, assocAuto)) + '</span></label>' +
            (missing.length ? '<div class="form-block__warn">חסר עדיין: ' + CBA.esc(missing.join(", ")) + ' — אפשר לאשר ולהשלים אחר כך בעריכה.</div>' : '') +
            '<div class="txq__acts">' +
              '<button type="button" class="btn-approve" data-q="ok"' + (canOk(cat, assoc) ? '' : ' disabled') + '>אשר ← הבאה</button>' +
              '<button type="button" class="btn-ghost" data-q="review">לבדיקה…</button>' +
              '<button type="button" class="btn-reject" data-q="reject">דחייה…</button>' +
              '<span class="txq__nav">' + (i > 0 ? '<button type="button" class="btn-ghost btn-sm" data-q="prev">הקודמת</button>' : '') +
                '<button type="button" class="btn-ghost btn-sm" data-q="skip">דלג</button></span>' +
            '</div>' +
            '<p class="txq__keys">מקלדת: Enter = אשר ← הבאה · ← הבאה · → הקודמת · Esc יציאה</p>' +
          '</section>' +
          '<section class="txq__rcpt" data-q-rcpt>' + (t.receiptUrl ? CBA.skel.img() : '<div class="peek__empty">אין קבלה מצורפת לבקשה הזו</div>') + '</section>' +
        '</div>' +
      '</div>';
    const catEl = ov.querySelector("[data-q-cat]"), subEl = ov.querySelector("[data-q-sub]"), okEl = ov.querySelector('[data-q="ok"]');
    const asEl = ov.querySelector("[data-q-assoc]"), ahEl = ov.querySelector("[data-q-assoc-hint]");
    catEl.addEventListener("change", function () {
      subEl.innerHTML = subOptions(catEl.value, "");
      if (!asEl.value || assocAuto) {
        const v = txAssocAutoFill({ categoryId: catEl.value }, t);
        asEl.innerHTML = txAssocOptions(v);
        assocAuto = !!v;
        ahEl.textContent = txAssocHintText(t, assocAuto);
      }
      okEl.disabled = !canOk(catEl.value, asEl.value);
    });
    asEl.addEventListener("change", function () {
      assocAuto = false; ahEl.textContent = txAssocHintText(t, false);
      okEl.disabled = !canOk(catEl.value, asEl.value);
    });
    if (t.receiptUrl) loadReceipt(t);
    (okEl.disabled ? catEl : okEl).focus();
  }
  function loadReceipt(t) {
    const slot = ov.querySelector("[data-q-rcpt]");
    const id = driveFileId(t.receiptUrl), want = t.id;
    function put(html, url) {
      if (!slot.isConnected || !live(ids[i]) || ids[i].id !== want) return;
      slot.innerHTML = html + (url ? '<a class="txq__open" href="' + CBA.esc(url) + '" target="_blank" rel="noopener">פתיחה בחלון</a>' : '');
    }
    if (!id) {
      put(/\.(png|jpe?g|gif|webp)$/i.test(t.receiptUrl) ? '<img class="peek__img" src="' + CBA.esc(t.receiptUrl) + '" alt="קבלה">'
        : '<div class="peek__empty">לא ניתן להציג את הקישור הזה כאן</div>', t.receiptUrl);
      return;
    }
    CBA.data.getReceipt(id, function (res) { put(txReceiptBodyHTML(res), res && res.ok ? res.url : ""); });
  }
  function next() { i++; draw(); }
  function act(kind) {
    if (busy) return;
    const t = live(ids[i]);
    if (!t) { next(); return; }
    if (kind === "ok") {
      const cat = ov.querySelector("[data-q-cat]").value, sub = ov.querySelector("[data-q-sub]").value;
      const assocV = ov.querySelector("[data-q-assoc]").value;
      if (!cat) return;
      if (CBA.data.assocApplies(t) && !assocV) return;   /* מאוקטובר — חובה (21.10.26) */
      CBA.data.updateTransaction(t.id, { categoryId: cat, subItemId: sub || "", assocSection: assocV || "" });
      CBA.data.updateTransaction(t.id, { status: "ready", reviewNote: "" });
      nOk++; CBA.ui.toast('הועבר להנה"ח'); next(); return;
    }
    if (kind === "review" || kind === "reject") {
      busy = true;
      const p = kind === "review"
        ? CBA.ui.prompt("ההערה תוצג לתושב יחד עם הסטטוס, כדי שיידע מה חסר.", { title: "למה ההוצאה עוברת לבדיקה?", value: t.reviewNote || "", okText: "העבר לבדיקה" })
        : CBA.ui.prompt("התושב יקבל מייל על הדחייה. הסיבה (רשות) תוצג לו יחד עם הסטטוס.", { title: "לדחות את הבקשה?", placeholder: "סיבת הדחייה (רשות)", okText: "דחייה", danger: true });
      p.then(function (note) {
        busy = false;
        if (note === null) return;
        CBA.data.updateTransaction(t.id, { status: kind === "review" ? "review" : "rejected", reviewNote: String(note).trim() });
        if (kind === "review") nRev++; else nRej++;
        next();
      });
    }
  }
  function onKey(e) {
    if (!ov.isConnected || document.body.classList.contains("has-cba-dlg") || busy) return;
    const tag = (e.target && e.target.tagName) || "";
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (tag === "SELECT" || tag === "TEXTAREA" || tag === "INPUT") return;
    if (e.key === "ArrowLeft") { e.preventDefault(); next(); }
    else if (e.key === "ArrowRight" && i > 0) { e.preventDefault(); i--; while (i > 0 && !live(ids[i])) i--; draw(); }
    else if (e.key === "Enter" && tag !== "BUTTON" && tag !== "A") { e.preventDefault(); act("ok"); }
  }
  document.addEventListener("keydown", onKey, true);
  ov.addEventListener("click", function (e) {
    const b = e.target.closest("[data-q]");
    if (!b) return;
    const q = b.getAttribute("data-q");
    if (q === "exit") return close();
    if (q === "skip") return next();
    if (q === "prev") { i = Math.max(0, i - 1); while (i > 0 && !live(ids[i])) i--; return draw(); }
    act(q);
  });
  draw();
}
CBA.screens.expenses._openQueue = txOpenQueue;   /* לבדיקות */

/* EXA2 — שורת הודעה בראש טופס ההוצאה (נמחקת ברינדור מחדש של הטופס) */
function txAiNote(form, text, bad) {
  let n = form.querySelector(".tx-ainote");
  if (!n) { n = document.createElement("div"); n.className = "tx-ainote"; form.insertBefore(n, form.firstChild); }
  n.textContent = text;
  n.classList.toggle("is-bad", !!bad);
}

function txOpenDrawer(container, id) {
  txForceCloseDrawer();   // פתיחה חדשה — אין מה להזהיר עליו
  const editing = id !== null;
  const t = editing ? CBA.data.getTransactions().find(function (x) { return x.id === id; }) : {
    date: new Date().toISOString().slice(0, 10), month: txDefaultSubmissionMonth(),
    /* 🔴 הוצאה חדשה נפתחת על שנת העבודה (2026-09-15). */
    year: CBA.data.getWorkingYear ? CBA.data.getWorkingYear() : CBA.data.getCurrentYear(),
    buyer: "", supplier: "", amount: "", bankName: "", bankBranch: "", bankAccount: "",
    categoryId: txPresetCategory || (CBA.data.getCategories()[0] || {}).id, source: "admin", expenseType: "supplier", payType: "supplier",
    status: "ready", description: "", receiptUrl: "", reviewNote: "",
    // תת-סעיף (רשות) — קישור ספציפי בתוך הסעיף התקציבי (סעיף 5, 2026-08-10)
    subItemId: ""
  };
  if (!t) return;
  const state = Object.assign({}, t); // עותק עבודה
  /* סעיף עמותה (21.10.26) — הוצאה בתחולה (אוקטובר ואילך) בלי סעיף עמותה
     מקבלת הצעה לפי הבחירה האחרונה לאותו סעיף תקציבי. נשמר רק ב"שמור". */
  state._assocAuto = false;
  if (!state.assocSection && CBA.data.assocApplies(state)) {
    const a0 = txAssocAutoFill(state, editing ? t : null);
    if (a0) { state.assocSection = a0; state._assocAuto = true; }
  }

  const overlay = document.createElement("div");
  overlay.id = "cba-drawer";
  /* 🔴 **כלל הסטייה הגלויה** (2026-09-15): מרגע שההזנה נכתבת
     לשנת העבודה ולא לשנה שעל המסך, **אסור שזה יקרה בשקט.**
     מנהל שצופה בשנה קודמת ומוסיף הוצאה חייב לראות לאן היא הולכת. */
  var _wy = CBA.data.getWorkingYear ? CBA.data.getWorkingYear() : "";
  var _cy = CBA.data.getCurrentYear();
  var yearNote = (!editing && _wy && _wy !== _cy)
    ? `<div class="drawer__year-note">⚠️ תירשם לשנת העבודה <b>${CBA.esc(_wy)}</b> — לא לשנה המוצגת (${CBA.esc(_cy)})</div>`
    : "";
  overlay.innerHTML = `
    <div class="drawer-backdrop" data-close></div>
    <aside class="drawer" role="dialog" aria-label="${editing ? "עריכת הוצאה" : "הוספת הוצאה"}">
      <div class="drawer__head">
        <div class="drawer__title">${editing ? "עריכת הוצאה" : "הוספת הוצאה"}${yearNote}</div>
        <div class="drawer__head-actions">
          <label class="btn-ai" title="צילום או קובץ של קבלה — ממלא סכום, ספק, תיאור, תאריך ובנק">✨ סריקת קבלה<input type="file" accept="image/*,application/pdf" data-ai-file hidden></label>
          <button class="drawer__close" data-close aria-label="סגור">×</button>
        </div>
      </div>
      <div class="drawer__body" id="tx-form"></div>
    </aside>`;
  document.body.appendChild(overlay);
  overlay.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", txCloseDrawer); });
  document.addEventListener("keydown", txEscDrawer);
  /* EXA2 (גל 14, 1.10.26) — "✨ סריקת קבלה" גם אצל המנהל: אותה סריקה בדיוק
     כמו בהגשת התושב (scanReceipt). ממלא את שדות הטופס בלבד — שום דבר לא
     נשמר עד "שמור". בעריכה של הוצאה בלי קבלה — אותו קובץ גם מצורף כקבלה
     (דרך כפתור ההעלאה הקיים). בהוצאה חדשה מצרפים אחרי השמירה הראשונה. */
  const aiFile = overlay.querySelector("[data-ai-file]");
  if (aiFile) aiFile.addEventListener("change", function () {
    const file = aiFile.files && aiFile.files[0];
    aiFile.value = "";
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { CBA.ui.alert("הקובץ גדול מדי (מקסימום 8MB)."); return; }
    const form = overlay.querySelector("#tx-form");
    if (!form || !form.querySelector('[data-field="amount"]')) { CBA.ui.toast("הטופס עוד נטען — רגע ונסו שוב"); return; }
    const lbl = aiFile.parentNode;
    lbl.classList.add("is-busy");
    txAiNote(form, "✨ סורק את הקבלה…");
    const reader = new FileReader();
    reader.onload = function () {
      const b64 = String(reader.result).split(",")[1] || "";
      CBA.data.scanReceipt(b64, file.type || "image/jpeg", function (res) {
        lbl.classList.remove("is-busy");
        const f2 = overlay.querySelector("#tx-form");
        if (!f2 || !overlay.isConnected) return;
        if (!res || !res.ok || !res.fields) { txAiNote(f2, (res && res.error) || "הסריקה נכשלה — אפשר למלא ידנית.", true); return; }
        const f = res.fields, got = [];
        function put(field, v, label) {
          const el = f2.querySelector('[data-field="' + field + '"]');
          if (!el || v === undefined || v === null || v === "" || v === 0) return;
          el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
          got.push(label);
        }
        put("amount", f.amount, "סכום");
        put("supplier", f.supplier, "ספק");
        put("description", f.description, "תיאור");
        if (/^\d{4}-\d{2}-\d{2}$/.test(String(f.date || ""))) put("date", f.date, "תאריך");
        put("bankName", f.bankName, "בנק"); put("bankBranch", f.bankBranch, "סניף"); put("bankAccount", f.bankAccount, "חשבון");
        const rf = f2.querySelector("#tx-receipt-file");
        const attach = !!(id !== null && rf && !(f2.querySelector("[data-del-receipt]")));
        txAiNote(f2, got.length
          ? "✨ מולא מהקבלה: " + got.join(", ") + " — לבדוק לפני שמירה." +
            (attach ? " הקובץ מצורף כקבלה." : (id === null ? " את קובץ הקבלה מצרפים אחרי השמירה (📎)." : ""))
          : "לא זוהו פרטים ברורים בקבלה — אפשר למלא ידנית.", !got.length);
        if (attach) {
          try { const dt = new DataTransfer(); dt.items.add(file); rf.files = dt.files; rf.dispatchEvent(new Event("change")); }
          catch (e) { /* דפדפן ישן — מצרפים ידנית בכפתור 📎 */ }
        }
      });
    };
    reader.onerror = function () { lbl.classList.remove("is-busy"); txAiNote(form, "קריאת הקובץ נכשלה.", true); };
    reader.readAsDataURL(file);
  });

  // רשימת התושבים (עם מזהה קבוע ליד כל שם) נטענת (או נשלפת מה-cache) לפני
  // הרינדור הראשון של הטופס, כדי ששדה "רוכש/מטפל" יהיה מוכן מיד עם הפתיחה. אם
  // הטעינה נכשלת מתקבל מערך ריק — שדה הטקסט החופשי ממשיך לעבוד רגיל, רק בלי
  // הצעות autocomplete וקישור אוטומטי למשפחה.
  overlay.querySelector("#tx-form").innerHTML = CBA.skel.form(6);
  CBA.data.residentPickerOptions(function (options) {
    txRenderForm(container, overlay, state, editing, id, options || []);
  });
}

function txRenderForm(container, overlay, state, editing, id, residentOptions) {
  residentOptions = residentOptions || [];
  const form = overlay.querySelector("#tx-form");
  const etype = state.expenseType || (state.payType === "refund" ? "refund" : "supplier");
  state.expenseType = etype;
  const isRefund = etype === "refund", isSupplier = etype === "supplier", isGeneral = etype === "general";
  const showBank = !isRefund; // פרטי בנק רלוונטיים רק לתשלום ישיר לספק — לא להחזר לתושב
  const buyerLabel = isRefund ? "שם התושב" : (isSupplier ? "מי טיפל (רשות)" : "רוכש (רשות)");
  const supplierLabel = isRefund ? "היכן נרכש / שם בית העסק" : (isSupplier ? "שם הספק" : "שם המקבל / ספק");
  const catOpts = CBA.data.getCategories().map(function (c) {
    return `<option value="${CBA.esc(c.id)}"${c.id === state.categoryId ? " selected" : ""}>${CBA.esc(c.name)}</option>`;
  }).join("");
  // תת-סעיף (סעיף 5, 2026-08-10) — אפשרויות הבורר תלויות בסעיף התקציבי הנבחר
  // (ר' txSubItemOptions), כולל שיוך "+ צור תת-סעיף חדש" ליצירה בזמן אמת.
  const subItemOpts = txSubItemOptions(state.categoryId, state.subItemId);
  const srcOpts = [["admin", "מנהל"], ["resident", "תושב"]].map(function (o) {
    return `<option value="${o[0]}"${o[0] === state.source ? " selected" : ""}>${o[1]}</option>`;
  }).join("");
  const stOpts = CBA.data.statusList().map(function (k) {
    return `<option value="${k}"${k === state.status ? " selected" : ""}>${CBA.data.statusMeta(k).label}</option>`;
  }).join("");
  const fileName = CBA.data.receiptFileName(state);
  const driveId = driveFileId(state.receiptUrl);
  const hasImg = !driveId && state.receiptUrl && /\.(png|jpe?g|gif|webp)$/i.test(state.receiptUrl);

  // שדות מותאמים אישית (סעיף 6, 2026-08-06) — כל עמודה שהוגדרה דרך "ניהול עמודות"
  // מוצגת כאן כשדה טקסט חופשי, שמור תחת state.customFields[key].
  const customDefs = txCustomCols();
  const customFieldsHtml = customDefs.length ? customDefs.map(function (c) {
    const val = (state.customFields && state.customFields[c.key]) || "";
    return '<div class="form-field"><label>' + CBA.esc(c.label) + '</label>' +
      '<input class="field-input" type="text" data-custom-field="' + CBA.esc(c.key) + '" value="' + CBA.esc(val) + '"></div>';
  }).join("") : "";

  // שדה "רוכש/מטפל": autocomplete אחיד מול רשימת התושבים (טאב תושבים), לכל
  // סוגי ההוצאה — כולל תשלום לספק והוצאה כללית, לא רק החזר לדייר כמו קודם.
  // תמיד נשאר גם טקסט חופשי (לתושב שעדיין לא רשום, לחברת שיפוצים חיצונית וכו')
  // — בחירה מהרשימה קובעת גם קישור מדויק ל-familyId, ומבטיחה איות אחיד.
  const buyerFieldHtml = `
    <div class="ac-wrap">
      <input class="field-input" type="text" data-field="buyer" data-ac="buyer" autocomplete="off"
        value="${CBA.esc(state.buyer || "")}" placeholder="הקלד/י שם…">
      <div class="ac-list" data-ac-list="buyer" hidden></div>
    </div>`;

  form.innerHTML = `
    <div class="seg" style="margin-bottom:16px;">
      <button type="button" class="seg__opt${isRefund ? " is-active" : ""}" data-etype="refund">החזר לדייר</button>
      <button type="button" class="seg__opt${isSupplier ? " is-active" : ""}" data-etype="supplier">תשלום לספק</button>
      <button type="button" class="seg__opt${isGeneral ? " is-active" : ""}" data-etype="general">הוצאה כללית</button>
    </div>

    <div class="form-block form-block--first">
      <div class="form-grid">
        <div class="form-field"><label>תאריך רכישה</label><input class="field-input" type="date" data-field="date" value="${CBA.esc(state.date || "")}"></div>
        <div class="form-field"><label>חודש הגשה</label><input class="field-input" type="month" data-field="month" value="${CBA.esc(state.month || "")}"></div>
        <div class="form-field"><label>סכום</label><input class="field-input" type="number" inputmode="decimal" step="0.01" min="0" data-field="amount" value="${state.amount}"></div>
        <div class="form-field"><label>${buyerLabel}</label>${buyerFieldHtml}</div>
        <div class="form-field"><label>${supplierLabel}</label><input class="field-input" type="text" data-field="supplier" value="${CBA.esc(state.supplier || "")}"></div>
        <div class="form-field form-field--wide"><label>תיאור</label><input class="field-input" type="text" data-field="description" value="${CBA.esc(state.description || "")}"></div>
        ${customFieldsHtml}
      </div>
    </div>

    <div class="form-block form-block--approval" id="tx-approval-block">
      <div class="form-block__warn" id="tx-approval-warn" hidden></div>
      <div class="form-grid">
        <div class="form-field form-field--wide"><label>סעיף תקציבי</label><select class="field-input" data-field="categoryId">${catOpts}</select>
          <div class="tx-suggest" id="tx-suggest" hidden></div>
        </div>
        <div class="form-field form-field--wide"><label>תת-סעיף (רשות)</label>
          <select class="field-input" data-field="subItemId" id="tx-subitem-select">${subItemOpts}</select>
        </div>
        <div class="form-field form-field--wide"><label>סעיף עמותה</label>
          <select class="field-input" data-field="assocSection" id="tx-assoc-select">${txAssocOptions(state.assocSection)}</select>
          <div class="tx-assoc-hint" id="tx-assoc-hint">${CBA.esc(txAssocHintText(state, state._assocAuto))}</div>
        </div>
        <div class="form-field"><label>מקור</label><select class="field-input" data-field="source">${srcOpts}</select></div>
        <div class="form-field"><label>סטטוס</label><select class="field-input" data-field="status">${stOpts}</select></div>
        <!-- הערת בדיקה — מוצגת רק כשהסטטוס "בבדיקה", או כשכבר יש בה תוכן כדי
             שהערה קיימת לא תיעלם מהעין (2026-08-06). ר' refreshReviewField. -->
        <div class="form-field form-field--wide" id="tx-review-field"${(state.status === "review" || state.reviewNote) ? "" : " hidden"}>
          <label>הערת בדיקה</label>
          <input class="field-input" type="text" data-field="reviewNote" value="${CBA.esc(state.reviewNote || "")}" placeholder="למה ההוצאה הזו בבדיקה">
        </div>
      </div>
      <!-- מועד ההחזר הצפוי — נגזר מהסטטוס ומחודש ההגשה, ולכן מקומו כאן ולא
           בבלוק פרטי ההוצאה שבו ישב קודם (2026-08-06). -->
      <div class="form-hint form-hint--refund" id="tx-refund-hint" hidden></div>
    </div>

    <div class="form-block">
      <div class="form-grid">
        ${showBank ? `<div class="form-field form-field--wide"><label>פרטי חשבון בנק (רשות)</label>
          <div class="bank-row">
            <input class="field-input" type="text" data-field="bankName" placeholder="בנק" value="${CBA.esc(state.bankName || "")}">
            <input class="field-input" type="text" data-field="bankBranch" placeholder="סניף" value="${CBA.esc(state.bankBranch || "")}">
            <input class="field-input" type="text" data-field="bankAccount" placeholder="חשבון" value="${CBA.esc(state.bankAccount || "")}">
          </div></div>` : ``}
      </div>

      ${editing ? `
      <div class="tx-receipt-actions">
        <label class="btn-ghost btn-sm" for="tx-receipt-file">📎 ${state.receiptUrl ? "החלף קובץ קבלה" : "העלה קובץ קבלה"}</label>
        <input type="file" id="tx-receipt-file" accept="image/*,application/pdf" hidden>
        ${state.receiptUrl ? '<button type="button" class="btn-ghost btn-sm btn-danger" data-del-receipt>מחק קבלה</button>' : ""}
        <span class="tx-receipt-status" id="tx-receipt-status"></span>
      </div>` : `
      <div class="tx-receipt-actions"><span class="tx-receipt-status">אפשר לצרף/להחליף/למחוק קובץ קבלה אחרי השמירה הראשונה</span></div>`}

      <!-- תצוגה מקדימה מקופלת כברירת מחדל (2026-08-06) — הטופס היה ארוך פי שניים
           בגללה, ובלאו הכי יש כפתור עין בטבלה לצפייה מהירה. -->
      ${state.receiptUrl ? `
      <details class="tx-preview-fold">
        <summary class="tx-preview-fold__sum">הצג את הקבלה</summary>
        <div class="tx-preview">
          ${driveId
            ? `<div class="tx-preview__slot" data-receipt-id="${CBA.esc(driveId)}"><div class="tx-preview__empty">הקבלה תיטען כשתפתחו את התצוגה</div></div>`
            : hasImg
              ? `<img class="tx-preview__img" src="${CBA.esc(state.receiptUrl)}" alt="קבלה" loading="lazy">`
              : `<div class="tx-preview__empty">לא ניתן להציג תצוגה מקדימה לקישור הזה</div>`}
        </div>
      </details>` : ""}

      <!-- שדות טכניים שנדרשים רק לעיתים רחוקות — מקופלים כדי לא להעמיס (2026-08-06) -->
      <details class="tx-adv">
        <summary class="tx-adv__sum">אפשרויות מתקדמות</summary>
        <div class="form-grid tx-adv__body">
          <div class="form-field form-field--wide"><label>קישור לקבלה</label><input class="field-input" type="url" data-field="receiptUrl" value="${CBA.esc(state.receiptUrl || "")}"></div>
        </div>
        <div class="tx-filename">
          <button type="button" class="btn-ghost btn-sm" data-copy-name>העתק שם קובץ</button>
          <span class="tx-filename__val" id="tx-fname" title="${CBA.esc(fileName)}">${CBA.esc(fileName)}</span>
        </div>
      </details>
    </div>

    <!-- פס פעולות דביק (2026-08-06): קודם הוא ישב בתחתית הטופס, אחרי תצוגת
         הקבלה בגובה 460px — כדי לשמור היה צריך לגלול את כל הטופס. עכשיו הוא
         נשאר גלוי תמיד. "מחק" מופרד לצד השני כדי שלא ילחצו עליו בטעות. -->
    <div class="drawer__actions drawer__actions--sticky">
      <div class="drawer__actions-main">
        <button class="btn-primary" data-save>שמור</button>
        <button class="btn-ghost" data-close>ביטול</button>
      </div>
      ${editing ? '<button class="btn-ghost btn-danger" data-delete>מחק</button>' : ""}
    </div>
  `;

  // עדכון ה-state מהשדות
  function collect() {
    form.querySelectorAll("[data-field]").forEach(function (inp) { state[inp.dataset.field] = inp.value; });
    state.amount = parseFloat(state.amount) || 0;
    state.customFields = state.customFields || {};
    form.querySelectorAll("[data-custom-field]").forEach(function (inp) { state.customFields[inp.dataset.customField] = inp.value; });
  }
  // תזכורת מועד החזר צפוי (סעיף 7, 2026-08-06) — מוצגת בטופס גם בזמן המילוי וגם
  // בזמן האישור (זה אותו טופס), רק בהחזר לדייר. מבוססת על CBA.data.expectedRefundDate.
  function refreshRefundHint() {
    const hint = form.querySelector("#tx-refund-hint");
    if (!hint) return;
    const label = CBA.data.expectedRefundDateLabel(state);
    if (label) { hint.hidden = false; hint.textContent = "💰 מועד החזר צפוי לתושב: " + label; }
    else { hint.hidden = true; hint.textContent = ""; }
  }
  // הבלטת בלוק "אישור וסיווג" כל עוד חסרים בו (או בהוצאה בכלל) פרטים שדרושים
  // לפני אישור והעברה להנה"ח — צבע אזהרה (--warn) + פירוט מה חסר, במקום פופ-אפ
  // נפרד. מבוסס על CBA.data.missingApprovalFields, אותה בדיקה שכבר חוסמת את
  // כפתור "העברה להנה"ח" בטבלה הראשית (2026-08-06).
  function refreshApproval() {
    const missing = CBA.data.missingApprovalFields(state);
    const block = form.querySelector("#tx-approval-block");
    const warn = form.querySelector("#tx-approval-warn");
    if (!block) return;
    if (missing.length) {
      block.classList.add("form-block--warn");
      if (warn) { warn.hidden = false; warn.textContent = 'חסר להשלמה לפני אישור והעברה להנה"ח: ' + missing.join(", "); }
    } else {
      block.classList.remove("form-block--warn");
      if (warn) { warn.hidden = true; warn.textContent = ""; }
    }
  }
  /* הערת הבדיקה שייכת לסטטוס "בבדיקה" בלבד: מוצגת רק בו, וברגע שמשנים סטטוס
     לאחר — ההערה נמחקת והשדה נעלם (2026-08-06, לבקשת יועד). המחיקה מתבצעת רק
     בשינוי סטטוס יזום בטופס, ולא בעצם פתיחת הוצאה ישנה לצפייה. */
  function refreshReviewField() {
    const f = form.querySelector("#tx-review-field");
    if (!f) return;
    f.hidden = state.status !== "review";
  }
  function clearReviewNote() {
    state.reviewNote = "";
    const inp = form.querySelector('[data-field="reviewNote"]');
    if (inp) inp.value = "";
  }
  function refreshAssocHint() {
    const h = form.querySelector("#tx-assoc-hint");
    if (h) h.textContent = txAssocHintText(state, state._assocAuto);
  }
  function refreshName() {
    collect();
    refreshAssocHint();
    const el = form.querySelector("#tx-fname");
    if (el) el.textContent = CBA.data.receiptFileName(state);
    refreshApproval();
    refreshRefundHint();
    refreshReviewField();
  }
  function updateSuggest() {
    const box = form.querySelector("#tx-suggest");
    if (!box) return;
    const sug = txSuggestCategory(state.supplier || state.buyer);
    if (sug && sug.catId !== state.categoryId) {
      box.innerHTML = '<span class="tx-suggest__ico">⚡</span>סיווג אוטומטי מזוהה: <b>' + CBA.esc(sug.catName) + '</b><button type="button" class="tx-suggest__apply" data-apply="' + sug.catId + '">שייך</button>';
      box.hidden = false;
    } else { box.innerHTML = ""; box.hidden = true; }
  }
  // תת-סעיף (סעיף 5, 2026-08-10) — אפשרויות הבורר תלויות בסעיף הנבחר, אז
  // נבנות מחדש בכל שינוי סעיף (בלי ריענון מלא של הטופס כדי לא לאבד פוקוס).
  function refreshSubItemOptions() {
    const sel = form.querySelector("#tx-subitem-select");
    if (!sel) return;
    sel.innerHTML = txSubItemOptions(state.categoryId, state.subItemId);
  }
  /* תצוגת הקבלה בחלון העריכה (2026-08-24) — נטענת רק כשבאמת פותחים את
     המקטע, ופעם אחת. הקובץ מגיע מהשרת אחרי בדיקת הרשאה ולא מ-Drive ישירות
     (ר' CBA.data.getReceipt). כישלון מאפס את הסימון, כדי שסגירה ופתיחה
     מחדש ינסו שוב במקום להישאר תקועים על הודעת שגיאה. */
  const previewFold = form.querySelector(".tx-preview-fold");
  if (previewFold) previewFold.addEventListener("toggle", function () {
    if (!previewFold.open) return;
    const slot = previewFold.querySelector("[data-receipt-id]");
    if (!slot || slot.dataset.loaded) return;
    slot.dataset.loaded = "1";
    slot.innerHTML = CBA.skel.img();
    CBA.data.getReceipt(slot.dataset.receiptId, function (res) {
      if (!slot.isConnected) return;
      if (!res || !res.ok) {
        slot.dataset.loaded = "";
        slot.innerHTML = '<div class="tx-preview__empty">' + CBA.esc((res && res.error) || "לא הצלחנו לטעון את הקבלה") + '</div>';
        return;
      }
      slot.innerHTML = /^image\//i.test(res.mimeType)
        ? '<img class="tx-preview__img" src="' + res.url + '" alt="קבלה">'
        : /pdf/i.test(res.mimeType)
          ? '<iframe class="tx-preview__frame" src="' + res.url + '" title="תצוגת קבלה"></iframe>'
          : '<div class="tx-preview__empty">הקובץ אינו תמונה או PDF.</div>';
    });
  });
  form.querySelectorAll("[data-field]").forEach(function (inp) {
    inp.addEventListener("input", function () { refreshName(); updateSuggest(); });
  });
  form.querySelectorAll("[data-custom-field]").forEach(function (inp) {
    inp.addEventListener("input", function () { refreshName(); });
  });
  const suggestBox = form.querySelector("#tx-suggest");
  if (suggestBox) suggestBox.addEventListener("click", function (e) {
    const b = e.target.closest("[data-apply]"); if (!b) return;
    state.categoryId = b.dataset.apply;
    const catSel = form.querySelector('[data-field="categoryId"]'); if (catSel) catSel.value = state.categoryId;
    state.subItemId = "";   // סעיף אחר = תת-הסעיפים הקודמים כבר לא רלוונטיים
    refreshSubItemOptions();
    refreshAssocFromCategory();
    updateSuggest(); refreshName();
  });
  // מעבר בין סעיפים תקציביים — מרענן את רשימת תת-הסעיפים הזמינים (בורר תלוי-בורר)
  const catSel = form.querySelector('[data-field="categoryId"]');
  if (catSel) catSel.addEventListener("change", function () {
    state.categoryId = catSel.value;
    state.subItemId = "";
    refreshSubItemOptions();
    refreshAssocFromCategory();
  });
  /* סעיף עמותה עוקב אחרי הסעיף התקציבי — רק כשהוא ריק או מולא אוטומטית.
     בחירה ידנית של המנהל לעולם לא נדרסת. */
  function refreshAssocFromCategory() {
    const asel = form.querySelector("#tx-assoc-select");
    if (!asel || (state.assocSection && !state._assocAuto)) return;
    const live = editing ? CBA.data.getTransactions().find(function (x) { return x.id === id; }) : null;
    const v = txAssocAutoFill(state, live);
    state.assocSection = v;
    state._assocAuto = !!v;
    asel.innerHTML = txAssocOptions(v);
    refreshName();
  }
  const assocSel = form.querySelector("#tx-assoc-select");
  if (assocSel) assocSel.addEventListener("change", function () {
    state._assocAuto = false;
    refreshName();
  });
  // בחירת "+ צור תת-סעיף חדש" — מבקש שם, יוצר תת-סעיף אמיתי בסעיף הנבחר
  // (נשמר מיד לגיליון, ר' CBA.data.addCategoryItem) ובוחר אותו מיד בבורר.
  // ביטול/שם ריק — חוזר לבחירה הקודמת ("— ללא —").
  const subItemSel = form.querySelector("#tx-subitem-select");
  if (subItemSel) subItemSel.addEventListener("change", function () {
    if (subItemSel.value !== "__new__") { state.subItemId = subItemSel.value; return; }
    CBA.ui.prompt("תת-הסעיף ייווצר בתוך הסעיף שנבחר ויישמר לגיליון מיד.",
      { title: "תת-סעיף חדש", placeholder: "שם תת-הסעיף", okText: "צור" }
    ).then(function (name) {
      if (name === null || !String(name).trim()) { refreshSubItemOptions(); return; }
      CBA.data.addCategoryItem(state.categoryId, String(name).trim(), function (it) {
        state.subItemId = it ? it.id : "";
        refreshSubItemOptions();
      });
    });
  });
  updateSuggest();
  refreshApproval();
  refreshRefundHint();
  refreshReviewField();

  // שינוי סטטוס יזום: יציאה מ"בבדיקה" מוחקת את ההערה ומעלימה את השדה
  const statusSel = form.querySelector('[data-field="status"]');
  if (statusSel) statusSel.addEventListener("change", function () {
    if (statusSel.value !== "review") clearReviewNote();
    refreshName();
  });

  /* שמירת "טביעת אצבע" של הטופס בפתיחה, כדי לדעת ביציאה אם באמת השתנה משהו
     ולהזהיר רק אז — ולא בכל סגירה (2026-08-06). ר' txCloseDrawer. */
  collect();
  txDirtyBaseline = JSON.stringify(state);
  txDirtyCheck = function () { collect(); return JSON.stringify(state) !== txDirtyBaseline; };

  // autocomplete תושבים בשדה "רוכש/מטפל" — לכל סוגי ההוצאה
  txWireAutocomplete(form, state, residentOptions, "buyer", function () { refreshName(); updateSuggest(); });

  // מעבר בין החזר לדייר / תשלום לספק / הוצאה כללית
  form.querySelectorAll("[data-etype]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      collect();
      state.expenseType = btn.dataset.etype;
      state.payType = state.expenseType === "refund" ? "refund" : "supplier";
      state.source = state.expenseType === "refund" ? "resident" : "admin";
      txRenderForm(container, overlay, state, editing, id, residentOptions);
    });
  });

  // העתקת שם הקובץ ללוח
  form.querySelector("[data-copy-name]").addEventListener("click", function (e) {
    collect();
    const name = CBA.data.receiptFileName(state);
    txCopy(name);
    e.target.textContent = "הועתק ✓";
    setTimeout(function () { e.target.textContent = "העתק שם קובץ"; }, 1500);
  });

  // העלאה/החלפה בפועל של קובץ קבלה (סעיף 4, 2026-08-06) — רק בעריכת תנועה קיימת
  // (יש id אמיתי בגיליון). מוחקת בפועל את הקובץ הישן ב-Drive (לא רק מנתקת קישור).
  const receiptFileInput = form.querySelector("#tx-receipt-file");
  const receiptStatusEl = form.querySelector("#tx-receipt-status");
  if (receiptFileInput) receiptFileInput.addEventListener("change", function () {
    const file = receiptFileInput.files && receiptFileInput.files[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      CBA.ui.alert("הקובץ גדול מדי (מקסימום 8MB).");
      receiptFileInput.value = "";
      return;
    }
    collect();
    if (receiptStatusEl) receiptStatusEl.textContent = "מעלה…";
    const reader = new FileReader();
    reader.onload = function () {
      const base64 = String(reader.result).split(",")[1];
      // uploadReceiptFile עובר ב-postRead (לא push) — לא נספר אוטומטית
      // ב-inFlightWrites, אז מסמנים ידנית (ר' מדיניות רענון נתונים).
      if (CBA.sheets.markDirty) CBA.sheets.markDirty("expenseReceiptFile");
      CBA.data.uploadReceiptFile(state, {
        dataBase64: base64,
        mimeType: file.type || "application/octet-stream",
        fileName: CBA.data.receiptFileName(state)
      }, function (res) {
        if (CBA.sheets.clearDirty) CBA.sheets.clearDirty("expenseReceiptFile");
        if (res && res.ok) {
          state.receiptUrl = res.url;
          txRenderForm(container, overlay, state, editing, id, residentOptions);
        } else {
          if (receiptStatusEl) receiptStatusEl.textContent = "";
          CBA.ui.alert("העלאה נכשלה: " + ((res && res.error) || "שגיאה לא ידועה"));
        }
      });
    };
    reader.onerror = function () {
      if (receiptStatusEl) receiptStatusEl.textContent = "";
      CBA.ui.alert("קריאת הקובץ נכשלה.");
    };
    reader.readAsDataURL(file);
  });
  const delReceiptBtn = form.querySelector("[data-del-receipt]");
  if (delReceiptBtn) delReceiptBtn.addEventListener("click", function () {
    CBA.ui.confirm("הפעולה מוחקת את הקובץ בפועל מ-Drive, לא רק מנתקת את הקישור.",
      { title: "למחוק את קובץ הקבלה?", okText: "מחק קובץ", danger: true }
    ).then(function (ok) {
      if (!ok) return;
      collect();
      delReceiptBtn.disabled = true;
      if (CBA.sheets.markDirty) CBA.sheets.markDirty("expenseReceiptFile");
      CBA.data.deleteReceiptFile(state, function (res) {
        if (CBA.sheets.clearDirty) CBA.sheets.clearDirty("expenseReceiptFile");
        delReceiptBtn.disabled = false;
        if (res && res.ok) {
          state.receiptUrl = "";
          state.fileName = "";
          txRenderForm(container, overlay, state, editing, id, residentOptions);
          CBA.ui.toast("הקובץ נמחק");
        } else {
          CBA.ui.alert("מחיקה נכשלה: " + ((res && res.error) || "שגיאה לא ידועה"));
        }
      });
    });
  });

  form.querySelector("[data-save]").addEventListener("click", function () {
    collect();
    if (!state.month && state.date) state.month = state.date.slice(0, 7);
    const fields = {
      date: state.date, month: state.month, year: state.year, buyer: state.buyer, supplier: state.supplier,
      bankName: state.bankName, bankBranch: state.bankBranch, bankAccount: state.bankAccount, amount: state.amount, categoryId: state.categoryId, source: state.source,
      expenseType: state.expenseType, payType: state.payType, status: state.status, reviewNote: state.reviewNote, description: state.description, receiptUrl: state.receiptUrl,
      familyId: (state.familyId != null ? state.familyId : ""),
      // תת-סעיף (רשות, סעיף 5, 2026-08-10) — "" אם לא שויך תת-סעיף ספציפי
      subItemId: (state.subItemId && state.subItemId !== "__new__") ? state.subItemId : "",
      // סעיף עמותה (21.10.26) — קוד החלוקה הפנימית של העמותה, "" = לא שויך
      assocSection: state.assocSection || "",
      customFields: state.customFields || {}
    };
    if (editing) {
      /* EXB2 (גל 9, 1.10.26) — מסלול הפרטים אינו כותב סטטוס/הערת בדיקה, ולכן שינוי סטטוס נעלם ברענון. כמו חלון הסיווג: קודם פרטים, אז סטטוס בכתיבה נפרדת. */
      const live = CBA.data.getTransactions().find(function (x) { return x.id === id; }) || {};
      const oldStatus = live.status;
      const newStatus = fields.status, newNote = fields.reviewNote;
      const statusChanged = newStatus !== oldStatus;
      /* EXB2 (גל 9, 1.10.26) — מעבר שאינו חוקי (למשל שולם→הוגשה) היה נכתב לפרטים בלבד ומתהפך בשקט. חוסמים בהסבר, אלא אם הכתיבה ל-Firestore כבויה (אז השורה נשמרת כולה ב-Apps Script). */
      if (statusChanged && CBA.data.txLegalStep && !CBA.data.txLegalStep(oldStatus, newStatus) &&
          !(CBA.mock && CBA.mock._txFsOn === false)) {
        CBA.ui.alert('אי אפשר לשנות סטטוס מ"' + CBA.data.statusMeta(oldStatus).label + '" ל"' +
          CBA.data.statusMeta(newStatus).label + '" מכאן. שאר השינויים לא נשמרו — החזירו את הסטטוס ושמרו שוב.',
          "שינוי סטטוס לא אפשרי");
        return;
      }
      delete fields.status;
      if (statusChanged) delete fields.reviewNote;   // ההערה נוסעת עם הסטטוס (txStatusOnly מתיר אותה)
      CBA.data.updateTransaction(id, fields);
      if (statusChanged) CBA.data.updateTransaction(id, { status: newStatus, reviewNote: newNote });
    }
    else CBA.data.addTransaction(fields);
    txForceCloseDrawer();   // נשמר — בלי אזהרה
    CBA.screens.expenses.render(container);
  });
  const delBtn = form.querySelector("[data-delete]");
  if (delBtn) delBtn.addEventListener("click", function () {
    CBA.ui.confirm("התנועה תימחק מהגיליון. אי אפשר לשחזר אותה מכאן.",
      { title: "למחוק את התנועה?", okText: "מחק", danger: true }
    ).then(function (ok) {
      if (!ok) return;
      CBA.data.deleteTransaction(id);
      txForceCloseDrawer();   // נמחק — בלי אזהרה
      CBA.screens.expenses.render(container);
      CBA.ui.toast("התנועה נמחקה");
    });
  });
  overlay.querySelectorAll("[data-close]").forEach(function (el) { el.addEventListener("click", txCloseDrawer); });
}

function txCopy(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
  else {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) {}
    ta.remove();
  }
}
/* מעקב שינויים שלא נשמרו (2026-08-06) — קודם כל סגירה מחקה הכול בשקט.
   txDirtyCheck נקבע בעת בניית הטופס; מתאפס בכל סגירה כדי שלא ידלוף לחלון הבא. */
var txDirtyBaseline = null;
var txDirtyCheck = null;
function txForceCloseDrawer() {
  const el = document.getElementById("cba-drawer");
  if (el) el.remove();
  document.removeEventListener("keydown", txEscDrawer);
  txDirtyBaseline = null;
  txDirtyCheck = null;
}
function txCloseDrawer() {
  // (2026-08-19, ממצא 2.6) אישור היציאה עבר מ-window.confirm למודל של
  // האפליקציה. מכיוון שמודל הוא א-סינכרוני, הסגירה עצמה קורית בתוך ה-then.
  var dirty = false;
  if (txDirtyCheck) {
    try { dirty = txDirtyCheck(); } catch (e) { dirty = false; }
  }
  if (!dirty) { txForceCloseDrawer(); return; }
  CBA.ui.confirm("מה שהוזן בטופס לא יישמר.",
    { title: "לצאת בלי לשמור?", okText: "צא בלי לשמור", danger: true }
  ).then(function (ok) {
    if (ok) txForceCloseDrawer();
  });
}
function txEscDrawer(e) { if (e.key === "Escape") txCloseDrawer(); }
