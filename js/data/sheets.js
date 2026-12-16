/* sheets.js — חיבור ל-Google Sheets (שלב קריאה בלבד).
   מושך JSON מ-Apps Script וממיר אותו למבנה הפנימי של האפליקציה (אותו מבנה כמו mock),
   כך שכל המסכים ושכבת הנתונים ממשיכים לעבוד בלי שינוי.
   העברית שבגיליון ממופה למפתחות הפנימיים (סטטוס/סוג/מקור/מצב חלוקה). */

window.CBA = window.CBA || {};

CBA.sheets = (function () {
  "use strict";

  // כתובת ה-Web App (מ-Apps Script). אם תשתנה — לעדכן כאן בלבד.
  var API_URL = "https://script.google.com/macros/s/AKfycbw_LLAk8s6u1wK-7zY3P3emjXaDeTCla-KqgvfD-Rgt5RTfWw6ldNkb7DbrhSUknS4o/exec";

  // מיפוי ערכי הגיליון (עברית) -> מפתחות פנימיים
  var STATUS_MAP = { "הוגשה קבלה": "submitted", "בבדיקה": "review", 'הועבר להנה"ח': "ready", "שולם": "paid", "נדחה": "rejected" };

  /* פענוח הסטטוס מהגיליון (2026-08-06 — תיקון באג).
     בשלב שיוך המשפחות נכתבו לעמודת "סטטוס" ערכים ארוכים ומפורטים שמתחילים ב-
     "בדיקה - ..." (למשל: 'בדיקה - שיוך משפחה: השם "..." לא זוהה בוודאות').
     STATUS_MAP מכיר רק את הערך המדויק "בבדיקה", ולכן כל השורות האלה נפלו
     לברירת המחדל "שולם" — 75 מתוך 135 שורות הוצגו כמשולמות במקום כדורשות
     בדיקה. עכשיו כל סטטוס שמתחיל ב-"בדיקה" מזוהה כ-review, וכל הטקסט המפורט
     נשמר כהערת בדיקה כדי שלא יאבד המידע למה השורה סומנה. */
  function parseStatus(raw, existingNote) {
    var s = String(raw || "").trim();
    if (STATUS_MAP[s]) return { status: STATUS_MAP[s], note: existingNote };
    if (s.indexOf("בדיקה") === 0) {
      var detail = s.replace(/^בדיקה\s*[-–—:]\s*/, "").trim() || s;
      return { status: "review", note: existingNote ? (existingNote + " | " + detail) : detail };
    }
    return { status: STATUS_MAP[s] || "paid", note: existingNote };
  }
  var TYPE_MAP   = { "החזר לדייר": "refund", "תשלום לספק": "supplier", "הוצאה כללית": "general" };
  var SOURCE_MAP = { "מנהל": "admin", "תושב": "resident" };
  var DIST_MAP   = { "שווה": "equal", "מותאם": "custom", "שנתי": "unplanned" };
  var MONTH_KEYS = ["תכנון ספט","תכנון אוק","תכנון נוב","תכנון דצמ","תכנון ינו","תכנון פבר",
                    "תכנון מרץ","תכנון אפר","תכנון מאי","תכנון יוני","תכנון יולי","תכנון אוג"];

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function num(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }

  // מנרמל תאריך לכל פורמט אפשרי -> "YYYY-MM-DD" (כולל תיקון אזור־זמן ל-ISO מגוגל)
  function normDate(v) {
    if (v === null || v === undefined || v === "") return "";
    v = String(v);
    var dmy = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);          // DD/MM/YYYY
    if (dmy) return dmy[3] + "-" + dmy[2] + "-" + dmy[1];
    var isoT = v.match(/^(\d{4})-(\d{2})-(\d{2})T/);          // ISO מגוגל — עם היסט אזור־זמן
    if (isoT) { var d = new Date(v); d.setTime(d.getTime() + 12 * 3600 * 1000);
                return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
    var ymd = v.match(/^(\d{4})-(\d{2})-(\d{2})/);            // YYYY-MM-DD
    if (ymd) return ymd[1] + "-" + ymd[2] + "-" + ymd[3];
    return v.slice(0, 10);
  }

  // splitsByName: { שם סעיף: [ {"מקור הכנסה":..., "סכום":...}, ... ] } — מגיע
  // מטאב "פיצול מימון <שנה>" (סעיף 4, 2026-08-10). itemsByName: { שם סעיף:
  // [ {"פריט":..., "תכנון":...}, ... ] } — מגיע מטאב "פירוט סעיפים <שנה>"
  // (סעיף 5, 2026-08-10). שניהם אופציונליים — נבנים ע"י הקורא (transform)
  // ומועברים פנימה, כדי ש-toCategory יישאר פונקציה טהורה על פני שורה.
  function toCategory(row, splitsByName, itemsByName) {
    var monthly = MONTH_KEYS.map(function (k) { return num(row[k]); });
    var mode = DIST_MAP[String(row["מצב חלוקה"] || "").trim()] || "equal";
    var months = monthly.filter(function (x) { return x > 0; }).length || 12;
    var name = String(row["סעיף"]).trim();
    var cat = {
      id: name,
      name: name,
      plan: num(row["תכנון שנתי"]),
      group: String(row["קבוצה"] || "").trim(),
      incomeSourceId: String(row["מקור מימון"] || "").trim(),
      dist: { mode: mode, months: months, monthly: mode === "custom" ? monthly : null }
    };
    // פיצול בין כמה מקורות הכנסה (סעיף 4, 2026-08-10) — רק אם יש 2+ שורות
    // פיצול לסעיף הזה; אחרת הוא לא "מפוצל", וממשיך עם incomeSourceId הרגיל.
    var splitRows = splitsByName && splitsByName[name];
    if (splitRows && splitRows.length > 1) {
      cat.sources = splitRows.map(function (r) {
        return { incomeSourceId: String(r["מקור הכנסה"] || "").trim(), amount: num(r["סכום"]) };
      });
      cat.incomeSourceId = cat.sources[0].incomeSourceId;
    }
    // פירוט סעיף לתת-סעיפים (סעיף 5, 2026-08-10) — בשונה מ-sources למעלה, גם
    // פריט יחיד תקף (ר' normalizeCategory ב-dataService.js). כל פריט קורא גם
    // את מצב החלוקה החודשית שלו (dist, סעיף 7ג, 2026-08-10) מאותן עמודות
    // "מצב חלוקה"/MONTH_KEYS כמו הסעיף עצמו למעלה — רק מטאב הפירוט. שורות
    // ישנות (לפני 7ג, בלי העמודות האלה) נופלות בבטחה לברירת המחדל "שווה·12".
    var itemRows = itemsByName && itemsByName[name];
    if (itemRows && itemRows.length) {
      cat.items = itemRows.map(function (r) {
        var itMonthly = MONTH_KEYS.map(function (k) { return num(r[k]); });
        var itMode = DIST_MAP[String(r["מצב חלוקה"] || "").trim()] || "equal";
        var itMonths = itMonthly.filter(function (x) { return x > 0; }).length || 12;
        return {
          id: String(r["פריט"] || "").trim(),
          name: String(r["פריט"] || "").trim(),
          plan: num(r["תכנון"]),
          dist: { mode: itMode, months: itMonths, monthly: itMode === "custom" ? itMonthly : null }
        };
      });
    }
    return cat;
  }

  function toIncome(row) {
    var type = (String(row["סוג"] || "").trim() === "מחושב") ? "dues" : "fixed";
    var s = { id: String(row["מקור"]).trim(), name: String(row["מקור"]).trim(), type: type, amount: num(row["סכום"]) };
    if (type === "dues") {
      s.rate = num(row["תעריף"]); s.families = num(row["משפחות"]);
      s.months = num(row["חודשים"]); s.tailFamilies = num(row["חודש אחרון"]); s.tailMonths = 1;
    }
    return s;
  }

  // כותרות תנועה "מוכרות" לאפליקציה — כל עמודה אחרת בשורה (שהמנהל הוסיף דרך
  // "ניהול עמודות", סעיף 6, 2026-08-06) נאספת אוטומטית ל-customFields, כדי שגם
  // עמודות מותאמות אישית עתידיות ייקלטו בלי לגעת כאן שוב.
  var KNOWN_TX_HEADERS = ["מזהה", "חודש הגשה", "תאריך רכישה", "רוכש", "ספק/נמען", "בנק", "סכום",
    "סעיף", "תת-סעיף", "סעיף עמותה", "סוג הוצאה", "מקור", "סטטוס", "הערת בדיקה", "תיאור", "שם קובץ קבלה", "קישור קבלה", "מזהה משפחה"];

  function toTx(row, year) {
    var bank = String(row["בנק"] || "").trim();
    var bankParts = (CBA.bankSplit ? CBA.bankSplit(bank) : null) || { bankName: bank, bankBranch: "", bankAccount: "" };
    var d = normDate(row["תאריך רכישה"]);
    var m = normDate(row["חודש הגשה"]).slice(0, 7);
    var customFields = {};
    Object.keys(row).forEach(function (k) {
      if (KNOWN_TX_HEADERS.indexOf(k) === -1 && row[k] !== "" && row[k] != null) customFields[k] = row[k];
    });
    var st = parseStatus(row["סטטוס"], String(row["הערת בדיקה"] || ""));
    return {
      id: num(row["מזהה"]) || row["מזהה"],
      month: m, date: d,
      buyer: String(row["רוכש"] || ""),
      supplier: String(row["ספק/נמען"] || ""),
      /* 22.10.26 — התא "בנק X סניף Y חשבון Z" מפורק בחזרה לשלושה שדות
         (CBA.bankSplit ב-dataService.js), כדי שעריכה תציג את כולם. */
      bankName: bankParts.bankName, bankBranch: bankParts.bankBranch, bankAccount: bankParts.bankAccount,
      amount: num(row["סכום"]),
      categoryId: String(row["סעיף"] || "").trim(),
      // תת-סעיף (סעיף 5, 2026-08-10) — קישור אופציונלי לפריט ספציפי בתוך הסעיף
      subItemId: String(row["תת-סעיף"] || "").trim(),
      // סעיף עמותה (21.10.26) — קוד החלוקה הפנימית של העמותה, למשל "701651"
      assocSection: String(row["סעיף עמותה"] == null ? "" : row["סעיף עמותה"]).trim(),
      expenseType: TYPE_MAP[String(row["סוג הוצאה"] || "").trim()] || "supplier",
      source: SOURCE_MAP[String(row["מקור"] || "").trim()] || "admin",
      status: st.status,
      reviewNote: st.note,
      description: String(row["תיאור"] || ""),
      receiptUrl: String(row["קישור קבלה"] || ""),
      payType: (TYPE_MAP[String(row["סוג הוצאה"] || "").trim()] === "refund") ? "refund" : "supplier",
      // מזהה משפחה מקושר (2026-08-06) — מספר הבית של התושב האחראי/מטפל. עשוי
      // להיות ריק בשורות ישנות שטרם שויכו, או בכוונה בשורות שאין להן שיוך.
      familyId: String(row["מזהה משפחה"] || ""),
      // שדות מותאמים אישית (סעיף 6, 2026-08-06) — {שם עמודה: ערך}
      customFields: customFields,
      year: year
    };
  }

  /* בונה שנת תקציב אחת מהשורות הגולמיות של הגיליון.
     ⚠️ **חולץ מתוך transform בכוונה (2026-09-14)** כדי שלמשיכה המלאה
     ולמשיכה של שנה בודדת (`loadYear`) יהיה **קוד המרה אחד בדיוק**. שני
     מסלולי המרה מקבילים היו נפרדים בשקט אחרי השינוי הראשון בפורמט, וזו
     בדיוק המשפחה של באגים ש"כלל הסטייה הגלויה" בא למנוע. */
  function buildYear(y, d, settings, notesMap, loaded) {
      d = d || {};
      var closed = settings && settings["מצב תקציב " + y] === "סגור";
      var baseline = null;
      var braw = settings && settings["בסיס תקציב " + y];
      if (braw) { try { baseline = JSON.parse(braw); } catch (e) { baseline = null; } }
      // קבוצות פר-שנה (סעיף 3, 2026-08-09) — d.groups קיים (גם אם ריק) בשרת
      // מעודכן; d.groups === undefined רק אם השרת עדיין בגרסה הישנה (לפני
      // שהודבק/פורסם Code.gs החדש) — אז נופלים לשדה השטוח הישן payload.groups
      // (עדיין נשלח לתאימות לאחור, ר' doGet ב-Code.gs), כדי לא לאבד את
      // הקבוצות בזמן המעבר בין שמירה בקוד ללחיצת Deploy בפועל.
      var yearGroupsRaw = (d.groups !== undefined) ? d.groups : (LAST_FLAT_GROUPS || []);
      // פיצול מימון פר-שנה (סעיף 4, 2026-08-10) — d.splits הוא רשימת שורות
      // שטוחה מטאב "פיצול מימון <שנה>"; מקבצים לפי שם סעיף לפני שמעבירים ל-toCategory.
      var splitsByName = {};
      (d.splits || []).forEach(function (r) {
        var name = String(r["סעיף"] || "").trim();
        if (!name) return;
        (splitsByName[name] = splitsByName[name] || []).push(r);
      });
      // פירוט סעיפים פר-שנה (סעיף 5, 2026-08-10) — d.items הוא רשימת שורות
      // שטוחה מטאב "פירוט סעיפים <שנה>"; מקבצים לפי שם סעיף לפני toCategory.
      var itemsByName = {};
      (d.items || []).forEach(function (r) {
        var name = String(r["סעיף"] || "").trim();
        if (!name) return;
        (itemsByName[name] = itemsByName[name] || []).push(r);
      });
      return {
        /* ⚠️ מבדיל בין "השנה נטענה והיא ריקה" ל"השנה לא נטענה".
           בלי הדגל הזה, שנה שהשרת הפסיק לשלוח הייתה נראית כתקציב ריק —
           אפס שקרי במקום הודעה, וזה בדיוק מה שאסור. */
        _loaded: loaded !== false,
        income: (d.income || []).map(toIncome),
        categories: (d.budget || []).map(function (row) { return toCategory(row, splitsByName, itemsByName); }),
        transactions: (d.transactions || []).map(function (r) { return toTx(r, y); }),
        budget: { phase: closed ? "locked" : "draft", lockedAt: null, baseline: baseline },
        // פנקס הערות (סעיף 1) — payload.notes הוא מפה {שנה: {content, editedBy, editedAt}}
        // שנקראת ב-Code.gs מטאב "הערות" (שורה אחת לכל שנה, לא טאב פר-שנה)
        notes: (notesMap && notesMap[y]) || { content: "", editedBy: "", editedAt: "" },
        groups: yearGroupsRaw.map(function (g) { return { id: g, name: g }; })
      };
  }

  /* השדה השטוח הישן payload.groups — נשמר רק בשביל מסלול התאימות לאחור
     שבתוך buildYear (שרת שעוד לא פורסם). ר' ההערה שם. */
  var LAST_FLAT_GROUPS = null;

  /* ==========================================================================
   *  שני היומנים — קוד המרה אחד   (2026-09-16, פעולה 4)
   * --------------------------------------------------------------------------
   *  היו בתוך `transform` בלבד. מעכשיו הם מגיעים גם מ-`loadBudgetLogs`
   *  לפי דרישה — ושני קודי המרה מקבילים לאותן שורות היו נפרדים
   *  בשקט בשינוי העמודות הראשון. נקודת גזירה אחת, כמו ב-`buildYear`.
   * ========================================================================== */
  function mapUpdates(rows) {
    return (rows || []).map(function (r) {
      return {
        date: normDate(r["תאריך"]),
        year: String(r["שנה"] || "").trim(),
        section: String(r["סעיף"] || "").trim(),
        from: num(r["מ"]), to: num(r["אל"]),
        reason: String(r["סיבה"] || "")
      };
    });
  }
  function mapNotesLog(rows) {
    return (rows || []).map(function (r) {
      return {
        date: normDate(r["תאריך"]),
        time: String(r["שעה"] || "").trim(),
        year: String(r["שנה"] || "").trim(),
        editedBy: String(r['נערך ע"י'] || "").trim()
      };
    });
  }

  function transform(payload) {
    var years = {};
    LAST_FLAT_GROUPS = payload.groups || [];
    (payload.years || []).forEach(function (y) {
      years[y] = buildYear(y, payload.data[y], payload.settings,
                           payload.notes, payload.data[y] !== undefined);
    });
    var updates = mapUpdates(payload.updates);
    var notesLog = mapNotesLog(payload.notesLog);
    return {
      years: years,
      yearList: (payload.years || []).slice(),
      currentYear: payload.currentYear || (payload.years || [])[0],
      settings: payload.settings || {},
      version: payload.version || "",
      /* 🔴 הדגל החי לתחום התנועות, כפי שהשרת מדווח אותו
         בכל משיכה. ר' ההערה הארוכה ליד `out.txFsOn` ב-Code.gs.
         ⚠️ `null` = שרת ישן שעוד לא מדווח — ואז נופלים לדגל
            שנקרא בטעינה, כלומר בדיוק ההתנהגות של אתמול. */
      txFsOn: (typeof payload.txFsOn === "boolean") ? payload.txFsOn : null,
      budgetUpdates: updates,
      notesLog: notesLog,
      /* 🔴 האם המטען הזה בכלל נשא את היומנים (16.9, פעולה 4).
         שרת חדש לא שולח אותם כלל, ואז אסור שרענון ברקע
         ימחק את מה שנמשך לפי דרישה. שרת ישן שולח מערך (גם
         ריק), ואז המטען הוא מקור האמת — בדיוק כמו אתמול.
         ⚠️ `undefined` ולא "ריק": לתקציב בלי עדכונים יש יומן ריק. */
      hasLogs: (payload.updates !== undefined || payload.notesLog !== undefined)
    };
  }

  /* --- הבטחת "לא לרדת בגרסה" (2026-08-09, הורחב לאחר דוגמאות נוספות) ---
     דווחו כמה תסמינים: עדכון תקציב/העברת סעיף לקבוצה אחרת "לא נשמר באמת";
     הרענון התקופתי (כל 3 שניות) "קופץ" בחזרה לשנה שנמצאת כברירת מחדל; הסרת
     סעיף - הוא נעלם, אחרי כמה שניות חוזר, ואז שוב נעלם; עדכון תעריף מיסי
     שיכון כמה פעמים - כל פעם חוזר לסכום הישן. כולם אותה משפחת באג: יש כאן
     שני "מרוצים" (races) שונים בין קריאה (GET, רענון) לכתיבה (POST, שמירה):

     מרוץ 1 - עריכה שנדרסת *לפני* שנשלחה: אם רענון קורה בדיוק בין הרגע
     שנערך שינוי במסך (למשל גרר סעיף לקבוצה אחרת) לבין הרגע שהשמירה המושהית
     (700ms ב-planning.js) בפועל נשלחה - הרענון דורס את העריכה בזיכרון לפני
     שהיא נשלחה בכלל. פתרון: isDirty()/markDirty()/clearDirty() למטה - כל
     עוד "יש עריכה שטרם אושרה", אין שום רענון רקע (ר' apply()).

     מרוץ 2 (החדש, שמסביר "חוזר אחרי כמה שניות ונעלם שוב" ו"תמיד חוזר לישן"):
     גם בלי חפיפה בזמן העריכה - יכולה להיות בקשת GET שכבר נשלחה לשרת *לפני*
     שהשמירה החלה, ומחזירה תשובה (עם הנתונים הישנים, מלפני השמירה) רק *אחרי*
     שהשמירה כבר הסתיימה בהצלחה. מכיוון שתשובות רשת לא בהכרח חוזרות לפי סדר
     השליחה, "התשובה האחרונה שהגיעה" לא באמת אומרת "הנתונים העדכניים ביותר".
     פתרון: לכל בקשת GET יש מספר סידורי (seq) שנתפס ברגע השליחה. תשובה
     מתקבלת ומיושמת רק אם ה-seq שלה גבוה מ-writeFloor (הרף שמתעדכן בכל פעם
     ששמירה מסתיימת - "כל דבר שנשלח לפני הרגע הזה עלול להיות ישן, תתעלמו
     ממנו") וגם גבוה מ-lastAppliedSeq (כדי לא ליישם תשובה שהגיעה באיחור אחרי
     תשובה חדשה יותר שכבר יושמה). וגם - inFlightWrites הופך את isDirty()
     לאוטומטי לגמרי: ברגע ש-push() נשלח, האפליקציה "יודעת" שיש כתיבה
     בעיצומה בלי שאף מסך צריך לקרוא ל-markDirty בעצמו. כך גם מסכים שעוד לא
     חוברו למנגנון (הוצאות, תושבים, מועדון...) מוגנים אוטומטית - לא רק
     planning.js. markDirty/clearDirty נשארים בנוסף לכך, לכיסוי הפער בין
     עריכה לבין רגע השליחה בפועל (שמירה מושהית). */
  /* (2026-08-09, סבב הרחבה נוסף) עבר ממשתנה בוליאני יחיד לסט של "סיבות"
     עצמאיות. הבעיה בבוליאן יחיד: markDirty()/clearDirty() בלי פרמטר משתפים
     דגל גלובלי אחד — אם שני דברים בלתי-תלויים "מלוכלכים" בו-זמנית (למשל
     debounce של planSave() באמצע וגם drawer/מודל פתוח במסך אחר), clearDirty()
     של אחד היה מנקה גם את ההגנה שהשני עדיין נשען עליה. עכשיו לכל "סיבה" יש
     מפתח משלה (מחרוזת) בתוך אובייקט-כמו-Set: markDirty("planSave") אידמפוטנטי
     (קריאה חוזרת תוך כדי הקלדה לא "מצטברת"), וקריאה אחת ל-clearDirty("planSave")
     תמיד מנקה את זה במלואו בלי קשר לכמה markDirty קדמו לה — וסיבות שונות
     (planSave מול notesSave מול receiptUpload) לא נוגעות זו בזו כלל. קריאה
     בלי פרמטר (קוד ישן שלא עודכן) משתמשת במפתח משותף "_default" — תואם לאחור,
     אבל עדיין כדאי שכל קריאה חדשה תעביר מחרוזת-סיבה ייחודית משלה. */
  var dirtyReasons = Object.create(null);
  var dirtySince = Object.create(null);   // מפתח → מתי סומן (לשומר, ממצא 01)
  var seqCounter = 0;      // מספר סידורי עולה, אחד לכל בקשת GET (טעינה/רענון)
  var lastAppliedSeq = 0;  // ה-seq הגבוה ביותר שבאמת יושם על CBA.mock עד כה
  var writeFloor = 0;      // תשובת GET עם seq <= זה נחשבת "עלולה להיות מלפני שמירה" - נדחית
  var inFlightWrites = 0;  // כתיבות (push) שכרגע ברשת ועוד לא אושרו
  function isDirty() { return Object.keys(dirtyReasons).length > 0 || inFlightWrites > 0; }
  /* (2026-08-18, ממצא 4.3 בדו"ח הבדיקה) עד היום writeFloor הועלה *רק* ב-push().
     כל הכתיבות שעוברות ב-postRead/postReadProgress — עץ הוועד, קטגוריות הוועד,
     עריכת תושב, הרשאות, אישור/דחיית הרשמה, החלפת משפחה, יצירת תושבים, קבצי
     קבלה — לא הזיזו אותו, ולכן "מרוץ 2" (בקשת GET שיצאה *לפני* השמירה וחוזרת
     *אחריה*) נשאר פתוח לגביהן: markDirty מגן רק בזמן השמירה עצמה, אבל ברגע
     ש-clearDirty רץ, תשובה ישנה שכזו עדיין יכולה לנחות ולדרוס את התוצאה.
     פונקציה אחת משותפת, נקראת מכל סוגי הכתיבה. */
  function bumpWriteFloor() { if (seqCounter > writeFloor) writeFloor = seqCounter; }

  /* ============================================================================
   *  שומר הכתיבות — להפוך כשל שקט לכשל רועש     (2026-09-17, ממצא 01)
   * ----------------------------------------------------------------------------
   *  כל המצבים כאן נראים למשתמש בדיוק אותו דבר: "קצת נתקע". בפועל הם עוצרים
   *  את קליטת הנתונים לגמרי, ולכן הם צריכים להירפא מעצמם ולהשאיר עקבות.
   *
   *  שלוש הדליפות שהשומר סוגר:
   *    1. מונה כתיבות שנשאר גבוה בלי שום בקשה באוויר (השורש של ממצא 01).
   *    2. סיבת "עסוק" גלויה שלא נוקתה — טופס שנסגר באמצע, callback שזרק.
   *    3. מאזין beforeunload יתום, שחוסם כל ניווט בדיאלוג "Leave site?".
   *
   *  ⚠️ סיבות שקטות (markDirty עם label===false — טופס פתוח, בורר פתוח) לא
   *  נסחפות: הן לגיטימיות לאורך זמן בלתי מוגבל, וזה בדיוק מה שהן נועדו לעשות.
   *
   *  הספים: התקרה לכתיבה היא 60 שניות, ולכן הסף לסחיפה הוא 120 — כפול ממנה,
   *  וגם מעל xhr.timeout=90000 של postReadProgress. שום מסלול תקין לא מגיע לשם.
   * ========================================================================== */
  var PUSH_TIMEOUT_MS  = 60000;    // תקרת זמן לכתיבה בודדת (push)
  var STALE_BUSY_MS    = 120000;   // מעבר לזה — "עסוק" הוא תקוע, לא איטי
  var WATCHDOG_TICK_MS = 15000;
  var lastWriteStartedAt = 0;
  var unloadGuards = [];           // {fn, at} — ר' סעיף 3 למעלה

  /* דגל זמן ריצה. ברירת המחדל דלוקה; כיבוי ממסך "מצב המערכת" מחזיר בדיוק
     את ההתנהגות שהייתה לפני 17.9, בלי דיפלוי. */
  function watchdogOn() {
    try {
      if (window.CBA && CBA.fb && CBA.fb.flag) return CBA.fb.flag("writeWatchdog", true);
    } catch (e) {}
    return true;
  }

  function addUnloadGuard(fn) {
    window.addEventListener("beforeunload", fn);
    unloadGuards.push({ fn: fn, at: Date.now() });
  }
  function removeUnloadGuard(fn) {
    window.removeEventListener("beforeunload", fn);
    for (var i = unloadGuards.length - 1; i >= 0; i--) {
      if (unloadGuards[i].fn === fn) unloadGuards.splice(i, 1);
    }
  }

  function watchdogSweep() {
    if (!watchdogOn()) return;
    var now = Date.now();
    var freed = [];

    Object.keys(dirtyReasons).forEach(function (k) {
      if (dirtyReasons[k] === "\u0000silent") return;
      var since = dirtySince[k] || now;
      if (now - since < STALE_BUSY_MS) return;
      delete dirtyReasons[k];
      delete dirtySince[k];
      freed.push(k);
    });

    if (inFlightWrites > 0 && (now - lastWriteStartedAt) > STALE_BUSY_MS) {
      freed.push("inFlightWrites=" + inFlightWrites);
      inFlightWrites = 0;
    }

    for (var i = unloadGuards.length - 1; i >= 0; i--) {
      if ((now - unloadGuards[i].at) <= STALE_BUSY_MS) continue;
      window.removeEventListener("beforeunload", unloadGuards[i].fn);
      unloadGuards.splice(i, 1);
      freed.push("beforeunload");
    }

    if (!freed.length) return;
    lastWriteHadError = true;
    /* דרך noteFail ולא השמה ישירה — ר' ההערה שם: כל השמה ל-lastWriteErrorMsg
       חייבת להשאיר שובל ב-js/ui/diag.js. */
    noteFail("watchdog", "פעולה נתקעה ושוחררה אוטומטית (" + freed.join(", ") + "). אם השינוי לא נשמר — בצעו אותו שוב.");
    console.warn("[CBA] שומר הכתיבות שחרר מצב תקוע:", freed.join(", "));
    notifyDirtyChange();
  }
  setInterval(watchdogSweep, WATCHDOG_TICK_MS);

  /* --- חיווי "שומר…/נשמר ✓" גלובלי (2026-08-09) ---
     יועד ביקש שתמיד יהיה ברור אם משהו עדיין נשמר או שהשמירה הסתיימה — לכל
     מסך, לא רק לתכנון תקציב. במקום שכל מסך יצייר בועת "נשמר" משלו, המקום
     הזה (שכבר עוקב מרכזית אחרי כל כתיבה, ר' מעלה) פשוט משדר אירוע בדפדפן
     בכל פעם שהמצב הכולל (isDirty) משתנה — ו-app.js מאזין לו ומצייר בועה
     אחת גלובלית. אם דפדפן ישן לא תומך ב-CustomEvent, זה נכשל בשקט (רק
     החיווי הוויזואלי לא יופיע — שום פונקציונליות לא נשברת). */
  /* "עסוק גלוי" — מה שהחיווי בכותרת מציג. שונה מ-isDirty(), שגם חוסם רענון
     רקע עבור סיבות שקטות (טופס פתוח). */
  function isBusyVisible() {
    if (inFlightWrites > 0) return true;
    var keys = Object.keys(dirtyReasons);
    for (var i = 0; i < keys.length; i++) {
      if (dirtyReasons[keys[i]] !== "\u0000silent") return true;
    }
    return false;
  }
  var lastDirtyState = false;
  var lastWriteHadError = false;
  // (2026-08-18) נוסף גם נוסח השגיאה עצמו — מאז שהכתיבה קוראת את תשובת השרת
  // (ר' push למטה) אנחנו *יודעים* למה השמירה נכשלה, ואין סיבה להסתיר את זה
  // מאחורי הודעה גנרית. app.js מציג את זה כטקסט הסבר על חיווי השמירה.
  var lastWriteErrorMsg = "";

  /* ⚠️ כל השמה ל-lastWriteErrorMsg עוברת דרך כאן (15.9.26): קריאת שרת
     שנכשלה היא הרמז הכי שימושי בדיווח תקלה, והשובל ב-js/ui/diag.js הוא
     המקום היחיד שרואה אותה אחרי שהטוסט נעלם. אין כאן שליחה לשום מקום —
     רק רישום בזיכרון, שנשלח אם ורק אם המשתמש בוחר לדווח. */
  function noteFail(action, msg) {
    lastWriteErrorMsg = msg;
    try { if (window.CBA && CBA.diag) CBA.diag.log("כשל בשרת (" + action + "): " + msg); } catch (e) {}
  }
  function notifyDirtyChange() {
    var d = isBusyVisible();
    if (d === lastDirtyState) return;
    lastDirtyState = d;
    try {
      window.dispatchEvent(new CustomEvent("cba:dirty-change", {
        detail: { dirty: d, label: d ? currentBusyLabel() : "", error: d ? null : lastWriteHadError, errorMessage: d ? "" : lastWriteErrorMsg }
      }));
    } catch (e) { /* לא קריטי */ }
    if (!d) { lastWriteHadError = false; lastWriteErrorMsg = ""; }
  }
  /* label:
       מחרוזת  — התווית שתוצג בחיווי ("סורק…", "שולח בקשה…")
       undefined — ברירת המחדל ההיסטורית: מוצג כ"שומר…"
       false    — "שקט": חוסם רענון רקע אבל *לא* מדליק את החיווי. זה המצב
                  הנכון ל"יש טופס פתוח עם עריכה שלא נשלחה" — עד היום מגירה
                  פתוחה גרמה לכותרת להכריז "שומר…" בזמן שלא נשמר כלום. */
  function markDirty(reason, label) {
    var key = reason || "_default";
    dirtyReasons[key] = (label === false) ? "\u0000silent" : (label || true);
    /* (2026-09-17, ממצא 01) חותמת זמן לכל סיבה — השומר למטה צריך אותה
       כדי לדעת מה תקוע וממתי. לא מעדכנים בקריאה חוזרת על אותו מפתח:
       markDirty אידמפוטנטי ונקרא שוב ושוב תוך כדי הקלדה, ועדכון היה דוחף את
       השעון קדימה לנצח ומנטרל את השומר בדיוק במקרה שהוא נועד לו. */
    if (!dirtySince[key]) dirtySince[key] = Date.now();
    notifyDirtyChange();
  }
  function clearDirty(reason) {
    var key = reason || "_default";
    delete dirtyReasons[key];
    delete dirtySince[key];
    notifyDirtyChange();
  }

  /* (2026-08-20) תווית החיווי. עד היום app.js כתב "שומר…" קשיח, וזה היה לא
     מדויק לפעולות שאינן שמירה — שליחת בקשת מנוי, סריקת אישור תשלום בבינה
     מלאכותית, ייצוא. עכשיו כל "סיבה" יכולה לשאת תווית משלה, והחיווי מציג את
     הראשונה שנמצאה (בפועל כמעט תמיד יש רק אחת בו-זמנית). */
  function currentBusyLabel() {
    var keys = Object.keys(dirtyReasons);
    for (var i = 0; i < keys.length; i++) {
      if (typeof dirtyReasons[keys[i]] === "string" && dirtyReasons[keys[i]] !== "\u0000silent") {
        return dirtyReasons[keys[i]];
      }
    }
    return "שומר…";
  }

  /* ============================================================================
     תור "שמירות שממתינות לשליחה" (2026-08-19, ממצא 4.6 בדו"ח הבדיקה)
     ----------------------------------------------------------------------------
     עד היום כשל רשת בזמן שמירה הציג הודעה למשך 4 שניות ונעלם — בלי תור, בלי
     ניסיון חוזר, בלי שמירה מקומית. ההודעה אפילו הבטיחה "ננסה שוב ברענון הבא",
     וזה פשוט לא קרה. כלומר ניתוק רגעי של הרשת = שינוי שאבד.

     מה שנבנה כאן, בכוונה מצומצם ושמרני:
     1. נכנסות לתור *רק* שמירות שנכשלו ברמת הרשת (fetch נדחה). שמירה שהשרת
        דחה במפורש ("אין הרשאה") לא תצליח בניסיון חוזר — היא מוצגת כשגיאה
        למשתמש ולא נדחפת שוב ושוב מאחורי הגב שלו.
     2. *רק* פעולות שבטוח לחזור עליהן (RETRYABLE למטה) — כאלה שכותבות מצב
        מלא או שורה מזוהה לפי מזהה. פעולה שמוסיפה שורה חדשה בכל קריאה (למשל
        logBudgetUpdate) לא נכנסת לתור לעולם, כדי לא ליצור כפילויות.
     3. מפתח לפי "משבצת" (queueKey): שמירה חדשה של אותו דבר *מחליפה* את
        הישנה בתור. זה מה שמונע את התרחיש המסוכן — שמירה ישנה שנתקעה בתור
        ומתעוררת אחרי שכבר נשמר מצב חדש יותר, ומחזירה את המשתמש אחורה.
     4. עד 3 ניסיונות, ורק ברגעים שבהם יש סיכוי אמיתי: חזרה לרשת, חזרה לטאב,
        או שמירה אחרת שהצליחה. אחרי זה נשאר בתור ומוצג למשתמש עד שיילחץ
        "נסה שוב" — לא נמחק בשקט. */
  var RETRY_KEY = "cba_pending_writes_v1";
  var RETRYABLE = {
    saveBudget: 1, saveNotes: 1, setBudgetMeta: 1, saveColumnConfig: 1,
    saveTransaction: 1, deleteTransaction: 1, renameCategory: 1
  };
  var MAX_ATTEMPTS = 3;
  var MAX_STORED_BYTES = 300000;   // מעל זה לא נשמר לאחסון המקומי (רק בזיכרון)
  var pendingWrites = [];

  function loadPending() {
    try {
      var raw = localStorage.getItem(RETRY_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      pendingWrites = Array.isArray(arr) ? arr : [];
    } catch (e) { pendingWrites = []; }
  }
  function savePending() {
    try {
      var json = JSON.stringify(pendingWrites);
      if (json.length > MAX_STORED_BYTES) return;   // גדול מדי — נשאר בזיכרון בלבד
      localStorage.setItem(RETRY_KEY, json);
    } catch (e) { /* מכסת אחסון מלאה — לא קריטי */ }
  }
  function notifyPending() {
    try {
      window.dispatchEvent(new CustomEvent("cba:pending-writes", {
        detail: { count: pendingWrites.length }
      }));
    } catch (e) { /* לא קריטי */ }
  }
  // "משבצת" — מה בדיוק הכתיבה הזו דורסת. שתי שמירות עם אותו מפתח הן שתי
  // גרסאות של אותו דבר, ולכן החדשה מחליפה את הישנה במקום להצטבר לידה.
  function queueKey(action, payload) {
    payload = payload || {};
    if (action === "saveTransaction") return action + "|" + (payload.year || "") + "|" + ((payload.tx && payload.tx.id) || "");
    if (action === "deleteTransaction") return action + "|" + (payload.year || "") + "|" + (payload.id || "");
    if (action === "renameCategory") return action + "|" + (payload.year || "") + "|" + (payload.oldName || "");
    return action + "|" + (payload.year || "");
  }
  function enqueueWrite(action, payload, prevAttempts) {
    if (!RETRYABLE[action]) return;
    var key = queueKey(action, payload);
    var found = -1;
    for (var i = 0; i < pendingWrites.length; i++) if (pendingWrites[i].key === key) { found = i; break; }
    var entry = { key: key, action: action, payload: payload, attempts: prevAttempts || 0 };
    if (found >= 0) pendingWrites[found] = entry; else pendingWrites.push(entry);
    savePending(); notifyPending();
  }
  function dequeueWrite(action, payload) {
    var key = queueKey(action, payload);
    var before = pendingWrites.length;
    pendingWrites = pendingWrites.filter(function (w) { return w.key !== key; });
    if (pendingWrites.length !== before) { savePending(); notifyPending(); }
  }
  var retryInFlight = false;
  function retryPending(force) {
    if (retryInFlight || !pendingWrites.length) return;
    if (!navigator.onLine) return;
    retryInFlight = true;
    var batch = pendingWrites.filter(function (w) { return force || w.attempts < MAX_ATTEMPTS; });
    batch.forEach(function (w) { w.attempts = force ? 1 : (w.attempts + 1); });
    savePending();
    batch.forEach(function (w) { push(w.action, w.payload, null, w.attempts); });
    setTimeout(function () { retryInFlight = false; }, 1200);
  }
  function pendingCount() { return pendingWrites.length; }

  loadPending();
  window.addEventListener("online", function () { retryPending(false); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) retryPending(false); });

  /* --- הגנה מאובדן שמירה בעזיבת הדף (2026-08-18, ממצא 4.2 בדו"ח הבדיקה) ---
     מסכים ששומרים ב"השהיה" (debounce של 700ms — planning.js, notes.js) יוצרים
     חלון של כ-0.7 שניות שבו העריכה כבר קיימת בזיכרון אבל *עוד לא נשלחה לשרת
     בכלל*. נמדד בבדיקה: עריכת סכום ואז רענון עמוד אחרי 100ms = אפס בקשות
     לשרת, השינוי נעלם, ואף אחד לא יודע. עד היום ההגנה הזו הייתה קיימת רק על
     העלאת קבצי קבלה (beforeunload ב-postReadProgress למטה) ולא הורחבה לשאר.

     שתי שכבות, בסדר הזה:
     1. flushPending() — "תשלח עכשיו, אל תחכה לסוף ההשהיה". מסך שרושם כאן
        פונקציה (registerFlush) מקבל את זה בחינם. רץ ב-pagehide/הסתרת טאב/
        beforeunload — כלומר ברוב המקרים השמירה בכלל תספיק לצאת והמשתמש לא
        יראה שום דיאלוג.
     2. beforeunload — רק אם *אחרי* ההברחה עדיין יש כתיבה באוויר (isDirty),
        מציגים את דיאלוג "לעזוב את האתר?" המובנה של הדפדפן. אי אפשר להתאים
        את הטקסט שלו — זו מגבלת אבטחה של כל הדפדפנים, לא משהו לתקן אצלנו. */
  var pendingFlushers = Object.create(null);
  // registerFlush("planSave", fn) — רושם שמירה ממתינה; registerFlush("planSave", null) מבטל.
  function registerFlush(key, fn) {
    if (fn) pendingFlushers[key || "_default"] = fn;
    else delete pendingFlushers[key || "_default"];
  }
  /* unloading — נדלק רק בזמן שהדף באמת נסגר/מוסתר. push() משתמש בו כדי לשלוח
     את הבקשה עם keepalive:true, שזו הדרך היחידה בדפדפן לבקש "אל תבטל את
     הבקשה הזו גם אם העמוד נסגר עכשיו". בלי זה ההברחה הייתה חסרת ערך: הבקשה
     אמנם יוצאת, אבל הדפדפן מבטל אותה באמצע הניווט. keepalive מוגבל לגוף של
     כ-64KB, ולכן הוא מופעל *רק* במסלול העזיבה ולא בשמירה רגילה — ואם בכל
     זאת הגוף גדול מדי, הבקשה נכשלת ואז דיאלוג "לעזוב את האתר?" ממילא יעצור
     את המשתמש (ר' beforeunload למטה). */
  var unloading = false;
  function flushPending() {
    Object.keys(pendingFlushers).forEach(function (k) {
      var fn = pendingFlushers[k];
      delete pendingFlushers[k];
      try { fn(); } catch (e) { /* שמירה אחת שנכשלה לא תעצור את השאר */ }
    });
  }
  function flushOnLeave() {
    unloading = true;
    try { flushPending(); } finally { unloading = false; }
  }
  window.addEventListener("pagehide", flushOnLeave);
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) flushOnLeave();
  });
  window.addEventListener("beforeunload", function (e) {
    flushOnLeave();
    if (!isDirty()) return;
    e.preventDefault();
    e.returnValue = "";
    return "";
  });

  /* מחליף את תוכן CBA.mock בנתונים מהגיליון (תכונות הגישה נשארות תקפות).
     מחזירה true אם באמת יושם (fetchAndApply משתמש בזה כדי לעדכן lastAppliedSeq
     רק כשבאמת קרה שינוי, לא כשהוחלט לדלג). isBackgroundRefresh=true means the
     app is already running and this call comes from the periodic 3s poll
     (refresh()), not from the first load:
     - אם יש עריכה מקומית שטרם אושרה (isDirty) - מדלגים על כל ההחלפה, כדי לא
       לדרוס אותה. המחזור הבא (3 שניות אחר כך) יתפוס את הנתונים העדכניים.
     - את currentYear לא דורסים בחזרה לברירת המחדל של השרת ברענון רקע - כדי
       שרענון תקופתי לא "יקפיץ" את המשתמש חזרה לשנה שמוגדרת כברירת מחדל
       בהגדרות בזמן שהוא צופה/עורך שנה אחרת שבחר. אם השנה הנוכחית כבר לא
       קיימת ברשימת השנים העדכנית (מקרה קצה) - נופלים בחזרה לברירת המחדל
       מהשרת, כדי לא להישאר על שנה שלא קיימת. */
  /* ============================================================================
   *  שנים שנמשכו לפי דרישה  (2026-09-14, דיאטת המטען שלב ב2)
   * ----------------------------------------------------------------------------
   *  ⚠️ **הבעיה שהמנגנון הזה פותר:** `apply()` דורס את `CBA.mock.years`
   *     **במלואו** בכל רענון — והרענון התקופתי רץ כל 3 שניות. בלי המפה הזאת,
   *     שנה שהמשתמש משך ידנית הייתה נעלמת מתחת לידיים שלו תוך שניות, והמסך
   *     היה מתרוקן בלי שום הסבר.
   *  ⚠️ **והן נזרקות ברגע שמספר הגרסה זז**, כי מישהו ערך משהו ואי אפשר לדעת
   *     מה. עדיף למשוך שוב מאשר להציג מספר ישן שנראה עדכני.
   * ========================================================================== */
  var extraYears = {};        // {שנה: אובייקט שנה מוכן}
  var extraYearsRev = null;   // מספר הגרסה שבו הם נמשכו

  function dropExtraYears() { extraYears = {}; extraYearsRev = null; }

  function apply(store, isBackgroundRefresh) {
    if (isBackgroundRefresh && isDirty()) return false;
    // groups כבר לא שדה שטוח נפרד — הוא מקונן בתוך store.years[y].groups
    // ומועתק אוטומטית ע"י השורה הבאה (סעיף 3, קבוצות פר-שנה).
    CBA.mock.years = store.years;
    /* מיזוג השנים שנמשכו לפי דרישה — **אחרי** ההשמה, אחרת הן נדרסות.
       ⚠️ המטען תמיד מנצח: אם השרת שלח את השנה הזאת, היא הטרייה מבין השתיים. */
    Object.keys(extraYears).forEach(function (y) {
      if (!CBA.mock.years[y] || CBA.mock.years[y]._loaded === false) {
        CBA.mock.years[y] = extraYears[y];
      }
    });
    CBA.mock.yearList = store.yearList;
    if (!isBackgroundRefresh || !CBA.mock.years[CBA.mock.currentYear]) {
      CBA.mock.currentYear = store.currentYear;
    }
    CBA.mock._source = "sheets";
    /* 🔴🔴 **חלקי = אסור לכתוב** (16.9.2026, נתפס בסקירה לפני הפרסום).
       הטעינה הקרה בונה **שנה אחת** מ-Firestore, בלי ההגדרות, בלי
       `budgetUpdates` ובלי `notesLog` — ומיד אחריה `inited` הופך
       ל-true והמסכים נעשים לחיצים. עד כאן זה בסדר: להציג מוקדם זה
       כל הרעיון. **לכתוב** על בסיס מה שלא נטען זה כבר משהו אחר:
         · `saveColumnConfig` נגזר מ-`_settings` — מפה חלקית היתה
           דורסת את תצורת העמודות **הגלובלית** של כל המשתמשים.
         · שינוי סכום בתכנון רושם שורת "עדכוני תקציב" רק כשהשנה
           `locked`; שנה חלקית נראית `draft`, והשורה — שהיא דרישת
           ביקורת — פשוט לא היתה נרשמת. בשקט, ולתמיד.
       לכן הדגל הזה, ו-`pushConnected()` שנשען עליו, חוסמים **כל**
       כתיבה עד שהמטען האמיתי נוחת. חלון של שניות ספורות.
       ⚠️ נמחק (ולא נשאר false) כדי שמטען אמיתי ינקה אותו תמיד. */
    if (store.partial) CBA.mock._partial = true;
    else delete CBA.mock._partial;
    CBA.mock._settings = store.settings || {};
    // גרסת השרת שעונה בפועל — כדי שאפשר יהיה לראות מיד אם ה-Apps Script עודכן
    CBA.mock._serverVersion = store.version || "";
    /* 🔴 שער הכתיבה של התנועות קורא מכאן (dataService:txWriteOn),
       כדי שהקריאה והכתיבה יתהפכו מאותו אות בדיוק. */
    CBA.mock._txFsOn = (store.txFsOn === true || store.txFsOn === false) ? store.txFsOn : null;
    /* 🔴 ר' `hasLogs` ב-transform. שרת שלא שלח יומנים לא מוחק את
       מה שכבר נמשך — אחרת כל רענון ברקע היה מרוקן את מסך
       התכנון מהעדכונים שלו באמצע העבודה. */
    if (store.hasLogs) {
      CBA.mock.budgetUpdates = store.budgetUpdates || [];
      CBA.mock.notesLog = store.notesLog || [];
      CBA.mock._logsLoaded = true;
    }
    return true;
  }

  /* --- מושב חתום (2026-08-07) ---
     עד היום כל פעולת כתיבה נשלחה עם סיסמת המנהל, שהגיעה ללקוח בתוך ההגדרות —
     כלומר כל מי שהיה מחובר החזיק אותה. מעכשיו השרת מנפיק בהתחברות מושב חתום
     אישי (HMAC), והוא זה שנשלח בכל כתיבה. השרת קורא ממנו את האימייל, ומצליב
     את ההרשאות מול הגיליון בכל בקשה מחדש. app.js מגדיר את CBA.authSession. */
  function authSession() { return (window.CBA && CBA.authSession) || ""; }

  /* גל 1 (3.10.26) — "כניסה עצלה": משתמש שנכנס מזהות Firebase עוד אין לו מושב
     ברגע הציור הראשון; app.js מביא אותו ברקע (CBA.sessionReady). כל פעולה
     מול Apps Script עוברת כאן וממתינה לו — פעם אחת לכולם. כשיש מושב (או
     משתמש מהכניסה הרגילה) — fn רץ מיד, בדיוק כמו קודם.
     ⚠️ fn נקרא תמיד, גם אם המושב לא הגיע — השרת יענה "אין הרשאה" והמסך
        יציג את ההסבר הרגיל (authNote). אין כאן לולאה: הפונקציות *Now
        עצמן לעולם לא קוראות ל-withSession. */
  function withSession(fn) {
    if (authSession() || !(window.CBA && typeof CBA.sessionReady === "function")) return fn();
    CBA.sessionReady(function () { fn(); });
  }

  /* כשהשרת עונה "אין הרשאה", ברוב המקרים הסיבה אינה שבאמת חסרה הרשאה אלא אחת
     משתיים: אין מושב חתום (צריך להתחבר מחדש), או שה-Apps Script עוד לא פורסם
     בגרסה החדשה. מוסיפים את ההסבר להודעת השגיאה במקום להשאיר "אין הרשאה" יבש
     שאי אפשר לעשות איתו כלום. */
  // הגרסה המינימלית של ה-Apps Script שהאפליקציה הזו יודעת לעבוד מולה
  var MIN_SERVER = 43;
  function serverVer() {
    var m = String((CBA.mock && CBA.mock._serverVersion) || "").match(/v(\d+)/);
    return m ? parseInt(m[1], 10) : 0;
  }
  function authNote() {
    var raw = (CBA.mock && CBA.mock._serverVersion) || "";
    var n = serverVer();
    if (n && n < MIN_SERVER) {
      return ' — ה-Apps Script עדיין בגרסה "' + raw + '". צריך להדביק את Code.gs העדכני ולפרסם New version.';
    }
    if (!authSession()) return " — אין מושב פעיל. צא והתחבר מחדש.";
    return "";
  }
  // חשוף כדי שהאפליקציה תוכל להציג התראה גם בלי שנכשלה פעולה
  CBA.serverOutdated = function () { var n = serverVer(); return n > 0 && n < MIN_SERVER; };
  function withAuthNote(data) {
    /* גל 1 (3.10.26) — "אין הרשאה" בדיוק = המושב פג/לא תקין (authorize_). משתמש
       שנכנס מ-Firebase מקבל מושב חדש בקריאה הבאה, בלי לצאת ולהיכנס. */
    if (data && data.ok === false && data.error === "אין הרשאה" &&
        window.CBA && typeof CBA.sessionExpired === "function") {
      try { CBA.sessionExpired(); } catch (e) {}
    }
    if (data && data.ok === false && typeof data.error === "string" &&
        data.error.indexOf("הרשאה") !== -1) {
      data.error += authNote();
    }
    return data;
  }

  // מפתח המטמון המקומי. שינוי הגרסה מבטל מטמון ישן (למשל אם מבנה הנתונים משתנה).
  var CACHE_KEY = "cba_data_v2";   // v2 (2026-08-07): מטמון ישן הכיל את סיסמת המנהל — נזרק

  /* ==========================================================================
   *  🔴 **היפוך התנועות במטען הראשי** (צעד 09ב-5ג, 2026-09-15)
   * --------------------------------------------------------------------------
   *  `slim=2` = "אני יודע למשוך שנה חסרה **וגם את התנועות**".
   *  השרת מפסיק לשלוח אותן רק אם גם הדגל החי דלוק, ומצהיר
   *  על כך ב-`payload.txFromFirestore`.
   *
   *  🔴🔴 **השרת מכריע, לא הלקוח.** לכן בטוח שברירת
   *  המחדל שבקוד כאן היא `true`: מגיעים לכאן רק אחרי
   *  שהשרת כבר אמר "רוקנתי". וזו **חובה**, לא נוחות:
   *  `fsFirstRead` מקצרת ל-Apps Script **לפני** שהיא קוראת את
   *  הדגל החי כש-`enabled === false` — כלומר ברירת מחדל `false`
   *  היתה גורמת לכך שההדלקה לעולם לא תיקלט והתקציב היה
   *  נשאר בלי תנועות. ר' אותה הערה ליד `BUDGET_YEAR_FROM_FIRESTORE`.
   *
   *  ⚠️ **כשל ב-Firestore אינו תקציב ריק** — הוא משיכה חוזרת של
   *     המטען עם `slim=1`, שבה השרת שולח תנועות מהגיליון כרגיל.
   *     עולה נסיעת רשת נוספת, וזה בדיוק המחיר הנכון לשלם
   *     על כך שתקלה ב-Firebase לא מרוקנת לאף אחד את המסך.
   *  ⚠️ **השנה הנוכחית בלבד.** שנים אחרות מגיעות דרך `loadYear`
   *     לפי דרישה, ושם המסלול כבר עובר ב-`fsYearLoad`.
   * ======================================================================== */
  var BUDGET_TX_FROM_FIRESTORE_READ = true;

  var PAYLOAD_TIMEOUT_MS = 60000;
  function fetchPayload() { var a = arguments; withSession(function () { fetchPayloadNow.apply(null, a); }); }
  function fetchPayloadNow(slim, done) {
    /* המושב החתום מצורף גם למשיכה הראשית (2026-08-23 — תיקון אבטחה).
       עד היום זו הייתה הקריאה היחידה בקובץ שיצאה בלי session, כי בצד השרת
       ממילא לא נבדק כלום. עכשיו doGet דורש מושב תקין גם כאן.
       ⚠️ **אסור להסיר את הדגל בלי להסיר גם את הדיאטה בשרת** — הוא מה
          שמונע מלקוח ישן לקבל מטען חסר ולהציג תקציב ריק. ר' doGet ב-Code.gs. */
    /* ⚠️ תקציב זמן (23.9.26): זו הייתה קריאת ה-fetch **היחידה** בקובץ בלי
       גבול. Apps Script שלא עונה = callback שלא נקרא לעולם = שלד לנצח בלי
       שום סימן. 60 שניות ולא פחות — התעוררות קרה + מטען מלא לוקחים 10-15. */
    var settled = false;
    var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    function finish(err, payload) {
      if (settled) return;            // פעם אחת בלבד — או התשובה או פסק הזמן
      settled = true;
      clearTimeout(timer);
      done(err, payload);
    }
    var timer = setTimeout(function () {
      try { if (ctl) ctl.abort(); } catch (e) {}
      try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("המטען לא חזר בזמן"); } catch (e) {}
      finish(new Error("המטען לא חזר בזמן (" + Math.round(PAYLOAD_TIMEOUT_MS / 1000) + " שניות)"));
    }, PAYLOAD_TIMEOUT_MS);
    fetch(API_URL + "?session=" + encodeURIComponent(authSession()) + "&slim=" + slim,
          ctl ? { method: "GET", signal: ctl.signal } : { method: "GET" })
      .then(function (r) { return r.json(); })
      .then(function (payload) {
        if (!payload || !payload.ok) return finish(new Error((payload && payload.error) || "bad payload"));
        finish(null, payload);
      })
      ["catch"](function (err) { finish(err); });
  }

  /* ==========================================================================
   *  🔴🔴 **מטמון התנועות — זו אינה אופטימיזציה, זה תנאי לצעד**
   * --------------------------------------------------------------------------
   *  שאילתת התנועות עולה **קריאה לכל מסמך** — כ-144 בתשפ"ז,
   *  ויותר עם השנה. המטען המלא נמשך לפחות פעם בדקה
   *  (`FULL_EVERY_MS`) — כלומר בלי מטמון זה 8,640 קריאות לשעה
   *  **לכל לשונית פתוחה**, שהוא שבר של מכסת Spark (50,000
   *  ליום) תוך שש שעות עבודה של משתמש אחד. ואין כרטיס אשראי.
   *
   *  🔴 **אותו רעיון בדיוק כמו `rev`** (ר' refreshIfChanged): לא מושכים
   *  שוב כל עוד שום דבר לא זז. האות הוא מונה התחום
   *  `domains.budget`, ו**כל כתיבת תנועה מהדפדפן מרימה אותו**
   *  דרך הדחיפה ל-`budgetTxApply` (ר' `txNudgeApply` ב-dataService).
   *  לכן ההיענות נשארת של שלוש שניות, בדיוק כמו היום.
   *
   *  ⚠️ **רשת הביטחון (`TX_REQUERY_MS`) אינה קישוט.** כתיבה
   *     שהצליחה והדחיפה אחריה נכשלה (ניתוק רגעי) היא שינוי
   *     שאיש אחר לא יראה שום אות עליו. בלעדיה הוא נעלם עד
   *     לכתיבה הבאה — כלומר מסך שנראה נכון ואינו.
   *  ⚠️ שרת שלא מחזיר `domains` נופל ל-`rev` הגלובלי — רעשני
   *     יותר (כל כתיבה בכל נושא מרימה אותו), אבל לעולם לא מפספס.
   * ======================================================================== */
  var fsTxCache = null;               /* {y, key, at, rows} */
  var TX_REQUERY_MS = 600000;         /* 10 דקות */
  var BOOT_TX_ADOPT_MS = 15000;       /* 3.10 — חלון אימוץ שורות הטעינה הקרה ע"י המטען הראשון */

  function dropTxCache() { fsTxCache = null; }

  function txCacheKey(payload) {
    var d = (payload.domains && typeof payload.domains === "object") ? payload.domains : null;
    if (d) return "d:" + String(d.budget || 0);
    return "r:" + String(payload.rev == null ? "" : payload.rev);
  }

  /* ממלא את תנועות השנה הנוכחית לתוך המטען, **לפני** `transform`,
     כדי שכל הנגזרות (סכומים, ניצול, התאמה) יחושבו מהשורות האמיתיות.
     ok(payload) / fail(err). */
  function payloadTx(payload, ok, fail) {
    var y = payload.currentYear;
    /* אין לאן להזריק — נותנים למטען לעבור כמו שהוא. */
    if (!y || !payload.data || !payload.data[y]) return ok(payload);

    var key = txCacheKey(payload);
    /* (3.10) שורות שהטעינה הקרה קראה לפני רגע (≤15ש') — אותו מקור, אותו רגע;
       מאמצים אותן תחת המפתח של המטען במקום לשאול שוב. */
    if (fsTxCache && fsTxCache.y === y && fsTxCache.key === "boot" && (Date.now() - fsTxCache.at) < BOOT_TX_ADOPT_MS) {
      fsTxCache.key = key;
    }
    if (fsTxCache && fsTxCache.y === y && fsTxCache.key === key &&
        (Date.now() - fsTxCache.at) < TX_REQUERY_MS) {
      /* ⚠️ **המטמון מחזיק שורות גולמיות, בלי שמות.** כך
         משיכה שבאה אחרי שהספרייה נטענה מרכיבה את השמות
         מחדש בחינם, בלי שאילתה נוספת ובלי להקפיא שם ריק. */
      payload.data[y].transactions = txWithNames(fsTxCache.rows);
      return ok(payload);
    }

    if (!(CBA.data && CBA.data.fsFirstRead)) {
      return fetchPayload("1", function (e, p) { if (e) return fail(e); ok(p); });
    }
    CBA.data.fsFirstRead("budgetTx", BUDGET_TX_FROM_FIRESTORE_READ,
      function (done) {
        /* 🔴🔴 **ההיקף מגיע מהשרת, ולעולם לא נגזר כאן**
           (16.9.2026 — תיקון הפיצול בקריאה של תושב).
           עד התאריך הזה עמד כאן `true` קבוע, וזה היה נכון כל עוד
           השרת הדליק את `txFromFirestore` **רק** לבעלי הרשאת
           תקציב. מעכשיו גם תושב קורא מ-Firestore — ולו שאילתה
           רחבה היא שאילתה ש**כלל האבטחה דוחה**, והתוצאה היא
           נפילה לאחור ל-slim=1 — כלומר בדיוק השורות הישנות
           מהגיליון שהתיקון הזה בא להיפטר מהן, **בשקט**.
           ⚠️ **ברירת המחדל היא היקף מלא** ולא מצומצם: שרת
              שעדיין לא פרס את השדה מדליק `txFromFirestore` רק
              לבעלי הרשאה, וצמצום למשפחה היה מרוקן לגזבר
              את התקציב — בדיוק הבאג שנתפס בהדלקה ב-15.9. */
        fsTxRows(y, payload.txFsScope !== "family", function (err, rows) {
          if (err) return done(err);
          done(null, { ok: true, rows: rows });
        });
      },
      function (done) {
        fetchPayload("1", function (e, p) {
          done(e ? { ok: false, error: String(e && e.message ? e.message : e) }
                 : { ok: true, payload: p });
        });
      },
      function (res) {
        if (!res || res.ok === false) return fail(new Error((res && res.error) || "tx-fallback"));
        /* נפילה לאחור: מטען מלא חדש — **ולא מטמינים**, כדי
           שהניסיון הבא יחזור ל-Firestore ולא ינעל עצמו על הנפילה. */
        if (res.payload) return ok(res.payload);
        fsTxCache = { y: y, key: key, at: Date.now(), rows: res.rows };
        payload.data[y].transactions = txWithNames(res.rows);
        ok(payload);
      });
  }

  var buyerFillTried = false;
  function fillBuyerNames(y, payload) {
    if (!y) return;
    var rec = CBA.mock && CBA.mock.years && CBA.mock.years[y];
    var list = (rec && rec.transactions) || [];
    var missing = list.filter(function (t) { return !String(t.buyer || "").trim() && t.familyId; });
    if (!missing.length) { buyerFillTried = false; return; }
    /* ======================================================================
     *  🔴🔴 **לתושב השם מגיע מהמטען, לא מהספרייה** (16.9.2026)
     * ----------------------------------------------------------------------
     *  `residentDirectory` חסומה מאחורי `PERM_ANY_ADMIN` — תושב
     *  **אינו רשאי לקרוא לה**. בלי הענף הזה כל תושב היה
     *  משלם קריאה נדחית ל-Apps Script בכל טעינה (רצפה של
     *  ~0.5ש') והשם היה נשאר ריק בכל מקרה.
     *  🔑 המשפחה היחידה שתושב רואה היא שלו, ולכן שם אחד
     *     מהמטען מכסה את כל השורות — והוא מגיע מאותה
     *     בקשה שחישבה את ההיקף. אותו כלל בדיוק: מצב שהמטען
     *     ממלא מגיע מהמטען.
     *  ⚠️ משלים בלבד — שורה שיש לה שם שומרת אותו.
     * ==================================================================== */
    if (payload && payload.txFsScope === "family") {
      var famName = String(payload.txFsFamilyName || "").trim();
      if (!famName) return;
      missing.forEach(function (t) { t.buyer = famName; });
      return;
    }
    if (!(CBA.data && CBA.data.ensureFamilyNames)) return;
    if (buyerFillTried) return;   /* לא מנסים שוב ושוב כל 3 שניות */
    buyerFillTried = true;
    CBA.data.ensureFamilyNames(function (okNames) {
      if (!okNames) return;       /* ננסה שוב במשיכה הבאה */
      buyerFillTried = false;
      var cur = (CBA.mock.years[y] && CBA.mock.years[y].transactions) || [];
      cur.forEach(function (t) {
        if (String(t.buyer || "").trim() || !t.familyId) return;
        var n = CBA.data.familyDisplayName(t.familyId);
        if (n) t.buyer = n;
      });
    });
  }

  // שולפת מהגיליון, מחילה על CBA.mock ומעדכנת מטמון. משותף בין load() (רענון הרקע
  // הראשוני) ובין refresh() (רענון תקופתי מאוחר יותר, ר' למטה) — קוד אחד, לא כפול.
  /* ⏱️ שעון העלייה, 2.10.26 — מטען שכבר בדרך. נמדד באייפון: הציור הראשון
     הגיע מ-Firestore אחרי 16ש', המטען המלא מהשרת עוד היה בדרך (9ש'), והסקר
     הראשון (lastRev עדיין null) שלח **מטען מלא שני** של 6ש' — אותו מידע
     פעמיים, בתור הפר-משתמש של Apps Script. כל עוד משיכה מלאה בדרך, הסקר
     מדלג; התשובה שתגיע תעדכן את lastRev והמחזור הבא יהיה זול. */
  var fullFetchInFlight = false;

  function fetchAndApply(hadCache, cb, isBackgroundRefresh) {
    var mySeq = ++seqCounter;   // נתפס כאן, ברגע השליחה — לא ברגע שהתשובה חוזרת
    fullFetchInFlight = true;

    function useIt(payload) {
      fullFetchInFlight = false;
      /* 🔴 נגזר כאן, לפני ש-`lastDomains` נדרס למטה — אחרת משיכה
         מלאה (רשת הביטחון של FULL_EVERY_MS) היתה מגיעה בלי רשימת
         תחומים, ומסך תלוי-תחום לא היה מתרענן. */
      var movedNow = domainsMovedList(payload.domains);
      /* תשובה "ישנה" שהגיעה באיחור (ר' ההסבר המלא ליד isDirty/writeFloor
         למעלה) — מתעלמים.
         ⚠️ **נבדק שוב כאן, אחרי הפער האסינכרוני של קריאת התנועות** —
            הקריאה מ-Firestore מוסיפה זמן שבו כתיבה יכולה להסתיים,
            ובדיקה שנעשתה רק לפני הפער היתה מפספסת אותה. */
      if (mySeq <= writeFloor || mySeq <= lastAppliedSeq) {
        cb(true, { source: "stale-ignored", hadCache: hadCache, moved: null });
        return;
      }
      var store = transform(payload);
      if (apply(store, isBackgroundRefresh)) {
        lastAppliedSeq = mySeq;
        // (2026-08-19, ממצא 2.3) קולטים את מספר הגרסה שהגיע יחד עם הנתונים.
        // רק כשבאמת יישמנו — אם דילגנו (עריכה מקומית פתוחה), הנתונים שבידינו
        // עדיין ישנים ואסור לסמן אותנו כמעודכנים.
        if (typeof payload.rev === "number") { lastRev = payload.rev; revSupported = true; }
        else revSupported = false;   // שרת ישן שעוד לא פורסם — נשארים על התנהגות "משיכה מלאה תמיד"
        // נקודת הייחוס למונים לפי תחום (2026-09-08). בלעדיה הבדיקה הזולה
        // אחרי משיכה מלאה לא יודעת מול מה להשוות, ומושכת שוב מיד.
        lastDomains = (payload.domains && typeof payload.domains === "object") ? payload.domains : null;
        lastFullFetch = Date.now();
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), store: store })); } catch (e) { /* מכסת אחסון מלאה — לא קריטי */ }
      }
      /* ====================================================================
       *  🔴 **השלמת שמות אחרי ה-apply, ולא לפניו**
       * --------------------------------------------------------------------
       *  עד כאן ההזרקה חיכתה לספריית התושבים — והיא נדחתה
       *  בשקט, כי `getResidentDirectory` חסומה מאחורי `pushConnected()`
       *  שבודק `_source === "sheets"`, והוא נקבע רק כאן, בתוך
       *  `apply()`. עכשיו השורות מוצגות מיד והשם מושלם רגע
       *  אחרי כך, במקום לחסום את כל הצביעה הראשונה.
       *
       *  ⚠️ **משלים בלבד, לעולם לא דורס.** שורה שיש לה שם
       *     מהגיליון שומרת אותו — הגיליון הוא מקור האמת לשמות.
       *  ⚠️ אין כאן שום קריאה נוספת ל-Firestore — רק הרכבה
       *     מחדש של מה שכבר בזיכרון.
       * ==================================================================== */
      if (payload.txFromFirestore) fillBuyerNames(payload.currentYear, payload);
      cb(true, { source: "fresh", hadCache: hadCache, moved: movedNow });
    }

    function failed(err) {
      fullFetchInFlight = false;
      console.error("[CBA] טעינה מהגיליון נכשלה:", err);
      if (!hadCache) cb(false, { source: "none" });
      else cb(true, { source: "cache-kept", error: String(err) });
    }

    function viaPayload() {
      fetchPayload("2", function (err, payload) {
        if (err) return failed(err);
        /* השרת לא רוקן כלום (דגל כבוי, או שרת ישן, או תושב) — מסלול רגיל. */
        if (!payload.txFromFirestore) return useIt(payload);
        payloadTx(payload, useIt, failed);
      });
    }
    /* שלב 2 — תושב: אותו מטען, מ-Firestore. כשל ⇒ המטען הרגיל. ר' liteMode. */
    if (liteMode()) {
      fetchPayloadFs(function (err, payload) {
        if (err) return viaPayload();
        useIt(payload);
      });
      return;
    }
    viaPayload();
  }

  /* טעינה בשיטת stale-while-revalidate:
     1) אם יש מטמון מקומי — מציגים אותו מיידית (cb "cache"), האפליקציה נראית מיד.
     2) במקביל מרעננים ברקע מהגיליון; כשמגיע — מעדכנים מטמון וקוראים ל-cb שוב ("fresh").
     כך רענון הופך ממתנה של 2-3 שניות לתצוגה מיידית. cb עשוי להיקרא עד פעמיים. */
  /* ==========================================================================
   *  🔴🔴 **הטעינה הקרה** — צעד 11, 2026-09-16
   * --------------------------------------------------------------------------
   *  📊 נמדד בייצור: טעינה **חמה** (עם מטמון) — נתונים על המסך
   *  תוך **270 אלפיות**. טעינה **קרה** — שלדים למשך **10 שניות**,
   *  כלן המתנה לקריאת Apps Script אחת. זה קורה בשימוש ראשון
   *  ובאיפון, שמפנה localStorage של אתר שלא נפתח שבוע.
   *
   *  מעכשיו, כשאין מטמון: שתי קריאות Firestore (עשרות אלפיות)
   *  בונות את השנה הנוכחית ומציירות מיד. המטען ממשיך ברקע
   *  ודורס כשהוא מגיע — בדיוק כמו שהמטמון עושה היום.
   *
   *  ⚠️ **המטען תמיד מנצח.** הטעינה הקרה אינה מחליפה אותו
   *     אלא רק מקדימה אותו. היא גם **אינה נכנסת למטמון
   *     המקומי** — היא חלקית לפי הגדרה (אין בה updates/notesLog),
   *     ומטמון חלקי היה משתקע לנצח.
   *  ⚠️ **הדגל נקרא מהמסמך החי, וברירת המחדל בקוד היא false.**
   *     כאן זה בטוח בניגוד לקריאות אחרות, כי אין כאן
   *     `fsFirstRead` שמקצרת — הקבוע הוא הערך שמועבר ל-`flag()`.
   *  ⚠️ כל כשל — אין SDK, אין משתמש, אין מסמך, אין הרשאה —
   *     פשוט לא מצייר מוקדם. אין מסלול שמציג שגיאה בגלל זה.
   * ======================================================================== */
  /* ==========================================================================
   *  🔴 שלב 2 — "תושבים בלי מטען"   (3.10.2026 ערב, אושר ע"י יועד)
   * --------------------------------------------------------------------------
   *  מה זה בשפה פשוטה: המטען הראשי של Apps Script (5-8 שניות) נשא לתושב רגיל
   *  שלושה דברים בלבד — רשימת השנים, התנועות של המשפחה שלו, וסיסמת רשת
   *  המועדון. שלושתם כבר יושבים ב-Firestore. אז למי שאין לו הרשאת תקציב
   *  בונים את אותו "מטען" בדיוק מ-Firestore (3-4 קריאות, עשרות אלפיות),
   *  והוא עובר באותו מסלול בדיוק (transform → apply) — אותן הגנות, אותם
   *  מונים, אותו שער כתיבה.
   *
   *  🔑 מקור הנתונים של כל שדה (מול המטען של doGet לתושב, DATA_MIN):
   *     years/currentYear/version ← appConfig/boot
   *     rev/domains              ← appConfig/rev (הפעימה)
   *     settings                 ← residentConfig/settings (clubWifi) — לא לחיצוני
   *     data[y].transactions     ← budgetTx where familyId == שלי (כל השנים, שאילתה אחת)
   *     budget/income/groups/... ← ריקים, בדיוק כמו DATA_MIN
   *
   *  ⚠️ **כל כשל ⇒ המטען הרגיל.** אין משתמש/אין SDK/מסמך חסר/כלל דחה/דגל כבוי
   *     — fetchAndApply חוזר ל-fetchPayload כמו אתמול. שום תושב לא נשאר בלי נתונים.
   *  ⚠️ מתג חירום בלי דיפלוי: appConfig/flags.residentLite = false.
   *  ⚠️ רק כש-budgetTxFromFirestore דלוק — אחרת התנועות האמיתיות בגיליון.
   *  ⚠️ לא בהדמיית תושב: ההדמיה רצה על המושב של המנהל, והשרת הוא שקובע לה.
   * ======================================================================== */
  var RESIDENT_LITE_DEFAULT = true;
  function liteMode() {
    if (!(window.CBA && CBA.fb && CBA.fb.readDoc && CBA.fb.queryCollection && CBA.fb.ensureDb && CBA.user)) return false;
    if (CBA.isSimulating && CBA.isSimulating()) return false;
    if (CBA.isSuper || (CBA.perms || []).indexOf("תקציב") !== -1) return false;
    return true;
  }
  function fetchPayloadFs(done) {
    var t0 = Date.now();
    var settled = false;
    function finish(err, p) {
      if (settled) return;
      settled = true;
      try { CBA.perf = CBA.perf || {}; CBA.perf.lite = { ok: !err, ms: Date.now() - t0, why: err ? String(err.message || err) : "", at: new Date().toISOString() }; } catch (e) {}
      try { if (CBA.diag && CBA.diag.mark) CBA.diag.mark(err ? "תושב: נפילה למטען" : "תושב: נטען מ-Firestore", err ? String(err.message || err) : ""); } catch (e) {}
      done(err, p);
    }
    CBA.fb.authReady(function (user) {
      if (!user) return finish(new Error("no-user"));
      CBA.fb.ensureDb(function (err) {
        if (err) return finish(err);
        if (CBA.fb.flag && (!CBA.fb.flag("residentLite", RESIDENT_LITE_DEFAULT) || !CBA.fb.flag("budgetTxFromFirestore", false))) {
          return finish(new Error("lite-off"));
        }
        var u = CBA.user || {};
        var ext = u.isExternal === true;
        /* 🏠 16.12 — חיצוני מועדון: כן מקבל את סיסמת רשת המועדון (residentConfig),
           ואין לו תנועות תקציב (budgetTx חסום לחיצוני בכללים) ⇒ לא שואלים. */
        var clubExt = ext && u.externalScope === "club";
        var mine = clubExt ? "" : String(u.familyId || "").trim();
        var boot = null, pulse, settings = (ext && !clubExt) ? {} : null, rows = mine ? null : [];
        function maybe() {
          if (settled || !boot || pulse === undefined || settings === null || rows === null) return;
          var cur = String(boot.currentYear);
          var years = (Array.isArray(boot.years) && boot.years.length ? boot.years : [cur]).map(String);
          if (years.indexOf(cur) === -1) years.push(cur);
          var byYear = {};
          rows.forEach(function (r) { var y = String(r.year || ""); (byYear[y] = byYear[y] || []).push(r); });
          var famName = ((u.firstName || "") + " " + (u.family || "")).trim();
          var data = {};
          years.forEach(function (y) {
            /* שם הרוכש — בכל השנים (המטען מילא אותו מהגיליון לכל השנים; כאן — מהמשתמש). */
            var tx = txWithNames(fsPlainRows((byYear[y] || []).map(btxStrip))).map(function (r) {
              return (String(r["רוכש"] || "").trim() || !famName) ? r : Object.assign({}, r, { "רוכש": famName });
            });
            data[y] = { budget: [], income: [], groups: [], splits: [], items: [], transactions: tx };
          });
          finish(null, {
            ok: true, _lite: true,
            rev: (pulse && typeof pulse.n === "number") ? pulse.n : undefined,
            domains: (pulse && pulse.domains && typeof pulse.domains === "object") ? pulse.domains : undefined,
            version: boot.version || "", years: years, currentYear: cur,
            groups: [], notes: {}, settings: settings, data: data,
            txFromFirestore: true, txFsScope: "family", txFsFamily: mine,
            txFsFamilyName: famName,
            txFsOn: true
          });
        }
        CBA.fb.readDoc("appConfig", "boot", function (e1, d) {
          if (e1 || !d || !d.currentYear) return finish(e1 || new Error("no-boot"));
          boot = d; maybe();
        });
        /* הפעימה — בלעדיה פשוט אין נקודת ייחוס (רענון מלא בכל מחזור, וזה זול כאן). */
        CBA.fb.readDoc("appConfig", "rev", function (e2, d) { pulse = (!e2 && d) ? d : null; maybe(); });
        if (!ext || clubExt) {
          CBA.fb.readDoc("residentConfig", "settings", function (e3, d) {
            /* מסמך חסר = השרת עוד לא כתב אותו ⇒ המטען (אחרת הסיסמה הייתה נעלמת בשקט). */
            if (e3 || !d) return finish(e3 || new Error("no-resident-config"));
            settings = {};
            if (d.clubWifi) settings["סיסמת רשת המועדון"] = String(d.clubWifi);
            maybe();
          });
        }
        if (mine) {
          CBA.fb.queryCollection("budgetTx", [["familyId", mine]], function (e4, all) {
            if (e4) return finish(e4);
            rows = all || []; maybe();
          });
        }
      });
    });
  }

  var BOOT_FROM_FIRESTORE = false;

  function bootFromFirestore(done) {
    done = done || function () {};
    if (!(CBA.fb && CBA.fb.readDoc && CBA.fb.ensureDb && CBA.data)) return done(false);
    /* 🔴 `userReady` ולא `authReady` (23.9.26): בכניסה ראשונה במכשיר ההתחברות
       ל-Firebase יוצאת עכשיו במקביל למשיכה (ר' firebaseSignInNow ב-app.js),
       ו-`authReady` היה עונה "אין משתמש" רגע לפני שהיא מסתיימת — והטעינה
       הקרה הייתה מדלגת בדיוק אצל מי שהכי צריך אותה. `userReady` ממתין
       להתחברות שכבר בדרך; בלי התחברות בדרך הוא זהה ל-authReady. */
    (CBA.fb.userReady || CBA.fb.authReady).call(CBA.fb, function (user) {
      if (!user) return done(false);
      CBA.fb.ensureDb(function (err) {
        if (err) return done(false);
        if (CBA.fb.flag && !CBA.fb.flag("bootFromFirestore", BOOT_FROM_FIRESTORE)) return done(false);
        CBA.fb.readDoc("appConfig", "boot", function (e2, boot) {
          if (e2 || !boot || !boot.currentYear) return done(false);
          var y = String(boot.currentYear);
          /* 🔴 `fsYearLoad` מקבל שני ארגומנטים בלבד. את ההרשאה
             הוא גוזר בעצמו — **נקודת הגזירה אחת**. */
          fsYearLoad(y, function (e3, res) {
            if (e3 || !res || !res.data) return done(false);
            /* 🔴🔴 **מסמך שנה בסכמה ישנה אינו נושא `closed`, וזה מסוכן
               דווקא בגלל שהוא נראה תקין.** `doc.closed === true` על
               מסמך schema 1 מחזיר `false` — כלומר שנה **סגורה** היתה
               נצבעת "טיוטה", עם כפתור "סגור תקציב" על מה שכבר סגור.
               ⚠️ זה בדיוק מצב הייצור ברגע הדלקת הדגל, לפני שרץ
                  `budgetSync` הראשון. מוטב לא לצייר מוקדם מאשר
                  לצייר מצב שגוי. מהעדכון הזה השנה הנוכחית נכתבת
                  גם בעבודה השעתית, ולכן זה חלון של דקות. */
            if (res.data.schema !== undefined && Number(res.data.schema) < 2) return done(false);
            /* 🔴 אותו `buildYear` בדיוק כמו כל מסלול אחר. */
            var d = res.data;
            var notesMap = {};
            if (d.notes) notesMap[y] = d.notes;
            var fakeSettings = {};
            fakeSettings["\u05de\u05e6\u05d1 \u05ea\u05e7\u05e6\u05d9\u05d1 " + y] = d.closed ? "\u05e1\u05d2\u05d5\u05e8" : "";
            if (d.baseline) {
              try { fakeSettings["\u05d1\u05e1\u05d9\u05e1 \u05ea\u05e7\u05e6\u05d9\u05d1 " + y] = JSON.stringify(d.baseline); } catch (e4) {}
            }
            var years = {};
            years[y] = buildYear(y, d, fakeSettings, notesMap, true);
            var store = {
              years: years,
              yearList: (boot.years || [y]).slice(),
              currentYear: y,
              /* 🔴 **בלי הגדרות, בכוונה.** מסמך הפתיחה אינו נושא אותן
                 (ר' `bootDoc_` — הן היו דולפות לקבלן החיצוני), ומפה
                 חלקית כאן היתה גרועה יותר מריקה: היא נראית אמיתית.
                 ⚠️ המחיר: סיסמת רשת המועדון אינה מוצגת בשניות
                    הראשונות. המטען ממלא אותה רגע אחר כך. */
              settings: {},
              version: boot.version || "",
              budgetUpdates: [],
              notesLog: [],
              txFsOn: null,
              partial: true
            };
            /* 🔴🔴 **המטען תמיד מנצח — גם כשהוא מקדים אותנו.**
               `apply()` דורס את `CBA.mock.years` במלואו. אם המטען
               כבר חזר בזמן ששתי קריאות Firestore היו באוויר, השמה
               כאן הייתה **מחליפה נתונים מלאים בחלקיים** — העדכונים
               ויומן ההערות היו נמחקים מהמסך. הבדיקה חייבת להיות
               **לפני** `apply`, לא לפני ה-`cb`. */
            if (lastAppliedSeq) return done(false);
            /* (3.10) התנועות שנקראו עכשיו משמשות גם את המטען הראשון (ר' payloadTx)
               — אחרת כל פתיחה הייתה שואלת את Firestore פעמיים על אותן שורות. */
            if (Array.isArray(d.rawRows)) fsTxCache = { y: y, key: "boot", at: Date.now(), rows: d.rawRows };
            done(apply(store));
          });
        });
      });
    });
  }

  function load(cb) {
    var hadCache = false;

    // 1) מטמון מקומי — הצגה מיידית
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        var cached = JSON.parse(raw);
        if (cached && cached.store) {
          apply(cached.store);
          hadCache = true;
          cb(true, { source: "cache" });
        }
      }
    } catch (e) { /* מטמון פגום/לא זמין — פשוט מתעלמים וממשיכים לרשת */ }

    /* 1ב) אין מטמון ⇒ הטעינה הקרה מ-Firestore, **במקביל** למטען.
       ⚠️ רץ רק כשאין מטמון: כשיש מטמון המסך כבר מלא תוך
          270 אלפיות, וקריאה נוספת היתה עולה מכסה בלי לתת כלום. */
    /* (3.10.2026, שלב ד' — אושר ע"י יועד) **גם כשיש מטמון.** עד היום הטעינה
       הקרה מ-Firestore רצה רק בלי מטמון, מתוך הנחה שהמטמון "ממלא את המסך
       תוך 270 אלפיות". אבל app.js (כלל 6.8: לא להציג מספר ישן) **לא מצייר**
       ממטמון — הוא רק מכין את הכותרת ומחכה למטען הטרי. התוצאה שנמדדה (3.10):
       ציור ראשון בדיוק ברגע המטען — 4.4ש' במחשב, 7-9ש' באייפון — בזמן
       שהבית כולו נקרא מ-Firestore ממילא. עכשיו הטעינה הקרה רצה תמיד:
       הבית מצויר תוך ~שנייה מנתוני Firestore החיים (לא מהמטמון הישן), ומסכי
       התקציב נשארים נעולים לכתיבה (`_partial`) עד שהמטען הטרי נוחת.
       ⚠️ אם המטען הטרי הקדים (lastAppliedSeq) — הטעינה הקרה מוותרת מעצמה. */
    /* שלב 2 — לתושב הטעינה הרגילה עצמה כבר מ-Firestore (fetchPayloadFs);
       טעינה קרה נוספת הייתה כפילות של אותן קריאות. */
    if (!liteMode()) bootFromFirestore(function (okFast) {
        /* ⚠️ false = או שלא הצלחנו, או שהמטען הקדים אותנו. */
      if (okFast) cb(true, { source: "firestore-boot" });
    });

    // 2) רענון ברקע מהגיליון
    fetchAndApply(hadCache, cb);
  }

  // רענון תקופתי (2026-08-05, לבקשת יועד — "קצב רענון קצת יותר מהיר"): אותה קריאת
  // רשת בדיוק כמו שלב 2 של load(), בלי לשחזר קודם את המטמון (כבר מוצג על המסך).
  // נקרא כל כמה שניות מ-app.js כשהטאב גלוי, ובכל חזרה לטאב אחרי שהיה ברקע.
  function refresh(cb) { fetchAndApply(true, cb, true); }

  /* ---------- רענון חכם: "האם בכלל השתנה משהו?" (2026-08-19, ממצא 2.3) ----------
     נמדד קודם: 10 משיכות מלאות ב-31 שניות, כ-45KB כל אחת, ~1,160 הרצות של
     Apps Script בכל שעת שימוש פעילה — כשברוב המוחלט של הפעמים שום דבר לא
     השתנה. עכשיו הרענון התקופתי שואל קודם שאלה זולה אחת ("מה מספר הגרסה?",
     ר' bumpRev_ ב-Code.gs), ומושך את המטען המלא רק כשהמספר באמת זז.

     שלוש רשתות ביטחון, בכוונה:
     1. שרת ישן שעוד לא פורסם לא מחזיר rev → revSupported נשאר false והכול
        ממשיך לעבוד בדיוק כמו קודם. אין "מסך שבור" בזמן שבין הדחיפה ל-Deploy.
     2. שינוי שנעשה *ישירות בגיליון* לא מעלה את המונה, ולכן בכל מקרה מתבצעת
        משיכה מלאה אחת לדקה (FULL_EVERY_MS).
     3. כשל ברשת בבדיקה הזולה לא נחשב "אין שינוי" — פשוט מדווח כישלון,
        והמחזור הבא ינסה שוב. */
  var lastRev = null;          // null = עוד לא ידוע
  var lastFullFetch = 0;
  var revSupported = false;    // נדלק רק אחרי שהשרת באמת החזיר rev
  /* ⏱️ 2.10.26 — 60000 → 300000. רשת הביטחון הזו (עריכה ישירה בגיליון שלא
     מעלה מונה) עלתה מטען מלא של 6–9 שניות-שרת **כל דקה** לכל משתמש פעיל,
     בזמן שהדופק מ-Firestore כבר תופס כל שינוי דרך האפליקציה תוך שניות. */
  var FULL_EVERY_MS = 300000;

  /* ---------- מונה לכל תחום (2026-09-08, צעד ב') ----------------------------
     המונה הגלובלי עלה בכל כתיבה, בכל נושא — ולכן תושב ששלח דיווח גינון גרם
     לדפדפן של כל מנהל פתוח למשוך מחדש את *כל* המטען. משיכה מלאה נמדדה
     ב-2-10 שניות (לוח ההפעלות, 8.9.26), והזנב הגיע ל-22.8ש' כששלוש נערמו.

     עכשיו השרת מחזיר מונה לכל תחום (ר' ACTION_DOMAIN ב-Code.gs), ואנחנו
     מושכים מלא רק אם זז תחום שהמטען הראשי באמת תלוי בו.

     ⚠️ PAYLOAD_DOMAINS היא רשימת התחומים שמשנים את doGet הראשי — לא "מה
        שמעניין אותנו". היא נגזרה ממעבר על *כל* הפונקציות שכותבות לטאבי
        תקציב/הכנסות/תנועות/קבוצות/פיצול/פירוט/הערות. גינון, מועדון, מכון,
        ועד, שירותים ותושבים נמשכים ב-endpoints נפרדים ולכן אינם כאן.
     ⚠️ 'other' נמצא ברשימה **בכוונה**: כל פעולה שלא מופתה בשרת נופלת לשם,
        וכך פעולה חדשה שמישהו יוסיף ולא ירשום תגרום למשיכה מיותרת — ולא
        לנתון ישן על המסך. זו טעות לכיוון הבטוח.
     ⚠️ שרת ישן שלא מחזיר domains נופל אוטומטית להשוואת המונה הגלובלי,
        כלומר בדיוק ההתנהגות של אתמול. אין "מסך שבור" בין דחיפה ל-Deploy. */
  var PAYLOAD_DOMAINS = ["budget", "other"];
  var lastDomains = null;      // null = השרת עוד לא דיווח מונים לפי תחום

  /* ==========================================================================
   *  🔴🔴 **איזה תחומים זזו** — ולא רק "האם המטען הראשי זז"
   * --------------------------------------------------------------------------
   *  עד היום הלקוח שאל **שאלה אחת**: האם זז תחום שהמטען
   *  הראשי תלוי בו (`PAYLOAD_DOMAINS`). כל השאר — גינון, מועדון,
   *  תושבים, שירותים, מכון — נענו ב"לא השתנה כלום".
   *
   *  🔴 **וזה היה באג אמיתי שיועד ראה במו עיניו** (16.9.2026):
   *  מחק משימות גינון בנייד, ובמחשב הן נשארו עד רענון ידני.
   *  מסך משימות הגינון טוען את עצמו כשנכנסים אליו ושומר את
   *  השורות אצלו — ואף אחד לא אמר לו שהן התיישנו.
   *  אותו באג היה בכל מסך שטוען לעצמו, לא רק בגינון.
   *
   *  ⚠️ `null` = **אין מידע**, וזה שונה מ-`[]` שהוא "לא זז כלום".
   *     שרת ישן שאינו מחזיר `domains`, או נקודת ייחוס שעוד לא
   *     נקבעה — אסור שייחשבו כ"שקט", כי אז מסך לעולם לא יתרענן.
   * ======================================================================== */
  function domainsMovedList(now) {
    if (!now || typeof now !== "object" || !lastDomains) return null;
    var out = [];
    Object.keys(now).forEach(function (k) {
      if ((now[k] || 0) !== (lastDomains[k] || 0)) out.push(k);
    });
    return out;
  }

  function payloadDomainsMoved(now) {
    if (!lastDomains || !now) return true;        // אין מול מה להשוות — לא מנחשים
    for (var i = 0; i < PAYLOAD_DOMAINS.length; i++) {
      var d = PAYLOAD_DOMAINS[i];
      if ((now[d] || 0) !== (lastDomains[d] || 0)) return true;
    }
    return false;
  }

  /* 🔴 **ההכרעה שאחרי "מה מספר הגרסה?" — נקודה אחת.**
     שני צרכנים: הסקר (ששואל את Apps Script) והפעימה החיה
     (שמקבלת את אותם מונים מ-Firestore). שתי הכרעות מקבילות
     היו נפרדות בשקט בשינוי הראשון — ר' "כלל הסטייה הגלויה". */
  function applyRev(data, cb) {
    if (!data || typeof data.rev !== "number") { revSupported = false; refresh(cb); return; }
    /* 🔴 נגזר **לפני** ש-`lastDomains` מתעדכן בכל אחד מהמסלולים. */
    var moved = domainsMovedList(data.domains);
    if (data.rev === lastRev) { cb(true, { source: "unchanged", moved: moved }); return; }
    /* המונה הגלובלי זז. השאלה היחידה שנשארה: האם זה נגע במטען הראשי?
       אם השרת החזיר מונים לפי תחום ואף תחום רלוונטי לא זז — מעדכנים
       את נקודת הייחוס ולא מושכים כלום. */
    if (data.domains && lastDomains && !payloadDomainsMoved(data.domains)) {
      lastRev = data.rev;
      lastDomains = data.domains;
      /* 🔴 המטען הראשי לא השתנה — אבל **תחום אחר כן**,
         והמסך שפתוח עלול להיות תלוי בו. זה הרגע שעד
         היום נבלע בשקט. */
      cb(true, { source: "unchanged", moved: moved });
      return;
    }
    refresh(cb);
  }

  /* ==========================================================================
   *  🔴 **הפעימה החיה** — אותה הכרעה, בלי הקריאה   (צעד 10)
   * --------------------------------------------------------------------------
   *  מקבלת את תוכן `appConfig/rev` מ-Firestore ומחליקה אותו לצורת
   *  התשובה של `?action=rev`. כך המסלול שמכאן ואילך זהה
   *  לחלוטין, והפעימה אינה מסלול שני אלא רק **מקור אחר
   *  לאותם מונים**.
   *
   *  ⚠️ `lastRev === null` = הטעינה הראשונה עדיין באוויר — **מתעלמים.**
   *     ההודעה הראשונה מ-`onSnapshot` מגיעה מיד עם המצב הנוכחי,
   *     ובלי השער הזה היינו מושכים מטען מלא שני בכל טעינת עמוד.
   *  ⚠️ מסמך חסר (הפעימה טרם נכתבה אף פעם) אינו שגיאה — פשוט
   *     אין מה לעשות. הדופק האיטי מכסה את החלון הזה.
   * ======================================================================== */
  function applyPulse(doc, cb) {
    cb = cb || function () {};
    if (!doc || typeof doc.n !== "number") { cb(true, { source: "unchanged" }); return; }
    if (lastRev === null) { cb(true, { source: "unchanged" }); return; }
    applyRev({ rev: doc.n, domains: doc.domains }, cb);
  }

  function refreshIfChanged(cb) {
    if (fullFetchInFlight) { cb(true, { source: "in-flight" }); return; }   /* ר' fullFetchInFlight */
    if (!revSupported || lastRev === null || (Date.now() - lastFullFetch) > FULL_EVERY_MS) {
      refresh(cb);
      return;
    }
    /* שלב 2 — תושב: "האם משהו זז?" מהפעימה ב-Firestore, לא מ-Apps Script. */
    if (liteMode()) {
      CBA.fb.readDoc("appConfig", "rev", function (e, d) {
        if (e || !d || typeof d.n !== "number") return refresh(cb);
        applyRev({ rev: d.n, domains: d.domains }, cb);
      });
      return;
    }
    fetch(API_URL + "?action=rev")
      .then(function (r) { return r.json(); })
      .then(function (data) { applyRev(data, cb); })
      .catch(function () { cb(false, { source: "rev-failed" }); });
  }

  /* ============================================================================
   *  רענון מיד אחרי שכתיבה הסתיימה (2026-09-08)
   * ----------------------------------------------------------------------------
   *  עד היום **לא היה שום רענון אחרי שמירה** — הסקר התקופתי היה הדרך היחידה
   *  שבה האמת של השרת (מזהה שנוצר, נוסחאות ביצוע/יתרה שחושבו מחדש) חוזרת
   *  למסך. זו הסיבה האמיתית שהסקר היה חייב להיות כל 3 שניות.
   *
   *  עכשיו כל כתיבה מוצלחת יורה `cba:write-settled`, ו-app.js מגיב בהרצת
   *  מחזור הסקר הרגיל — כלומר בדיוק אותה לוגיקה, עם כל ההגנות שכבר קיימות
   *  (isDirty, userIsEditingMain, טביעת אצבע), רק בלי לחכות לטיק הבא.
   *  זה מה שמאפשר להוריד את קצב הסקר: הפעולות שלך מתעדכנות מיד, והסקר
   *  נשאר רק בשביל לראות מה *אחרים* עשו.
   *
   *  ⚠️ מקובץ (debounce): שמירה עם debounce של 700ms שולחת כמה כתיבות
   *     ברצף — בלי הקיבוץ היינו מקבלים רענון מלא על כל אחת מהן.
   *  ⚠️ ממתין ל-inFlightWrites===0: רענון בזמן שכתיבה עוד באוויר היה נדחה
   *     ממילא ע"י isDirty, ורק מבזבז בקשה.
   * ========================================================================== */
  var WRITE_SETTLED_MS = 900;
  var writeSettledTimer = null;
  function scheduleWriteSettled() {
    if (writeSettledTimer) clearTimeout(writeSettledTimer);
    writeSettledTimer = setTimeout(function () {
      writeSettledTimer = null;
      if (inFlightWrites > 0) { scheduleWriteSettled(); return; }   // עוד כותבים — ננסה שוב
      try { window.dispatchEvent(new CustomEvent("cba:write-settled")); } catch (e) { /* דפדפן ישן */ }
    }, WRITE_SETTLED_MS);
  }

  // ניקוי המטמון (למשל בעת יציאה/החלפת משתמש)
  function clearCache() {
    dropTxCache();
    try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
    /* ⏱️ 2.10.26 — מטמוני העלייה החדשים (ספריית שמות, פערי פרופיל, רישום Firebase)
       יורדים יחד עם מטמון המטען ביציאה — כדי שמכשיר משותף לא ישאיר נתוני משתמש קודם. */
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k === "cba_dir_v1" || k === "cba_fblink_v1" || k.indexOf("cba_prof_gaps_v1:") === 0) localStorage.removeItem(k);
      });
    } catch (e) {}
  }

  /* כתיבה לגיליון (2026-08-18 — שוכתב, ממצא 4.1 בדו"ח הבדיקה).
     קודם זה עבד ב-mode:"no-cors" ("שגר ושכח"): הבקשה יוצאת, אבל הדפדפן לא
     נותן לקרוא את התשובה — לא את הסטטוס ולא את גוף ההודעה — ולכן הקוד הניח
     הצלחה תמיד. נמדד בבדיקה: השרת החזיר 500 עם {"ok":false,"error":"אין
     הרשאה"} והאפליקציה הציגה "נשמר ✓" בירוק. המשמעות: מושב שפג, Apps Script
     שלא פורסם, או הרשאה שהשתנתה בגיליון — כולם נראים בדיוק כמו שמירה מוצלחת,
     והנתון פשוט לא נמצא בגיליון.
     עכשיו זו אותה בקשה בדיוק, רק בלי no-cors — כלומר בדיוק הצורה של postRead
     למטה, שכבר מוכחת בייצור מאז 2026-08-06 (העלאת קבלות, עץ הוועד, עריכת
     תושבים כולם עוברים בה ומקבלים תשובה אמיתית). Content-Type הוא text/plain
     ("בקשה פשוטה") ולכן אין preflight ואין בעיית CORS.
     חשוב: אם הבקשה נכשלת ברמת הרשת/CORS, זה ייראה עכשיו כשגיאה גלויה במקום
     כ"הצלחה" שקטה — וזה בכוונה. עדיף שיועד יראה "בעיית שמירה" מאשר שיאמין
     שנשמר משהו שלא נשמר. */
  /* גל 1 — כתיבה בזמן שהמושב בדרך (צוות אדום H2, 3.10.26):
     1. מסומנת "שומר…" מיד — אחרת isDirty() שקרי ורענון רקע דורס את העריכה.
     2. בעזיבת דף אי אפשר לחכות — הכתיבה נכנסת לתור ותישלח בפתיחה הבאה.
     3. 🔴 לעולם לא שולחים כתיבה בלי מושב: השרת היה עונה "אין הרשאה", וזו
        "תשובה" — כתיבה מהתור הייתה נמחקת ממנו לתמיד. במקום זה — חזרה לתור. */
  function push(action, payload, cb, _retryAttempt) {
    if (authSession() || !(window.CBA && typeof CBA.sessionReady === "function")) return pushNow(action, payload, cb, _retryAttempt);
    if (unloading) { enqueueWrite(action, payload, _retryAttempt || 0); return; }
    var key = "net:session:" + (++busySeq);
    markDirty(key, "שומר…");
    CBA.sessionReady(function (sess) {
      clearDirty(key);
      if (!sess && !authSession()) {
        enqueueWrite(action, payload, _retryAttempt || 0);
        lastWriteHadError = true;
        noteFail(action, "אין עדיין חיבור לשרת — השינוי נשמר אצלכם וננסה שוב.");
        notifyDirtyChange();
        if (cb) { try { cb({ ok: false, error: "אין מושב פעיל — השינוי נשמר וננסה שוב." }); } catch (e) {} }
        return;
      }
      pushNow(action, payload, cb, _retryAttempt);
    });
  }
  function pushNow(action, payload, cb, _retryAttempt) {
    // inFlightWrites++ עכשיו (לא רק בקריאות המפורשות ל-markDirty) — כדי שכל
    // כתיבה, מכל מסך, תחסום רענון רקע אוטומטית עד שהיא תיגמר (ר' isDirty למעלה),
    // ותפעיל את חיווי "שומר…" הגלובלי מיד (notifyDirtyChange).
    inFlightWrites++;
    lastWriteStartedAt = Date.now();
    notifyDirtyChange();

    /* ========================================================================
     *  תקרת זמן לכתיבה        (2026-09-17, ממצא 01 בצוות האדום)
     * ------------------------------------------------------------------------
     *  🔴 הבאג החמור ביותר שנמצא בסבב של 17.9. ל-fetch של GET יש
     *  GET_TIMEOUT_MS=30000, ול-postReadProgress יש xhr.timeout=90000 —
     *  ולמסלול הכתיבה המרכזי **לא היה שום גבול**.
     *
     *  כש-Apps Script בהתעוררות קרה, הלשונית מושהית, או הרשת נופלת באמצע —
     *  ה-Promise פשוט לא נפתר לעולם. inFlightWrites לא יורד, isDirty() נשאר
     *  אמת לנצח, ו-apply() מסרב להחיל **כל רענון רקע**. מאותו רגע האפליקציה
     *  מפסיקה לקלוט נתונים חדשים לגמרי, עד רענון עמוד — וזה מה שגרם לכך
     *  שהגזבר לא ראה בקשת החזר שהוגשה דקות קודם.
     *
     *  העדות בשטח: isDirty()===true בזמן ש-pendingCount()===0 — כי תור
     *  הניסיונות החוזרים מתמלא רק ב-catch, וה-catch לא רץ.
     *
     *  60 שניות ולא פחות: doPost נמדד בייצור עד 13.6 שניות, ושליחת דיווח
     *  גינון עד ~38. תקרה נמוכה מדי תנפץ שמירות אמיתיות.
     *
     *  נפילה לאחור: הדגל writeWatchdog מכבה את התקרה ואת השומר בלי דיפלוי,
     *  ממסך "מצב המערכת".
     * ====================================================================== */
    var released = false;
    var pushTimer = null;
    function releaseWrite() {
      if (released) return false;
      released = true;
      if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
      inFlightWrites = Math.max(0, inFlightWrites - 1);
      return true;
    }
    if (watchdogOn()) {
      pushTimer = setTimeout(function () {
        if (!releaseWrite()) return;
        if (seqCounter > writeFloor) writeFloor = seqCounter;
        lastWriteHadError = true;
        /* לתור ולא לפח: אנחנו לא יודעים אם השרת כתב או לא. אם התשובה
           תגיע באיחור, dequeueWrite למטה יסיר את הרשומה מעצמו. */
        enqueueWrite(action, payload, _retryAttempt || 0);
        noteFail(action, "השמירה לא קיבלה תשובה מהשרת בתוך דקה. השינוי נשמר אצלכם וננסה שוב.");
        notifyDirtyChange();
        try { if (window.CBA && CBA.diag) CBA.diag.log("כתיבה עברה את תקרת הזמן (" + action + ")"); } catch (e) {}
      }, PUSH_TIMEOUT_MS);
    }

    var body = Object.assign({ action: action, session: authSession() }, payload || {});
    var opts = {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body)
    };
    // ר' ההסבר ליד unloading למעלה — רק במסלול עזיבת הדף
    if (unloading) opts.keepalive = true;
    fetch(API_URL, opts)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        releaseWrite();
        // ברגע שכתיבה הסתיימה — כל בקשת GET שנשלחה *לפני* הרגע הזה עלולה
        // לשקף מצב ישן מלפני השמירה, גם אם התשובה שלה עוד לא חזרה. מסמנים
        // את הרף הזה כדי שתשובה כזו, כשתחזור, תידחה כ"ישנה" (ר' fetchAndApply).
        if (seqCounter > writeFloor) writeFloor = seqCounter;
        var res = withAuthNote(data || {});
        // השרת ענה, אבל ענה "לא הצלחתי" — זו שמירה שנכשלה לכל דבר. מסמנים
        // כשגיאה כדי שהחיווי בכותרת יציג "בעיית שמירה" ולא "נשמר ✓".
        if (!res || res.ok !== true) {
          lastWriteHadError = true;
          noteFail(action, (res && res.error) ? String(res.error) : "השרת דחה את השמירה");
          console.error("[CBA] השרת דחה את השמירה:", action, res && res.error);
        }
        // הצליח (או לפחות הגיע לשרת וקיבל תשובה) — אין יותר מה לנסות שוב
        // על אותה משבצת, גם אם התשובה הייתה "לא הצלחתי": שמירה שנדחתה
        // לוגית לא תתקבל בניסיון חוזר, ואסור שתישאר תקועה בתור לנצח.
        dequeueWrite(action, payload);
        if (res && res.ok === true) retryPending(false);   // הרשת חזרה — הזדמנות טובה לנסות את השאר
        if (res && res.ok === true) scheduleWriteSettled();
        notifyDirtyChange();
        if (cb) cb(res && typeof res === "object" ? res : { ok: false, error: "תשובה לא תקינה מהשרת" });
      })
      .catch(function (err) {
        releaseWrite();
        if (seqCounter > writeFloor) writeFloor = seqCounter;
        lastWriteHadError = true;
        // כשל רשת (ולא דחייה של השרת) — זה בדיוק המקרה שבו ניסיון חוזר הגיוני.
        enqueueWrite(action, payload, _retryAttempt || 0);
        noteFail(action, RETRYABLE[action]
          ? "לא הצלחנו להגיע לשרת. השינוי נשמר אצלכם וננסה לשלוח אותו שוב אוטומטית."
          : "לא הצלחנו להגיע לשרת. בדקו את החיבור לאינטרנט ונסו לשמור שוב.");
        notifyDirtyChange();
        console.error("[CBA] כתיבה נכשלה:", err);
        if (cb) cb({ ok: false, error: String(err) });
      });
  }

  // האם מחוברים לגיליון (ולא נתוני דמו)
  function isConnected() { return CBA.mock && CBA.mock._source === "sheets"; }

  // קריאה עם תשובה קריאה (GET רגיל, לא no-cors) — בשביל פעולות שחייבות לדעת מיד
  // אם הצליחו (למשל login, ובשלב 8: תפוסת יומן + יצירת שריון). params -> querystring.
  // מצרפת את המושב החתום אוטומטית (כמו push) — פעולות שדורשות הרשאה בודקות
  // אותו בשרת דרך authorize_. (2026-08-24: מסלול "סיסמת מנהל" בוטל לגמרי.)
  /* ⚠️ תקציב זמן (2026-09-08). עד היום ל-fetch כאן לא היה שום גבול: כשהבקשה
     נתקעה — Apps Script בהתעוררות קרה, רשת סלולרית שנפלה, טאב שהושהה וחזר —
     ה-Promise פשוט לא נפתר לעולם, ה-callback לא נקרא, והמסך נשאר בשלד טעינה
     **בלי שום סימן שמשהו לא בסדר**. זה בדיוק מה שיועד תיאר: "לפעמים הטעינה
     לא נגמרת ואין שום סימן לזה".
     30 שניות ולא פחות: התעוררות קרה של Apps Script לוקחת בקלות 10-15.
     timedOut מוחזר בנפרד מ-error כדי שמסך יוכל להציע "נסה שוב" במקום
     להציג שגיאה גנרית — כישלון זמני ותקלה אמיתית דורשים תגובה שונה. */
  var GET_TIMEOUT_MS = 30000;
  /* ============================================================================
   *  איחוד בקשות זהות שכבר בדרך (2026-09-09)
   * ----------------------------------------------------------------------------
   *  נמדד חי על הייצור: טעינה אחת של עמוד הבית שלחה **9 בקשות**, ושלוש מהן
   *  היו `myClubReservations` — אותה בקשה בדיוק, כי המסך מצייר את עצמו כמה
   *  פעמים באתחול (ניתוב -> sheetsLoadHandler -> רענון שקט) ולכל ציור אין שום
   *  דרך לדעת שהבקשה כבר באוויר.
   *
   *  ל-Apps Script יש מחיר קבוע לכל הפעלה (~0.5ש') והפעלות מקבילות של אותו
   *  משתמש נלחמות על אותו תור — כלומר בקשה כפולה לא רק מבזבזת, היא **מאטה
   *  את כל השאר**. באותה מדידה `profileChanges` לקחה 13.8 שניות, כמעט הכול
   *  המתנה בתור.
   *
   *  הפתרון כאן הוא הצנוע ביותר שסוגר את זה: אם בקשה **זהה לחלוטין** כבר
   *  בדרך — לא שולחים שנייה, אלא מצרפים את ה-callback לראשונה. שתיהן יקבלו
   *  את אותה תשובה, באותו רגע.
   *
   *  ⚠️ **זה איחוד, לא מטמון.** אין כאן שמירה של תשובות ואין TTL: ברגע
   *     שהבקשה חוזרת המפתח נמחק, והבקשה הבאה יוצאת לרשת כרגיל. לכן אי אפשר
   *     לקבל כאן נתון ישן — וזו הסיבה שנבחר דווקא הדפוס הזה ולא מטמון קצר,
   *     אחרי מה שקרה היום עם מטמון השרת.
   *  ⚠️ המפתח הוא ה-query המלא (כולל ה-session), כך ששני משתמשים או שתי
   *     פעולות שונות לעולם לא יתאחדו בטעות.
   *  ⚠️ כל callback עטוף ב-try: אחד שזורק לא ימנע מהשאר לקבל את התשובה. */
  var inFlightGets = {};

  function get() { var a = arguments; withSession(function () { getNow.apply(null, a); }); }
  function getNow(params, cb) {
    var body = Object.assign({ session: authSession() }, params || {});
    var qs = Object.keys(body).map(function (k) {
      return encodeURIComponent(k) + "=" + encodeURIComponent(body[k] == null ? "" : body[k]);
    }).join("&");

    if (inFlightGets[qs]) { inFlightGets[qs].push(cb); return; }
    inFlightGets[qs] = [cb];
    function settle(res) {
      var waiting = inFlightGets[qs] || [];
      delete inFlightGets[qs];
      for (var i = 0; i < waiting.length; i++) {
        try { if (waiting[i]) waiting[i](res); } catch (e) { /* callback אחד לא מפיל את השאר */ }
      }
    }

    var done = false;
    var ctl = (typeof AbortController !== "undefined") ? new AbortController() : null;
    var timer = setTimeout(function () {
      if (done) return;
      done = true;
      if (ctl) { try { ctl.abort(); } catch (e) {} }
      settle({ ok: false, timedOut: true, error: "הבקשה לא חזרה בזמן. בדקו את החיבור ונסו שוב." });
    }, GET_TIMEOUT_MS);

    fetch(API_URL + "?" + qs, ctl ? { signal: ctl.signal } : undefined)
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (done) return;                 // כבר דיווחנו על תקיעה — לא קוראים ל-cb פעמיים
        done = true; clearTimeout(timer);
        settle(withAuthNote(data));
      })
      .catch(function (err) {
        if (done) return;                 // abort שלנו — הודעת התקיעה כבר יצאה
        done = true; clearTimeout(timer);
        settle({ ok: false, error: String(err) });
      });
  }

  // כתיבה (doPost) עם תשובה קריאה — בשביל פעולות שחייבות לדעת מיד אם הצליחו ולקבל
  // ערך חזרה (סעיף 4, 2026-08-06: העלאת/מחיקת קובץ קבלה — צריך את קישור הקובץ
  // החדש בחזרה כדי לעדכן את התצוגה מיד). בניגוד ל-push, בלי mode:"no-cors" —
  // אושר ידנית (2026-08-06) ש-fetch רגיל ל-Apps Script /exec מהמקור של האתר עצמו
  // (github.io) כן מחזיר תשובה קריאה כשה-Content-Type הוא "simple" (text/plain,
  // כמו כאן) שלא מפעיל preflight. body יכול להיות גדול (קובץ Base64) — POST, לא GET.
  /* --- חיווי עסוק אוטומטי לכתיבות postRead (2026-08-20) ---
     יועד: "הטעינה בזמן שליחת הבקשה לא מספיק ברורה. צריך שזה יהיה גם המצב
     מערכת בצד שמאל". הסיבה שזה לא קרה: push() מעלה inFlightWrites ולכן מדליק
     את חיווי הכותרת אוטומטית, אבל postRead/postReadProgress — שדרכם עוברות
     *כל* הכתיבות החדשות (מכון כושר, שירותים, תושבים, קבלות) — לא עשו את זה
     כלל. במקום להוסיף markDirty ידני בכל אחד מעשרות אתרי הקריאה (ולשכוח
     חצי מהם), הסימון יושב כאן, במקום אחד שכולם כבר עוברים בו.
     התוויות: פעולה שהיא לא "שמירה" קלאסית מקבלת ניסוח משלה, כדי שהחיווי
     יגיד את האמת ("סורק…" ולא "שומר…"). */
  var BUSY_LABELS = {
    submitReceipt: "שולח…", uploadReceiptFile: "מעלה קובץ…", deleteReceiptFile: "מוחק קובץ…",
    scanReceipt: "סורק…", scanServiceDoc: "סורק…", scanGymPayment: "סורק…",
    exportResidents: "מייצא…",
    submitGymApplication: "שולח בקשה…", reportGymPayment: "שולח דיווח…",
    requestGymDeclaration: "שולח מייל…", notifyServiceUpdate: "שולח מיילים…",
    createGymMembership: "מקים מנוי…", renewGymMembership: "מחדש…",
    confirmGymPayment: "מפעיל מנוי…", recordGymPayment: "מפעיל מנוי…", activateGymManual: "מפעיל מנוי…", updateGymPayment: "מעדכן תשלום…", voidGymPayment: "מבטל תשלום…",
    extendGymMembership: "מאריך…", updateGymMembership: "מעדכן…"
  };
  var busySeq = 0;
  function beginBusy(action) {
    var key = "net:" + action + ":" + (++busySeq);
    markDirty(key, BUSY_LABELS[action] || "שומר…");
    return function endBusy() { clearDirty(key); };
  }

  function postRead() { var a = arguments; withSession(function () { postReadNow.apply(null, a); }); }
  function postReadNow(action, payload, cb) {
    var body = Object.assign({ action: action, session: authSession() }, payload || {});
    var endBusy = beginBusy(action);
    fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(body)
    })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        bumpWriteFloor();
        var res = withAuthNote(data);
        if (!res || res.ok !== true) {
          lastWriteHadError = true;
          noteFail(action, (res && res.error) ? String(res.error) : "השרת דחה את הפעולה");
        }
        endBusy();
        if (cb) cb(res);
      })
      .catch(function (err) {
        bumpWriteFloor();
        lastWriteHadError = true;
        noteFail(action, "לא הצלחנו להגיע לשרת");
        endBusy();
        if (cb) cb({ ok: false, error: String(err) });
      });
  }

  /* ENG1 (גל 14, 1.10.26) — בקשה "שקטה" לשרת, להצעות AI ברקע (aiExtract).
     כמו postRead, אבל **בלי** חיווי "שומר…" הכללי, בלי הודעת "הפעולה נכשלה"
     ובלי bumpWriteFloor: זו לא כתיבה, וכישלון שלה רק אומר "אין הצעה" —
     המסך שקרא לה מחליט מה להראות. */
  function postQuiet() { var a = arguments; withSession(function () { postQuietNow.apply(null, a); }); }
  function postQuietNow(action, payload, cb) {
    var body = Object.assign({ action: action, session: authSession() }, payload || {});
    fetch(API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json(); })
      .then(function (data) { if (cb) cb(withAuthNote(data)); })
      .catch(function (err) { if (cb) cb({ ok: false, error: String(err) }); });
  }

  // כמו postRead, אבל דרך XMLHttpRequest כדי לחשוף אחוז התקדמות אמיתי של
  // ההעלאה (fetch לא חושף התקדמות של גוף הבקשה בדפדפנים הנפוצים). מיועד
  // לבקשות עם קובץ Base64 גדול (למשל submitReceipt) שבהן ההעלאה בפועל יכולה
  // לקחת כמה שניות ברשת סלולרית, והמשתמש צריך לראות שזה באמת מתקדם.
  // 2026-08-08: אותה בקשה "פשוטה" (text/plain, בלי preflight) שכבר הוכחה
  // כעובדת עם postRead (תשובה קריאה, בלי no-cors) — אז אין סיבה ש-XHR
  // יתנהג אחרת; ה-CORS נבדק על הדפדפן לפי כותרות התשובה, לא לפי מנגנון
  // הבקשה (fetch מול XHR). onProgress(percent) נקרא במהלך השליחה;
  // cb(res) נקרא רק אחרי שהתשובה האמיתית מהשרת התקבלה ונפענחה — לא לפני.
  function postReadProgress() { var a = arguments; withSession(function () { postReadProgressNow.apply(null, a); }); }
  function postReadProgressNow(action, payload, onProgress, cb) {
    var body = Object.assign({ action: action, session: authSession() }, payload || {});
    var endBusy = beginBusy(action);
    var xhr = new XMLHttpRequest();
    xhr.open("POST", API_URL, true);
    xhr.setRequestHeader("Content-Type", "text/plain;charset=utf-8");

    // הגנה מפני עזיבת הדף באמצע שליחה (נמצא בסימולציה חיה, 2026-08-10 — באג
    // אמיתי: submitReceipt "נעלם" בלי כתיבה לגיליון ובלי שום הודעת שגיאה אם
    // המשתמש עוזב את הדף ~3 שניות אחרי הלחיצה על שליחה, לפני שהתשובה מהשרת
    // חוזרת). לבקשות מהסוג הזה יש קובץ Base64 גדול + כתיבה בשרת שיכולה לקחת
    // 7-10 שניות; אם המשתמש סוגר/מרענן/חוזר-אחורה מהדף באמצע, הדפדפן מבטל את
    // הבקשה שבדרך — היא פשוט "נעלמת" בלי שהשרת כתב אותה ובלי שהמשתמש ידע.
    // beforeunload הוא המנגנון הסטנדרטי בדפדפנים למניעת אובדן מידע כזה: הוא
    // מציג את דיאלוג "לעזוב את האתר? השינויים שביצעת עלולים לא להישמר" המובנה
    // של הדפדפן (אי אפשר להתאים אישית את הטקסט — זו מגבלת אבטחה של כל
    // הדפדפנים, לא משהו לתקן אצלנו). לא נוגע בניווט הפנימי בין מסכי ה-SPA
    // (showScreen/CBA.navigate) — שם זו לא עזיבת דף אמיתית, הבקשה ממשיכה
    // לרוץ ברקע כרגיל ומגיעה ל-cb בהצלחה גם אם המסך הנראה כבר השתנה.
    function onBeforeUnload(e) {
      e.preventDefault();
      e.returnValue = "";
      return "";
    }
    /* (2026-09-17, ממצא 01) נרשם דרך addUnloadGuard כדי שהשומר יוכל להסיר
       אותו אם משום מה אף אחד ממטפלי ה-XHR לא רץ. מאזין יתום כזה חוסם כל
       ניווט ורענון בדיאלוג "Leave site?" של הדפדפן, בלי שום דרך להבין למה. */
    addUnloadGuard(onBeforeUnload);
    function clearUnloadGuard() { removeUnloadGuard(onBeforeUnload); }

    /* ============================================================================
     *  ⛔ אסור לרשום מאזין על xhr.upload — הוא שובר את הבקשה לגמרי
     * ----------------------------------------------------------------------------
     *  כאן ישבה שורה שרשמה xhr.upload.onprogress כדי לקבל אחוזי העלאה
     *  אמיתיים. היא נראית תמימה והיא **הורגת את הבקשה מול Apps Script**.
     *
     *  למה: לפי תקן ה-CORS, עצם קיומו של מאזין כלשהו על XMLHttpRequestUpload
     *  מוציא את הבקשה מהגדרת "בקשה פשוטה". הדפדפן שולח לפניה בקשת
     *  preflight מסוג OPTIONS — ו-Apps Script **אינו יודע לענות ל-OPTIONS
     *  בכלל** (אין doOptions ב-Web App). ה-preflight נכשל, והבקשה האמיתית
     *  לא נשלחת. התוצאה בצד המשתמש: onerror ⇐ "שגיאת רשת".
     *
     *  נמדד ממקור חיצוני (14.9.2026), אותה בקשה בדיוק, שלוש פעמים כל אחת:
     *      fetch רגיל .................. 200 ✓
     *      XHR בלי מאזין .............. 200 ✓ (×3)
     *      XHR עם xhr.upload.onprogress  ONERROR אחרי ~300ms ✗ (×3)
     *      OPTIONS ל-/exec ............ Failed to fetch
     *
     *  ⚠️ **בדיקה מתוך דף ב-script.google.com לא תתפוס את זה** — שם הבקשה
     *     היא same-origin, אין CORS ואין preflight, והכול "עובד". חייבים
     *     לבדוק ממקור חיצוני.
     *
     *  המחיר: אין אחוזי העלאה אמיתיים, וזו מגבלה של Apps Script שאי אפשר
     *  לעקוף מבפנים. מסכי השליחה מציגים במקום זה חיווי לפי זמן שחלף,
     *  בלי להמציא מספרים. onProgress עדיין נקרא עם 100 כשהתשובה חוזרת,
     *  כדי שמסלול הסיום של הקוראים הקיימים לא ישתנה.
     * ========================================================================== */
    function failBusy(msg) {
      lastWriteHadError = true;
      noteFail(action, msg);
      endBusy();
    }
    xhr.onload = function () {
      clearUnloadGuard();
      bumpWriteFloor();
      if (typeof onProgress === "function") onProgress(100);
      var data;
      try { data = JSON.parse(xhr.responseText); }
      catch (e) { failBusy("תשובה לא תקינה מהשרת"); if (cb) cb({ ok: false, error: "תשובה לא תקינה מהשרת" }); return; }
      var res = withAuthNote(data);
      if (!res || res.ok !== true) {
        lastWriteHadError = true;
        lastWriteErrorMsg = (res && res.error) ? String(res.error) : "השרת דחה את הפעולה";
      }
      endBusy();
      if (cb) cb(res);
    };
    xhr.onerror = function () {
      clearUnloadGuard();
      bumpWriteFloor();
      failBusy("שגיאת רשת בשליחה. בדקו את החיבור ונסו שוב.");
      if (cb) cb({ ok: false, error: "שגיאת רשת" });
    };
    /* ⚠️ xhr.ontimeout היה מוגדר כאן מאז ומעולם, אבל xhr.timeout **מעולם לא
       נקבע** — וברירת המחדל של XHR היא 0, כלומר בלי הגבלה. המטפל היה קוד מת,
       וכתיבה תקועה נשארה תקועה עם חיווי "שומר" לנצח. 90 שניות ולא פחות: דרך
       postRead עוברות גם העלאות קבצים (קבלות, תמונות ביצוע). */
    xhr.timeout = 90000;
    xhr.ontimeout = function () {
      clearUnloadGuard();
      bumpWriteFloor();
      failBusy("תם הזמן הקצוב — נסו שוב.");
      if (cb) cb({ ok: false, error: "תם הזמן הקצוב — נסו שוב" });
    };
    xhr.send(JSON.stringify(body));
  }

  // refresh נשכח מהייצוא (התגלה 2026-08-07 בבדיקת הרשאות): app.js קורא ל-
  // CBA.sheets.refresh במחזור הרענון התקופתי, וזה נכשל בשקט — כלומר הנתונים
  // לא התרעננו מעצמם כלל, רק ברענון עמוד.
  /* ============================================================================
   *  loadYear — משיכת שנת תקציב בודדת לפי דרישה   (2026-09-14, שלב ב2)
   * ----------------------------------------------------------------------------
   *  היום זה קוד רדום: המטען הראשי עדיין מחזיר את כל השנים, ולכן
   *  `yearLoaded()` תמיד מחזירה true ואף קריאה לא יוצאת. הוא נכתב **לפני**
   *  שהשרת יפסיק לשלוח שנים ישנות, כי הסדר ההפוך שובר לקוח מקושח שיושב
   *  במטמון וייתקל בשנה שהוא לא יודע להביא.
   *
   *  cb(ok, err). כישלון אינו זורק — הקורא מחליט מה להציג.
   * ========================================================================== */
  /* ==========================================================================
   *  שני היומנים לפי דרישה   (2026-09-16, פעולה 4)
   * --------------------------------------------------------------------------
   *  "עדכוני תקציב" ו"יומן הערות" ירדו מהמטען הראשי — שני
   *  מסכים צורכים אותם, והם גדלים לנצח. נמשכים פעם אחת לכל
   *  טעינה, כשהמסך שמציג אותם נפתח.
   *
   *  cb(ok). כישלון אינו זורק — המסך פשוט מציג את מה שיש לו
   *  וינסה שוב בפעם הבאה.
   *  ⚠️ **המיפוי הוא אותן שתי הפונקציות שהמטען הראשי משתמש בהן.**
   * ========================================================================== */
  function loadBudgetLogs(cb) {
    cb = cb || function () {};
    get({ action: "budgetLogs" }, function (res) {
      if (!res || res.ok !== true) return cb(false, (res && res.error) || "");
      CBA.mock.budgetUpdates = mapUpdates(res.updates);
      CBA.mock.notesLog = mapNotesLog(res.notesLog);
      CBA.mock._logsLoaded = true;
      cb(true);
    });
  }

  function yearLoaded(y) {
    var rec = CBA.mock && CBA.mock.years && CBA.mock.years[y];
    return !!(rec && rec._loaded !== false);
  }

  var yearInFlight = {};   // {שנה: [קולבקים]} — שתי לחיצות רצופות = בקשה אחת

  function loadYear(y, cb) {
    cb = cb || function () {};
    y = String(y || "").trim();
    if (!y) return cb(false, "חסרה שנה");
    if (yearLoaded(y)) return cb(true);

    /* גרסה זזה ⇒ מה שנמשך קודם כבר לא אמין. ר' ההערה ליד extraYears. */
    if (extraYearsRev !== null && extraYearsRev !== lastRev) dropExtraYears();

    if (yearInFlight[y]) { yearInFlight[y].push(cb); return; }
    yearInFlight[y] = [cb];

    function settle(ok, err) {
      var list = yearInFlight[y] || []; delete yearInFlight[y];
      list.forEach(function (f) { try { f(ok, err); } catch (e) {} });
    }

    /* אותו buildYear בדיוק כמו המטען המלא. ההגדרות וההערות
       נלקחות ממה שכבר בזיכרון — הן מפה קטנה אחת, לא נתון פר-שנה.
       🔴 **נקודת ההרכבה האחת לשני המסלולים** (Apps Script / Firestore).
       שני מסלולי הרכבה מקבילים היו נפרדים בשקט בשינוי הפורמט הראשון. */
    function applyYearData(data, rev) {
      var notesMap = {};
      Object.keys((CBA.mock && CBA.mock.years) || {}).forEach(function (k) {
        if (CBA.mock.years[k] && CBA.mock.years[k].notes) notesMap[k] = CBA.mock.years[k].notes;
      });
      var built = buildYear(y, data, (CBA.mock && CBA.mock._settings) || {}, notesMap, true);
      extraYears[y] = built;
      extraYearsRev = (typeof rev === "number") ? rev : lastRev;
      CBA.mock.years[y] = built;
    }

    function viaAppsScript(done) { withSession(function () { viaAppsScriptNow(done); }); }
    function viaAppsScriptNow(done) {
      fetch(API_URL + "?session=" + encodeURIComponent(authSession()) +
            "&action=budgetYear&year=" + encodeURIComponent(y), { method: "GET" })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          if (!res || !res.ok) throw new Error((res && res.error) || "bad payload");
          done({ ok: true, data: res.data, rev: res.rev });
        })
        ["catch"](function (err) {
          console.error("[CBA] משיכת שנה נכשלה:", y, err);
          done({ ok: false, error: String(err && err.message ? err.message : err) });
        });
    }

    function finish(res) {
      if (!res || !res.ok) return settle(false, res && res.error);
      applyYearData(res.data, res.rev);
      settle(true);
    }

    /* אין מנגנון דגל/נפילה-לאחור זמין ⇒ המסלול הישן בלבד. */
    if (!(CBA.data && CBA.data.fsFirstRead && CBA.fb && CBA.fb.readDoc)) {
      viaAppsScript(finish);
      return;
    }
    CBA.data.fsFirstRead("budgetYear", BUDGET_YEAR_FROM_FIRESTORE,
      function (done) { fsYearLoad(y, done); }, viaAppsScript, finish);
  }

  /* ==========================================================================
   *  שנה ישירות מ-Firestore   (צעד 08ב-3, 2026-09-15)
   * --------------------------------------------------------------------------
   *  🔴 **מחזיר את הנתונים בדיוק בצורת הגיליון** — מפתחות
   *  עבריים, כמו ש-`handleBudgetYear_` מחזיר. כך `buildYear`/`toTx`
   *  נשארים מסלול ההמרה היחיד.
   *
   *  🔴 **התנועות נקראות לפי מי ששואל:**
   *  • בעל הרשאת תקציב — כל האוסף, מסונן לשנה בלקוח.
   *  • תושב — **מסמך בודד לפי מזהה**, בלי שאילתה ובלי אינדקס
   *    מורכב (קונסולת Google Cloud חסומה ב-2SV — אי-אפשר ליצור אחד).
   *  תושב שאין לו מסמך מקבל **שנה ריקה לגיטימית**, לא שגיאה.
   *
   *  ⚠️ **מסמך שנה חסר הוא כן שגיאה** — כך נראה סנכרון שמעולם
   *  לא רץ, ותקציב ריק שנראה אמיתי גרוע מנפילה לאחור.
   *
   *  ⚠️ **שם הרוכש מורכב כאן** ממזהה המשפחה — הוא אינו יושב
   *  ב-Firestore ולעולם לא ישב שם. טעינת הספרייה רצה **במקביל**
   *  לקריאות Firestore ולא אחריהן, אחרת היינו משלמים שתי המתנות.
   *
   *  ⚠️ `rev` — ל-Firestore אין מונה הגרסה שלנו, ולכן מחזירים את
   *  `lastRev` המוכר — בדיוק כמו כל עותק-קריאה.
   * ======================================================================== */
  /* 🔴 **ברירת המחדל בקוד חייבת להיות `true`, וזה לא רשלנות:**
     `fsFirstRead` מקצרת ויוצאת ל-Apps Script **לפני** שהיא קוראת את
     הדגל החי כש-`enabled === false`. כלומר, ברירת מחדל `false` היתה
     הופכת את הדגל לחסר-משמעות ומחזירה אותנו לדיפלוי-לכל-צעד.
     ⚠️ **ולכן סדר העלייה מחייב:** קודם Deploy של Code.gs עם המפתח
     ב-FLAG_KEYS ו-`flagSet` שכותב אותו כ-false, ורק אחר כך הלקוח.
     אחרת הלקוח ינחת עם דגל חסר ⇒ ברירת המחדל ⇒ דלוק מיד. */
  var BUDGET_YEAR_FROM_FIRESTORE = true;

  /* 🔴🔴 **Timestamp ≠ מחרוזת ISO.** ה-SDK מחזיר תאריך כאובייקט
     `Timestamp` של Firestore, בעוד Apps Script מחזיר מחרוזת ISO
     (כי `JSON.stringify` ממיר `Date`). `normDate` ב-`toTx` מצפה למחרוזת,
     ועל אובייקט הוא מחזיר זבל — כלומר **כל התאריכים של
     התנועות נשברים בשקט**, ואיתם הקיבוץ לחודשים וההתאמה
     מול קובץ החיובים. נתפס בהשוואה חיה בין שני המסלולים.
     🔴 **הכלל: כל ערך שחוזר מ-Firestore עובר דרך כאן**, כדי ששני
     המסלולים ייראו ל-`buildYear` זהה לחלוטין. */
  function fsPlain(v) {
    if (v && typeof v.toDate === 'function') {
      var d = v.toDate();
      return (d && !isNaN(d.getTime())) ? d.toISOString() : '';
    }
    return v;
  }
  function fsPlainRow(r) {
    var out = {};
    Object.keys(r || {}).forEach(function (k) { out[k] = fsPlain(r[k]); });
    return out;
  }
  function fsPlainRows(arr) { return (arr || []).map(fsPlainRow); }

  /* 🔴 **השדות התפעוליים אינם חלק מהתנועה.** `toTx` אוסף
     כל מפתח לא מוכר אל `customFields` — ואז `year`/`familyId`/`schema`
     היו מופיעים כ"שדות מותאמים" במסך וגם היו מפרידים בין
     שני המסלולים. מסירים אותם לפני ההמרה. */
  var BTX_META = { year: 1, familyId: 1, schema: 1, updatedAt: 1, statusPending: 1, id: 1 };
  function btxStrip(d) {
    var out = {};
    Object.keys(d || {}).forEach(function (k) { if (!BTX_META[k]) out[k] = d[k]; });
    return out;
  }

  /* ==========================================================================
   *  fsTxRows — תנועות שנה מ-Firestore, בצורת הגיליון
   * --------------------------------------------------------------------------
   *  🔴 **נקודת הקריאה האחת לתנועות.** שני צרכנים:
   *  `fsYearLoad` (שנה בודדת לפי דרישה) ו-`payloadTx` (הזרקה
   *  למטען הראשי, צעד 09ב05ג). חולץ לכאן במכוון לפני
   *  שהיה צרכן שני — שני מסלולי המרה מקבילים נפרדים
   *  בשקט בשינוי הפורמט הראשון (ר' אותה הערה ליד `buildYear`).
   *
   *  ⚠️ **שם הרוכש מורכב כאן** ממזהה המשפחה — הוא אינו
   *     יושב ב-Firestore ולעולם לא ישב שם. טעינת הספרייה רצה
   *     **במקביל** לשאילתה, אחרת היינו משלמים שתי המתנות.
   *  ⚠️ תושב שאין לו מזהה משפחה מקבל **רשימה ריקה לגיטימית**,
   *     לא שגיאה — הכלל דוחה שאילתה רחבה יותר בלאו הכי.
   * ======================================================================== */
  /* 🔴🔴 **`seesAll` מגיע מבחוץ, וזה תיקון לבאג שנתפס בייצור**
     (15.9.2026, בהדלקה הראשונה של הדגל). עד כאן הפונקציה
     גזרה את ההרשאה מ-`CBA.isSuper`/`CBA.perms` — והם **עדיין לא
     מאוכלסים** ברגע שהמטען הראשי נקרא, כי הם נגזרים ממנו.
     התוצאה: מנהל-על קיבל שאילתה מסוננת למשפחה שלו וראה
     **תקציב עם אפס תנועות** — בלי שום שגיאה, שנה ריקה
     שנראית אמיתית לחלוטין. זה בדיוק הכשל שאסור אצלנו.
     ⚠️ **מצב שנגזר מהמטען אינו זמין לפני שהמטען הוחל.**
        לכן ההרשאה חייבת להישלח פנימה, לא להיקרא מבפנים. */
  /* ==========================================================================
   *  🔴 **שם הרוכש — נקודת ההרכבה האחת**
   * --------------------------------------------------------------------------
   *  השם אינו יושב ב-Firestore ולעולם לא ישב שם (הכרעה
   *  של יועד: נתונים אישיים נשארים בגיליון), ולכן הוא
   *  מורכב ממזהה המשפחה בקריאה.
   *
   *  ⚠️ **ההרכבה נפרדת מהשליפה, וזה תיקון לבאג בייצור**
   *     (15.9.2026): `ensureFamilyNames` חסומה מאחורי `pushConnected()`,
   *     שבודק `CBA.mock._source === "sheets"` — והוא נקבע בתוך
   *     `apply()`, כלומר **אחרי** ההזרקה למטען. לכן בטעינה
   *     הראשונה הספרייה נדחתה בשקט וכל שש השורות הוצגו
   *     **בלי שם רוכש**. שוב אותה משפחה: ההזרקה נשענה על
   *     מצב שהמטען עצמו הוא זה שממלא.
   *
   *  🔴 **הכלל שנגזר משני הבאגים:** המסלול החוסם של
   *  ההזרקה לא ייגע בשום מצב שנגזר מהמטען. ההרשאה מגיעה
   *  מהמטען, והשמות מורכבים **אחרי** ה-`apply`.
   * ======================================================================== */
  function txWithNames(rows) {
    return (rows || []).map(function (r) {
      if (String(r["רוכש"] || "").trim()) return r;
      var name = (CBA.data && CBA.data.familyDisplayName)
        ? CBA.data.familyDisplayName(r["מזהה משפחה"]) : "";
      if (!name) return r;
      var out = {};
      Object.keys(r).forEach(function (k) { out[k] = r[k]; });
      out["רוכש"] = name;
      return out;
    });
  }

  function fsTxRows(y, seesAll, done) {
    var failed = false;
    function fail(e) { if (failed) return; failed = true; done(e); }
    function deliver(raw) { if (!failed) done(null, fsPlainRows(raw)); }

    var mine = (CBA.user && CBA.user.familyId) ? String(CBA.user.familyId).trim() : "";
    /* 🔴 **מסמך לכל תנועה** (צעד 09) — שאילתת שוויון, בלי אינדקס
       מורכב (קונסולת Google Cloud חסומה ב-2SV). תושב מסנן גם לפי
       משפחה — והכלל דוחה כל שאילתה רחבה יותר, אז הסינון אינו
       "הגנה" אלא מה שמאפשר לקריאה להצליח בכלל. */
    if (!seesAll && !mine) return deliver([]);
    var conds = [["year", String(y)]];
    if (!seesAll) conds.push(["familyId", mine]);
    CBA.fb.queryCollection("budgetTx", conds, function (err, all) {
      if (err) return fail(err);
      deliver((all || []).map(btxStrip));
    });
  }

  function fsYearLoad(y, done) {
    var doc = null, rows = null, namesOk = false, failed = false;
    /* 🔴🔴 **מושכים רק את מה שלמשתמש הזה מותר ונדרש**
       (עקרון שיועד קבע, 15.9.2026). תוכנית התקציב פתוחה בכללי
       האבטחה **רק לבעלי הרשאת תקציב**. קריאה של תושב
       ל-`budgetYears/<שנה>` תידחה — ואז **כל השנה נופלת לאחור
       ל-Apps Script**, כלומר כל הצעד לא נתן לתושבים כלום וגם
       עלה לו קריאה שנדחתה. לכן לא קוראים אותה בכלל.
       ⚠️ התוצאה זהה למה ש-`DATA_MIN` מחזיר היום: תוכנית ריקה
          והתנועות של המשפחה — לא רגרסיה, אלא אותה התנהגות. */
    var seesBudget = !!(CBA.isSuper || (CBA.perms && CBA.perms.indexOf("תקציב") !== -1));
    var EMPTY_PLAN = { budget: [], income: [], groups: [], splits: [], items: [] };
    function fail(e) { if (failed) return; failed = true; done(e); }
    function maybe() {
      if (failed || !doc || rows === null || !namesOk) return;
      done(null, { ok: true, rev: lastRev, data: {
        budget: fsPlainRows(doc.budget), income: fsPlainRows(doc.income),
        groups: (doc.groups || []).map(fsPlain),
        splits: fsPlainRows(doc.splits), items: fsPlainRows(doc.items),
        transactions: txWithNames(rows),
        rawRows: rows,   // 3.10 — לטעינה הקרה, כדי שהמטען הראשון לא ישאל את Firestore שוב
        /* 🔴 שלושה שדות שהגיעו עד צעד 11 רק מההגדרות במטען.
           בלעדיהם אי-אפשר להרכיב שנה שלמה מ-Firestore לבד.
           ⚠️ לתושב הם פשוט אינם — הוא מקבל EMPTY_PLAN, וזו
              בדיוק ההתנהגות של DATA_MIN היום. */
        closed:   doc.closed === true,
        baseline: doc.baseline || null,
        notes:    doc.notes || null,
        /* 🔴 מועבר הלאה כדי שהטעינה הקרה תוכל לסרב למסמך ישן
           שאין בו `closed`. `undefined` = תושב שקיבל EMPTY_PLAN
           ולא קרא מסמך כלל — ר' השער שם. */
        schema:   doc.schema
      } });
    }

    if (seesBudget) {
      CBA.fb.readDoc("budgetYears", y, function (err, dd) {
        if (err) return fail(err);
        if (!dd) return fail(new Error("no-year-doc"));
        doc = dd; maybe();
      });
    } else {
      doc = EMPTY_PLAN; maybe();   /* בלי קריאה בכלל */
    }

    /* כאן `seesBudget` אמין: `loadYear` נקרא לפי דרישה, הרבה
       אחרי שהמטען הראשון מילא את `CBA.isSuper`/`CBA.perms`. */
    /* כאן ההמתנה לספרייה לגיטימית: `loadYear` רץ לפי דרישה,
       הרבה אחרי ש-`_source` נקבע, והמפה כמעט תמיד כבר במטמון.
       ⚠️ **במקביל לשאילתות, לא אחריהן** — אחרת הפעם הראשונה
          משלמת שתי המתנות סדרותיות במקום אחת. */
    if (CBA.data && CBA.data.ensureFamilyNames) CBA.data.ensureFamilyNames(function () { namesOk = true; maybe(); });
    else { namesOk = true; maybe(); }

    fsTxRows(y, seesBudget, function (err, rr) {
      if (err) return fail(err);
      rows = rr; maybe();
    });
  }

  /* ============================================================================
   *  loadAllYears — מוודא שכל השנים בזיכרון   (2026-09-14, שלב ב2.5)
   * ----------------------------------------------------------------------------
   *  🔴 **למה זה חייב להתקיים לפני שהשרת מפסיק לשלוח שנים ישנות:**
   *  שתי פונקציות באפליקציה סורקות תנועות של **כל השנים יחד**, במכוון:
   *    1. `CBA.data.getAllTransactions()` → `reconcile.js` — השוואת קובץ
   *       החיובים החודשי מול התנועות. החזר שנרשם בתשפ"ו והחיוב שלו הגיע
   *       בתשפ"ז הוא מקרה רגיל לגמרי.
   *    2. `resident.js:myRequestsAllYears()` — היסטוריית ההחזרים של המשפחה.
   *  שתיהן היו ממשיכות לרוץ בלי לזרוק שגיאה, פשוט **על פחות נתונים** —
   *  כלומר תשובה שגויה שנראית תקינה. זה בדיוק סוג הכשל שאסור אצלנו.
   *
   *  ⚠️ לתושב רגיל זו פעולה ריקה: DATA_MIN ממילא מחזיר לו את שורות משפחתו
   *     מכל השנים, ולכן כולן כבר מסומנות כטעונות ואף קריאה לא יוצאת.
   * ========================================================================== */
  function loadAllYears(cb) {
    cb = cb || function () {};
    var list = ((CBA.mock && CBA.mock.yearList) || []).filter(function (y) { return !yearLoaded(y); });
    if (!list.length) return cb(true);
    var left = list.length, allOk = true;
    list.forEach(function (y) {
      loadYear(y, function (ok) {
        if (!ok) allOk = false;
        if (--left === 0) cb(allOk);
      });
    });
  }

  return { url: API_URL, load: load, refresh: refresh, refreshIfChanged: refreshIfChanged,
    applyPulse: applyPulse,
    pendingCount: pendingCount, retryPending: retryPending, push: push, get: get, postRead: postRead, postQuiet: postQuiet, postReadProgress: postReadProgress, isConnected: isConnected, clearCache: clearCache, loadYear: loadYear, loadAllYears: loadAllYears, loadBudgetLogs: loadBudgetLogs, yearLoaded: yearLoaded, dropTxCache: dropTxCache, markDirty: markDirty, clearDirty: clearDirty, isDirty: isDirty, registerFlush: registerFlush, flushPending: flushPending,
    /* (2026-09-17, ממצא 01) חשופות לבדיקות ולמסך "מצב המערכת" — לא לשימוש ממסכים. */
    _watchdogSweep: watchdogSweep, _busyDebug: function () { return { inFlight: inFlightWrites, reasons: Object.keys(dirtyReasons), guards: unloadGuards.length }; } };
})();
