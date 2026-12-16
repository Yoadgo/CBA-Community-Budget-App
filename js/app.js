/* app.js — המנוע הראשי.
   בטעינה מושך נתונים מהגיליון (Google Sheets) דרך CBA.sheets; אם נכשל —
   נשאר על נתוני דמה (mock) ומסמן זאת. מנהל את מתג השנה, כפתור המשתמש, וציור המסכים. */
(function () {
  "use strict";

  const nav      = document.getElementById("app-nav");
  const main     = document.getElementById("app-main");
  const yearBox  = document.getElementById("year-switch");
  const controls = document.getElementById("app-controls");
  let currentScreen = "budget";

  // opts.silent=true — עדכון רקע (poll) ולא ניווט של המשתמש: לא מפעילים את
  // אנימציית "הכניסה" של כל המסך (פייד + הזזה קלה), כדי שרענון נתונים לא
  // יגרום למסך "לקפוץ"/לרצד. הדרך היחידה שבה עדכון רקע נראה לעין היא ה"פולס"
  // על המספרים הבודדים שבאמת השתנו (ר' pulseChangedValues / applyPulse).
  /* ============================================================================
   *  quietFail — כשל שקט הופך לכשל רועש  (2026-09-17, גל 2 · ממצא 15)
   * ----------------------------------------------------------------------------
   *  `showScreen` נכשל היום בארבע נקודות שונות ב-`return` ריק: האפליקציה
   *  עדיין נטענת, אין מסך בשם הזה, המסך לא שייך לשום אזור מורשה, או שהמעבר
   *  לאזור הוסט חזרה. בכל אחת מהן המסך פשוט **נשאר כפי שהוא** — בלי שגיאה
   *  בקונסולה, בלי טוסט, בלי עקבה. זו בדיוק המחלקה שכבר בלעה ניווט
   *  חוצה-אזורים בשקט ב-7.9, וגילינו אותה רק כשמישהו התלונן.
   *
   *  ⚠️ **בלי מנגנון שני.** `CBA.diag` כבר אוסף שגיאות ושובל פעולות, וכבר
   *     מצורף לכל דיווח תקלה של תושב — ולכן כשל שקט נרשם לשם ולא ליומן
   *     חדש משלו. ר' כלל הפשטות "אין מנגנון שני היכן שיש אחד".
   *
   *  ⚠️ ולמה לא טוסט למשתמש: ניווט שנחסם בצדק (הרשאה חסרה, לחיצה לפני
   *     שהאפליקציה מוכנה) אינו תקלה שלו, והודעה עליו הייתה רעש. מה שחסר
   *     היה **עקבה למי שמתחקר**, לא הודעה למי שלוחץ.
   * ========================================================================== */
  /* 🔴 ממצא 16 (2026-09-22) — **תפריט הניהול נטען מאחורי שער הכניסה.**
     שלושת כפתורי הניווט הקבועים ב-index.html ("תכנון מול ביצוע", "ניהול
     הוצאות", "בניית תקציב") יושבים ב-header, שנשאר ב-DOM כשהשער עולה. הם
     מוסתרים ויזואלית — אבל נמצאים בעץ הנגישות **וניתנים להגעה ב-Tab**.
     ⚠️ נבדק ואין מאחוריהם נתונים, ולכן זו אינה דליפה. היא כן המחלקה שכבר
        ייצרה באג אמיתי בעבר, ולכן היא נסגרת.
     🔑 `inert` ולא `tabindex="-1"`: הוא מוציא את כל תת-העץ גם
        ממסלול המקלדת וגם מעץ הנגישות, בלי לתחזק רשימת אלמנטים שתתיישן. */
  function shellInert(on) {
    ["header", "main"].forEach(function (sel) {
      var el = document.querySelector(sel);
      if (!el) return;
      if (on) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    });
  }

  function quietFail(kind, name, why, trailOnly) {
    try {
      var line = "ניווט נחסם · " + kind + " · " + String(name) + " — " + why;
      if (trailOnly) {
        /* מצב צפוי ולא תקלה — נרשם בשובל בלבד, כדי לא לזהם את רשימת
           השגיאות שהיא קצרה (5) ושמורה למה שבאמת נשבר. */
        if (CBA.diag && CBA.diag.log) CBA.diag.log(line);
        return;
      }
      if (CBA.diag && CBA.diag.error) CBA.diag.error(line, "app.js");
      if (window.console && console.warn) console.warn("[CBA] " + line);
    } catch (e) {}
  }

  /* 🔴 24.9 — מסמן למסך שהציור הזה הוא רענון רקע שקט (לא ניווט של המשתמש), כדי שיוכל לשמור
     את מצב התצוגה (שבוע/חודש/מסנן) במקום לאפס אותו. הדגל תקף רק בזמן הקריאה הסינכרונית. */
  /* ==========================================================================
   *  🔴 8.10.26 — חלון משלו לכל מסך ("נגיעה במסך מקפיצה ללוח האירועים")
   * --------------------------------------------------------------------------
   *  עד היום כל המסכים קיבלו את אותו #app-main כ-container. נתונים שחזרו
   *  באיחור (Apps Script, 2-10 שניות) בדקו container.isConnected — שתמיד נכון
   *  לאלמנט משותף — וציירו את המסך הישן מעל זה שהמשתמש עבר אליו. נמצאו 9
   *  מקרים כאלה (לוח אירועים, הפרטים שלי, מכון, גינון...).
   *
   *  עכשיו כל מסך מקבל <div class="scr"> קבוע משלו בתוך #app-main:
   *   • יציאה מהמסך מנתקת את החלון שלו ⇒ ציור מאוחר נוחת על חלון מנותק ולא
   *     נראה, ו-isConnected סוף-סוף אומר "המשתמש עדיין כאן". כל מסך עתידי
   *     מוגן אוטומטית.
   *   • החלון **קבוע לכל שם מסך** (לא חדש בכל ציור): רענון שקט או חזרה למסך
   *     מחברים מחדש את אותו חלון, כך שטעינה שהתחילה בביקור קודם עדיין נוחתת
   *     במקום הנכון — בדיוק כמו קודם. ההבדל היחיד: היא לא נוחתת על מסך אחר.
   *   • בלוק רגיל בלי סגנון — #app-main שומר את הריפוד והרוחב; שום CSS לא
   *     נשען על "ילד ישיר של #app-main" (מלבד boot-reveal, שעודכן).
   *  ⚠️ קוד שצריך "החלון של המסך הנוכחי" מבחוץ — CBA.screenRoot(), לא
   *     getElementById("app-main").
   * ========================================================================== */
  var screenRoots = Object.create(null);
  function mountScreenRoot(name) {
    var r = screenRoots[name];
    if (!r) {
      r = document.createElement("div");
      r.className = "scr";
      r.setAttribute("data-scr", name);
      screenRoots[name] = r;
    }
    if (r.parentNode !== main || main.childNodes.length !== 1) { main.innerHTML = ""; main.appendChild(r); }
    r.innerHTML = "";
    return r;
  }
  CBA.screenRoot = function () {
    var r = screenRoots[currentScreen];
    return (r && r.parentNode === main) ? r : main;
  };

  function renderScreenFlagged(screen, opts, silent, name) {
    var root = mountScreenRoot(name);
    CBA.renderSilent = !!silent;
    try { screen.render(root, opts); } finally { CBA.renderSilent = false; }
  }

  function showScreen(name, opts) {
    /* ניהול מפת השיכון (3.10.26) — אינו מסך SPA: פותח את הכלי העצמאי
       tools/map-calibrator.html בלשונית נפרדת ויוצא בלי לשנות currentScreen/
       CBA.screens, כדי שלא יישאר רשום כ'המסך הנוכחי' כשחוזרים לטאב הזה. */
    if (name === "mapAdmin") { window.open("tools/map-calibrator.html", "_blank"); return; }
    /* 🔴 גל 1 (30.9.26, יועד: "תפריט נפתח לא נעלם אחרי שלוחצים") — כל ניווט
       סוגר תפריט קבוצה פתוח. בדסקטופ הכותרת מעל רקע התפריט, אז לחיצה על טאב
       אחר (למשל "בית") ניווטה — והתפריט נשאר פתוח מעל המסך החדש. */
    closeNavSheet();
    // (2026-08-09, תיקון באג "קפיצה חזרה למסך הראשי"): הניווט העליון בראש
    // index.html מגיע עם 3 כפתורים קבועים שכבר יש להם data-screen, ולכן
    // כבר לחיצים באמת עוד לפני שהאפליקציה סיימה להיטען (inited עדיין false —
    // ר' ההסבר המלא למטה ליד ההגדרה שלו). אם המשתמש הספיק ללחוץ בחלון הזה
    // (למשל על "ניהול הוצאות", כדי להיכנס לעריכת קבלה) — ה-showScreen הזה היה
    // מבוצע, אבל שניות אחר כך, כשהטעינה האמיתית מסתיימת, הניתוב הראשוני
    // (initialRoute) היה קורא ל-showScreen שוב עם המסך השמור מהפעם הקודמת —
    // ודורס את זה שהמשתמש בחר, מה שנראה כמו "קפיצה חזרה" לא מוסברת. עכשיו
    // לחיצה לפני שהאפליקציה מוכנה פשוט לא עושה כלום (וה-CSS ב-loading.css
    // מציג את הניווט כלא-פעיל/מעומעם באותו חלון, כדי שלא ייראה תקוע).
    if (!inited) return quietFail("navigate-early", name,
      "ניווט לפני שהאפליקציה סיימה להיטען", true);
    const screen = CBA.screens[name];
    /* (3.10.2026) טעינה לפי דרישה — ר' js/lazy.js. מסך שאינו רשום אבל שייך
       לקבוצה במניפסט: שלד לרגע, הקבוצה נטענת, ואז showScreen רץ שוב כרגיל.
       ⚠️ בדיקת ההרשאה (AREAS) נעשית בריצה השנייה — לפני הציור, לא לפני
          הטעינה. הטעינה עצמה אינה חושפת כלום: אלה אותם קבצים ציבוריים
          ב-GitHub Pages, והשרת וכללי Firestore הם שאוכפים נתונים. */
    if (!screen && CBA.lazy && CBA.lazy.groupFor(name)) {
      currentScreen = name;
      main.innerHTML = skeletonScreen();
      CBA.lazy.load(name).then(function () {
        if (currentScreen !== name || !main.isConnected) return quietFail("navigate-stale", name, "המשתמש עבר מסך בזמן שהקבוצה נטענה", true);
        showScreen(name, opts);
      }, function () {
        if (currentScreen !== name) return quietFail("navigate-lazy-failed", name, "טעינת הקבוצה נכשלה אחרי שהמשתמש עבר מסך", true);
        main.innerHTML = dataUnavailableHTML("לא הצלחנו לטעון את המסך הזה. בדקו את החיבור לאינטרנט ונסו שוב.", "המסך לא נטען");
        var again = main.querySelector("[data-data-retry]");
        if (again) again.addEventListener("click", function () { showScreen(name, opts); });
      });
      return;
    }
    if (!screen) return quietFail("navigate-missing", name,
      "אין מסך רשום בשם הזה");
    /* חסימת גישה: לא מציגים מסך שאינו שייך לאזור הנוכחי (תושב לא ניגש למסכי
       ניהול). אבל "לא באזור הנוכחי" אינו בהכרח "אסור": יעד לגיטימי יכול לשבת
       באזור השני — כרטיס בסיור שמפנה לניהול הגינון, קישור מעמוד הבית, חיפוש.
       עד 7.9.26 הפונקציה פשוט עשתה return, והקישורים האלה **לא עשו כלום**:
       בלי שגיאה, בלי ניווט, בלי רמז. עכשיו מחפשים אזור אחר שהמסך שייך אליו
       ועוברים אליו. אין כאן פרצה: AREAS כבר מסונן לפי ההרשאות (ר' rebuildAreas),
       ולכן מסך שהמשתמש לא רשאי לראות פשוט אינו נמצא באף אזור שלו. */
    if (AREAS[currentArea] && AREAS[currentArea].screens.indexOf(name) === -1) {
      var host = null;
      Object.keys(AREAS).forEach(function (k) {
        if (!host && k !== currentArea && AREAS[k].screens.indexOf(name) !== -1) host = k;
      });
      if (!host) return quietFail("navigate-no-area", name,
        "המסך אינו שייך לשום אזור שהמשתמש רשאי לראות");
      setArea(host);   // מצייר את מסך ברירת המחדל של האזור, ומיד אחריו נצייר את המבוקש
      // setArea עשוי להסיט חזרה לאזור התושב (ר' הבדיקה שלו על hasAnyAdmin).
      // אם זה קרה — המסך המבוקש אינו לגיטימי כאן, ואנחנו עוצרים במקום לצייר.
      if (currentArea !== host) return quietFail("navigate-area-bounced", name,
        'המעבר לאזור "' + host + '" הוסט חזרה');
    }
    const silent = !!(opts && opts.silent);
    const before = silent ? pulseSnapshot(main) : null;
    currentScreen = name;
    main.innerHTML = "";
    document.body.dataset.screen = name;
    /* אין נתונים אמיתיים ביד — מסך שכולו תקציב מציג את הפאנל במקום מספרים.
       ⚠️ אסור לצייר אותו "בלי מספרים": CBA.mock עדיין מחזיק את נתוני הדמו
       מ-mock.js, ושרטוט שלהם היה מציג סכומים מומצאים כאילו הם אמיתיים. */
    if (CBA.sheets.isConnected()) bootDataFailed = false;
    if (bootDataFailed) {
      /* 🔴 הטעינה הראשונה נכשלה (23.9.26, הערב של דר): אין שום נתון אמיתי,
         ו-46 קריאות ב-dataService חסומות מאחורי pushConnected() — כלומר
         **אף מסך** לא יעבוד באמת. עד היום כל מסך נכשל בשקט בדרכו שלו
         (מכון "טעינה נכשלה", מפה בלי שמות, בית ריק). עכשיו: פאנל אחד
         ברור עם "נסה שוב", בכל מסך, עד שהמטען מגיע. הסקר (runCycle)
         ממשיך לנסות ברקע, וכשהנתונים נוחתים המסך מצויר מחדש. */
      main.innerHTML = dataUnavailableHTML("לא הצלחנו לטעון את הנתונים מהשרת. בדקו את החיבור לאינטרנט ונסו שוב.",
                                           "הנתונים עדיין לא נטענו");
      wireDataRetry(main);
    } else if (screenNeedsBudget(name) && !CBA.sheets.isConnected()) {
      main.innerHTML = dataUnavailableHTML();
      wireDataRetry(main);
    } else if (screenNeedsAllYears(name) && CBA.sheets.loadAllYears &&
               !allYearsReady()) {
      /* ⚠️ מציירים שלד ולא את המסך: מסך שיצויר עכשיו יחשב על שנים חלקיות
         ויציג מספרים שגויים, ואז "יתקן" את עצמו — וזה גרוע יותר מהמתנה. */
      main.innerHTML = skeletonScreen();
      var want = name;
      var wasSilent = silent;
      CBA.sheets.loadAllYears(function (ok) {
        if (currentScreen !== want || !main.isConnected) return;   // המשתמש כבר עבר מסך
        if (!ok) { main.innerHTML = dataUnavailableHTML("לא הצלחנו לטעון את נתוני השנים הקודמות."); wireDataRetry(main); return; }
        main.innerHTML = "";
        renderScreenFlagged(screen, opts, wasSilent, want);
      });
    } else {
      renderScreenFlagged(screen, opts, silent, name);
    }
    if (silent) {
      applyPulse(main, before);
    } else {
      // ניווט אמיתי (לא רענון רקע) תמיד מצייר את הנתונים העדכניים ביותר —
      // אז אין יותר "רענון ממתין" מיושן להשלים, וטביעת האצבע כבר עדכנית.
      pendingSilentRefresh = false;
      lastDataFingerprint = dataFingerprint();
      // אנימציית כניסה עדינה בכל החלפת מסך יזומה ע"י המשתמש (re-trigger ע"י reflow)
      main.classList.remove("screen-enter");
      void main.offsetWidth;
      main.classList.add("screen-enter");
    }
    // מסמנים "פעיל" ומעדכנים אילו קבוצות-ניווט מתקפלות פתוחות/סגורות — תמיד
    // בהחלפת מחלקות במקום (לא renderNav מלא), כדי שסגירת קבוצה שהייתה פתוחה
    // (למשל בעקבות מעבר לטאב אחר לגמרי) תחליק בטרנזיציית CSS ולא תיעלם בבת-אחת.
    var g = groupForScreen(name);
    openGroup = g;
    if (nav) {
      nav.querySelectorAll(".app-nav__tab[data-screen]").forEach((tab) => {
        tab.classList.toggle("is-active", tab.dataset.screen === name);
      });
      applyNavGroupState();
      updateGroupHasActive();
    }
    // הצגת כפתור "צור שנה" רק בבניית תקציב נשלטת ב-CSS לפי body[data-screen]
    saveRoute();   // זוכרים איפה היינו — כדי שרענון עמוד (F5) יחזיר לכאן
    /* 23.9 — "עדכון חדש": מי שפתח את המסך ראה את העדכון. */
    try { if (CBA.inbox && CBA.inbox.seenScreen) CBA.inbox.seenScreen(name); } catch (e) {}
  }

  /* ==========================================================================
     קישור עמוק — פוש וכפתור במייל פותחים את המסך הנכון   (23.9.2026)
     --------------------------------------------------------------------------
     המייל והפוש נושאים `?go=<מסך>`. בטעינה קוראים אותו פעם אחת ומוחקים
     מהכתובת (רענון לא יחזור אליו). אם האפליקציה כבר פתוחה, ה-service worker
     שולח הודעה ואנחנו מנווטים בלי לטעון מחדש.
     ⚠️ אין כאן עקיפה של הרשאות: showScreen מסרב למסך שאינו באף אזור של
        המשתמש, ואז נשארים במסך הרגיל.
     ========================================================================== */
  var GO_KEY = "cba_pending_go_v1";
  var pendingGo = (function () {
    try {
      var m = /[?&]go=([^&#]+)/.exec(location.search || "");
      if (!m) {
        /* כניסה שעברה דרך דף ההתחברות של גוגל וחזרה — היעד נשמר כאן. */
        var saved = "";
        try { saved = sessionStorage.getItem(GO_KEY) || ""; sessionStorage.removeItem(GO_KEY); } catch (e0) {}
        return /^[A-Za-z]{2,40}$/.test(saved) ? saved : "";
      }
      var v = decodeURIComponent(m[1]);
      var clean = location.pathname + location.search.replace(/([?&])go=[^&#]+&?/, "$1").replace(/[?&]$/, "") + location.hash;
      try { history.replaceState(null, "", clean); } catch (e) {}
      if (!/^[A-Za-z]{2,40}$/.test(v)) return "";
      try { sessionStorage.setItem(GO_KEY, v); } catch (e1) {}
      return v;
    } catch (e) { return ""; }
  })();
  function goFromNotification(name) {
    if (!name || !(CBA.screens[name] || (CBA.lazy && CBA.lazy.groupFor(name)))) return;   // 3.10 — גם מסך לפי דרישה
    if (!inited) { pendingGo = name; return; }
    showScreen(name);
  }
  try {
    if (navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener("message", function (e) {
        var d = e && e.data;
        if (d && d.type === "cba-go") goFromNotification(String(d.screen || ""));
      });
    }
  } catch (e) {}

  /* ==========================================================================
     הרשאות ומידור (2026-08-07)
     --------------------------------------------------------------------------
     כל מי שרשום ופעיל הוא **תושב** — זו רמת הבסיס, וכולם מקבלים אותה.
     מעליה יש **מידורים**, כל אחד פותח קבוצת מסכים אחת:
        תקציב  → תכנון מול ביצוע, ניהול הוצאות, בניית תקציב
        מועדון → שריון מועדון (ניהול)
        תושבים → מסך התושבים ובקשות ההרשמה
     **מנהל על** ('על') רואה הכול והוא היחיד שרשאי לשנות הרשאות.

     כאן מסתירים תוכן. האכיפה האמיתית היא בשרת (authorize_ ב-Code.gs) — הסתרה
     לבדה היא נוחות, לא אבטחה.
     ========================================================================== */
  // "מכון" (2026-08-18) — מידור מכון הכושר. **נפרד ממידור המועדון בכוונה**:
  // שני המתקנים יושבים באותה קבוצת ניווט ("מתקנים") אבל מנוהלים ע"י אנשים
  // שונים, ולכן כל אחד דורש את ההרשאה שלו. חייב להיות זהה ל-PERM_GYM בשרת.
  // "תרבות" (23.9.26) — לוח האירועים והסקרים. ⚠️ בניגוד לשאר: **לא פותחת אזור
  // ניהול** (ר' hasAnyAdmin) — הלוח יושב באזור התושב, וההרשאה רק מוסיפה שם
  // כלי ניהול (פתיחת מעקב הגעה, רשימת המאשרים). חייב להיות זהה ל-PERM_CULTURE
  // ב-Code.gs ולכלל eventRSVP ב-firestore.rules.
  const PERM = { SUPER: "על", BUDGET: "תקציב", CLUB: "מועדון", RESIDENTS: "תושבים",
                 GYM: "מכון", GARDEN: "גינון", CULTURE: "תרבות",
                 /* 25.9 — WeWork, מידור עצמאי. ⚠️ זהה ל-PERM_WEWORK ב-Code.gs. */
                 WEWORK: "WeWork",
                 /* 27.9 — "שירותים": ניהול המלצות תושבים (residentServiceCards)
                    ודיווחי "לא מעודכן" (staleReports) — נפרד ממנהל-העל, שממשיך
                    לנהל לבד את כרטיסי השירות הרשמיים (saveServices עדיין
                    PERM_SUPER בשרת). ⚠️ זהה ל-PERM_SERVICES ב-Code.gs, לרשימה
                    ב-residents.js ול-hasPerm('שירותים') בכללי Firestore. */
                 SERVICES: "שירותים" };
  const PERM_LABEL = {
    "על": "מנהל על", "תקציב": "ניהול תקציב ותשלומים",
    "מועדון": "ניהול מועדון", "תושבים": "ניהול תושבים",
    "מכון": "ניהול מכון כושר",
    // "גינון" (2026-09-07) — הרשאת אזור-ניהול לכל דבר, בדיוק כמו "תקציב":
    // היא פותחת טאב ניהול משלה, וניתן להעניק אותה לתושב ממסך התושבים.
    "גינון": "ניהול גינון",
    "תרבות": "ניהול אירועים וסקרים",
    "WeWork": "ניהול WeWork",
    // "שירותים" (27.9.26) — המלצות תושבים + דיווחי "לא מעודכן", ר' PERM.SERVICES.
    "שירותים": "ניהול המלצות שירות"
  };
  // איזו הרשאה נדרשת לכל מסך ניהול
  const SCREEN_PERM = {
    /* 🔴 גל 2 (30.9.26, ספר האבנים H31) — "לוח ניהול": כל מנהל, לא הגנן
       החיצוני. מה שכל מנהל רואה בו מסונן בתוכו לפי ההרשאות (home.js). */
    adminBoard: "ANY",
    budget: PERM.BUDGET, expenses: PERM.BUDGET, planning: PERM.BUDGET,
    clubAdmin: PERM.CLUB, residents: PERM.RESIDENTS,
    // WeWork (25.9) — מידור עצמאי, נפרד ממנהל המכון (יועד, 24.9).
    weworkAdmin: PERM.WEWORK,
    // ניהול עץ הוועד — מנהל-על בלבד (2026-08-10, לבקשת יועד: "הניהול עץ
    // צריך להיות רק באזור ניהול למי שיש הרשאות מנהל על"). התצוגה-לקריאה
    // המקבילה (resCommittee, אזור תושב) פתוחה לכל תושב וללא הרשאה כאן.
    committeeAdmin: PERM.SUPER,
    // ניהול מיילים (שלב 1, 2026-08-18) — פתוח לכל מנהל (הרשאה כלשהי), לא
    // הרשאה ספציפית אחת: המסך עצמו מסנן פנימה לפי מה שהשרת מחזיר (מנהל-על
    // רואה הכול, מנהל תחום רואה/עורך רק את התחום שלו — ר' handleListEmailSettings_).
    // הערך 'ANY' מטופל במיוחד ב-canScreen למטה.
    emailSettings: "ANY",
    // ניהול "שירותים לתושב" (2026-08-18) — במקור מנהל-על בלבד, בדיוק כמו
    // committeeAdmin. התצוגה המקבילה לתושבים (resServices, אזור התושב)
    // פתוחה לכל תושב ולכן אינה מופיעה כאן כלל.
    // 27.9.26 — נפתח גם לבעלי הרשאת "שירותים" (PERM.SERVICES): can() כבר
    // מחזיר אמת למנהל-על דרך isSuper(), כך ששני התנאים מתקבלים מאותה שורה.
    // המסך עצמו (servicesAdmin.js) עדיין מציג את עורך כרטיסי השירות הרשמיים
    // (saveServices: PERM_SUPER בשרת, ללא שינוי) רק למנהל-על — מי שיש לו רק
    // "שירותים" רואה שם רק את ניהול ההמלצות ודיווחי "לא מעודכן".
    servicesAdmin: PERM.SERVICES,
    // ניהול מכון הכושר (2026-08-18) — מידור "מכון" בלבד. מנהל-על רואה הכול
    // כרגיל (ר' can), אבל מנהל מועדון בלי מידור מכון לא יראה את המסך.
    gymAdmin: PERM.GYM,
    // ניהול הגינון (2026-09-07) — מידור "גינון" בלבד. אותו דפוס כמו gymAdmin:
    // המסך שייך לאזור הניהול, והצפייה המקבילה של התושב (resGarden, "הדיווחים
    // שלי") יושבת באזור התושב ופתוחה לכולם ולכן אינה מופיעה כאן כלל.
    gardenTasks: PERM.GARDEN,
    /* 🌱 4.10 — "דשא והשקיה": גם הגנן החיצוני (הכרעת יועד 3.10 — הוא זה שמסמן
       בשטח). הכללים אוכפים את אותו דבר: gardenAssets = hasPerm('גינון'). */
    gardenLawn: PERM.GARDEN,
    /* "MANAGER" — הרשאת גינון **ולא** משתמש חיצוני. אחראי הגינון עובד לפי
       התוכנית ואינו קובע אותה, ולא הוא מחליט מה נכנס לשבוע. השרת חוסם את
       שניהם בעצמו (ר' handleGardenPlan_ ו-gardenPlanSave_); כאן רק מסתירים,
       כדי שלא יראה טאב שייתן לו שגיאה. */
    gardenPlan: "MANAGER",
    /* gardenInbox נשאר רשום כמסך (מי ששמר קישור ישן לא ייפול), אבל אין לו
       יותר טאב — ר' ההערה בקבוצת הניווט. */
    gardenInbox: PERM.GARDEN,
    /* 🔴 22.9 — מסך הנתונים החדש: **מנהל הגינון ומנהל-על בלבד** (אפיון סעיף 7).
       הוא נקרא ישירות מ-Firestore, כולל יומן הפעולות — ולגנן החיצוני אין גישה
       ליומן בכוונה (הכלל gtMgr() ב-firestore.rules). והמסך הוא כלי ניהול ולא
       כלי עבודה. קודם היה כאן PERM.GARDEN עם גרסה מצומצמת לגנן מהשרת. */
    gardenStats: "MANAGER",
    /* דיווחים על האפליקציה (2026-09-09) — מנהל-על בלבד. *שליחת* דיווח פתוחה
       לכל משתמש מחובר (הכפתור הצף), אבל הקריאה של כולם היא ניהול המוצר.
       השרת אוכף את זה בעצמו ב-GET_ACTION_PERMS.appReports — כאן רק מסתירים. */
    appReports: PERM.SUPER,
    /* מצב המערכת (2026-09-16) — דגלי זמן ריצה ובדיקת קריאה מ-Firestore.
       מנהל-על בלבד. השרת אוכף את זה בעצמו (flagsGet/flagSet ב-GET_ACTION_PERMS);
       כאן רק מסתירים, בדיוק כמו ב-appReports. */
    sysStatus: PERM.SUPER,
    /* גל 4 (24.9) — "ניהול מערכת": כל מנהל (כמו מרכז ההתראות). הלשוניות
       שבתוכו מסוננות לפי הרשאה — מנהל תחום רואה רק "התראות". ר' sysHub.js. */
    sysHub: "ANY",
    /* בדיקת החזרים (PHASE 4.2) — אותה הרשאה כמו שאר מסכי הכסף. */
    reconcile: PERM.BUDGET,
    /* ניהול מפת השיכון (3.10.26) — פותח את tools/map-calibrator.html בלשונית
       חדשה (לא מסך SPA פנימי — ר' showScreen). מנהל-על בלבד, כמו sysStatus/appReports. */
    mapAdmin: PERM.SUPER
  };

  function myPerms() {
    var u = simUser || currentUser;
    if (!u) return [];
    if (Array.isArray(u.perms)) return u.perms;
    /* 24.9 — אין יותר נפילה לעמודת "תפקיד" הישנה (גם לא בשרת, ר' permissionsFor_).
       מושב בלי perms = בלי הרשאות; ההתחברות הבאה תביא אותן מהשרת. */
    return [];
  }
  function isSuper() { return myPerms().indexOf(PERM.SUPER) !== -1; }
  /* משתמש חיצוני (עמודת "סוג משתמש" בגיליון) — קבלן הגינון. השרת חוסם לו
     הכול חוץ מגינון בשורה אחת ב-authorize_; כאן אנחנו רק *מסתירים* ממנו את
     מה שממילא ייחסם, כדי שלא יראה טאבים שכל לחיצה עליהם מחזירה שגיאה.
     ההסתרה היא נוחות, לא מידור — המידור נעשה בשרת בלבד. */
  function isExternalUser() {
    var u = simUser || currentUser;
    return !!(u && u.isExternal);
  }
  /* 🏠 חיצוני מועדון (16.12.2026, בקשת יועד) — "סוג משתמש" = "חיצוני מועדון".
     חיצוני לכל דבר, אבל עם **מסך אחד** באזור התושב: "מועדון משפחות" (resReserve).
     הכרעת יועד (16.12): רק מסך המועדון, בלי עמוד הבית ובלי שאר המסכים.
     כמו אצל הגנן — ההסתרה כאן היא נוחות; המידור בשרת (EXTERNAL_CLUB_ACTIONS
     ב-Code.gs) ובכללי Firestore (isClubExternal). ⚠️ 'club' זהה ל-EXTERNAL_SCOPE_CLUB. */
  var CLUB_EXT_SCREENS = ["resReserve"];
  function isClubExternal() {
    var u = simUser || currentUser;
    return !!(u && u.isExternal && u.externalScope === "club");
  }
  function can(perm) { return !perm || isSuper() || myPerms().indexOf(perm) !== -1; }
  // האם יש למשתמש בכלל דריסת רגל באזור הניהול
  function hasAnyAdmin() {
    // PERM.CULTURE אינה כאן בכוונה — אין לה מסכי ניהול, היא פועלת בתוך אזור התושב
    return isSuper() || [PERM.BUDGET, PERM.CLUB, PERM.RESIDENTS, PERM.GYM, PERM.GARDEN, PERM.WEWORK]
      .some(function (p) { return myPerms().indexOf(p) !== -1; });
  }
  function canScreen(name) {
    /* 23.9 — "ניהול התראות": כל מנהל, אבל לא הגנן החיצוני (השרת חוסם גם הוא). */
    if (SCREEN_PERM[name] === "ANY") return hasAnyAdmin() && !isExternalUser();
    if (SCREEN_PERM[name] === "MANAGER") return can(PERM.GARDEN) && !isExternalUser();
    return !SCREEN_PERM[name] || can(SCREEN_PERM[name]);
  }
  // תיאור ההרשאה להצגה בתפריט המשתמש
  function myRoleLabel() {
    if (isSuper()) return "מנהל על";
    if (isClubExternal()) return "תיאום מועדון (חיצוני)";   // 🏠 16.12
    var ps = myPerms().filter(function (p) { return p !== PERM.SUPER; });
    return ps.length ? ps.map(function (p) { return PERM_LABEL[p] || p; }).join(" · ") : "תושב";
  }

  /* --- אזורים: ניהול מול תושב. לכל אזור טאבים ומסכים משלו.
     האזור הניהולי מסונן לפי ההרשאות — מי שיש לו רק "מועדון" יראה טאב אחד. --- */
  let currentArea = "admin";
  const AREAS_ALL = {
    admin: {
      def: "budget",
      screens: ["adminBoard", "budget", "expenses", "planning", "clubAdmin", "gymAdmin", "weworkAdmin", "residents", "committeeAdmin", "mapAdmin", "servicesAdmin", "emailSettings", "gardenTasks", "gardenPlan", "gardenInbox", "gardenStats", "gardenLawn", "appReports", "sysStatus", "sysHub", "reconcile"],
      // "תכנון מול ביצוע"/"ניהול הוצאות"/"בניית תקציב" אוחדו לכפתור-קבוצה אחד
      // "תקציב" (2026-08-09), באותה תבנית בדיוק כמו קבוצת "השיכון" באזור התושב
      // (ר' renderNav/toggleGroup) — שלושתם גם חולקים את אותה הרשאה (PERM.BUDGET,
      // ר' SCREEN_PERM), כך שמי שיש לו רק הרשאת מועדון/תושבים לא יראה את הקבוצה כלל.
      // "ועד השיכון" (2026-08-10) — ניהול/עריכת עץ הוועד, מנהל-על בלבד
      // (ר' SCREEN_PERM.committeeAdmin, residents.js). התצוגה-לקריאה המקבילה
      // יושבת באזור התושב (resCommittee) ופתוחה לכולם, ר' AREAS_ALL.resident למטה.
      tabs: [
        /* 🔴 גל 2 (30.9.26, ספר האבנים F2/H31) — "לוח ניהול" ראשון, ולכן גם
           מסך הנחיתה של האזור (firstScreenKey). מי שאין לו אותו (הגנן
           החיצוני) — הטאב מסונן, והנחיתה נשארת כמו קודם. */
        ["adminBoard", "לוח ניהול"],
        { group: "taktziv", label: "תקציב", items: [["budget", "תכנון מול ביצוע"], ["expenses", "ניהול הוצאות"], ["planning", "בניית תקציב"]] },
        // "מתקנים" (2026-08-18) — שריון המועדון ומכון הכושר אוחדו לקבוצה אחת,
        // באותה תבנית מתקפלת של "תקציב"/"השיכון". שים לב: לכל פריט מידור משלו
        // (PERM.CLUB מול PERM.GYM), ו-rebuildAreas כבר מסנן פריט-פריט — כך
        // שמנהל מועדון יראה כאן פריט אחד, ומי שאין לו אף אחד מהם לא יראה
        // את הקבוצה בכלל. אין צורך בשום לוגיקה מיוחדת.
        /* 🔴 27.9.26 (ניווט מובייל v2, הכרעת יועד — ר' claude/mobile-nav-spec-2026-09-27.md
           בפרויקט): "מתקנים" ו"גינון" נבלעו בקבוצה אחת "שירותים", בדיוק כמו אצל
           התושב, והבר של המנהל ירד לשלושה יעדים: תקציב · שירותים · השיכון.
           האיבר השלישי בכל פריט הוא **מקטע** — בבועה (openNavSheet) נפתח מרווח
           ברור בין מקטעים. ניהול ההמלצות יושב בתוך servicesAdmin, ולכן כאן
           "ספקים והמלצות" הוא פריט אחד.
           ⚠️ אחראי הגינון החיצוני שורד כאן רק עם "משימות" — והקבוצה מתקפלת
           לטאב רגיל. התווית שנשארת היא של **המקטע** ("גינון"), לא של הקבוצה —
           ר' SECTION_LABELS ב-rebuildAreas. גם מנהל גינון שאין לו מתקנים
           מקבל קבוצה שכל פריטיה מאותו מקטע — ואז היא נקראת "גינון" ונוחתת
           ישר על "נתונים" (SECTION_LANDING), בדיוק כמו עד היום. */
        { group: "services", label: "שירותים", items: [
            ["clubAdmin", "מועדון משפחות", "facilities"],
            ["gymAdmin", "מכון כושר", "facilities"],
            ["weworkAdmin", "WeWork", "facilities"],
            ["gardenStats", "נתוני גינון", "garden"],
            ["gardenPlan",  "תוכנית העבודה", "garden"],
            ["gardenTasks", "משימות", "garden"],
            /* 🌱 4.10 — מפת התשתית: ממטרות, מחשבי השקיה, צנרת ומצב הדשא. */
            ["gardenLawn",  "דשא והשקיה", "garden"]
          ] },
        /* "מדריך" גם אצל המנהל (28.9.26) — אותו מקום כמו אצל התושב. פריט יחיד
           ולכן מתקפל לטאב רגיל בשם "מדריך" (ר' rebuildAreas). */
        { group: "guide", label: "מדריך", items: [["servicesAdmin", "ספקים והמלצות", "guide"]] },
        { group: "shikun", label: "השיכון", items: [["residents", "תושבים"], ["committeeAdmin", "ועד השיכון"], ["mapAdmin", "ניהול מפה"]] }
      ]
    },
    resident: {
      // (2026-08-27) ברירת המחדל היא עמוד הקבלה, לא "הבקשות שלי". כל כניסה
      // חדשה לאפליקציה — של מנהל או של תושב — נוחתת כאן. ר' routeByRole.
      def: "resHome",
      // resMe ("הפרטים שלי") רשום כמסך אבל **לא כטאב** — מגיעים אליו מתפריט
      // המשתמש ומעמוד הבית. הוא על *אותי*, לא יעד ניווט, ושורת הניווט כבר בת 5.
      screens: ["resHome", "resMe", "resRequests", "resSubmit", "resReserve", "resGym", "resWework", "resDirectory", "resMap", "resCommittee", "resServices", "resRecommendations", "resGarden", "resGardenNew", "events"],
      // "שכנים"/"מפת השיכון" אוחדו לכפתור-קבוצה אחד "השיכון" (2026-08-08) — לחיצה
      // עליו פותחת שני תת-כפתורים במקום לנווט ישר (ר' renderNav/toggleGroup).
      // "ועד השיכון" הצטרף כפריט שלישי (2026-08-09) — עץ הוועד, פתוח לכל תושב
      // לצפייה בלבד. עריכה (2026-08-10) עברה לגמרי למסך ניהול נפרד באזור הניהול
      // (committeeAdmin, מנהל-על בלבד) — כאן, גם מנהל-על, רואה תצוגה בלבד.
      tabs: [
        ["resHome", "בית"],
        // "האזור שלי" (2026-09-07) — "הבקשות שלי" ו"הגשת קבלה" אוחדו לקבוצה אחת,
        // באותה תבנית של "מתקנים"/"השיכון". הרקע: כשנולד "מראה שיכון" השורה
        // התנפחה לשישה יעדים, ואז אורך התווית — לא הריפוד — הוא שקבע את המרווח
        // הנראה בין האייקונים (13px ל"בית" מול 49px ל"מראה שיכון"), כך שהקצב
        // נראה קופצני ושום כוונון ריפוד לא יכול היה לתקן זאת. שתי התוויות
        // האלה גם עוסקות באותו דבר — הבקשות שלי מול הוועד — ולכן האיחוד מחזיר
        // את השורה לחמישה יעדים ומקצר את הפער בין התוויות. הגשת קבלה נשארת
        // בהישג יד ישיר גם מכרטיס הפעולות המהיר בעמוד הבית (ר' home.js).
        /* 🔴 27.9.26 (ניווט מובייל v2, הכרעת יועד): ארבעה יעדים בלבד —
           בית · שירותים · השיכון · אירועים. "האזור שלי", "מתקנים" ו"מראה שיכון"
           נבלעו בקבוצת "שירותים", שמחולקת למקטעים (האיבר השלישי) שבבועה
           מופרדים במרווח: החזרים · מתקנים · בשיכון · מראה שיכון (לבד, לבקשת
           יועד). "שריון מועדון" נקרא בניווט "מועדון משפחות". כלל: לכל היותר
           שתי רמות — כפתור בבר ← בועה ← מסך. */
        { group: "services", label: "שירותים", items: [
            ["resSubmit", "הגשת קבלה", "refunds"],   // SA1 (אושר 1.10.26) — היה "הגשת החזר"
            ["resRequests", "הבקשות שלי", "refunds"],
            ["resReserve", "מועדון משפחות", "facilities"],
            ["resGym", "מכון כושר", "facilities"],
            ["resWework", "WeWork", "facilities"],
            ["resGarden", "מראה שיכון", "garden"]
          ] },
        /* "מדריך" (28.9.26, הכרעת יועד) — ספקים/תשתיות וההמלצות יצאו משירותים
           לכפתור משלהם: יש מקום לחמישה יעדים בבר (נמדד 360–440px). */
        { group: "guide", label: "מדריך", items: [
            ["resServices", "ספקים ושירותים", "guide"],
            ["resRecommendations", "המלצות השיכון", "guide"]
          ] },
        { group: "shikun", label: "השיכון", items: [["resMap", "מפת השיכון"], ["resDirectory", "תושבי השיכון"], ["resCommittee", "ועד השיכון"]] },
        ["events", "אירועים"]
      ]
    }
  };
  // מוצא את מפתח-המסך הראשון בתוך רשימת טאבים — בין אם הוא טאב רגיל [key,label]
  // או "קבור" בתוך פריט-קבוצה {group,label,items:[[key,label],...]} (ר' תקציב/השיכון).
  function firstScreenKey(tabs) {
    for (var i = 0; i < tabs.length; i++) {
      var t = tabs[i];
      if (t && t.group) { if (t.items.length) return t.items[0][0]; }
      else if (t) return t[0];
    }
    return null;
  }
  // AREAS הוא תצוגה מסוננת של AREAS_ALL לפי ההרשאות של המשתמש הנוכחי. הוא נבנה
  // מחדש בכל התחברות/החלפת משתמש/כניסה ויציאה ממצב הדמיה (ר' applyUser).
  let AREAS = JSON.parse(JSON.stringify(AREAS_ALL));
  /* שמות מקטעים (27.9.26) — משמשים רק כשקבוצה מצטמצמת למקטע יחיד (ר' rebuildAreas). */
  var SECTION_LABELS = { garden: "גינון", facilities: "מתקנים", refunds: "החזרים" };
  var SECTION_LANDING = { garden: "gardenStats" };
  var SECTION_ICON = { garden: "ginun", facilities: "mitkanim", refunds: "myarea", guide: "guide" };
  function rebuildAreas() {
    var a = AREAS_ALL.admin;
    var screens = a.screens.filter(canScreen);
    // טאב-קבוצה (כמו "תקציב") מסונן לפי הפריטים שבתוכו — אם ההרשאה חוסמת חלק
    // מהם, רק הם נעלמים; אם היא חוסמת את כולם, הקבוצה כולה נעלמת (בלי כותרת ריקה).
    var tabs = a.tabs.map(function (t) {
      if (t && t.group) {
        var items = t.items.filter(function (it) { return canScreen(it[0]); });
        if (!items.length) return null;
        /* קבוצה ששרד בה פריט אחד מתקפלת לטאב רגיל. אחרת אחראי הגינון היה
           מקבל כפתור-קבוצה שנפתח לגיליון עם שורה אחת — ניווט לשום מקום.
           התווית הנשארת היא של *הקבוצה* ולא של הפריט: "גינון" אומר לו איפה
           הוא, בעוד "מעקב" לבדו בבר הניווט לא אומר על מה. */
        /* 27.9.26 — קבוצה שכל מה ששרד בה הוא ממקטע אחד (אחראי/מנהל גינון)
           נקראת בשם המקטע ונוחתת על המסך הראשי שלו, כמו קבוצת "גינון" של פעם. */
        var secs = items.map(function (it) { return it[2] || ""; });
        var oneSec = secs[0] && secs.every(function (x) { return x === secs[0]; }) ? secs[0] : "";
        var label = (oneSec && SECTION_LABELS[oneSec]) || t.label;
        if (items.length === 1) return [items[0][0], label, (oneSec && SECTION_ICON[oneSec]) || ""];
        var landing = t.landing || (oneSec && SECTION_LANDING[oneSec]) || "";
        return { group: t.group, label: label, items: items, landing: landing, icon: (oneSec && SECTION_ICON[oneSec]) || "" };
      }
      return canScreen(t[0]) ? t : null;
    }).filter(Boolean);
    var rt = residentTabs();
    AREAS = {
      admin: { def: firstScreenKey(tabs) || "budget", screens: screens, tabs: tabs },
      resident: {
        def: isClubExternal() ? "resReserve" : AREAS_ALL.resident.def,
        // למשתמש חיצוני אין אזור תושב בפועל. משאירים את המבנה קיים (initialRoute
        // נופל לכאן כברירת מחדל אחרונה) אבל ריק, ומונעים ממנו להגיע לכאן
        // בכלל — ר' routeByRole ומתג המעבר ב-renderControls.
        screens: isClubExternal() ? CLUB_EXT_SCREENS.slice()
               : isExternalUser() ? [] : AREAS_ALL.resident.screens,
        tabs: rt
      }
    };
  }

  /* אזור התושב זהה לכולם — "מראה שיכון" הוא כפתור יחיד שפותח את "הדיווחים
     שלי". ניהול הגינון **אינו** יושב כאן: הוא טאב באזור הניהול, מסונן
     להרשאת "גינון" (ר' AREAS_ALL.admin.tabs ו-SCREEN_PERM.gardenTasks).
     ההפרדה הזאת היא העיקרון של כל המערכת — צד הצפייה של התושב מול צד הניהול —
     ואותו דפוס בדיוק קיים כבר במועדון, במכון, בוועד ובשירותים.
     היוצא מן הכלל היחיד: משתמש חיצוני (קבלן הגינון) אינו תושב — אין לו
     משפחה, קבלות או בקשות — ולכן אין לו כאן מה לעשות. */
  function residentTabs() {
    if (!isExternalUser()) return AREAS_ALL.resident.tabs;
    /* 🏠 16.12 — חיצוני מועדון: טאב יחיד. */
    if (isClubExternal()) return [["resReserve", "מועדון משפחות"]];
    return [];
  }
  // אייקוני קו מונוכרומיים לטאבים (דסקטופ). במובייל האייקון מגיע מ-CSS mask (::before)
  var NAV_ICONS = {
    adminBoard:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="4.5" rx="1.5"/><rect x="13.5" y="11" width="7" height="9.5" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/></svg>',
    resHome:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25"/></svg>',
    budget:      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z"/></svg>',
    expenses:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z"/></svg>',
    planning:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z"/></svg>',
    clubAdmin:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m8.9-4.414c.376.023.75.05 1.124.08 1.131.094 1.976 1.057 1.976 2.192V16.5A2.25 2.25 0 0 1 18 18.75h-2.25m-7.5-10.5H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V18.75m-7.5-10.5h6.375c.621 0 1.125.504 1.125 1.125v9.375m-8.25-3 1.5 1.5 3-3.75"/></svg>',
    // מכון כושר — משקולת. "מתקנים" (כפתור-הקבוצה) — מבנה עם גג, מייצג את
    // המתקנים הפיזיים בשיכון כמכלול ולא מסך ספציפי.
    gymAdmin:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9v6M6 7v10M18 7v10M21 9v6M6 12h12"/></svg>',
    resWework:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="10" rx="1.5"/><path d="M2 19h20M9 15l-1 4M15 15l1 4"/></svg>',
    weworkAdmin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="10" rx="1.5"/><path d="M2 19h20M9 15l-1 4M15 15l1 4"/></svg>',
    resGym:      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9v6M6 7v10M18 7v10M21 9v6M6 12h12"/></svg>',
    myarea:      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg>',
    mitkanim:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8.25 21v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21m0 0h4.5V3.545M12.75 21h7.5V10.75M2.25 21h1.5m18 0h-18M2.25 9l4.5-1.636M18.75 3l-1.5.545m0 6.205 3 1m1.5.5-1.5-.5M6.75 7.364V3h-3v18m3-13.636 10.5-3.819"/></svg>',
    residents:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z"/></svg>',
    // ניהול "ועד השיכון" באזור הניהול — אותו אייקון בדיוק כמו resCommittee
    // (אזור התושב), כי זה אותו נושא/עץ, רק צד קריאה מול צד ניהול.
    committeeAdmin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z"/></svg>',
    // ניהול מיילים (שלב 1, 2026-08-18) — אייקון מעטפה
    emailSettings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75"/></svg>',
    // "שירותים" (2026-08-18) — אותו אייקון בשני הצדדים (resServices לתושב,
    // servicesAdmin לניהול), בדיוק כמו committeeAdmin/resCommittee: אותו נושא,
    // רק צד קריאה מול צד עריכה.
    servicesAdmin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 0 0 4.486-6.336l-3.276 3.277a3.004 3.004 0 0 1-2.25-2.25l3.276-3.276a4.5 4.5 0 0 0-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437 1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008Z"/></svg>',
    resServices: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11.42 15.17 17.25 21A2.652 2.652 0 0 0 21 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 1 1-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 0 0 4.486-6.336l-3.276 3.277a3.004 3.004 0 0 1-2.25-2.25l3.276-3.276a4.5 4.5 0 0 0-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085m-1.745 1.437L5.909 7.5H4.5L2.25 3.75l1.5-1.5L7.5 4.5v1.409l4.26 4.26m-1.745 1.437 1.745-1.437m6.615 8.206L15.75 15.75M4.867 19.125h.008v.008h-.008v-.008Z"/></svg>',
    // כפתור-הקבוצה "שירותים" (27.9.26) — יורש את סמליל resServices, בדיוק
    // כמו ש"ginun" יורש את עלה resGarden — אותו נושא, לא מסך ספציפי.
    /* 27.9.26 — ניווט v2: "שירותים" הוא עכשיו אוסף של כמה עולמות (החזרים,
       מתקנים, ספקים, מראה שיכון) — ארבעה ריבועים במקום המפתח, לבקשת יועד. */
    /* "מדריך" (28.9.26) — ספר פתוח. */
    guide: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25"/></svg>',
    services: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.75" y="3.75" width="6.75" height="6.75" rx="1.75"/><rect x="13.5" y="3.75" width="6.75" height="6.75" rx="1.75"/><rect x="3.75" y="13.5" width="6.75" height="6.75" rx="1.75"/><rect x="13.5" y="13.5" width="6.75" height="6.75" rx="1.75"/></svg>',
    // "המלצות השיכון" (27.9.26) — כוכב, לא מזוהה עם שום אייקון קיים אחר.
    resRecommendations: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m12 2.25 2.86 6.24 6.89.6-5.2 4.56 1.57 6.8L12 16.98l-6.12 3.47 1.57-6.8-5.2-4.56 6.89-.6L12 2.25Z"/></svg>',
    resRequests: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 0 1 0 3.75H5.625a1.875 1.875 0 0 1 0-3.75Z"/></svg>',
    resSubmit:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5"/></svg>',
    resReserve:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z"/></svg>',
    resDirectory: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6.042A8.967 8.967 0 0 0 6 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 0 1 6 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 0 1 6-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0 0 18 18a8.967 8.967 0 0 0-6 2.292m0-14.25v14.25"/></svg>',
    resMap:      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.75V15m6-6v8.25m.503 3.498 4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 0 0-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0Z"/></svg>',
    // ניהול מפת השיכון (3.10.26) — אותו סמליל כמו resMap, צד ניהול.
    mapAdmin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6.75V15m6-6v8.25m.503 3.498 4.875-2.437c.381-.19.622-.58.622-1.006V4.82c0-.836-.88-1.38-1.628-1.006l-3.869 1.934c-.317.159-.69.159-1.006 0L9.503 3.252a1.125 1.125 0 0 0-1.006 0L3.622 5.689C3.24 5.88 3 6.27 3 6.695V19.18c0 .836.88 1.38 1.628 1.006l3.869-1.934c.317-.159.69-.159 1.006 0l4.994 2.497c.317.158.69.158 1.006 0Z"/></svg>',
    // "מראה שיכון" — עלה. הסמליל של המודול, מופיע גם בכותרת המסך ובבר המובייל.
    resGarden:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20"/><path d="M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13"/></svg>',
    // לוח אירועים קהילתי (2026-09-23) — לוח שנה
    events: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5"/></svg>',
    /* הקבוצה יורשת את העלה — הוא כבר מזוהה עם הגינון בשני האזורים. */
    ginun:       '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20"/><path d="M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13"/></svg>',
    gardenInbox: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3.75H6.912a2.25 2.25 0 0 0-2.15 1.588L2.35 13.177a2.25 2.25 0 0 0-.1.661V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 0 0-2.15-1.588H15M2.25 13.5h3.86a2.25 2.25 0 0 1 2.012 1.244l.256.512a2.25 2.25 0 0 0 2.013 1.244h3.218a2.25 2.25 0 0 0 2.013-1.244l.256-.512a2.25 2.25 0 0 1 2.013-1.244h3.859M12 3v8.25m0 0-3-3m3 3 3-3"/></svg>',
    gardenStats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z"/></svg>',
    gardenPlan:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11.35 3.836c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m8.9-4.414c.376.023.75.05 1.124.08 1.131.094 1.976 1.057 1.976 2.192V16.5A2.25 2.25 0 0 1 18 18.75h-2.25m-7.5-10.5H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V18.75m-7.5-10.5h6.375c.621 0 1.125.504 1.125 1.125v9.375m-8.25-3 1.5 1.5 3-3.75"/></svg>',
    // "גינון" באזור הניהול — אותו עלה בדיוק כמו resGarden באזור התושב, לפי
    // אותו כלל שכבר קיים ב-committeeAdmin/resCommittee וב-servicesAdmin/
    // resServices: אותו נושא, אותו סמליל, רק צד ניהול מול צד צפייה.
    /* 🌱 4.10 — ממטרה: ראש + קשתות התזה. */
    gardenLawn:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="15" r="3"/><path d="M12 12V7"/><path d="M5 9a9 9 0 0 1 3-4M19 9a9 9 0 0 0-3-4M3 13a10 10 0 0 1 1-5M21 13a10 10 0 0 0-1-5"/><path d="M4 21h16"/></svg>',
    gardenTasks: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20"/><path d="M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13"/></svg>',
    resGardenNew:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20a10 10 0 0010-10 25.9 25.9 0 00-1.04-7.281 1 1 0 00-1.755-.325C15.833 5.5 13 5.5 9.8 6.1A7 7 0 0011 20"/><path d="M2 21a5 5 0 012.911-4.544C7.613 15.212 8.351 15.24 11 13"/></svg>',
    resCommittee: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z"/></svg>',
    // כפתור-הקבוצה "השיכון" — מייצג את השכונה כמכלול (לא מסך ספציפי)
    shikun:      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.25 21h19.5m-18-18v18m10.5-18v18m6-13.5V21M6.75 6.75h.75m-.75 3h.75m-.75 3h.75m3-6h.75m-.75 3h.75m-.75 3h.75M6.75 21v-3.375c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21M3 3h12m-.75 4.5H21m-3.75 3.75h.008v.008h-.008v-.008Zm0 3h.008v.008h-.008v-.008Zm0 3h.008v.008h-.008v-.008Z"/></svg>',
    // כפתור-הקבוצה "תקציב" — מייצג את מודול התקציב כמכלול (לא מסך ספציפי), ר' AREAS_ALL.admin.tabs
    taktziv:     '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a2.25 2.25 0 0 0-2.25-2.25H15a3 3 0 1 1-6 0H5.25A2.25 2.25 0 0 0 3 12m18 0v6a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 18v-6m18 0V9M3 12V9m18 0a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 9m18 0V6a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 6v3"/></svg>'
  };
  /* צבע הסמליל בבועת הניווט במובייל (27.9.26) — רק הסמליל צבוע, לא רקע.
     אותה פלטה של מקורות המימון (--fund-*) ושל קטגוריות הוועד, כך שלא
     מתנגשים בירוק/אדום/כתום של הסטטוסים. */
  var NAV_TINT = {
    resSubmit: "#3730A3", resRequests: "#475569",
    resReserve: "#6D28D9", clubAdmin: "#6D28D9",
    resGym: "#0E7490", gymAdmin: "#0E7490",
    resWework: "#A16207", weworkAdmin: "#A16207",
    resServices: "#0369A1", servicesAdmin: "#0369A1",
    resRecommendations: "#9D174D",
    resGarden: "#047857", gardenStats: "#047857", gardenPlan: "#047857", gardenTasks: "#047857", gardenLawn: "#047857",
    budget: "#0E7490", expenses: "#3730A3", planning: "#475569",
    resMap: "#0E7490", resDirectory: "#6D28D9", resCommittee: "#3730A3",
    residents: "#6D28D9", committeeAdmin: "#3730A3"
  };
  // שברון קטן שמתהפך כשהקבוצה פתוחה
  var CHEV_ICON = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m19.5 8.25-7.5 7.5-7.5-7.5"/></svg>';
  // איזו קבוצת-ניווט מקופלת (אם יש) פתוחה כרגע. null = הכול סגור.
  // שתי קבוצות קיימות היום: "תקציב" (אזור ניהול, ר' AREAS_ALL.admin.tabs)
  // ו"השיכון" (אזור תושב, ר' AREAS_ALL.resident.tabs) — אותה תבנית בדיוק לשתיהן.
  var openGroup = null;
  // האם screenKey שייך לאיזושהי קבוצת-ניווט באזור הנוכחי — ואם כן, לאיזו
  function groupForScreen(screenKey) {
    var a = AREAS[currentArea];
    if (!a) return null;
    for (var i = 0; i < a.tabs.length; i++) {
      var t = a.tabs[i];
      if (t && t.group) {
        for (var j = 0; j < t.items.length; j++) {
          if (t.items[j][0] === screenKey) return t.group;
        }
      }
    }
    return null;
  }
  // לחיצה על כפתור-הקבוצה עצמו ("השיכון") — פותחת/סוגרת בלי לנווט לשום מסך.
  // אם המסך הנוכחי כבר שייך לקבוצה — היא תמיד תיפתח מחדש בציור הבא (ר' showScreen),
  // כלומר אי-אפשר "לסגור" אותה בזמן שממש נמצאים באחד המסכים שבתוכה — וזה מכוון.
  //
  // 2026-08-08, חידוד שלישי (לבקשת יועד — "אין תנועת החלקה שחושפת את הכפתורים,
  // הם פשוט נפתחים לצד השני ומסתתרים בסוף החלונית", וגם "כשלוחצים כפתור אחר
  // התפריט הנפתח נסגר מיד"): renderNav() עכשיו מצייר את התת-כפתורים תמיד (לא
  // רק כשפתוח), עטופים בכמוסת CSS Grid שרוחבה מונפש בין 0fr ל-1fr — כך שהם
  // תמיד קיימים ב-DOM ופתיחה/סגירה היא טרנזיציית CSS אמיתית שמחליקה, לא בנייה
  // מחדש שקופצת. toggleGroup ו-showScreen לכן רק מחליפים מחלקות במקום, בלי
  // renderNav מלא — כדי שהטרנזיציה תרוץ בכל פעם (animation לא היה חוזר על עצמו
  // באלמנט שנהרס ונוצר מחדש; transition כן, אבל רק אם האלמנט נשאר באותו DOM node).
  /* ---------- קבוצת ניווט במובייל = גיליון תחתון (2026-08-18, גל 2) ----------
     בדסקטופ הקבוצה מתרחבת בתוך שורת הטאבים, וזה עובד יפה — יש שם רוחב.
     במובייל זה נכשל מדידתית: פתיחת "השיכון" הגדילה את תוכן הבר מ-391px ל-657px
     בתוך בר של 364px, ודחפה את שאר הכפתורים אל *מחוץ* למסך — התושב נשאר עם
     קבוצה פתוחה ובלי דרך גלויה לחזור (ממצא 1.2 בדו"ח). במובייל, לכן, לחיצה על
     כותרת קבוצה פותחת גיליון תחתון מעל התוכן: הוא לא מתחרה על רוחב, מציג שם
     מלא לכל פריט, ונסגר בהקשה בחוץ — הדפוס שכל משתמש טלפון כבר מכיר. */
  var navMQ = window.matchMedia("(max-width: 720px)");
  function isMobileNav() { return navMQ.matches; }

  function closeNavSheet() {
    /* 27.9.26 — המחוון חוזר מהקבוצה שנפתחה אל המסך הפעיל (ר' is-menu ב-motion.js) */
    if (nav) nav.querySelectorAll(".app-nav__tab.is-menu").forEach(function (b) { b.classList.remove("is-menu"); });
    /* 🔴 גל 1 (30.9.26, יועד: "תפריט נפתח לא נעלם") — סוגרים *כל* תפריט פתוח,
       ומורידים ממנו את ה-id מיד: אחרת תפריט שנפתח שוב תוך 260ms חלק את
       אותו id עם הישן, והסגירה הבאה תפסה את הישן והשאירה את החדש פתוח. */
    document.querySelectorAll(".nav-sheet").forEach(function (el) {
      el.classList.remove("is-open");
      el.removeAttribute("id");
      el.style.pointerEvents = "none";
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    });
  }

  function openNavSheet(groupKey) {
    closeNavSheet();
    var a = AREAS[currentArea];
    if (!a) return;
    var group = null;
    a.tabs.forEach(function (t) { if (t && t.group === groupKey) group = t; });
    if (!group) return;

    /* 🔴 27.9.26 — ניווט מובייל v2: "בועת כמוסות" במקום גיליון תחתון
       (הכרעת יועד, ר' claude/mobile-nav-spec-2026-09-27.md). בועה צרה שנפתחת
       מעל הכפתור שנלחץ ונסגרת חזרה אליו; כל פריט הוא כמוסת זכוכית עם סמליל
       צבעוני (רק הסמליל צבוע). בין מקטעים (האיבר השלישי ב-items) — מרווח
       ברור עם קו דקיק, בלי כותרות. שמות המחלקות nav-sheet* נשמרו בכוונה:
       closeNavSheet והמאזינים למטה עובדים בדיוק כמו קודם. */
    var prevSec = null;
    var itemsHTML = group.items.map(function (it, i) {
      var sec = it[2] || "";
      var gap = (i > 0 && sec !== prevSec) ? '<div class="nav-sheet__gap" aria-hidden="true"></div>' : '';
      prevSec = sec;
      var ico = NAV_ICONS[it[0]] ? '<span class="nav-sheet__ico">' + NAV_ICONS[it[0]] + '</span>' : '';
      var n = navBadgeCount(it[0]);
      var badge = n ? '<span class="nav-badge">' + (n > 9 ? "9+" : n) + '</span>' : '';
      var tint = NAV_TINT[it[0]] || "#374151";
      return gap + '<button type="button" class="nav-sheet__item' + (it[0] === currentScreen ? " is-active" : "") +
        '" data-screen="' + it[0] + '" style="--tint:' + tint + ';--d:' + (i * 22) + 'ms">' + ico +
        '<span class="nav-sheet__txt">' + CBA.esc(it[1]) + '</span>' + badge + '</button>';
    }).join("");

    var wrap = document.createElement("div");
    wrap.className = "nav-sheet";
    wrap.id = "nav-sheet";
    wrap.dataset.group = groupKey;   /* גל 1: לחיצה חוזרת על אותו טאב סוגרת (toggleGroup) */
    wrap.innerHTML =
      '<div class="nav-sheet__backdrop"></div>' +
      '<div class="nav-sheet__panel" role="dialog" aria-label="' + CBA.esc(group.label) + '">' +
        itemsHTML +
      '</div>';
    /* מיקום: מעל הכפתור, צמוד לקצוות המסך; הבועה "צומחת" מתוך הכפתור. */
    var gbtn = nav && nav.querySelector('.app-nav__tab--group[data-group="' + groupKey + '"]');
    var panel = wrap.querySelector(".nav-sheet__panel");
    if (gbtn && !isMobileNav()) {
      /* גל 1 (30.9.26, F2) — דסקטופ: תפריט לבן מתחת לטאב, מיושר לקצה הימני שלו */
      wrap.classList.add("nav-sheet--desk");
      var zd = parseFloat(getComputedStyle(document.body).zoom) || 1;   /* body{zoom:1.05} במסך רחב */
      var rd = gbtn.getBoundingClientRect(), vwd = document.documentElement.clientWidth, Wd = 264 * zd;
      var leftd = Math.max(10, Math.min(vwd - Wd - 10, rd.right - Wd));
      panel.style.left = (leftd / zd) + "px";
      panel.style.top = ((rd.bottom + 8) / zd) + "px";
      panel.style.transformOrigin = ((rd.right - leftd) / zd) + "px -8px";
    } else if (gbtn) {
      var r = gbtn.getBoundingClientRect(), vw = document.documentElement.clientWidth;
      var W = 212, cx = r.left + r.width / 2;
      var left = Math.max(10, Math.min(vw - W - 10, cx - W / 2));
      panel.style.left = left + "px";
      panel.style.transformOrigin = (cx - left) + "px calc(100% + 30px)";
    }
    document.body.appendChild(wrap);
    /* 🔴 ממצא 27 (2026-09-22) — ההערה הקודמת כאן הייתה נכונה לגבי
       הטרנזיציה ושגויה לגבי המחיר: **בלשונית שאינה גלויה rAF אינו רץ**,
       והגיליון נשאר מתחת לקצה המסך — בלתי נראה אבל חוסם. קריאת
       offsetWidth מאלצת את אותו חישוב סגנון בלי התלות הזאת. */
    void wrap.offsetWidth;
    wrap.classList.add("is-open");

    wrap.querySelector(".nav-sheet__backdrop").addEventListener("click", closeNavSheet);
    /* 27.9.26 (יועד: "בגלילה הרשימה לא נעלמת") — כל ניסיון גלילה מחוץ לבועה
       סוגר אותה, כמו הקשה בחוץ. */
    var bd = wrap.querySelector(".nav-sheet__backdrop");
    bd.addEventListener("touchmove", closeNavSheet, { passive: true });
    bd.addEventListener("wheel", closeNavSheet, { passive: true });
    if (gbtn) gbtn.classList.add("is-menu");
    wrap.addEventListener("click", function (e) {
      var b = e.target.closest(".nav-sheet__item[data-screen]");
      if (!b) return;
      closeNavSheet();
      showScreen(b.dataset.screen);
    });
  }
  // סוגרים גיליון פתוח אם המסך התרחב לדסקטופ תוך כדי (סיבוב טלפון/שינוי חלון)
  if (navMQ.addEventListener) navMQ.addEventListener("change", function () { closeNavSheet(); });   /* גל 1: גם תפריט הדסקטופ */
  window.CBA = window.CBA || {};
  window.CBA.closeNavSheet = closeNavSheet;

  function toggleGroup(g) {
    /* 🔴 22.9 — קבוצה עם "landing" (גינון → נתונים): כשהמשתמש עוד לא
       בתוך הקבוצה, הלחיצה **מנווטת** ישר למסך הראשי שלה. showScreen כבר
       פותח את הקבוצה שמכילה את המסך, ולכן תתי-הכפתורים נחשפים איתו.
       מתוך הקבוצה — ההתנהגות הרגילה (פתיחה/סגירה, או הגיליון בטלפון). */
    var a = AREAS[currentArea], grp = null;
    if (a) a.tabs.forEach(function (t) { if (t && t.group === g) grp = t; });
    if (grp && grp.landing &&
        grp.items.some(function (it) { return it[0] === grp.landing; }) &&
        !grp.items.some(function (it) { return it[0] === currentScreen; })) {
      showScreen(grp.landing);
      return;
    }
    /* 🔴 גל 1 (30.9.26, ספר האבנים F2) — גם בדסקטופ הקבוצה נפתחת כתפריט
       (openNavSheet מציב אותו מתחת לטאב). ההרחבה בתוך השורה (openGroup)
       נשארת בקוד אבל מוסתרת ב-css/frame.css — ביטול: להחזיר את התנאי
       isMobileNav() לשורה הבאה. */
    /* 🔴 גל 1 (30.9.26) — לחיצה שנייה על אותו טאב סוגרת את התפריט. בדסקטופ
       הכותרת (z 30) מעל הרקע השקוף של התפריט (z 20), כך שהלחיצה מגיעה לטאב
       ולא לרקע — ובלי הבדיקה הזאת התפריט פשוט נפתח מחדש. */
    var openSheet = document.getElementById("nav-sheet");
    if (openSheet && openSheet.dataset.group === g) { closeNavSheet(); return; }
    openNavSheet(g); return;
  }
  // 2026-08-08, גרסה שישית — חזרה לתפריט "מתרחב" בתוך שורת הטאבים עצמה (לא
  // dropdown צף) לבקשת יועד המפורשת, אחרי שה-dropdown האנכי (גרסה 5) התברר
  // כלא אינטואיטיבי ("לא הבנתי שזה השינוי שיקרה"). ההבדל המהותי מהניסיונות
  // ההיסטוריים (1-3, שגם הם היו in-flow וגם נכשלו): אז ה-nav (בדסקטופ) היה
  // shrink-to-fit ללא תקרה, אז כשהקבוצה גדלה — כל הקופסה של ה-nav גדלה איתה
  // וזזה (ר' ההסבר המפורט ב-style.css ליד .app-nav ולמעלה ב-updateNavMaxWidth).
  // עכשיו יש תקרת-רוחב יציבה (--nav-max-w, לא תלויה בתוכן הקבוצה) ו-nav הוא
  // overflow-x:auto בשני המצבים — בדיוק כמו שהבר התחתון במובייל כבר עובד —
  // כך שגדילת התוכן הפנימי לעולם לא מזיזה את הקופסה של ה-nav עצמה, רק ממלאת
  // או גולשת מעבר לתקרה (ואז גוללים אליה, ר' applyNavGroupState).
  // מיישם את מצב הפתיחה/סגירה של קבוצות-הניווט על ה-DOM הקיים (בלי renderNav).
  function applyNavGroupState() {
    if (!nav) return;
    nav.querySelectorAll("[data-group-wrap]").forEach(function (wrap) {
      var isOpen = openGroup === wrap.dataset.groupWrap;
      wrap.classList.toggle("is-open", isOpen);
      var btn = wrap.querySelector(".app-nav__tab--group");
      if (btn) btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
      // מדרג מחדש את זמן-ההשהיה של כל תת-כפתור בכל פתיחה (לא רק בציור הראשוני)
      var STAGGER_MS = 45;
      wrap.querySelectorAll(".app-nav__tab--sub").forEach(function (sub, i) {
        sub.style.transitionDelay = (i * STAGGER_MS) + "ms";
      });
      // אחרי שהתוכן הפנימי (עכשיו in-flow, ר' style.css) באמת סיים להתרחב —
      // גוללים את הקבוצה כולה (כולל התת-כפתורים שנחשפו) לתוך התצוגה, כדי
      // שברוחב צר (או הרבה טאבים) היא לא תישאר גלולה-מחוץ-לתצוגה בלי שהמשתמש
      // ידע שיש שם עוד תוכן. transitionend-גייטד (לא setTimeout קבוע) כי
      // משך ההרחבה תלוי במספר תת-הכפתורים ולא ידוע מראש.
      if (isOpen) {
        var itemsEl = wrap.querySelector(".app-nav__group-items");
        if (itemsEl) {
          var onEnd = function (e) {
            if (e.target !== itemsEl) return;
            if (e.propertyName !== "grid-template-columns") return;
            itemsEl.removeEventListener("transitionend", onEnd);
            if (wrap.classList.contains("is-open")) {
              wrap.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });
            }
          };
          itemsEl.addEventListener("transitionend", onEnd);
        }
      }
    });
  }
  // הערה חשובה (2026-08-08, נבדק אמפירית ב-Playwright): נוסה כאן קודם תקרת
  // max-width נמדדת-JS על nav שנשאר shrink-to-fit (מתכווץ לפי תוכן) — זה
  // התברר לא-יציב: גם עם תקרה, ה-nav עדיין *גדל בפועל* לאורך כל שלב ההרחבה
  // (עד שמגיע לתקרה), ואיתו זז כל טאב שבתוכו כולל הפעיל — אותו באג בדיוק,
  // רק מוסתר בקצה. הפתרון היציב באמת (ר' style.css — .app-nav ב-
  // @media(min-width:721px)): flex:1 קבוע, לא shrink-to-fit בכלל — קופסת
  // ה-nav תמיד באותו רוחב (נגזר משכניו בשורת flex, לא מהתוכן הפנימי שלה),
  // בדיוק כמו הבר התחתון במובייל שכבר תמיד ברוחב calc(100%-24px) קבוע בלי
  // תלות במספר הטאבים. אין יותר צורך במדידת JS בכלל — ה-flex algorithm עושה
  // את זה נכון וישירות.
  // מרענן את "has-active" (טקסט מודגש) על כותרות הקבוצות לפי המסך הנוכחי —
  // בלי renderNav מלא, כדי לא להפריע לטרנזיציית הפתיחה/סגירה שאולי רצה עכשיו.
  function updateGroupHasActive() {
    if (!nav) return;
    var a = AREAS[currentArea];
    if (!a) return;
    a.tabs.forEach(function (t) {
      if (!(t && t.group)) return;
      var groupActive = t.items.some(function (it) { return it[0] === currentScreen; });
      var btn = nav.querySelector('.app-nav__tab--group[data-group="' + t.group + '"]');
      if (btn) btn.classList.toggle("has-active", groupActive);
    });
  }

  function renderNav(area) {
    if (!nav) return;
    // שומרים את "המחוון הנוזלי" (nav-indicator, מתווסף ע"י motion.js) לפני שמוחקים
    // את תוכן הניווט — אחרת הוא נהרס ונוצר מחדש בכל רענון, וזה מה שגרם לרקע השחור
    // מתחת לטאב הפעיל "לרוץ" מחדש מאפס בכל רענון תגיות, במקום פשוט להישאר במקום.
    var keepIndicator = nav.querySelector(".nav-indicator");
    if (keepIndicator && keepIndicator.parentNode) keepIndicator.parentNode.removeChild(keepIndicator);
    var html = "";
    AREAS[area].tabs.forEach(function (t) {
      // כפתור-קבוצה מתקפל ("השיכון") — פותח תת-תפריט של שני כפתורים במקום לנווט.
      // התת-כפתורים מצוירים מיד אחריו ב-DOM, כך שב-RTL הם נפתחים משמאלו,
      // ופס הכפתורים כולו "זז ימינה" בטבעיות (הרוחב הנוסף בולע את המרווח הגמיש
      // שאחרי הלוגו — ר' .app-brand { margin-inline-end:auto } ב-style.css).
      if (t && t.group) {
        // "has-active" (לא "is-active"!) בכוונה: כפתור-הקבוצה עצמו אף פעם לא
        // מקבל את קפסולת ה"פעיל" הכהה/המחוון הנוזלי — זה שמור לתת-הכפתור
        // המדויק שבאמת מוצג. has-active הוא רק רמז עדין (טקסט מודגש) לכך
        // שהמסך הנוכחי נמצא בתוך הקבוצה הזו.
        //
        // עדכון 2026-08-08 (לבקשת יועד — התפריט "השיכון" נפתח מהר מדי ולא היה
        // ברור שהוא כותרת-על לשני התת-כפתורים): כל הקבוצה (הכותרת + התת-
        // כפתורים, כשפתוחה) עטופה ב-.app-nav__group, שמקבלת "כרית" רקע עדינה
        // משלה כשפתוחה — כך שהיא נראית פיזית כמו מכל אחד שמכיל את שניהם,
        // ולא כשלושה כפתורים שווים זה ליד זה. התת-כפתורים גם נכנסים אחד-אחרי-
        // השני (מדורג, ר' STAGGER_MS) ולא בבת אחת, כדי שהעין תספיק לעקוב.
        var groupActive = t.items.some(function (it) { return it[0] === currentScreen; });
        var isOpen = openGroup === t.group;
        var gkey = t.icon || t.group;
        var gico = NAV_ICONS[gkey] ? '<span class="app-nav__ico">' + NAV_ICONS[gkey] + '</span>' : '';
        // תגית-מספר על כותרת הקבוצה עצמה = סכום ההתרעות של כל הפריטים שבתוכה
        // (למשל "ניהול הוצאות" שיושב היום בתוך קבוצת "תקציב") — כדי שהתרעה לא
        // "תיעלם" מהעין רק כי הטאב שלה מקופל בתוך קבוצה סגורה.
        var gn = t.items.reduce(function (sum, it) { return sum + navBadgeCount(it[0]); }, 0);
        var gbadge = gn ? '<span class="nav-badge">' + (gn > 9 ? "9+" : gn) + '</span>' : '';
        var groupHtml = '<button type="button" class="app-nav__tab app-nav__tab--group' +
          (groupActive ? " has-active" : "") +
          '" data-group="' + t.group + '" aria-expanded="' + (isOpen ? "true" : "false") + '">' +
          gico + CBA.esc(t.label) + gbadge + '<span class="app-nav__chev">' + CHEV_ICON + '</span></button>';
        // התת-כפתורים תמיד מצוירים ל-DOM (לא רק כשפתוח) — עטופים בכמוסת
        // .app-nav__group-items שרוחבה (grid-template-columns) עובר טרנזיציה
        // אמיתית בין 0fr ל-1fr כשמוסיפים/מסירים is-open. זו התנועה ש"חושפת"
        // אותם בהחלקה אמיתית, בניגוד לפתיחה הקודמת שהייתה בנייה מחדש של ה-DOM.
        var STAGGER_MS = 45;
        var itemsHtml = t.items.map(function (it, i) {
          var sico = NAV_ICONS[it[0]] ? '<span class="app-nav__ico">' + NAV_ICONS[it[0]] + '</span>' : '';
          var sn = navBadgeCount(it[0]);
          var sbadge = sn ? '<span class="nav-badge">' + (sn > 9 ? "9+" : sn) + '</span>' : '';
          return '<button type="button" class="app-nav__tab app-nav__tab--sub' +
            (it[0] === currentScreen ? " is-active" : "") + '" data-screen="' + it[0] +
            '" style="transition-delay:' + (i * STAGGER_MS) + 'ms">' + sico + CBA.esc(it[1]) + sbadge + '</button>';
        }).join("");
        groupHtml += '<div class="app-nav__group-items"><div class="app-nav__group-items-inner">' + itemsHtml + '</div></div>';
        html += '<div class="app-nav__group' + (isOpen ? " is-open" : "") + '" data-group-wrap="' + t.group + '">' + groupHtml + '</div>';
        return;
      }
      var ikey = (t[2] && NAV_ICONS[t[2]]) ? t[2] : t[0];
      var ico = NAV_ICONS[ikey] ? '<span class="app-nav__ico">' + NAV_ICONS[ikey] + '</span>' : '';
      var n = navBadgeCount(t[0]);
      var badge = n ? '<span class="nav-badge">' + (n > 9 ? "9+" : n) + '</span>' : '';
      // מסמנים "פעיל" לפי המסך הנוכחי (לא תמיד הראשון ברשימה) — כדי שרענון תגיות
      // ההתרעות (שקורה כל כמה שניות, ראה refreshAlerts) לא "יקפיץ" את הטאב הפעיל.
      /* 🔴 ממצא 17 — `is-active` היא מחלקה ויזואלית בלבד: קורא מסך לא
         ידע באיזו לשונית המשתמש נמצא. `aria-current` הוא מה שאומר זאת. */
      html += '<button type="button" class="app-nav__tab' + (t[0] === currentScreen ? " is-active" : "") + '"' +
        (t[0] === currentScreen ? ' aria-current="page"' : '') +
        ' data-screen="' + t[0] + '">' + ico + CBA.esc(t[1]) + badge + '</button>';
    });
    nav.innerHTML = html;
    /* יעד יחיד שאינו כפתור-קבוצה = אין ניווט: הוא נצבע כטאב פעיל על כל רוחב
       הבר, נראה ככפתור ענק, ולחיצה עליו לא עושה כלום. מסמנים ל-CSS שיסתיר אותו.
       התנאי "לא קבוצה" הוא מה שהופך את זה לבטוח, ולא הגבלה למשתמש חיצוני:
       נמדד (7.9.26) שכל מנהל-תחום-בודד קיים מקבל דווקא **כפתור-קבוצה** —
       תקציב→[תקציב], מועדון/מכון→[מתקנים], תושבים→[השיכון] — והוא אינטראקטיבי
       ולכן נשאר. שני התפקידים היחידים שמקבלים טאב בודד ורגיל הם אחראי הגינון
       החיצוני ומנהל הגינון, ושניהם חדשים. אפס רגרסיה. */
    var tabsNow = AREAS[area].tabs;
    document.body.dataset.navSingle =
      (tabsNow.length === 1 && !tabsNow[0].group) ? "1" : "";
    if (keepIndicator) nav.insertBefore(keepIndicator, nav.firstChild);
  }
  /* --- התרעות (2026-08): שני מקורות —
     (א) מקומי, מיידי, מהזיכרון: הוצאות ממתינות/בבדיקה + סעיפים בחריגת תקציב
         (CBA.data.getAlertCounts) — מחושב בלי קריאת רשת, אפשר לרענן בתדירות גבוהה.
     (ב) שריוני מועדון ממתינים לאישור מנהל: דורש קריאת רשת (Calendar דרך Apps
         Script) — מרוענן בתדירות נמוכה יותר ורק כשמחוברים כמנהל, כדי לא להעמיס.
     שתי התוצאות מוצגות בשלושה מקומות: נקודה אדומה על כפתור המשתמש, תגית מספר
     על טאבי הניווט הרלוונטיים ("ניהול הוצאות"/"שריון מועדון"), ורשימה אמיתית
     בתוך המגש הנפתח (userPanelHTML) — כל אלה קודם היו קיימים ויזואלית אבל לא
     הציגו שום דבר אמיתי (הפעמון תמיד אמר "אין התראות חדשות"). */
  var notif = { pendingExpenses: 0, reviewExpenses: 0, overBudget: 0, pendingClub: 0, clubChecked: false, lawnEdits: 0 };
  var clubAlertsInFlight = false;

  function navBadgeCount(screenKey) {
    if (screenKey === "expenses") return can(PERM.BUDGET) ? notif.pendingExpenses + notif.reviewExpenses : 0;
    if (screenKey === "clubAdmin") return can(PERM.CLUB) ? notif.pendingClub : 0;
    /* 🌱 גל ב' (6.10) — דיוקי גבול מתושבים שממתינים לגנן/מנהל. */
    if (screenKey === "gardenLawn") return can(PERM.GARDEN) ? notif.lawnEdits : 0;
    return 0;
  }
  window.CBA.lawnEditsCount = function () { return notif.lawnEdits; };
  window.CBA.setLawnEditsCount = function (n) {
    n = Math.max(0, n | 0);
    if (n === notif.lawnEdits) return;
    notif.lawnEdits = n;
    if (inited) renderNav(currentArea);
  };
  /* שאילתת שוויון אחת ל-Firestore (בלי Apps Script), רק לצוות הגינון,
     פעם אחת אחרי העלייה. מסך "דשא והשקיה" מעדכן את המונה בעצמו. */
  function refreshLawnEdits() {
    if (!can(PERM.GARDEN) || !(window.CBA.gardenAssets && CBA.gardenAssets.loadPendingEdits)) return;
    CBA.gardenAssets.loadPendingEdits(function (r) { if (r && r.ok) window.CBA.setLawnEditsCount((r.edits || []).length); });
  }
  // ההתראות מסוננות לפי הרשאה — מי שמנהל רק את המועדון לא צריך לראות חריגות תקציב
  function alertsTotal() {
    return (can(PERM.BUDGET) ? notif.pendingExpenses + notif.reviewExpenses + notif.overBudget : 0) +
           (can(PERM.CLUB) ? notif.pendingClub : 0);
  }

  function refreshAlertsLocal() {
    if (!(window.CBA.data && CBA.data.getAlertCounts)) return;
    var c = CBA.data.getAlertCounts();
    // מרעננים ניווט/תפריט משתמש רק אם מספר ההתראות באמת השתנה — קודם זה קרה
    // בכל מחזור (כל 3 שניות) גם כשכלום לא השתנה, וזה מה שגרם לניווט "להבהב".
    var changed = c.pendingExpenses !== notif.pendingExpenses || c.reviewExpenses !== notif.reviewExpenses || c.overBudget !== notif.overBudget;
    notif.pendingExpenses = c.pendingExpenses;
    notif.reviewExpenses = c.reviewExpenses;
    notif.overBudget = c.overBudget;
    if (inited && changed) { renderNav(currentArea); renderControls(); refreshHomeIfOpen(); }
  }
  /* (3.10.26 ערב, החלטת יועד: "לטעון רק בפתיחת המגש") — מונה שריוני המועדון
     עלה 3.4 שניות של Apps Script בכל פתיחה, ועוד אחת כל 45 שניות של פעילות.
     עכשיו הוא נשאל רק כשהמגש פתוח (או כשמסך ניהול המועדון פתוח — הוא מעדכן את
     המונה בעצמו, ר' setClubPendingCount). כל הקוראים האחרים (עלייה, טיימר, חזרה
     לטאב, אחרי רענון) נשארו במקומם ופשוט לא עושים כלום כשהמגש סגור. */
  function clubTrayOpen() {
    var p = document.getElementById("user-panel");
    return !!(p && !p.hidden);
  }
  function refreshAlertsClub() {
    if (clubAlertsInFlight) return;
    // (2026-08-18, ממצא 2.1 בדו"ח הבדיקה) מנהל בלי הרשאת מועדון דילג כאן החוצה
    // בלי לסמן שהבדיקה הסתיימה — ולכן notif.clubChecked נשאר false לנצח, והמגש
    // הציג לו "בודק התראות…" בלי סוף (נמדד: גם אחרי 6 שניות וגם אחרי רענון).
    // אין לו הרשאת מועדון = אין מה לבדוק, וזו תשובה סופית ולא "עוד לא בדקנו".
    if (!can(PERM.CLUB)) {
      if (!notif.clubChecked) { notif.clubChecked = true; if (inited) renderControls(); }
      return;
    }
    if (!clubTrayOpen()) return;   // ר' ההערה ליד clubTrayOpen
    if (!(window.CBA.connected && CBA.data && CBA.data.getClubList)) return;
    clubAlertsInFlight = true;
    CBA.data.getClubList(function (res) {
      clubAlertsInFlight = false;
      if (res && res.ok) {
        notif.pendingClub = (res.reservations || []).filter(function (r) { return r.status === "pending"; }).length;
        notif.clubChecked = true;
        if (inited) { renderNav(currentArea); renderControls(); refreshHomeIfOpen(); }
      }
    });
  }
  /* הזרעה מעמוד הבית (2026-09-09). `homeExtras` מחזירה גם את רשימת השריונים
     כשלמשתמש יש הרשאת מועדון — אותה תשובה בדיוק של `action=clubList`. במקום
     קריאת רשת נוספת לאותו מידע, עמוד הבית מזין אותה לכאן.
     ⚠️ מסמן `clubChecked` גם כשהתשובה ריקה — אחרת המגש היה נשאר על
        "בודק התראות…" לנצח, בדיוק התקלה שתוקנה ב-18.8. */
  window.CBA.seedClubAlerts = function (res) {
    if (!res || !res.ok) return false;
    /* 🔴 שתי הצורות (2026-09-16). מהיום השרת מחזיר `pending` — מספר —
       במקום 187 ימים של שריונים, שכללו אימייל ומזהה משפחה ונשלחו
       רק כדי להיספר. הצורה הישנה נשארת נתמכת כדי שלא תיווצר תלות
       בסדר הדיפלוי.
       ⚠️ `typeof === "number"`: אפס ממתינים הוא תשובה תקפה. */
    notif.pendingClub = (typeof res.pending === "number")
      ? res.pending
      : (res.reservations || []).filter(function (r) { return r.status === "pending"; }).length;
    notif.clubChecked = true;
    if (inited) { renderNav(currentArea); renderControls(); }
    return true;
  };
  // חשוף לשאר המסכים (למשל expenses.js אחרי כל פעולה) כדי שהתגיות יתעדכנו מיד,
  // בלי לחכות למחזור הרענון התקופתי.
  window.CBA.refreshAlerts = function () { refreshAlertsLocal(); refreshAlertsClub(); };

  /* עוטף לשער ההזרעה של עמוד הבית (2026-09-15). אם שכבת הנתונים
     עדיין לא מכירה אותו — נופלים לשעון הקבוע, בדיוק כמו קודם. */
  function hxWait(cb, ms) {
    if (window.CBA.data && CBA.data.homeExtrasWhenSettled) {
      CBA.data.homeExtrasWhenSettled(cb, ms);
      return;
    }
    setTimeout(cb, ms);
  }
  // מסך "שריון מועדון — ניהול" כבר שולף בעצמו את רשימת השריונים (לתצוגה שלו) —
  // כך הוא יכול לעדכן את הספירה הגלובלית ישירות בלי קריאת רשת כפולה.
  window.CBA.setClubPendingCount = function (n) {
    notif.pendingClub = n; notif.clubChecked = true;
    if (inited) { renderNav(currentArea); renderControls(); }
  };

  /* (2026-08-27) עמוד הקבלה מציג את ספירות ההתראות. כשהן משתנות ברקע והוא
     המסך הפעיל — מציירים אותו מחדש, אחרת המספר על המסך משקר. נקרא רק
     מהמקומות שכבר זיהו שינוי אמיתי, לא בכל מחזור רענון. */
  function refreshHomeIfOpen() {
    if (inited && currentScreen === "resHome" && CBA.screens.resHome) showScreen("resHome");
    /* גל 2 — לוח הניהול מציג את אותן ספירות, ולכן מתרענן באותו רגע */
    else if (inited && currentScreen === "adminBoard" && CBA.screens.adminBoard) showScreen("adminBoard");
  }

  function setArea(area) {
    if (area === "admin" && !hasAnyAdmin()) area = "resident";   // אין הרשאת ניהול — אין אזור ניהול
    if (!AREAS[area]) area = "resident";
    currentArea = area;
    document.body.dataset.area = area;
    openGroup = null;   // מעבר אזור — כל קבוצת-ניווט מתקפלת שהייתה פתוחה נסגרת
    renderNav(area);
    renderControls();   // מרענן את תפריט המשתמש כדי שמתג המעבר ישקף את האזור הנוכחי
    showScreen(AREAS[area].def);
  }
  // ניתוב לפי תפקיד: מנהל → אזור ניהול (עם מעבר לתושב); תושב → אזור תושב בלבד.
  // משתמש ב-initialRoute (לא setArea) כדי לשחזר את המסך האחרון אם רענון עמוד הביא אותנו לכאן.
  /* ---------- מצב הדמיית תושב (כלי פיתוח, 2026-08-06) ----------
     מאפשר למנהל להיכנס לאזור התושב "בתור" תושב מסוים ולראות בדיוק מה הוא רואה.
     זהות ההדמיה חיה בזיכרון בלבד — רענון דף מחזיר לזהות האמיתית, וכל הכתיבות
     לגיליון ממשיכות להתבצע תחת המשתמש האמיתי. כלי זמני לשלב הפיתוח. */
  let simUser = null;
  function applyUser() {
    window.CBA.user = simUser || currentUser;
    window.CBA.perms = myPerms();
    window.CBA.isSuper = isSuper();
    rebuildAreas();
  }
  window.CBA.isSimulating = function () { return !!simUser; };

  function startSim(opt) {
    simUser = { name: opt.label, email: "(הדמיה)", role: "תושב", perms: [], familyId: opt.rid, house: opt.rid };
    applyUser();
    renderSimBanner();
    setArea("resident");
  }

  /* הדמיית *תפקיד* ולא תושב (2026-09-07) — כדי לראות את הצד של אחראי הגינון
     בלי לפתוח לו משתמש אמיתי. חשוב להבין את הגבול: ההדמיה משנה רק מה שהלקוח
     *מצייר* — שורת הניווט, המסך שנפתח, מה שהמסך מחליט להראות. כל קריאה לשרת
     ממשיכה לרוץ תחת המושג החתום האמיתי שלך, ולכן ההרשאות עצמן אינן מודמות.
     זו הסיבה שהבאנר אומר את זה במפורש: זו בדיקת ממשק, לא בדיקת מידור. */
  var SIM_ROLES = [
    { key: "garden", label: "אחראי הגינון", role: "אחראי גינון",
      perms: [PERM.GARDEN], isExternal: true,
      hint: "משתמש חיצוני — רואה רק את משימות השבוע. תצוגה בלבד: ההרשאות מול השרת נשארות שלך" },
    /* 🏠 16.12 — חיצוני מועדון: מסך המועדון בלבד. */
    { key: "clubExt", label: "תיאום מועדון (חיצוני)", role: "חיצוני מועדון",
      perms: [], isExternal: true, externalScope: "club",
      hint: "משתמש חיצוני — רואה רק את מסך המועדון. תצוגה בלבד: ההרשאות מול השרת נשארות שלך" }
  ];
  function startRoleSim(key) {
    var r = null;
    SIM_ROLES.forEach(function (o) { if (o.key === key) r = o; });
    if (!r) return;
    simUser = { name: r.label, email: "(הדמיה)", role: r.role,
                perms: r.perms.slice(), isExternal: !!r.isExternal,
                externalScope: r.externalScope || "",
                familyId: "", house: "", isRoleSim: true };
    applyUser();
    renderSimBanner();
    // אחראי הגינון חי באזור הניהול, לא באזור התושב — ר' AREAS_ALL.admin.tabs.
    setArea(hasAnyAdmin() ? "admin" : "resident");
  }
  function stopSim() {
    simUser = null;
    applyUser();
    renderSimBanner();
    setArea(hasAnyAdmin() ? "admin" : "resident");
  }
  function renderSimBanner() {
    let bar = document.getElementById("sim-banner");
    if (!simUser) { if (bar) bar.remove(); document.body.classList.remove("has-sim"); return; }
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "sim-banner";
      bar.className = "sim-banner";
      document.body.appendChild(bar);
    }
    // ניסוח קצר יותר להדמיית תפקיד — "רואה בתור" + הסתייגות היה נשבר לשתי
    // שורות בטלפון, והבאנר הוא רצועה קבועה שגוזלת גובה מכל מסך מתחתיו.
    bar.innerHTML =
      '<span class="sim-banner__txt">מצב הדמיה — ' +
        (simUser.isRoleSim
          ? '<b>' + CBA.esc(simUser.name) + '</b> <i>· תצוגה בלבד</i>'
          : 'רואה בתור <b>' + CBA.esc(simUser.name) + '</b>') + '</span>' +
      '<button type="button" class="sim-banner__x" id="sim-exit">צא מהדמיה</button>';
    document.body.classList.add("has-sim");
    bar.querySelector("#sim-exit").addEventListener("click", stopSim);
  }

  /* בורר התושב להדמיה — משתמש באותה רשימת תושבים של השלמת השמות בטופס ההוצאות */
  function openSimPicker() {
    const wrap = document.createElement("div");
    wrap.className = "peek-backdrop";
    wrap.id = "sim-picker";
    wrap.innerHTML =
      '<div class="peek sim-pick" role="dialog" aria-label="בחירת תפקיד או תושב להדמיה">' +
        '<div class="peek__head"><span class="peek__title">מצב הדמיה</span>' +
          '<button class="peek__x" aria-label="סגור">×</button></div>' +
        '<div class="sim-pick__body">' +
          '<div class="sim-pick__roles">' +
            SIM_ROLES.map(function (r) {
              return '<button type="button" class="sim-pick__role" data-role="' + r.key + '">' +
                '<b>' + CBA.esc(r.label) + '</b><span>' + CBA.esc(r.hint) + '</span></button>';
            }).join("") +
          '</div>' +
          '<div class="sim-pick__sep"><span>או תושב מסוים</span></div>' +
          '<input class="field-input" id="sim-q" type="text" placeholder="הקלד/י שם תושב…" autocomplete="off">' +
          '<div class="sim-pick__list" id="sim-list"><div class="sim-pick__empty">טוען רשימת תושבים…</div></div>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    const close = function () { wrap.remove(); };
    wrap.addEventListener("click", function (e) { if (e.target === wrap) close(); });
    wrap.querySelector(".peek__x").addEventListener("click", close);

    wrap.querySelectorAll("[data-role]").forEach(function (b) {
      b.addEventListener("click", function () { close(); startRoleSim(b.dataset.role); });
    });

    const listEl = wrap.querySelector("#sim-list");
    const qEl = wrap.querySelector("#sim-q");
    CBA.data.residentPickerOptions(function (opts) {
      const all = opts || [];
      if (!all.length) { listEl.innerHTML = '<div class="sim-pick__empty">לא הצלחנו לטעון את רשימת התושבים</div>'; return; }
      function draw() {
        const q = (qEl.value || "").trim();
        const idx = all.map(function (o, i) { return i; })
          .filter(function (i) { return !q || all[i].label.indexOf(q) !== -1; })
          .slice(0, 60);
        listEl.innerHTML = idx.length
          ? idx.map(function (i) { return '<button type="button" class="sim-pick__item" data-i="' + i + '">' + CBA.esc(all[i].label) + '</button>'; }).join("")
          : '<div class="sim-pick__empty">לא נמצא תושב בשם הזה</div>';
      }
      draw();
      qEl.addEventListener("input", draw);
      listEl.addEventListener("click", function (e) {
        const b = e.target.closest("[data-i]"); if (!b) return;
        const opt = all[parseInt(b.dataset.i, 10)];
        if (opt) { close(); startSim(opt); }
      });
      qEl.focus();
    });
  }

  function routeByRole() {
    applyUser();
    // (2026-08-27) תמיד אזור התושב כברירת מחדל, גם למנהל־על. אם יש מסלול טרי
    // (רענון תוך חצי שעה) initialRoute יחזיר לאזור הניהול בעצמו.
    // היוצא מן הכלל: משתמש חיצוני אינו תושב ואין לו שם כלום (2026-09-07).
    /* 🏠 16.12 — חיצוני מועדון חי באזור התושב (מסך המועדון בלבד), לא בניהול. */
    initialRoute(isExternalUser() && !isClubExternal() ? "admin" : "resident");
  }

  /* שלד טעינה — מבנה shimmer שדומה למסך התקציב, כדי שהמעבר לא ירגיש קופצני */
  /* 🔴 28.9.26 — מסך הפתיחה (#boot-splash ב-index.html, עיצוב ב-loading.css).
     bootReveal: הלוגו עף אל הלוגו שבכותרת, והמסך הראשון נכנס מדורג.
     מינימום ~0.7ש' מתחילת הטעינה — גם כשיש מטמון — כדי שהאנימציה עקבית
     ולא "מהבהבת". bootDismiss: יציאה מיידית (מסך כניסה/שגיאה). */
  var bootDone = false;
  function bootDismiss() {
    var sp = document.getElementById("boot-splash");
    if (!sp || bootDone) return;
    bootDone = true;
    sp.classList.add("is-leaving");
    setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 700);
  }
  function bootReveal() {
    var sp = document.getElementById("boot-splash");
    if (!sp || bootDone) return;
    bootDone = true;
    var now = (window.performance && performance.now) ? performance.now() : 700;
    setTimeout(function () {
      var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      var logo = sp.querySelector(".boot-logo");
      var target = document.querySelector(".app-header .app-brand__logo");
      if (!reduce && logo && target) {
        var a = logo.getBoundingClientRect(), t = target.getBoundingClientRect();
        if (t.width && a.width) {
          var dx = (t.left + t.width / 2) - (a.left + a.width / 2);
          var dy = (t.top + t.height / 2) - (a.top + a.height / 2);
          logo.style.transform = "translate(" + dx + "px," + dy + "px) scale(" + (t.width / a.width) + ")";
        }
      }
      document.body.classList.add("boot-reveal");
      sp.classList.add("is-leaving");
      setTimeout(function () { if (sp.parentNode) sp.parentNode.removeChild(sp); }, 800);
      setTimeout(function () { document.body.classList.remove("boot-reveal"); }, 1700);
    }, Math.max(0, 700 - now));
  }
  window.CBA = window.CBA || {};
  window.CBA.bootDismiss = bootDismiss;

  function skeletonScreen() {
    return (
      '<div class="screen-enter">' +
        '<div class="skeleton sk-h1"></div>' +
        '<div class="skeleton sk-h2"></div>' +
        '<div class="sk-summary">' +
          '<div class="skeleton sk-stat"></div>'.repeat(4) +
        '</div>' +
        '<div class="sk-cards">' +
          '<div class="skeleton sk-card sk-tall"></div>' +
          '<div class="skeleton sk-card"></div>' +
        '</div>' +
      '</div>'
    );
  }

  /* טוסט קצר "מעודכן" — מוצג רק כשרענון הרקע הביא נתונים אחרי שכבר הצגנו מטמון */
  function toastRefreshed() {
    var t = document.createElement("div");
    t.className = "refresh-toast";
    t.innerHTML = '<span class="dot"></span>מעודכן';
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 1900);
  }

  /* --- חיווי "שומר…/נשמר ✓" גלובלי (2026-08-09, לבקשת יועד; הועבר לכותרת ב-2026-08-09) ---
     יועד ביקש שבכל מסך יהיה ברור אם עדיין שומרים או שהשמירה הסתיימה, לא רק
     במסך תכנון תקציב. sheets.js כבר עוקב מרכזית אחרי כל כתיבה (ר' isDirty/
     markDirty/clearDirty שם) ומשדר אירוע "cba:dirty-change" בכל שינוי מצב —
     כך שמסך חדש שכותב לגיליון מקבל את החיווי הזה "בחינם", בלי לכתוב אותו בעצמו.
     בהמשך יועד ציין שבועה צפה בתחתית המסך היא לא מספיק בולטת — האלמנט עבר
     לעוגן קבוע בכותרת (#save-indicator-slot ב-index.html), עם fallback ל-body
     אם משום מה העוגן לא קיים (למשל דף ישן שלא רוענן עדיין). */
  var saveIndicatorHideTimer = null;
  /* ============================================================================
   *  חיווי שנתקע — הופך לאזהרה, לא נשאר טוען לנצח   (2026-09-17, ממצא 01)
   * ----------------------------------------------------------------------------
   *  בצוות האדום החיווי נתקע על "שומר…" לנצח, והמשתמש לא היה יכול לדעת שזו
   *  תקלה ולא איטיות. sheets.js מטפל בשורש (תקרת זמן של 60 שניות + שומר),
   *  וכאן מטפלים במה שהעין רואה.
   *
   *  45 שניות ולא פחות: שליחת דיווח גינון נמדדה ב-38, ואסור להבהיל על פעולה
   *  שבאמת עובדת. הניסוח הוא אזהרה ולא כישלון — ברגע הזה עוד לא יודעים אם
   *  השרת כתב או לא; הכישלון האמיתי מגיע מ-sheets.js בשנייה ה-60.
   * ========================================================================== */
  var SAVE_STUCK_MS = 45000;
  var saveStuckTimer = null;
  function saveIndicatorEl() {
    var el = document.getElementById("cba-save-indicator");
    if (!el) {
      el = document.createElement("div");
      el.id = "cba-save-indicator";
      el.className = "save-indicator";
      el.innerHTML = '<span class="save-indicator__dot"></span><span class="save-indicator__text"></span>';
      var slot = document.getElementById("save-indicator-slot");
      (slot || document.body).appendChild(el);
    }
    return el;
  }
  /* חיווי "ממתין לשליחה" (2026-08-19, ממצא 4.6) — מצב שלישי של אותו תג בכותרת,
     ליד "שומר…"/"נשמר ✓". נשאר על המסך כל עוד יש משהו בתור (לא נעלם אחרי
     כמה שניות כמו הודעת שגיאה רגילה), ולחיצה עליו מנסה לשלוח מיד. */
  window.addEventListener("cba:pending-writes", function (e) {
    var n = (e && e.detail && e.detail.count) || 0;
    var el = saveIndicatorEl();
    var textEl = el.querySelector(".save-indicator__text");
    if (!n) {
      if (el.classList.contains("is-pending")) el.className = "save-indicator";
      el.onclick = null;
      return;
    }
    clearTimeout(saveIndicatorHideTimer);
    el.className = "save-indicator is-show is-pending";
    if (textEl) textEl.textContent = n === 1 ? "ממתין לשליחה" : n + " ממתינים לשליחה";
    el.title = "לא הצלחנו להגיע לשרת. השינוי שמור אצלכם — לחצו כדי לנסות לשלוח שוב עכשיו.";
    el.onclick = function () {
      if (CBA.sheets && CBA.sheets.retryPending) CBA.sheets.retryPending(true);
    };
    setTimeout(function () { if (window.CBA.measureHeader) CBA.measureHeader(); }, 0);
  });

  window.addEventListener("cba:dirty-change", function (e) {
    var d = e && e.detail;
    var el = saveIndicatorEl();
    // ר' ההערה ב-mobile.css ליד .year-switch__label — מדידה מחדש של גובה
    // הכותרת בכל הופעה/היעלמות של החיווי, כדי ש---header-h לא יישאר מיושן.
    setTimeout(function () { if (window.CBA.measureHeader) CBA.measureHeader(); }, 0);
    var textEl = el.querySelector(".save-indicator__text");
    clearTimeout(saveIndicatorHideTimer);
    clearTimeout(saveStuckTimer);
    if (d && d.dirty) {
      el.className = "save-indicator is-show";
      // (2026-08-20) התווית מגיעה עכשיו מ-sheets.js ולא קשיחה כאן — כדי
      // ש"סורק…"/"שולח בקשה…"/"מעלה קובץ…" יגידו את מה שבאמת קורה.
      if (textEl) textEl.textContent = (d.label || "שומר…");
      el.removeAttribute("title");
      saveStuckTimer = setTimeout(function () {
        if (!CBA.sheets.isDirty || !CBA.sheets.isDirty()) return;
        el.className = "save-indicator is-show is-error";
        if (textEl) textEl.textContent = "הפעולה מתעכבת";
        el.title = "השרת עוד לא ענה. אל תסגרו את הדף — אם זה לא נגמר בעוד כמה שניות, נסו שוב.";
      }, SAVE_STUCK_MS);
    } else if (d && d.error && CBA.sheets.pendingCount && CBA.sheets.pendingCount() > 0) {
      // כשל רשת שנכנס לתור הניסיונות החוזרים — החיווי "ממתין לשליחה" כבר
      // הוצג ע"י cba:pending-writes, והוא המדויק יותר מבין השניים ("נכשל"
      // מרמז סוף פסוק, בעוד שבפועל נמשיך לנסות). לא דורסים אותו.
      return;
    } else if (d && d.error) {
      // (2026-08-18) הנוסח הקודם היה "בעיית רשת בשמירה — ננסה שוב ברענון הבא",
      // ושתי המילים האחרונות פשוט לא היו נכונות: אין ניסיון חוזר. מאז שהכתיבה
      // קוראת את תשובת השרת (ר' push ב-sheets.js) אנחנו גם *יודעים* למה היא
      // נכשלה — אז מציגים את הסיבה האמיתית, והחיווי נשאר 12 שניות במקום 4:
      // שגיאת שמירה היא לא משהו שכדאי שיחמוק מהעין.
      el.className = "save-indicator is-show is-error";
      if (textEl) textEl.textContent = "הפעולה נכשלה";
      el.title = (d.errorMessage ? d.errorMessage + " " : "") + "השינוי לא נשמר בגיליון — בצעו את השינוי שוב.";
      saveIndicatorHideTimer = setTimeout(function () { el.classList.remove("is-show"); }, 12000);
    } else if (CBA.sheets.pendingCount && CBA.sheets.pendingCount() > 0) {
      // יש עדיין משהו בתור — לא מציגים "נשמר ✓" שמרגיע לשווא
      return;
    } else {
      el.className = "save-indicator is-show is-saved";
      if (textEl) textEl.textContent = "נשמר ✓";
      el.removeAttribute("title");
      saveIndicatorHideTimer = setTimeout(function () { el.classList.remove("is-show"); }, 1400);
    }
  });

  /* טביעת אצבע קלה של הנתונים הנוכחיים — כדי לדעת אם רענון (מחזורי או ראשוני)
     באמת הביא נתונים שונים, לפני שמטריחים את המסך לצייר את עצמו מחדש. בלי זה,
     כל רענון (כל 3 שניות!) פירק ובנה מחדש את המסך גם כשכלום לא השתנה — זו הסיבה
     לתזוזה/הבהוב שיועד דיווח עליהם. */
  var lastDataFingerprint = null;
  function dataFingerprint() {
    try { return CBA.mock.currentYear + "|" + JSON.stringify(CBA.mock.years); }
    catch (e) { return null; }   // נכשל? מתייחסים כאילו תמיד השתנה — פחות יעיל אבל בטוח
  }

  /* "פולס" על מספרים שהשתנו בעדכון רקע — במקום להבהב/להזיז את כל המסך.
     כל אלמנט שמסמן את עצמו כ-[data-pulse-key="..."] (מסכים בוחרים אילו ערכים
     "שווה" לפולס — בד"כ סכומי כסף מרכזיים) נסרק לפני שהמסך נהרס ונבנה מחדש;
     אחרי הבנייה מחדש, כל אלמנט עם אותו מפתח שהטקסט שלו השתנה מקבל קלאס רגעי
     שמפעיל אנימציית "דופק" קלה (ר' .value-pulse ב-loading.css). */
  function pulseSnapshot(root) {
    var map = {};
    root.querySelectorAll("[data-pulse-key]").forEach(function (el) {
      map[el.dataset.pulseKey] = el.textContent;
    });
    return map;
  }
  function applyPulse(root, before) {
    if (!before) return;
    root.querySelectorAll("[data-pulse-key]").forEach(function (el) {
      var key = el.dataset.pulseKey;
      if (Object.prototype.hasOwnProperty.call(before, key) && before[key] !== el.textContent) {
        el.classList.add("value-pulse");
        el.addEventListener("animationend", function onEnd() {
          el.classList.remove("value-pulse");
          el.removeEventListener("animationend", onEnd);
        });
      }
    });
  }

  /* --- אזור הבקרה (פינה שמאלית עליונה): כפתור משתמש שפותח מגש --- */
  const GOOGLE_CLIENT_ID = "312365638466-l1tug16dd953t08khr9f8qrh76iro46i.apps.googleusercontent.com";
  let panelOutsideBound = false;
  let googleReady = false;
  /* ============================================================================
   *  🔴 לולאת ההתחברות של תושב לא-רשום  (22.9.2026)
   * ----------------------------------------------------------------------------
   *  תושב חדש לחץ "כניסה עם Google" → השרת ענה "לא ברשימה" → מסך הכניסה
   *  צויר מחדש → renderGateButton קרא ל-prompt() עם auto_select:true →
   *  גוגל חיברה **שוב אוטומטית את אותו חשבון** → שוב "לא ברשימה" → וחוזר.
   *  בעין זה נראה כמו "רענון כל שנייה" (הקצב = זמן התשובה של Apps Script),
   *  וכפתור "בקשת הרשמה" נמחק ונוצר מחדש בכל סבב — אי אפשר להספיק ללחוץ.
   *  הבאג קיים מ-6.8, והופיע רק בהשקה, כשלראשונה הגיעו תושבים לא-רשומים.
   *
   *  ✅ התיקון: אחרי כל תשובה שאינה "מחובר" — לא מפעילים עוד את ההתחברות
   *     האוטומטית בביקור הזה, מכבים את auto-select אצל גוגל, ומתעלמים
   *     מתשובה אוטומטית שמגיעה בכל זאת. כפתור Google הרגיל נשאר (החלפת
   *     חשבון). לתושב רשום לא משתנה כלום — הוא לא מגיע לענף הזה.
   * ========================================================================== */
  let gisAutoBlocked = false;
  function blockGisAuto() {
    gisAutoBlocked = true;
    try {
      if (window.google && google.accounts && google.accounts.id) {
        google.accounts.id.cancel();
        google.accounts.id.disableAutoSelect();
      }
    } catch (e) {}
  }
  let currentUser = null;   // {name,email,picture,role,family,house} אחרי התחברות מאומתת
  let loginError = null;

  /* --- מושב מתמשך: זוכר משתמש מאומת ~12ש', כדי לא להבזיק מסך כניסה בכל רענון.
     הערה: זו נוחות תצוגה בלבד — לא אבטחה. אבטחת אמת = אימות טוקן ב-GAS בכל כתיבה. --- */
  // v2 (2026-08-07): המבנה השתנה — המושב מחזיק עכשיו גם טוקן חתום מהשרת וגם את
  // רשימת ההרשאות. שינוי המפתח מאלץ התחברות אחת מחדש לכל המשתמשים, וזה מכוון:
  // מושב ישן לא מכיל טוקן, ובלעדיו השרת ידחה כל כתיבה.
  var SESSION_KEY = "cba_session_v2";
  /* (3.10.26, יועד: "אפשר להאריך ל-24 שעות") — היה 12. 24 = תקרת המושב בשרת
     (SESSION_TTL_MS ב-Code.gs), ולכן הרשומה כאן **לא חיה יותר מהטוקן עצמו**:
     התפוגה נלקחת מתוך הטוקן החתום (שדה x), פחות 10 דקות מרווח. בלי זה רשומה
     שנשמרה מחדש (למשל כשמושב מגיע ברקע) הייתה מחזיקה טוקן שכבר פג בשרת. */
  var SESSION_TTL = 24 * 3600 * 1000;   // 24 שעות
  var SESSION_SAFETY_MS = 10 * 60 * 1000;
  function sessionTokenExp(tok) {
    try {
      var p = String(tok || "").split(".")[0];
      if (!p) return 0;
      p = p.replace(/-/g, "+").replace(/_/g, "/");
      while (p.length % 4) p += "=";
      var o = JSON.parse(atob(p));
      return (o && typeof o.x === "number") ? o.x : 0;
    } catch (e) { return 0; }
  }
  function saveSession(user) {
    var exp = Date.now() + SESSION_TTL;
    var tx = sessionTokenExp(user && user.session);
    if (tx) exp = Math.min(exp, tx - SESSION_SAFETY_MS);
    try { localStorage.setItem(SESSION_KEY, JSON.stringify({ exp: exp, user: user })); } catch (e) {}
  }
  function loadSession() {
    try {
      var s = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
      if (!s || !s.user || !s.exp || s.exp < Date.now()) { localStorage.removeItem(SESSION_KEY); return null; }
      // בלי טוקן חתום אין טעם להמשיך — כל כתיבה תידחה בשרת. עדיף מסך התחברות.
      /* גל 1 — משתמש שנכנס מזהות Firebase נשמר גם בלי מושב (הוא יגיע ברקע). */
      if (!s.user.session && !(s.user.via === "fb" && s.user.uid)) { localStorage.removeItem(SESSION_KEY); return null; }
      window.CBA.authSession = s.user.session || "";
      return s.user;
    } catch (e) { return null; }
  }
  function clearSession() { window.CBA.authSession = ""; try { localStorage.removeItem(SESSION_KEY); } catch (e) {} }

  /* --- מיקום אחרון: זוכר איזה אזור/מסך היו פתוחים, כדי שרענון עמוד (F5) יחזיר
     למקום שהיינו בו במקום לקפוץ תמיד למסך ברירת המחדל. --- */
  var ROUTE_KEY = "cba_last_route_v1";
  // (2026-08-18, ממצא 2.2 בדו"ח הבדיקה) נשמרת עכשיו גם שנת התקציב שנבחרה.
  // עד היום האפליקציה זכרה באיזה מסך היית אבל לא באיזו שנה — כלומר אחרי כל
  // רענון חזרת בשקט לשנת ברירת המחדל של הגיליון. זה מסוכן: אפשר לחזור לעמוד,
  // להמשיך לערוך, ולעדכן בטעות את השנה הלא נכונה.
  /* (2026-08-27) חלון "אותו רצף עבודה". יועד ביקש שהאפליקציה תמיד תיפתח על
     עמוד הקבלה באזור התושב — אבל F5 באמצע עריכת תקציב חייב להחזיר לאותו מסך,
     אחרת כל רענון הוא עונש. הפשרה: המסך האחרון נזכר לחצי שעה. אחריה כל טעינה
     היא "כניסה חדשה" ונוחתת בעמוד הקבלה.
     שים לב: התוקף חל רק על האזור/המסך. **השנה השמורה לא פגה לעולם** — שכחת
     שנה היא מסוכנת (אפשר לחזור ולערוך בטעות את השנה הלא נכונה), ולכן
     restoreSavedYear ממשיך לקרוא את אותה רשומה בלי בדיקת זמן. */
  var ROUTE_TTL = 30 * 60 * 1000;
  function routeIsFresh(saved) {
    return !!(saved && saved.ts && (Date.now() - saved.ts) < ROUTE_TTL);
  }
  function saveRoute() {
    try {
      var y = (window.CBA.data && CBA.data.getCurrentYear) ? CBA.data.getCurrentYear() : "";
      /* 🔴 **שומרים גם את שנת העבודה שהייתה בתוקף** (2026-09-15).
         בלעדיה אי-אפשר להבחין בין "המשתמש בחר שנה" לבין
         "זו פשוט היתה ברירת המחדל דאז" — וזו בדיוק ההבחנה
         שחסרה כדי שהחלפת שנה ע"י מנהל תגיע לכולם. */
      var w = (window.CBA.data && CBA.data.getWorkingYear) ? CBA.data.getWorkingYear() : "";
      localStorage.setItem(ROUTE_KEY, JSON.stringify({ area: currentArea, screen: currentScreen,
                                                       year: y, workingYear: w, ts: Date.now() }));
    } catch (e) {}
  }
  // משחזר את השנה השמורה — רק אם היא עדיין קיימת ברשימת השנים של הגיליון
  // (שנה שנמחקה/שונתה לא תשאיר את המשתמש תקוע על משהו שלא קיים).
  function restoreSavedYear() {
    try {
      var saved = loadRoute();
      if (!saved || !saved.year) return false;
      if (!(window.CBA.data && CBA.data.getYears && CBA.data.setCurrentYear)) return false;
      if (CBA.data.getYears().indexOf(saved.year) === -1) return false;
      /* 🔴🔴 **שנת העבודה מנצחת על הזיכרון המקומי** (2026-09-15).
         עד התאריך הזה הרשומה הזו דרסה את ברירת המחדל מהשרת
         **ללא הגבלת זמן**, ולכן משתמש שלא נכנס מאז שהמנהל החליף
         שנה המשיך להיפתח על השנה הישנה — וכל הוצאה חדשה נרשמה
         אליה. שוחזר חי ב-15.9.26. עכשיו: רשומה שנשמרה כששנת העבודה
         היתה אחרת — מבוטלת.
         ⚠️ רשומה ישנה **בלי** השדה נחשבת לא-תואמת בכוונה, אחרת
            כל המשתמשים הקיימים לא ייהנו מהתיקון בכלל.
         ⚠️ רענון F5 באמצע עבודה ממשיך לעבוד — שם שנת העבודה
            לא השתנתה. */
      var wNow = CBA.data.getWorkingYear ? CBA.data.getWorkingYear() : "";
      if (String(saved.workingYear || "") !== String(wNow)) return false;
      if (CBA.data.getCurrentYear() === saved.year) return false;
      /* השנה קיימת ברשימה אבל הנתונים שלה לא נמשכו (2026-09-14).
         ⚠️ **לא חוסמים את עליית האפליקציה בשבילה.** מחזירים false —
         כלומר נוחתים על שנת ברירת המחדל שכן טעונה — ומושכים אותה ברקע;
         כשהיא מגיעה, עוברים אליה ומציירים. אתחול שממתין לרשת בשביל
         העדפת תצוגה הוא בדיוק מה שהוצאנו ממסלול הטעינה. */
      if (CBA.sheets.yearLoaded && !CBA.sheets.yearLoaded(saved.year)) {
        CBA.sheets.loadYear(saved.year, function (ok) {
          if (!ok || !inited) return;
          CBA.data.setCurrentYear(saved.year);
          renderYearSwitch();
          showScreen(currentScreen);
        });
        return false;
      }
      CBA.data.setCurrentYear(saved.year);
      return true;
    } catch (e) { return false; }
  }
  function loadRoute() {
    try { return JSON.parse(localStorage.getItem(ROUTE_KEY) || "null"); } catch (e) { return null; }
  }
  function clearRoute() { try { localStorage.removeItem(ROUTE_KEY); } catch (e) {} }
  // כניסה ראשונית לאזור: משחזר את המסך השמור אם הוא שייך לאזור הזה, אחרת ברירת המחדל
  /* ==========================================================================
   *  קישור ישיר לאירוע (23.9.26): https://.../#event=<מזהה>
   * --------------------------------------------------------------------------
   *  הניתוב של CBA נשמר ב-localStorage ולא בכתובת, ולכן ה-hash הוא ערוץ נפרד:
   *  נקרא פעם אחת בעליית העמוד (עוד לפני ההתחברות — ולכן נשמר ב-sessionStorage,
   *  כדי לשרוד את מסך הכניסה), נמחק מהכתובת מיד (שרענון לא יחזור אליו), ונצרך
   *  ב-initialRoute: דורס את המסך השמור ופותח את לוח האירועים על האירוע.
   *  hashchange מטפל במקרה שהאפליקציה כבר פתוחה ומישהו לוחץ על קישור נוסף.
   * ========================================================================== */
  var DEEP_LINK_KEY = "cba.deepLink";
  function readEventHash() {
    var m = /^#event=(.+)$/.exec(window.location.hash || "");
    if (!m) return null;
    try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; }
  }
  function captureDeepLink() {
    var id = readEventHash();
    if (!id) return null;
    try { sessionStorage.setItem(DEEP_LINK_KEY, JSON.stringify({ event: id })); } catch (e) {}
    try { history.replaceState(null, "", window.location.pathname + window.location.search); } catch (e) {}
    return id;
  }
  function takeDeepLink() {
    try {
      var raw = sessionStorage.getItem(DEEP_LINK_KEY);
      if (!raw) return null;
      sessionStorage.removeItem(DEEP_LINK_KEY);
      var o = JSON.parse(raw);
      return (o && o.event) ? String(o.event) : null;
    } catch (e) { return null; }
  }
  captureDeepLink();
  window.addEventListener("hashchange", function () {
    var id = captureDeepLink();
    if (!id || !inited || !currentUser || isExternalUser()) return;
    takeDeepLink();
    if (CBA.screens.events && CBA.screens.events.focusEvent) CBA.screens.events.focusEvent(id);
    showScreen("events");
  });

  function initialRoute(area) {
    var saved = loadRoute();
    var fresh = routeIsFresh(saved);
    // רענון בתוך רצף עבודה — חוזרים בדיוק לאזור ולמסך שהיינו בהם
    if (fresh && saved && AREAS[saved.area]) area = saved.area;
    // קישור ישיר לאירוע גובר על המסך השמור — תמיד באזור התושב (שם יושב הלוח)
    var deepEvent = (currentUser && !isExternalUser()) ? takeDeepLink() : null;
    if (deepEvent) area = "resident";
    if (area === "admin" && !hasAnyAdmin() && currentUser) area = "resident";
    // משתמש חיצוני נעול על אזור הניהול: אין לו אזור תושב, וגם מסלול שמור
    // מלפני שינוי הרשאה לא יכניס אותו לשם (2026-09-07).
    if (isExternalUser()) area = isClubExternal() ? "resident" : "admin";
    if (!AREAS[area]) area = "resident";
    currentArea = area;
    document.body.dataset.area = area;
    openGroup = null;   // ר' הערה זהה ב-setArea — נקבע מחדש אוטומטית ב-showScreen אם צריך
    // שחזור השנה לפני ציור המסך, כדי שהמסך ייבנה מלכתחילה עם הנתונים הנכונים
    // ולא "יקפוץ" משנה לשנה מול העיניים (ר' restoreSavedYear/saveRoute למעלה).
    if (restoreSavedYear()) renderYearSwitch();
    renderNav(area);
    renderControls();
    var target = (fresh && saved && saved.area === area && AREAS[area].screens.indexOf(saved.screen) !== -1)
      ? saved.screen : AREAS[area].def;
    if (deepEvent && AREAS[area].screens.indexOf("events") !== -1) {
      target = "events";
      if (CBA.screens.events && CBA.screens.events.focusEvent) CBA.screens.events.focusEvent(deepEvent);
    }
    showScreen(target);
    /* 23.9 — הגענו מפוש/מייל: המסך שהם הצביעו עליו, אחרי שהמסך הרגיל
       כבר צויר (כך שסירוב הרשאה משאיר את המשתמש במקום תקין). */
    if (pendingGo) {
      var go = pendingGo; pendingGo = "";
      try { sessionStorage.removeItem(GO_KEY); } catch (e) {}
      if (go !== target) showScreen(go);
    }
  }

  // אייקוני קו מונוכרומיים (currentColor) — ללא אימוג'ים צבעוניים
  const ICON = {
    bell: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"/></svg>',
    gear: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.932 6.932 0 0 1 0-.255c.007-.38-.138-.751-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z"/><path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg>',
    logout: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m19.5 8.25-7.5 7.5-7.5-7.5"/></svg>',
    swap: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5"/></svg>',
    mail: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75"/></svg>',
    // התקנת האפליקציה (2026-08-20, PWA) — טלפון עם חץ פנימה. אותו גודל/עובי
    // קו כמו שאר אייקוני התפריט, אחרת הוא בולט כזר בשורה.
    install: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3"/></svg>',
    // התראות Push (16.9.26) — פעמון פשוט, קו זהה לשאר אייקוני התפריט.
    // טיוטה ראשונה, לא מוקדש עדיין — יועד יכול לבקש עיצוב אחר.
    bell: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"/></svg>',
    bellOff: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.143 17.082a24.248 24.248 0 0 0 3.844.148m-3.844-.148a23.856 23.856 0 0 1-5.455-1.31 8.964 8.964 0 0 0 2.3-5.542m3.155 6.852a3 3 0 0 0 5.667 1.97m1.965-2.277L21 21m-4.225-4.225a23.81 23.81 0 0 0 3.536-1.003A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6.53 6.53m10.245 10.245L6.53 6.53M3 3l3.53 3.53"/></svg>',
    // מתגים — "מרכז התראות" (23.9). במכוון לא פעמון: הפעמון הוא הפוש שלי.
    sliders: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 6h9.75M10.5 6a1.5 1.5 0 1 1-3 0m3 0a1.5 1.5 0 1 0-3 0M3.75 6H7.5m3 12h9.75m-9.75 0a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m-3.75 0H7.5m9-6h3.75m-3.75 0a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m-9.75 0h9.75"/></svg>',
    // מגן — "אבטחת המידע שלי" (2026-08-24). אותו גודל/עובי קו כמו השאר.
    doc: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M13.4 12.6a2.2 2.2 0 1 0 0 2.8"/></svg>', /* תנאי שימוש (3.10.26) */
    shield: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z"/></svg>',
    // זכוכית מגדלת — כפתור החיפוש הגלובלי בכותרת (2026-08-25). שים לב: זו מפת
    // האייקונים של *תפריט המשתמש*, לא NAV_ICONS של המסכים (ר' באג 20.08).
    search: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"/></svg>',
    // מצפן — "סיור באפליקציה" (2026-08-28). שוב: זו מפת האייקונים של תפריט
    // המשתמש, לא NAV_ICONS של המסכים.
    compass: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21a9.004 9.004 0 0 0 8.716-6.747M12 21a9.004 9.004 0 0 1-8.716-6.747M12 21c2.485 0 4.5-4.03 4.5-9S14.485 3 12 3m0 18c-2.485 0-4.5-4.03-4.5-9S9.515 3 12 3m0 0a8.997 8.997 0 0 1 7.843 4.582M12 3a8.997 8.997 0 0 0-7.843 4.582m15.686 0A11.953 11.953 0 0 1 12 10.5c-2.998 0-5.74-1.1-7.843-2.918m15.686 0A8.959 8.959 0 0 1 21 12c0 .778-.099 1.533-.284 2.253m0 0A17.919 17.919 0 0 1 12 16.5c-3.162 0-6.133-.815-8.716-2.247m0 0A9.015 9.015 0 0 1 3 12c0-1.605.42-3.113 1.157-4.418"/></svg>',
    // דמות — "הפרטים שלי" (2026-08-28)
    person: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17.982 18.725A7.488 7.488 0 0 0 12 15.75a7.488 7.488 0 0 0-5.982 2.975m11.963 0a9 9 0 1 0-11.963 0m11.963 0A8.966 8.966 0 0 1 12 21a8.966 8.966 0 0 1-5.982-2.275M15 9.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/></svg>',
    /* סימן שאלה בעיגול — "סיור באפליקציה" (2026-09-07). החליף את המצפן: מצפן
       הוא מטאפורה שאיש לא מפענח, סימן שאלה הוא מוסכמה חוצת-אפליקציות ולכן
       הוא היחיד שיכול לעמוד בלי תווית. */
    help: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z"/></svg>',
    // דיווחים על האפליקציה (2026-09-09) — בועת שיחה עם קו, לא פעמון: פעמון
    // כבר תפוס להתראות המערכת, ודיווח הוא משהו שהמשתמש *אומר* ולא שמקבל.
    report: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z"/></svg>',
    // תיבת הדיווחים שהתקבלו (מנהל-על) — סל נכנס, מובחן בכוונה מבועת השיחה
    // של *שליחת* דיווח. שני אריחים דומים בשם ובאייקון היו נקראים כאותו דבר.
    inbox: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3.75H6.912a2.25 2.25 0 0 0-2.15 1.588L2.35 13.177a2.25 2.25 0 0 0-.1.661V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18v-4.162c0-.224-.034-.447-.1-.661L19.24 5.338a2.25 2.25 0 0 0-2.15-1.588H15M2.25 13.5h3.86a2.25 2.25 0 0 1 2.012 1.244l.256.512a2.25 2.25 0 0 0 2.013 1.244h3.218a2.25 2.25 0 0 0 2.013-1.244l.256-.512a2.25 2.25 0 0 1 2.013-1.244h3.859M12 3v8.25m0 0-3-3m3 3 3-3"/></svg>',
    // מצב המערכת (2026-09-16) — מד, לא גלגל שיניים: "הגדרות" כבר תפוס,
    // וזה מסך שמסתכלים בו כדי לראות מדידה, לא כדי לכוון העדפות.
    gauge: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.348 14.652a3.75 3.75 0 0 1 0-5.304m5.304 0a3.75 3.75 0 0 1 0 5.304m-7.425 2.121a6.75 6.75 0 0 1 0-9.546m9.546 0a6.75 6.75 0 0 1 0 9.546M5.106 18.894c-3.808-3.807-3.808-9.98 0-13.788m13.788 0c3.808 3.807 3.808 9.98 0 13.788M12 12h.008v.008H12V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z"/></svg>',
    // בדיקת עדכון גרסה (2026-09-16) — שני חצים במעגל, מוסכמת "רענון/עדכון"
    // חוצת-אפליקציות. אריח לכולם, לא רק למנהל-על: עיכוב עדכון PWA פוגע
    // בכל תושב, לא רק בניהול.
    refresh: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99"/></svg>'
  };

  function initials(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "•";
    return (parts[0][0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
  }

  /* ---------- מגש המשתמש: מוצא מתוך הכותרת (2026-08-07) ----------
     ל-.app-header יש backdrop-filter, וזה הופך אותו ל"שורש הרקע" של כל צאצאיו.
     כתוצאה מכך ה-backdrop-filter של המגש דגם רק את מה שצויר בתוך הכותרת — כלומר
     כלום — והמגש נראה כמו מלבן לבן שקוף בלי טשטוש, שהתוכן מאחוריו נקרא דרכו.
     הפתרון הוא להוציא את המגש אל ה-body ברגע הפתיחה ולמקם אותו ידנית מול
     הכפתור; שם אין מעליו שורש רקע, והזכוכית עובדת כמו ב-iOS. */
  function positionUserPanel(panel, btn) {
    var r = btn.getBoundingClientRect();
    var w = panel.offsetWidth || 272;
    var rtl = getComputedStyle(document.documentElement).direction === "rtl";
    /* גל 1 (30.9.26, F17) — הכפתור עבר לקצה הימני של החופה. המגש נפתח
       לכיוון מרכז המסך: כפתור בחצי הימני → הקצה הימני של המגש מיושר אליו. */
    /* ⚠️ body{zoom:1.05} במסך רחב (style.css): המדידות כאן בפיקסלי מסך, אבל
       left/top על אלמנט בתוך ה-body מוכפלים ב-zoom. מחלקים בו. */
    var z = parseFloat(getComputedStyle(document.body).zoom) || 1;
    var wv = w * z;
    var x = (r.left + r.width / 2 > window.innerWidth / 2) ? (r.right - wv) : (rtl ? r.left : (r.right - wv));
    x = Math.max(8, Math.min(x, window.innerWidth - wv - 8));
    panel.style.position = "fixed";
    panel.style.insetInlineEnd = "auto";
    panel.style.left = (x / z) + "px";
    panel.style.top = ((r.bottom + 10) / z) + "px";
    panel.style.maxHeight = (Math.max(200, window.innerHeight - r.bottom - 24) / z) + "px";
  }
  function openUserPanel(panel, btn) {
    if (panel.parentNode !== document.body) document.body.appendChild(panel);
    panel.hidden = false;
    btn.classList.add("is-open");
    positionUserPanel(panel, btn);
    var onChip = panel.querySelector(".up-year__chip.is-on");
    if (onChip && onChip.scrollIntoView) {
      setTimeout(function () { onChip.scrollIntoView({ block: "nearest", inline: "center" }); }, 60);
    }
  }
  function closeUserPanel(panel, btn) {
    if (panel) panel.hidden = true;
    if (btn) btn.classList.remove("is-open");
  }
  // מיקום מחדש כשגוללים או משנים גודל — המגש מרחף ב-body ולא זז עם הכפתור לבד
  window.addEventListener("resize", function () {
    var p = document.getElementById("user-panel"), b = document.getElementById("user-btn");
    if (p && !p.hidden && b) positionUserPanel(p, b);
  });
  window.addEventListener("scroll", function () {
    var p = document.getElementById("user-panel"), b = document.getElementById("user-btn");
    if (p && !p.hidden && b) positionUserPanel(p, b);
  }, true);

  function renderControls() {
    if (!controls) return;
    // מגש יתום מציור קודם שהועבר ל-body — מסירים לפני שמציירים חדש.
    // שומרים אם הוא היה פתוח: renderControls נקרא גם מרענון ההתרעות שרץ ברקע,
    // וקודם כל רענון כזה סגר את המגש בפרצוף המשתמש באמצע השימוש.
    var stray = document.getElementById("user-panel");
    var wasOpen = !!(stray && !stray.hidden);
    if (stray && stray.parentNode === document.body) stray.remove();
    const avatarMode = !!(currentUser && currentUser.picture);
    // הנקודה האדומה מוצגת רק למנהל (כולל כשהוא באזור התושב דרך המתג) — לתושב
    // רגיל אין גישה להתרעות ניהוליות, אז גם לא מציגים לו רמז עליהן.
    /* 24.9 (סבב 2 של חלון המשתמש, יועד) — ההתרעות הוצאו מהמגש, ולכן גם
       הנקודה על התמונה: היא הבטיחה משהו שכבר לא נמצא בפנים. */
    const hasAlerts = false;
    controls.innerHTML =
      // החיפוש נכתב ראשון ולכן מופיע *מימין* לכפתור המשתמש (הכותרת ב-RTL)
      '<button type="button" class="search-btn" id="search-btn" title="חיפוש (Ctrl+K)" aria-label="חיפוש">' + ICON.search + '</button>' +
      '<button class="user-btn' + (avatarMode ? ' user-btn--avatar' : '') + '" id="user-btn" title="תפריט משתמש" aria-label="תפריט משתמש">' + userBtnFace() +
        (hasAlerts ? '<span class="user-btn__dot" aria-hidden="true"></span>' : '') + '</button>' +
      '<div class="user-panel" id="user-panel" hidden>' + userPanelHTML() + '</div>';

    const panel = controls.querySelector("#user-panel");
    const btn = controls.querySelector("#user-btn");
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (panel.hidden) {
        openUserPanel(panel, btn);
        renderGoogleButton(); refreshAlertsClub();   // ציור כפתור גוגל + בדיקת התרעות טריות רק כשהמגש גלוי
      } else {
        closeUserPanel(panel, btn);
      }
    });
    const searchBtn = controls.querySelector("#search-btn");
    if (searchBtn) searchBtn.addEventListener("click", function () {
      if (window.CBA.search) CBA.search.open();
    });
    const instBtn = panel.querySelector("[data-panel-install]");
    if (instBtn) instBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      if (window.CBA.pwa) CBA.pwa.promptInstall();
    });
    const pushBtn = panel.querySelector("[data-panel-push]");
    if (pushBtn) pushBtn.addEventListener("click", function () {
      /* 24.9 — במכשיר שלא תומך השורה מוצגת ומסבירה למה, במקום להיעלם. */
      if (pushBtn.hasAttribute("data-na")) {
        var why = CBA.push.canOffer().reason || "התראות לטלפון לא זמינות במכשיר הזה";
        if (CBA.ui && CBA.ui.toast) CBA.ui.toast(why);
        return;
      }
      closeUserPanel(panel, btn);
      var action = CBA.push.isSubscribed() ? CBA.push.unsubscribe() : CBA.push.subscribe();
      /* 23.9 — CBA.toast לא קיים (הפונקציה היא CBA.ui.toast), ולכן שגיאת
         הרשמה להתראות נבלעה בשקט עד היום. */
      action.catch(function (err) { if (CBA.ui && CBA.ui.toast) CBA.ui.toast(String((err && err.message) || err), "error"); })
            .then(function () { renderControls(); });
    });
    // שתי גלולות ולא כפתור אחד (2026-09-07) — querySelectorAll, לא querySelector.
    panel.querySelectorAll("[data-panel-switch]").forEach(function (sw) {
      sw.addEventListener("click", function () {
        var target = sw.dataset.panelSwitch;
        closeUserPanel(panel, btn);
        if (target !== currentArea) setArea(target);
      });
    });
    // "שנת צפייה" — שבב מחליף שנה, בלי לסגור את כל התפריט (2026-09-15):
    // switchViewYear קורא ל-renderControls בעצמו אחרי ההחלפה, וזה כבר
    // יודע לשמר תפריט פתוח (ר' wasOpen למעלה) — כך שבחירת שנה רק מעדכנת
    // את התפריט במקום, בלי הבזק של סגירה+פתיחה מחדש. "הגדר כשנת עבודה"
    // פותח את דיאלוג האישור (אותה לוגיקה שהייתה בהדר).
    panel.querySelectorAll("[data-year]").forEach(function (chip) {
      chip.addEventListener("click", function (e) {
        // stopPropagation קריטי כאן: renderControls בתוך switchViewYear בונה
        // מחדש את #user-panel/#user-btn עוד לפני שהקליק מסיים לבעבע ל-
        // document; בלעדיו, מאזין הסגירה-מחוץ-לתפריט (document click) קורא
        // e.target שכבר מנותק מה-DOM (השבב הישן) מול הפאנל *החדש* — ותמיד
        // "לא מוכל", כאילו לחצו מחוץ לתפריט — וסוגר אותו מיד אחרי שנפתח
        // מחדש. זה בדיוק ה"תפריט נעלם אחרי לחיצה על שנה" (יועד, סבב ד׳).
        e.stopPropagation();
        switchViewYear(chip.dataset.year, panel, btn);
      });
    });
    const yearSetBtn = panel.querySelector("[data-panel-year-set]");
    if (yearSetBtn) yearSetBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      const y = CBA.data.getCurrentYear();
      CBA.ui.confirm(
        'שנת העבודה תשתנה ל' + y + ' לכל המשתמשים, והאפליקציה תיפתח עליה. ' +
        'אפשר לשנות חזרה בכל רגע.',
        { title: "קביעת שנת העבודה", okText: "קבע את " + y }
      ).then(function (ok) {
        if (!ok) return;
        CBA.data.setCurrentYear(y, true);
        renderYearSwitch();
        CBA.ui.toast('שנת העבודה היא עכשיו ' + y);
      });
    });
    // לחיצה על נקודת החיבור פותחת/סוגרת את פרטי האבחון
    const connDot = panel.querySelector("[data-panel-conn]");
    if (connDot) connDot.addEventListener("click", function (e) {
      e.stopPropagation();
      var row = panel.querySelector(".up-conn");
      if (row) row.hidden = !row.hidden;
    });
    panel.querySelectorAll("[data-panel-goto]").forEach(function (gBtn) {
      gBtn.addEventListener("click", function () {
        closeUserPanel(panel, btn);
        const target = gBtn.dataset.panelGoto;
        if (currentArea !== "admin" && hasAnyAdmin()) setArea("admin");
        if (target === "expenses-pending") gotoExpensesPending();   // 3.10 — דרך הטעינה לפי דרישה
        else showScreen(target);
      });
    });
    const simBtn = panel.querySelector("[data-panel-sim]");
    if (simBtn) simBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn); openSimPicker();
    });
    const simStopBtn = panel.querySelector("[data-panel-simstop]");
    if (simStopBtn) simStopBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn); stopSim();
    });
    const profBtn = panel.querySelector("[data-panel-profile]");
    if (profBtn) profBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      if (currentArea !== "resident") setArea("resident");
      showScreen("resMe");
    });
    const tourBtn = panel.querySelector("[data-panel-tour]");
    if (tourBtn) tourBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      if (window.CBA.tour) CBA.tour.start();
    });
    const repBtn = panel.querySelector("[data-panel-report]");
    if (repBtn) repBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      if (window.CBA.report) CBA.report.openMenu();
    });
    const secBtn = panel.querySelector("[data-panel-security]");
    if (secBtn) secBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      if (window.CBA.security) CBA.security.open();
    });
    const termsBtn = panel.querySelector("[data-panel-terms]");
    if (termsBtn) termsBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      if (window.CBA.terms) CBA.terms.open();
    });
    const outBtn = panel.querySelector("[data-panel-logout]");
    if (outBtn) outBtn.addEventListener("click", logout);
    const updBtn = panel.querySelector("[data-panel-update]");
    if (updBtn) updBtn.addEventListener("click", function () {
      closeUserPanel(panel, btn);
      checkForAppUpdate();
    });

    /* הכפתור הצף של הדיווחים. renderControls נקרא בכניסה, ביציאה ובכל
       החלפת אזור — ולכן זה המקום היחיד שצריך לדעת על קיומו. */
    if (window.CBA.report) CBA.report.mount(!!currentUser);

    if (wasOpen) openUserPanel(panel, btn);   // היה פתוח לפני הציור — נשאר פתוח

    if (!panelOutsideBound) {   // סגירה בלחיצה מחוץ למגש — נרשם פעם אחת בלבד
      panelOutsideBound = true;
      document.addEventListener("click", function (e) {
        const p = document.getElementById("user-panel");
        // המגש כבר לא יושב בתוך controls (הועבר ל-body), ולכן צריך לבדוק גם אותו
        if (p && !p.hidden && !controls.contains(e.target) && !p.contains(e.target)) {
          closeUserPanel(p, document.getElementById("user-btn"));
        }
      });
    }
  }

  function userBtnFace() {
    if (currentUser && currentUser.picture) return '<img class="up-avatar-img" src="' + CBA.esc(currentUser.picture) + '" alt="">';
    if (currentUser) return '<span class="up-initials">' + CBA.esc(initials(currentUser.name || currentUser.email)) + '</span>';
    return '<span class="up-initials">•</span>';
  }

  function userPanelHTML() {
    // גרסת השרת + האם יש מושב חתום. שתי העובדות האלה מסבירות כמעט כל תקלת
    // "אין הרשאה": שרת ישן שעוד לא עודכן, או מושב שפג/לא הונפק.
    var srvVer = (CBA.mock && CBA.mock._serverVersion) || "";
    var hasSess = !!window.CBA.authSession;
    var stale = !!(CBA.serverOutdated && CBA.serverOutdated());
    const conn = window.CBA.connected === true
      ? '<span class="up-status up-status--on"><span class="up-dot"></span>מחובר לגיליון' +
        (srvVer ? ' <span class="up-ver' + (stale ? ' up-ver--warn' : '') + '">· ' + CBA.esc(srvVer) +
          (stale ? ' (ישן)' : '') + '</span>' : '') +
        (currentUser && !hasSess ? ' <span class="up-ver up-ver--warn">· ללא מושב</span>' : '') + '</span>' +
        (stale ? '<span class="up-stale">ה-Apps Script לא מעודכן — חלק מהפעולות ייכשלו. להדביק את Code.gs ולפרסם New version.</span>' : '')
      : (window.CBA.connected === false ? '<span class="up-status up-status--off"><span class="up-dot"></span>לא מחובר · נתוני דמו</span>' : '');

    let head, action;
    /* מצב החיבור ירד משורה שלמה לנקודה על האווטאר (2026-09-07). הוא עדיין
       פאנל האבחון היחיד של האפליקציה, ולכן: לחיצה על הנקודה פותחת את הטקסט
       המלא, וכשהשרת ישן / אין מושב / אין חיבור — הוא נפתח מעצמו. */
    var connOpen = (window.CBA.connected !== true) || stale || (currentUser && !hasSess);
    var connRow = conn ? '<div class="up-conn"' + (connOpen ? '' : ' hidden') + '>' + conn + '</div>' : '';

    if (currentUser) {
      const avatar = currentUser.picture
        ? '<img class="up-avatar-img" src="' + CBA.esc(currentUser.picture) + '" alt="">'
        : '<span class="up-avatar">' + CBA.esc(initials(currentUser.name || currentUser.email)) + '</span>';
      /* 24.9 (סידור "חלון משתמש", הכרעת יועד — אפשרות ב'):
         הראש כולו לחיץ ופותח את "המשפחה שלי" (במקום אריח "פרטים").
         "סיור" עבר לקבוצת "עזרה" ו"יציאה" לשורת התחתית — רחוק מאצבע בטעות.
         ⚠️ נקודת החיבור היא כפתור נפרד *מחוץ* לכפתור הראש — כפתור בתוך
            כפתור אינו HTML תקין. */
      head =
        '<div class="up-head up-head--click">' +
          '<span class="up-avatar-wrap">' + avatar +
            '<button type="button" class="up-live' + (connOpen ? ' up-live--warn' : '') + '" data-panel-conn aria-label="מצב החיבור"></button>' +
          '</span>' +
          '<button type="button" class="up-head__btn" data-panel-profile aria-label="המשפחה שלי">' +
            '<span class="up-head__txt">' +
              '<span class="up-nameline">' +
                '<span class="up-name">' + CBA.esc(currentUser.name || currentUser.email) + '</span>' +
                '<span class="up-role" title="' + CBA.esc(myRoleLabel()) + '">' + CBA.esc(myRoleLabel()) + '</span>' +
              '</span>' +
              '<span class="up-sub up-sub--link" title="' + CBA.esc(currentUser.email) + '">המשפחה שלי</span>' +
            '</span>' +
            '<span class="up-chev" aria-hidden="true">‹</span>' +
          '</button>' +
        '</div>';
      action = "";
    } else {
      head =
        '<div class="up-head"><span class="up-avatar">•</span>' +
          '<div class="up-head__txt"><div class="up-name">אורח</div><div class="up-sub">לא מחובר לחשבון</div></div></div>' +
        (loginError ? '<div class="up-err">' + CBA.esc(loginError) + '</div>' : '') +
        '<div class="up-signin" id="g-signin"></div>';
      action = "";
    }

    /* שורה ברשימה מקובצת: [סמל] כותרת/תת-כותרת [צד שמאל] */
    function li(attrs, icon, title, sub, side, cls) {
      return '<button type="button" class="up-li' + (cls ? ' ' + cls : '') + '" ' + attrs + '>' +
               '<span class="up-li__ico">' + icon + '</span>' +
               '<span class="up-li__t">' + CBA.esc(title) +
                 (sub ? '<span class="up-li__s">' + CBA.esc(sub) + '</span>' : '') + '</span>' +
               (side || '<span class="up-li__chev" aria-hidden="true">‹</span>') +
             '</button>';
    }
    function group(label, body) {
      return body ? '<div class="up-grp"><div class="up-grp__l">' + label + '</div><div class="up-list">' + body + '</div></div>' : "";
    }

    /* --- "אני" --- */
    var me = "";
    if (currentUser && window.CBA.push) {
      /* "התראות לטלפון" מוצג תמיד (קודם נעלם בשקט במכשיר שלא תומך). במכשיר
         כזה — מתג כבוי ואפור, ולחיצה מסבירה למה (canOffer().reason). */
      var po = CBA.push.canOffer();
      var pushOn = po.ok && CBA.push.isSubscribed();
      me += li('data-panel-push' + (po.ok ? '' : ' data-na'), pushOn ? ICON.bell : ICON.bellOff, 'התראות לטלפון',
               po.ok ? '' : 'לא זמין במכשיר הזה',
               '<span class="up-sw' + (pushOn ? ' is-on' : '') + (po.ok ? '' : ' is-na') + '" aria-hidden="true"></span>');
    }
    /* "התקנה" ירדה לקישור קטן בתחתית (יועד, 24.9: "תופס יותר מדי מקום ביחס
       לכמה שהוא רלוונטי"). עדיין נעלמת מעצמה אחרי התקנה. */
    var canInst = !!(window.CBA.pwa && CBA.pwa.canInstall());

    /* --- "ניהול" — רק למי שיש לו הרשאת ניהול --- */
    var adm = "";
    // מתג האזורים — שתי גלולות נפרדות ולא בורר מחולק (2026-09-07).
    var switchItem = (hasAnyAdmin() && !isExternalUser())
      ? '<div class="up-seg">' +
          '<button class="lg lg-pill up-tg' + (currentArea === "resident" ? " is-on" : "") + '" data-panel-switch="resident">תושב</button>' +
          '<button class="lg lg-pill up-tg' + (currentArea === "admin" ? " is-on" : "") + '" data-panel-switch="admin">ניהול</button>' +
        '</div>'
      : "";
    var yearItem = currentUser ? yearPanelHTML() : "";
    /* "הדמיית תושב" הוסרה מהמגש (יועד, 24.9). הקוד (openSimPicker/stopSim)
       נשאר — אם ההדמיה פעילה, יציאה ממנה עדיין מוצגת כדי לא להיתקע. */
    if (window.CBA.isSimulating && window.CBA.isSimulating()) {
      adm += li('data-panel-simstop', ICON.swap, 'צא ממצב הדמיה', '', '', 'up-li--sim');
    }
    /* גל 4 (24.9) — "ניהול מערכת": מנהל-על בשני האזורים; מנהל תחום באזור
       הניהול בלבד (רואה שם רק "התראות"). */
    if (isSuper() || (currentArea === "admin" && canScreen("emailSettings"))) {
      adm += li('data-panel-goto="sysHub"', ICON.gauge, 'ניהול מערכת', '');
    }
    var admGroup = (switchItem || yearItem || adm)
      ? '<div class="up-grp"><div class="up-grp__l">ניהול</div>' + switchItem + yearItem +
          (adm ? '<div class="up-list">' + adm + '</div>' : '') + '</div>'
      : "";

    /* --- "עזרה" — כולל "אבטחת המידע שלי" (הכרעת יועד 24.9) --- */
    var help = "";
    if (currentUser) {
      help += li('data-panel-tour', ICON.help, 'סיור באפליקציה', '');
      help += li('data-panel-security', ICON.shield, 'אבטחת המידע שלי', '');
      help += li('data-panel-terms', ICON.doc, 'תנאי שימוש וזכויות', '');
      help += li('data-panel-report', ICON.report, 'דיווח על תקלה או רעיון', '');
    }

    /* --- תחתית: גרסה · בדיקת עדכון · יציאה --- */
    var cliVer = "";
    try {
      var sc = document.querySelector('script[src*="js/app.js"]');
      var mv = sc && String(sc.src).match(/[?&]v=([^&"]+)/);
      cliVer = mv ? mv[1] : "";
    } catch (e) { /* לא קריטי */ }
    var foot = currentUser
      ? '<div class="up-foot">' +
          '<span class="up-foot__ver">' + (cliVer ? 'גרסה ' + CBA.esc(cliVer) + ' · ' : '') +
            '<button type="button" class="up-foot__link" data-panel-update>בדיקת עדכון</button>' +
            (canInst ? ' · <button type="button" class="up-foot__link" data-panel-install>התקנה</button>' : '') + '</span>' +
          '<button type="button" class="up-foot__quit" data-panel-logout>יציאה</button>' +
        '</div>'
      : "";

    /* לתושב רגיל אין התראות ניהוליות — ולכן גם לא שורה ריקה "אין התראות". */
    return (
      head +
      connRow +
      '<div class="up-stack">' +
        /* שורות ההתרעות (ממתינים לאישור וכו') הוסרו מהמגש — יועד, 24.9. */
        group('אני', me) +
        admGroup +
        group('עזרה', help) +
      '</div>' +
      foot +
      action
    );
  }

  /* רשימת ההתרעות בפועל בתוך המגש — קודם תמיד הציגה "אין התראות חדשות" גם כשהיו
     שריונים/הוצאות שממתינים; עכשיו שורה אמיתית לכל סוג התרעה עם ספירה ולחיצה
     שקופצת ישר למסך הרלוונטי. תושבים לא רואים התרעות ניהוליות (בשלב זה). */
  function notifItemsHTML() {
    if (!hasAnyAdmin()) {
      return '<div class="up-row"><span class="up-row__ico">' + ICON.bell + '</span><span>אין התראות חדשות</span></div>';
    }
    var items = [];
    if (can(PERM.BUDGET)) {
      if (notif.pendingExpenses) items.push({ n: notif.pendingExpenses, label: "הוצאות ממתינות לאישור", target: "expenses-pending" });
      if (notif.reviewExpenses) items.push({ n: notif.reviewExpenses, label: "הוצאות בבדיקה", target: "expenses-pending" });
      if (notif.overBudget) items.push({ n: notif.overBudget, label: notif.overBudget === 1 ? "סעיף אחד בחריגת תקציב" : notif.overBudget + " סעיפים בחריגת תקציב", target: "budget" });
    }
    if (can(PERM.CLUB) && notif.pendingClub) items.push({ n: notif.pendingClub, label: "שריוני מועדון ממתינים לאישור", target: "clubAdmin" });
    if (!items.length) {
      var msg = notif.clubChecked ? "אין התראות חדשות" : "בודק התראות…";
      return '<div class="up-row"><span class="up-row__ico">' + ICON.bell + '</span><span>' + msg + '</span></div>';
    }
    return items.map(function (it) {
      return '<button type="button" class="lg lg-pill up-pill up-pill--alert" data-panel-goto="' + it.target + '">' +
        '<span class="up-row__ico">' + ICON.bell + '</span>' +
        '<span class="up-alert__txt">' + CBA.esc(it.label) + '</span>' +
        '<span class="up-alert__n">' + it.n + '</span>' +
        '</button>';
    }).join("");
  }

  /* --- כניסת Google (Identity Services) --- */
  function initGoogle() {
    if (googleReady || !(window.google && google.accounts && google.accounts.id)) return;
    google.accounts.id.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: onGoogleLogin,
      auto_select: true   // התחברות אוטומטית לחוזרים — פחות חיכוך בכל רענון
    });
    googleReady = true;
  }
  // GIS קורא לזה כשהספרייה נטענת — מאתחל ומצייר את הכפתור שקיים כרגע
  window.onGoogleLibraryLoad = function () { initGoogle(); renderGateButton(); renderGoogleButton(); };

  // כפתור גוגל בתוך המגש (רלוונטי רק אחרי יציאה ידנית)
  function renderGoogleButton() {
    if (!googleReady) { initGoogle(); }
    if (!googleReady) return;
    const el = document.getElementById("g-signin");
    if (!el || el.childElementCount) return;
    google.accounts.id.renderButton(el, {
      type: "standard", theme: "outline", size: "large",
      shape: "pill", text: "signin_with", locale: "he", width: 236
    });
  }

  /* --- מסך כניסה חוסם: חובה להתחבר לפני שרואים את האפליקציה --- */
  function showLoginGate() {
    try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("מסך כניסה"); } catch (e) {}   /* שעון העלייה (2.10.26) */
    let gate = document.getElementById("login-gate");
    if (!gate) {
      gate = document.createElement("div");
      gate.id = "login-gate"; gate.className = "login-gate";
      document.body.appendChild(gate);
    }
    gate.hidden = false;
    shellInert(true);
    document.body.classList.add("is-gated");
    gate.innerHTML =
      '<div class="login-card">' +
        '<div class="login-logo">' + CBA.logoSVG(28) + '</div>' +
        '<h1 class="login-title">ניהול קהילה</h1>' +
        '<p class="login-sub">התחברות לחברי הקהילה</p>' +
        /* 🔴 **הודעה ולא שגיאה כשיש המשך** (2026-09-17, ממצא 04). "האימייל שלך
           לא נמצא ברשימת התושבים" בתיבה אדומה נקרא כסוף פסוק — גם כשמיד מתחתיו
           יש כפתור בקשת הרשמה. חסימה אמיתית ("עזב") נשארת אדומה. */
        (loginError
          ? '<div class="' + (signupToken ? 'login-note' : 'up-err') + '">' +
              CBA.esc(loginError) + '</div>'
          : '') +
        '<div class="login-btn" id="gate-signin"></div>' +
        /* 🔴 כרטיס "פתחו בספארי" — ר' gateHelpHTML (22.9.2026) */
        '<div id="gate-help">' + (inAppBrowser() ? gateHelpHTML("inapp") : "") + '</div>' +
        /* ============================================================================
         *  🔴 מסלול ההרשמה — קיים במלואו, ופשוט לא היה גלוי  (2026-09-17, ממצא 04)
         * ----------------------------------------------------------------------------
         *  בסריקת צוות אדום נמצא ש**המילה "הרשמה" אינה מופיעה בדף כלל** — לא
         *  ככפתור, לא בטקסט ולא בעץ הנגישות — והמסקנה הייתה שאין מסלול הצטרפות.
         *  בפועל המנגנון בנוי ותקין מ-7.8: טופס, אימות טוקן גוגל בשרת,
         *  זיהוי כפילות ומייל לוועד. הוא פשוט מופיע **רק אחרי** שמישהו התחבר
         *  עם Google ונדחה — ותושב חדש שרואה "התחברות לחברי הקהילה" מעל כפתור
         *  Google לא מנחש שהכפתור הזה הוא גם הדרך שלו להירשם.
         *
         *  🔑 לכן התיקון אינו מנגנון חדש אלא **שורת טקסט אחת לפני הלחיצה**.
         *     לקראת השקה לקהילה שרובה עוד לא רשומה, זה ההבדל בין "אין דרך
         *     להצטרף" לבין "יש, והיא ברורה".
         *  ⚠️ מוצגת רק במצב הפתיחה: אחרי שהכפתור עצמו כבר מופיע היא מיותרת.
         * ========================================================================== */
        /* 🔑 הכפתור מוצג **תמיד**, גם לפני שיש טוקן (יועד, 17.9). הוא אותו
           כפתור בדיוק; מה שמשתנה הוא מה נפתח בלחיצה — ר' openSignupForm. */
        '<button type="button" class="login-signup" id="gate-signup">בקשת הרשמה לקהילה</button>' +
        (signupToken ? '' :
          '<p class="login-hint">ההרשמה מתחילה בהתחברות עם Google, כדי שנדע שהמייל באמת שלכם.</p>') +
      '</div>';
    renderGateButton();
    wireGateHelp();
    const su = document.getElementById("gate-signup");
    if (su) su.addEventListener("click", openSignupForm);
  }

  /* מסך "מתחברים…" — מוצג מרגע שגוגל מחזיר תשובה ועד שהשרת שלנו מסיים לבדוק
     אותה (יכול לקחת כמה שניות). בלי זה המשתמש רואה שוב את כפתור הכניסה
     הרגיל ולא יודע שהלחיצה שלו בכלל התקבלה — נראה כאילו לא קרה כלום, אז
     חלקם ניסו ללחוץ שוב. (2026-08-09) */
  function showLoginConnecting() {
    let gate = document.getElementById("login-gate");
    if (!gate) {
      gate = document.createElement("div");
      gate.id = "login-gate"; gate.className = "login-gate";
      document.body.appendChild(gate);
    }
    gate.hidden = false;
    shellInert(true);
    document.body.classList.add("is-gated");
    gate.innerHTML =
      '<div class="login-card">' +
        '<div class="login-logo">' + CBA.logoSVG(28) + '</div>' +
        '<h1 class="login-title">ניהול קהילה</h1>' +
        '<div class="login-connecting"><span class="spinner" aria-hidden="true"></span><span>מתחברים…</span></div>' +
      '</div>';
  }

  /* ---------- טופס בקשת הרשמה (2026-08-07) ----------
     נשלח יחד עם טוקן גוגל שהשרת מאמת, כך שהמייל בבקשה תמיד אמיתי. */
  let signupToken = null;
  let signupPrefill = null;

  /* ============================================================================
   *  שני מצבים לאותו כפתור       (2026-09-17, ממצא 04)
   * ----------------------------------------------------------------------------
   *  בקשת הרשמה **חייבת** טוקן גוגל מאומת — זה מה שמבטיח שהמייל בבקשה אמיתי
   *  ולא מה שמישהו הקליד. לכן אי-אפשר לפתוח את הטופס לפני התחברות.
   *
   *  ⚠️ **ואי-אפשר גם ללחוץ על כפתור Google בשבילו:** GIS מצייר אותו בתוך
   *     iframe, וקליק מסונתז עליו לא עושה כלום. לכן הכפתור שלנו פותח כרטיס
   *     הסבר קצר שמפנה לכפתור Google ומדגיש אותו — ולא מנסה לרמות.
   *
   *  🔑 המשתמש רואה את המילה "הרשמה" **לפני** שהוא לוחץ על משהו, וזה כל
   *     מה שהיה חסר: המנגנון עצמו בנוי ותקין מ-7.8.
   * ========================================================================== */
  function openSignupIntro() {
    const old = document.getElementById("signup-modal");
    if (old) old.remove();
    const wrap = document.createElement("div");
    wrap.id = "signup-modal";
    wrap.className = "peek-backdrop";
    wrap.innerHTML =
      '<div class="peek signup-card" role="dialog" aria-label="בקשת הרשמה לקהילה">' +
        '<div class="peek__head"><span class="peek__title">בקשת הרשמה לקהילה</span>' +
          '<button class="peek__x" aria-label="סגור">×</button></div>' +
        '<div class="signup-body">' +
          '<p class="signup-note">כדי לשלוח בקשה צריך קודם להתחבר עם חשבון Google — כך אנחנו יודעים שכתובת המייל באמת שלכם, ולא צריך סיסמה חדשה.</p>' +
          '<ol class="signup-steps">' +
            '<li>לוחצים על <b>כניסה עם Google</b> במסך שמאחורי החלון הזה.</li>' +
            '<li>אם המייל עדיין לא ברשימת התושבים — ייפתח כאן טופס קצר.</li>' +
            '<li>הבקשה נשלחת לוועד, ואנחנו מעדכנים אתכם במייל לאחר האישור.</li>' +
          '</ol>' +
          '<button type="button" class="btn-primary signup-send" id="su-got">הבנתי, נתחבר</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    /* LGB2 (גל 9, 1.10.26) — Esc סוגר (כרטיס הסבר בלבד — אין מה לאבד). */
    const onEscIntro = function (e) { if (e.key === "Escape" && wrap.isConnected) close(); };
    const close = function () {
      document.removeEventListener("keydown", onEscIntro);
      wrap.remove();
      /* הדגשה קצרה של כפתור Google — הפעולה שהמשתמש אמור לעשות עכשיו. */
      const btn = document.getElementById("gate-signin");
      if (!btn) return;
      btn.classList.add("is-pulse");
      setTimeout(function () { btn.classList.remove("is-pulse"); }, 2400);
    };
    document.addEventListener("keydown", onEscIntro);
    wrap.addEventListener("click", function (e) { if (e.target === wrap) close(); });
    wrap.querySelector(".peek__x").addEventListener("click", close);
    wrap.querySelector("#su-got").addEventListener("click", close);
  }

  function openSignupForm() {
    /* בלי טוקן אין בקשה — ר' הבלוק מעל. */
    if (!signupToken) return openSignupIntro();
    const guess = (signupPrefill && signupPrefill.name || "").trim().split(/\s+/);
    const old = document.getElementById("signup-modal");
    if (old) old.remove();
    const wrap = document.createElement("div");
    wrap.id = "signup-modal";
    wrap.className = "peek-backdrop";
    wrap.innerHTML =
      '<div class="peek signup-card" role="dialog" aria-label="בקשת הרשמה">' +
        '<div class="peek__head"><span class="peek__title">בקשת הרשמה לקהילה</span>' +
          '<button class="peek__x" aria-label="סגור">×</button></div>' +
        '<div class="signup-body">' +
          '<p class="signup-note">הבקשה תישלח לוועד לאישור. נשלח אליך גישה לאחר האישור.</p>' +
          /* 🏠 16.12.26 (בקשת יועד) — הרשמה כגורם חיצוני: מי שאינו תושב ומתאם שימוש
             במועדון (חוג, פעילות). בלי מספר בית, עם "מטרת השימוש". אחרי אישור הוועד
             הוא רואה רק את מסך המועדון — ר' isClubExternal. */
          '<div class="seg signup-kind" role="group" aria-label="סוג ההרשמה">' +
            '<button type="button" class="seg__opt is-active" data-su-kind="resident" aria-pressed="true">תושב/ת השיכון</button>' +
            '<button type="button" class="seg__opt" data-su-kind="external" aria-pressed="false">גורם חיצוני</button>' +
          '</div>' +
          '<p class="signup-note" id="su-ext-note" hidden>למי שאינו גר בשיכון ומתאם שימוש במועדון. אחרי האישור תהיה לך גישה למסך המועדון בלבד.</p>' +
          /* LGB2 (גל 9, 1.10.26) — כל תווית מחוברת לשדה שלה (label for) */
          '<div class="form-field"><label for="su-email">אימייל</label>' +
            '<input class="field-input" id="su-email" value="' + CBA.esc(signupPrefill ? signupPrefill.email : "") + '" disabled></div>' +
          '<div class="form-field"><label for="su-first">שם פרטי</label>' +
            '<input class="field-input" id="su-first" value="' + CBA.esc(guess[0] || "") + '"></div>' +
          '<div class="form-field"><label for="su-last">שם משפחה</label>' +
            '<input class="field-input" id="su-last" value="' + CBA.esc(guess.slice(1).join(" ")) + '"></div>' +
          '<div class="form-field" id="su-house-wrap"><label for="su-house">מספר בית</label>' +
            '<input class="field-input" id="su-house" inputmode="numeric"></div>' +
          '<div class="form-field" id="su-purpose-wrap" hidden><label for="su-purpose">לאיזו מטרה נדרש המועדון?</label>' +
            '<input class="field-input" id="su-purpose" maxlength="40" placeholder="למשל: חוג יוגה"></div>' +
          '<div class="form-field"><label for="su-phone">טלפון</label>' +
            '<input class="field-input" id="su-phone" type="tel" inputmode="tel" placeholder="050-1234567"></div>' +
          '<div class="signup-msg" id="su-msg" hidden></div>' +
          '<button type="button" class="btn-primary signup-send" id="su-send">שלח בקשה</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(wrap);
    /* LGB2 (גל 9, 1.10.26) — Esc סוגר; אם הוקלד משהו מעבר למילוי האוטומטי (ועוד לא נשלח) — מבקשים אישור. */
    const SU_IDS = ["#su-first", "#su-last", "#su-house", "#su-phone", "#su-purpose"];
    let suKind = "resident";
    wrap.querySelectorAll("[data-su-kind]").forEach(function (kb) {
      kb.addEventListener("click", function () {
        suKind = kb.dataset.suKind;
        wrap.querySelectorAll("[data-su-kind]").forEach(function (o) {
          const on = o === kb;
          o.classList.toggle("is-active", on); o.setAttribute("aria-pressed", on ? "true" : "false");
        });
        const ext = suKind === "external";
        wrap.querySelector("#su-house-wrap").hidden = ext;
        wrap.querySelector("#su-purpose-wrap").hidden = !ext;
        wrap.querySelector("#su-ext-note").hidden = !ext;
        wrap.querySelector("#su-msg").hidden = true;
      });
    });
    const suInit = SU_IDS.map(function (id) { return wrap.querySelector(id).value; });
    let suConfirming = false;
    const onEscForm = function (e) {
      if (e.key !== "Escape" || suConfirming || !wrap.isConnected) return;
      const sent = wrap.querySelector("#su-send").style.display === "none";
      const dirty = !sent && SU_IDS.some(function (id, i) { return wrap.querySelector(id).value !== suInit[i]; });
      if (!dirty || !(CBA.ui && CBA.ui.confirm)) { close(); return; }
      suConfirming = true;
      CBA.ui.confirm("לסגור את הטופס? מה שהוקלד לא יישמר.", { okText: "לסגור", cancelText: "להמשיך למלא" })
        .then(function (yes) { suConfirming = false; if (yes) close(); });
    };
    const close = function () { document.removeEventListener("keydown", onEscForm); wrap.remove(); };
    document.addEventListener("keydown", onEscForm);
    wrap.addEventListener("click", function (e) { if (e.target === wrap) close(); });
    wrap.querySelector(".peek__x").addEventListener("click", close);

    const msg = wrap.querySelector("#su-msg");
    const send = wrap.querySelector("#su-send");
    send.addEventListener("click", function () {
      const first = wrap.querySelector("#su-first").value.trim();
      const last = wrap.querySelector("#su-last").value.trim();
      const house = wrap.querySelector("#su-house").value.trim();
      const phone = wrap.querySelector("#su-phone").value.trim();
      const isExt = suKind === "external";
      const purpose = wrap.querySelector("#su-purpose").value.trim();
      if (!first || !last || !phone || (isExt ? !purpose : !house)) {
        msg.hidden = false; msg.className = "signup-msg signup-msg--err";
        msg.textContent = isExt ? "צריך למלא שם פרטי, שם משפחה, מטרת השימוש וטלפון."
                                : "צריך למלא שם פרטי, שם משפחה, מספר בית וטלפון.";
        return;
      }
      send.disabled = true; send.textContent = "שולח…";
      /* LGB1 (גל 9, 1.10.26) — טוקן Google נשלח בגוף POST ולא בכתובת (שם הוא נרשם ביומנים/היסטוריה).
         ⚠️ נפילה ל-GET הישן רק מול שרת שעוד לא עבר דיפלוי: doPost הישן עונה "אין הרשאה" משער ההרשאות. */
      const q = "?action=submitSignup&token=" + encodeURIComponent(signupToken) +
        "&firstName=" + encodeURIComponent(first) +
        "&lastName=" + encodeURIComponent(last) +
        "&house=" + encodeURIComponent(isExt ? "" : house) +
        "&phone=" + encodeURIComponent(phone) +
        (isExt ? "&kind=external&purpose=" + encodeURIComponent(purpose) : "");
      fetch(CBA.sheets.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(Object.assign({ action: "submitSignup", token: signupToken, firstName: first, lastName: last,
                                               house: isExt ? "" : house, phone: phone },
                                             isExt ? { kind: "external", purpose: purpose } : {})) })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d && d.ok === false && d.error === "אין הרשאה") {
            return fetch(CBA.sheets.url + q).then(function (r) { return r.json(); });
          }
          return d;
        })
        .then(function (d) {
          msg.hidden = false;
          if (d && d.ok) {
            msg.className = "signup-msg signup-msg--ok";
            msg.textContent = d.duplicate ? "בקשה שלך כבר ממתינה לאישור." : "הבקשה נשלחה. נעדכן אותך לאחר האישור.";
            send.style.display = "none";
          } else {
            msg.className = "signup-msg signup-msg--err";
            msg.textContent = (d && d.error) || "שליחת הבקשה נכשלה.";
            send.disabled = false; send.textContent = "שלח בקשה";
          }
        })
        .catch(function () {
          msg.hidden = false; msg.className = "signup-msg signup-msg--err";
          msg.textContent = "שגיאת תקשורת. נסה שוב.";
          send.disabled = false; send.textContent = "שלח בקשה";
        });
    });
  }

  function renderGateButton() {
    if (!googleReady) { initGoogle(); }
    if (!googleReady) return;
    const el = document.getElementById("gate-signin");
    if (!el || el.childElementCount) return;   // כבר צויר — לא מציירים שוב (מונע prompt כפול)
    google.accounts.id.renderButton(el, {
      type: "standard", theme: "outline", size: "large",
      shape: "pill", text: "signin_with", locale: "he", width: 260
    });
    /* ר' gisAutoBlocked — אחרי דחייה, prompt() היה מחבר שוב את אותו חשבון ללא סוף. */
    if (!gisAutoBlocked) google.accounts.id.prompt();   // ניסיון התחברות אוטומטי/One-Tap לחוזרים
  }

  /* ============================================================================
   *  🔴 מסך לבן באייפון כשנכנסים מקישור בוואטסאפ   (22.9.2026)
   * ----------------------------------------------------------------------------
   *  וואטסאפ/פייסבוק/אינסטגרם פותחים קישורים בדפדפן **פנימי** שלהם. כפתור
   *  Google פותח חלון התחברות נפרד (popup), והדפדפן הפנימי לא יודע להחזיר
   *  ממנו את התשובה — החלון נשאר לבן והתושב תקוע.
   *
   *  שתי שכבות משלימות:
   *  1. **זיהוי מראש** — כשהדפדפן מזדהה כפנימי, מוצג מיד כרטיס "פתחו בספארי".
   *  2. **רשת ביטחון** — ⚠️ לא כל דפדפן פנימי מזדהה (באייפון חלקם נראים
   *     בדיוק כמו ספארי). לכן: אם התושב לחץ על Google ולא חזרה תשובה תוך
   *     זמן סביר — מוצג אותו כרטיס בנוסח "נתקעתם?". תופס כל גרסה של התקלה.
   *
   *  🔑 הכפתור "פתיחה בספארי" משתמש ב-x-safari-https:// (אייפון, iOS 17+).
   *     אם לא קרה כלום — הקישור מועתק ומוסבר איך להדביק. באנדרואיד: intent לכרום.
   * ========================================================================== */
  function isIOSDevice() {
    var ua = navigator.userAgent || "";
    if (/iPad|iPhone|iPod/.test(ua)) return true;
    return navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  }
  function inAppBrowser() {
    var ua = navigator.userAgent || "";
    if (/WhatsApp/i.test(ua)) return "וואטסאפ";
    if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return "פייסבוק";
    if (/Instagram/i.test(ua)) return "אינסטגרם";
    if (/\bLine\//.test(ua)) return "Line";
    if (/Telegram/i.test(ua)) return "טלגרם";
    if (/Android/.test(ua) && /; wv\)/.test(ua)) return "האפליקציה";
    return "";
  }
  function realBrowserName() { return isIOSDevice() ? "ספארי" : "כרום"; }

  function gateHelpHTML(mode) {
    var br = realBrowserName();
    var app = inAppBrowser();
    var title = mode === "stuck"
      ? "נתקעתם במסך לבן?"
      : "כדאי לפתוח את האתר ב" + br;
    var body = mode === "stuck"
      ? "זה קורה כשהאתר נפתח מתוך וואטסאפ או אפליקציה אחרת. סגרו את המסך הלבן ופתחו את האתר ב" + br + " — שם ההתחברות עובדת."
      : "נראה שהאתר נפתח מתוך " + (app || "אפליקציה") + ". שם ההתחברות עם Google נתקעת לפעמים במסך לבן.";
    var how = isIOSDevice()
      ? "או: לחצו על ⋯ או על סמל המצפן בפינת המסך ← \"פתיחה בספארי\"."
      : "או: לחצו על ⋮ בפינת המסך ← \"פתיחה בדפדפן\".";
    return '<div class="login-inapp" role="note">' +
        '<div class="login-inapp__title">' + CBA.esc(title) + '</div>' +
        '<p class="login-inapp__body">' + CBA.esc(body) + '</p>' +
        '<div class="login-inapp__actions">' +
          '<button type="button" class="btn-primary login-inapp__go" data-gh="open">פתיחה ב' + CBA.esc(br) + '</button>' +
          '<button type="button" class="login-signup login-inapp__copy" data-gh="copy">העתקת קישור</button>' +
        '</div>' +
        '<p class="login-inapp__how">' + CBA.esc(how) + '</p>' +
      '</div>';
  }

  function siteUrl() { return location.origin + location.pathname; }

  function copySiteUrl() {
    var url = siteUrl();
    var done = function () { try { CBA.ui.toast("הקישור הועתק — הדביקו אותו ב" + realBrowserName()); } catch (e) {} };
    var fallback = function () {
      try {
        var t = document.createElement("textarea");
        t.value = url; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
        document.body.appendChild(t); t.select(); t.setSelectionRange(0, url.length);
        var okc = document.execCommand("copy"); t.remove();
        if (okc) return done();
      } catch (e) {}
      try { window.prompt("העתיקו את הקישור:", url); } catch (e) {}
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, fallback); return;
      }
    } catch (e) {}
    fallback();
  }

  function openInRealBrowser() {
    var url = siteUrl();
    if (isIOSDevice()) {
      /* אם ספארי נפתח — העמוד הזה מוסתר. אם אחרי שנייה וחצי הוא עדיין
         גלוי, הסכמה לא נתמכה (iOS ישן) → מעתיקים ומסבירים. */
      var left = false;
      var onHide = function () { if (document.hidden) left = true; };
      document.addEventListener("visibilitychange", onHide);
      setTimeout(function () {
        document.removeEventListener("visibilitychange", onHide);
        if (!left) copySiteUrl();
      }, 1500);
      location.href = "x-safari-" + url;          // x-safari-https://…
      return;
    }
    if (/Android/.test(navigator.userAgent || "")) {
      location.href = "intent://" + url.replace(/^https?:\/\//, "") +
        "#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=" +
        encodeURIComponent(url) + ";end";
      return;
    }
    copySiteUrl();
  }

  function wireGateHelp() {
    var box = document.getElementById("gate-help");
    if (!box || box._wired) return;
    box._wired = true;
    box.addEventListener("click", function (e) {
      var b = e.target && e.target.closest ? e.target.closest("[data-gh]") : null;
      if (!b) return;
      if (b.getAttribute("data-gh") === "open") openInRealBrowser();
      else copySiteUrl();
    });
  }

  function showGateHelp(mode) {
    var box = document.getElementById("gate-help");
    if (!box) return;
    if (box.querySelector(".login-inapp")) return;   // כבר מוצג — לא מקפיצים
    box.innerHTML = gateHelpHTML(mode);
    wireGateHelp();
  }

  /* --- רשת הביטחון: לחצו על Google ולא חזרה תשובה ---
     כפתור Google יושב בתוך iframe, ולכן אי אפשר להאזין ללחיצה עליו
     ישירות. שני סימנים עקיפים: החלון מאבד פוקוס לטובת ה-iframe, או
     שהעמוד מוסתר (חלון ההתחברות נפתח מעליו). מכאן סופרים 15 שניות;
     onGoogleLogin מנטרל. ⚠️ מוצג רק כששער הכניסה עדיין פתוח ואין משתמש. */
  var GIS_STUCK_MS = 15000;
  var gisArmedAt = 0, gisStuckTimer = null;
  function gateOpen() {
    var g = document.getElementById("login-gate");
    return !!(g && !g.hidden && !currentUser && document.getElementById("gate-signin"));
  }
  function gisDisarm() { gisArmedAt = 0; if (gisStuckTimer) { clearTimeout(gisStuckTimer); gisStuckTimer = null; } }
  function gisCheckStuck() {
    if (!gisArmedAt || !gateOpen()) return;
    if (Date.now() - gisArmedAt < GIS_STUCK_MS) return;
    gisDisarm();
    showGateHelp("stuck");
  }
  function gisArm() {
    if (!gateOpen()) return;
    gisArmedAt = Date.now();
    if (gisStuckTimer) clearTimeout(gisStuckTimer);
    gisStuckTimer = setTimeout(gisCheckStuck, GIS_STUCK_MS + 50);
  }
  window.addEventListener("blur", function () {
    setTimeout(function () {
      var a = document.activeElement;
      if (a && a.tagName === "IFRAME" && a.closest && a.closest("#gate-signin")) gisArm();
    }, 0);
  });
  document.addEventListener("visibilitychange", function () {
    /* ⚠️ "העמוד הוסתר" כסימן ללחיצה — רק באייפון, שם ה-popup נפתח מעל העמוד
       ושם התקלה. במחשב זה היה מסמן גם סתם מעבר לחלון אחר. */
    if (document.hidden) { if (!gisArmedAt && isIOSDevice()) gisArm(); return; }
    /* חזרה לעמוד — טיימרים ברקע מוקפאים באייפון, אז בודקים שוב בחזרה. */
    if (gisArmedAt) setTimeout(gisCheckStuck, 400);
  });

  function hideLoginGate() {
    const gate = document.getElementById("login-gate");
    if (gate) gate.hidden = true;
    shellInert(false);
    document.body.classList.remove("is-gated");
  }

  /* ============================================================================
   *  התחברות ל-Firebase  (צעד 02ב, 2026-09-14 — גרסה שנייה)
   * ----------------------------------------------------------------------------
   *  לוקחים את **אותו** טוקן זהות שגוגל כבר הנפיקה ושהשרת שלנו כבר אימת,
   *  ומציגים אותו גם ל-Firebase. אין מסך התחברות שני והמשתמש לא מרגיש דבר.
   *  התוצאה היא uid קבוע, שיהיה המפתח ל-members/{uid} ודרכו חוקי האבטחה של
   *  Firestore יידעו מה מותר לו.
   *
   *  🔴 **הגרסה הראשונה של הצעד הזה הוחזרה לאחור, ולמה זה חשוב:**
   *  היא השתמשה ב-`requestIdleCallback` מתוך הנחה שהוא ימתין לרגע שקט.
   *  ההנחה הפוכה מהמציאות — **מיד אחרי התחברות הדפדפן דווקא *כן* בטל**,
   *  כי הוא ממתין לרשת. כלומר נבחר בלי כוונה הרגע הגרוע ביותר: הורדה של
   *  ~300KB במקביל בדיוק למשיכת נתוני התקציב.
   *
   *  🔴🔴 **גרסה שלישית (23.9.26, הערב של דר) — ההתחברות יוצאת מיד, לא אחרי
   *  המטען.** הגרסה השנייה דחתה אותה ל"אחרי שהמשיכה הראשית חזרה + 5 שניות",
   *  והייתה נכונה כל עוד Firebase היה בונוס. מאז 15-17.9 המטען עצמו **תלוי**
   *  ב-Firebase: `payloadTx` → `fsFirstRead("budgetTx")` → `userReady` ממתין
   *  למשתמש Firebase עד 12 שניות — משתמש שלא יגיע, כי ההתחברות תוזמנה רק
   *  אחרי שהמטען יחזור. במכשיר חדש (אין persistence) זה מעגל סגור: 12 שניות
   *  המתנה, כשל "no-user", והאפליקציה עולה "לא מחוברת" — מכון "טעינה
   *  נכשלה", מפה בלי שמות, לוח אירועים נופל, שנה תשפ"ו מ-mock.js. בכניסה
   *  שנייה באותו דפדפן זה לא נראה, כי Firebase זוכר את המשתמש. ר' project
   *  doc `dar-first-login-forensics-2026-09-23.md`.
   *
   *  ✅ עכשיו: `expectUser()` ומיד אחריו `signIn()` — **לפני** `CBA.sheets.load`.
   *  ההתחברות (~שנייה) רצה במקביל למשיכה (3-10 שניות), ו-`userReady` מקבל
   *  משתמש הרבה לפני שהמטען מגיע לשלב שצריך אותו. הורדת ה-SDK במקביל
   *  למטען היא מחיר קטן ומדיד; המעגל הסגור היה מחיר אינסופי.
   *
   *  ⚠️ הכרעת יועד (23.9): **אין נפילה לגיליון** כשFirebase לא מוכן. כשל
   *     אמיתי (נדיר) מוצג כפאנל "נסה שוב" — ר' `bootDataFailed` בהמשך.
   * ========================================================================== */
  var firebaseSignInDone = false;

  function firebaseSignInNow(googleIdToken) {
    if (firebaseSignInDone) return;          // מגן מפני קריאה כפולה
    firebaseSignInDone = true;
    if (!googleIdToken || !window.CBA || !CBA.fb) return;
    (function () {
      try {
        CBA.fb.signIn(googleIdToken, function (err) {
          if (err) return;               // ר' כלל 1 — כישלון שקט
          afterFirebaseSignIn({ link: true, remember: true });
        });
      } catch (e) {}
    })();
  }

  /* מה שקורה אחרי שיש משתמש Firebase — משותף לכניסה הרגילה ולכניסה מזהות
     Firebase (גל 1). opt.link — לבקש מהשרת לכתוב את רשומת החבר (רק בכניסה
     הרגילה; בגל 1 הרשומה כבר קיימת, היא זו שממנה נכנסנו). opt.remember —
     לרשום שהייתה כאן עכשיו כניסת Google אמיתית (ר' IDENT_KEY). */
  function afterFirebaseSignIn(opt) {
    opt = opt || {};
    if (opt.remember) {
      try {
        var pr = CBA.fb.profile && CBA.fb.profile();
        if (pr && pr.uid && currentUser &&
            String(pr.email || "").toLowerCase() === String(currentUser.email || "").toLowerCase()) identRemember(pr.uid);
      } catch (e) {}
    }
    if (opt.link) firebaseLinkMember();
    /* 🔴 דיווח #6 (21.9) — מצב ההתראות מסתנכרן מהשרת.
       עד היום הכפתור הסתמך רק על `localStorage`, שנמחק
       באיפון מדי פעם. שגר ושכח: אם המצב השתנה,
       מציירים מחדש כדי שהכפתור יאמר את האמת. */
    try {
      if (window.CBA && CBA.push && CBA.push.syncFromServer) {
        var wasOn = CBA.push.isSubscribed();
        CBA.push.syncFromServer(function (on) {
          /* ⚠️ מציירים מחדש רק כשהמצב באמת התהפך. */
          if (on === wasOn) return;
          try {
            var p = document.getElementById("user-panel");
            if (p) p.innerHTML = userPanelHTML();
          } catch (e2) {}
        });
      }
    } catch (e) {}
  }

  /* מבקש מהשרת לכתוב `members/{uid}` ב-Firestore (צעד 02ג, 2026-09-14).
     ⚠️ **שולחים את טוקן הזהות של Firebase, לא את ה-uid.** ה-uid הוא סתם
        מחרוזת — לקוח שישלח uid זר היה גורם לשרת לכתוב את ההרשאות שלנו
        לחשבון של מישהו אחר. השרת מבקש מגוגל לאמת את הטוקן ולחלץ ממנו את
        ה-uid בעצמו. ר' handleFirebaseLink_ ב-Code.gs.
     ⚠️ שקט לחלוטין, כמו כל צעד 02: אין קולבק למשתמש ואין הודעה. המסמך הזה
        נחוץ רק לקריאות עתידיות מ-Firestore, ואין היום מסך שתלוי בו. */
  /* ⏱️ 2.10.26 (שעון העלייה) — `firebaseLink` יצא **בכל כניסה** (3.5 שניות
     בתור השרת) גם כשרשומת החבר כבר נכתבה בדיוק עם אותן הרשאות. עכשיו המכשיר
     זוכר (uid + טביעת-אצבע של ההרשאות) ומדלג עד שבוע — או עד שמשהו בהרשאות
     שחזרו מההתחברות משתנה (אז הטביעה שונה והקריאה יוצאת כרגיל).
     ⚠️ נשמר רק כשהשרת גם רשם את ה-uid בגיליון (`remembered`), אחרת ננסה שוב. */
  var FBLINK_KEY = "cba_fblink_v1", FBLINK_TTL_MS = 7 * 86400000;
  function fbLinkFingerprint() {
    var u = currentUser || {};
    return [String(u.email || "").toLowerCase(), String(u.familyId || ""), u.isSuper ? 1 : 0,
            u.isExternal ? 1 : 0, (u.perms || []).slice().sort().join(","), u.externalScope || ""].join("|");
  }
  function firebaseLinkMember() {
    if (!window.CBA || !CBA.fb || !CBA.fb.idToken) return;
    var uid = "", fp = fbLinkFingerprint();
    try { var st = CBA.fb.state && CBA.fb.state(); uid = (st && st.user && st.user.uid) || ""; } catch (e) {}
    try {
      var prev = JSON.parse(localStorage.getItem(FBLINK_KEY) || "null");
      if (prev && uid && prev.uid === uid && prev.fp === fp && (Date.now() - prev.at) < FBLINK_TTL_MS) {
        try { console.log("[CBA.fb] רשומת החבר כבר מעודכנת — מדלגים על firebaseLink"); } catch (e) {}
        return;
      }
    } catch (e) {}
    CBA.fb.idToken(function (err, token) {
      if (err || !token) return;
      fetch(CBA.sheets.url + "?action=firebaseLink" +
            "&session=" + encodeURIComponent(CBA.authSession || "") +
            "&idToken=" + encodeURIComponent(token))
        .then(function (r) { return r.json(); })
        .then(function (res) {
          if (res && res.ok) {
            try { console.log("[CBA.fb] נרשמה רשומת חבר", res.uid); } catch (e) {}
            if (res.remembered !== false) {
              try { localStorage.setItem(FBLINK_KEY, JSON.stringify({ uid: res.uid || uid, fp: fp, at: Date.now() })); } catch (e) {}
            }
          }
          else { try { console.log("[CBA.fb] רשומת חבר נכשלה:", res && res.error); } catch (e) {} }
        })
        ["catch"](function () { /* שקט — ר' ההערה למעלה */ });
    });
  }

  /* ============================================================================
   *  גל 1 — כניסה בלי Apps Script   (3.10.2026, אושר ע"י יועד: "כניסה עצלה")
   * ----------------------------------------------------------------------------
   *  מה זה בשפה פשוטה: עד היום כל כניסה חיכתה ל-Apps Script (~3 שניות, ועוד
   *  תור כשהרבה נכנסים יחד) רק כדי לשמוע "מי אתה ומה מותר לך". את אותה
   *  תשובה בדיוק השרת כבר כותב ל-`members/{uid}` ב-Firestore — מסמך שרק
   *  בעליו רשאי לקרוא. מעכשיו:
   *    1. Firebase מזהה את המשתמש (טוקן Google, או זיכרון המכשיר אחרי רענון).
   *    2. האפליקציה בונה את המשתמש מהמסמך ונכנסת מיד.
   *    3. המושב החתום ל-Apps Script נמשך **ברקע** (sessionReady), וכל פעולה
   *       שצריכה את Apps Script ממתינה לו לבד (withSession ב-sheets.js).
   *  ⚠️ זו נוחות תצוגה, לא אבטחה — בדיוק כמו המושב השמור. האבטחה נשארת
   *     בשרת (authorize_ בכל בקשה) ובכללי Firestore (members/{uid}).
   *  ⚠️ כל מה שלא מתאים (אין מסמך, schema ישן, active:false, Firebase איטי)
   *     ⇒ הכניסה הרגילה דרך Apps Script, כמו אתמול. שום משתמש לא ננעל בחוץ.
   * ========================================================================== */
  /* "הייתה כאן כניסת Google אמיתית" — uid + מתי. שחזור אחרי רענון (בלי חלון
     גוגל) מותר רק עד IDENT_MAX_MS אחריה. שחזור אינו מאריך את החלון — רק כניסת
     Google אמיתית. כך מכשיר שנשכח פתוח לא נשאר מחובר לנצח. */
  var IDENT_KEY = "cba_ident_v1";
  var IDENT_MAX_MS = 30 * 86400000;     // 30 יום — ר' ההחלטה בזיכרון הפרויקט
  var FB_ENTRY_RACE_MS = 5000;          // אחרי לחיצה על Google: Firebase לא הספיק ⇒ הדרך הרגילה
  var FB_RESTORE_MS = 8000;             // אחרי רענון: לא הספקנו לשחזר ⇒ מסך הכניסה
  function identRemember(uid) {
    try { localStorage.setItem(IDENT_KEY, JSON.stringify({ uid: String(uid), at: Date.now() })); } catch (e) {}
  }
  function identRead() {
    try {
      var o = JSON.parse(localStorage.getItem(IDENT_KEY) || "null");
      if (!o || !o.uid || typeof o.at !== "number" || (Date.now() - o.at) > IDENT_MAX_MS || o.at > Date.now() + 60000) return null;
      return o;
    } catch (e) { return null; }
  }
  function identForget() { try { localStorage.removeItem(IDENT_KEY); } catch (e) {} }
  function bootMark(t) { try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark(t); } catch (e) {} }

  /* המשתמש מתוך members/{uid}. null = לא מספיק כדי להיכנס בלי השרת. */
  var MEMBER_MIN_SCHEMA = 2;
  function userFromMember(prof, doc) {
    if (!prof || !prof.uid || !prof.email || prof.emailVerified !== true) return null;
    if (!doc || !(Number(doc.schema) >= MEMBER_MIN_SCHEMA) || doc.active !== true) return null;
    /* 🔴 (צוות אדום H1) המסמך שייך למייל של המחובר — uid ישן שנשאר בתא אחרי
       החלפת מייל במשבצת לא נכנס עם הנתונים של מישהו אחר. */
    if (String(doc.email || "").toLowerCase() !== String(prof.email).toLowerCase()) return null;
    var perms = Array.isArray(doc.perms) ? doc.perms.filter(function (x) { return typeof x === "string"; }) : [];
    return {
      ok: true, authorized: true, via: "fb", uid: String(prof.uid),
      email: String(prof.email), name: String(prof.name || ""), picture: String(prof.picture || ""),
      perms: perms, isSuper: perms.indexOf(PERM.SUPER) !== -1, isExternal: doc.isExternal === true,
      externalScope: doc.isExternal === true ? String(doc.extScope || "") : "",   // 🏠 16.12
      family: String(doc.family || ""), house: String(doc.house == null ? "" : doc.house),
      familyId: String(doc.familyId || ""), firstName: String(doc.firstName || ""),
      session: ""
    };
  }

  /* כניסה לאפליקציה עם משתמש מוכן — משותף לשלושת המסלולים (Google→שרת,
     Google→Firebase, שחזור אחרי רענון). זה בדיוק מה שהיה בתוך onGoogleLogin. */
  function enterApp(user, opt) {
    opt = opt || {};
    currentUser = user;
    /* 🔴 הזהות נקבעת **לפני** המשיכה — ר' ההערה ליד applyUser בעליית העמוד. */
    applyUser();
    // הטוקן החתום שהשרת הנפיק (בכניסה מ-Firebase — ריק, ויגיע ברקע)
    window.CBA.authSession = user.session || "";
    saveSession(currentUser);
    if (window.CBA.startPulse) window.CBA.startPulse();
    hideLoginGate();
    renderControls();
    if (!inited) main.innerHTML = skeletonScreen();
    var routedAfterLogin = false;
    if (opt.credential) {
      firebaseSignInDone = false;
      try { if (window.CBA && CBA.fb && CBA.fb.expectUser) CBA.fb.expectUser(); } catch (e) {}
      firebaseSignInNow(opt.credential);
    } else if (opt.fbReady) {
      afterFirebaseSignIn({ link: false, remember: !!opt.remember });
    }
    /* (3.10 ערב, שלב 2) המושב **לא** נמשך כאן. תושב נפתח מ-Firestore בלבד, והמושב
       נמשך רק כשפעולה באמת צריכה את Apps Script (withSession ב-sheets.js) — זו
       "הכניסה העצלה" שיועד בחר. מנהל תקציב מקבל אותו ממילא עם המטען. */
    CBA.sheets.load(function (ok, info) {
      var wasInited = inited;
      sheetsLoadHandler(ok, info);
      // ציור ראשון: sheetsLoadHandler כבר קורא ל-routeByRole בעצמו.
      // כניסה חוזרת באותה טעינת עמוד (אחרי יציאה): המסך כבר מאותחל,
      // ולכן צריך לנתב כאן — פעם אחת בלבד.
      if (wasInited && !routedAfterLogin) { routedAfterLogin = true; routeByRole(); }
    });
  }

  /* לחיצה על Google: קודם Firebase + המסמך. done(false) ⇒ הדרך הרגילה. */
  function fbFirstLogin(resp, done) {
    if (!(resp && resp.credential && window.CBA && CBA.fb && CBA.fb.signIn && CBA.fb.readDoc && CBA.fb.profile)) return done(false);
    var settled = false;
    var t = setTimeout(function () { if (settled) return; settled = true; bootMark("Firebase איטי — כניסה רגילה"); done(false); }, FB_ENTRY_RACE_MS);
    try { CBA.fb.expectUser(); } catch (e) {}
    CBA.fb.signIn(resp.credential, function (err, fbu) {
      if (settled) return;
      if (err || !fbu) { settled = true; clearTimeout(t); return done(false); }
      CBA.fb.readDoc("members", fbu.uid, function (e2, doc) {
        if (settled) return;
        settled = true; clearTimeout(t);
        var u = e2 ? null : userFromMember(CBA.fb.profile(), doc);
        if (!u || u.uid !== fbu.uid) return done(false);
        bootMark("נכנס מזהות Firebase");
        firebaseSignInDone = true;   // כבר מחוברים — אין צורך בהתחברות שנייה
        enterApp(u, { fbReady: true, remember: true });
      });
    });
  }

  /* עליית עמוד בלי מושב שמור: יש זיכרון של כניסת Google אחרונה ו-Firebase זוכר
     את המשתמש ⇒ נכנסים בלי מסך כניסה. מחזיר true אם ניסיון יצא לדרך (ואז
     הוא זה שיציג את מסך הכניסה אם ייכשל). */
  function fbRestoreStart() {
    var id = identRead();
    if (!id || !(window.CBA && CBA.fb && CBA.fb.authReady && CBA.fb.readDoc && CBA.fb.profile)) return false;
    bootMark("שחזור זהות מ-Firebase");
    var settled = false;
    function toGate() { bootDismiss(); showLoginGate(); }
    var t = setTimeout(function () { if (settled) return; settled = true; bootMark("שחזור לא הספיק — מסך כניסה"); toGate(); }, FB_RESTORE_MS);
    CBA.fb.authReady(function (fu) {
      if (settled) return;
      if (!fu || fu.uid !== id.uid) { settled = true; clearTimeout(t); return toGate(); }
      CBA.fb.readDoc("members", fu.uid, function (e, doc) {
        if (settled) return;
        settled = true; clearTimeout(t);
        var u = e ? null : userFromMember(CBA.fb.profile(), doc);
        if (!u || u.uid !== id.uid) return toGate();
        bootMark("שוחזר מ-Firebase");
        enterApp(u, { fbReady: true, remember: false });
      });
    }, FB_RESTORE_MS);
    return true;
  }

  /* ---------- המושב החתום — ברקע, פעם אחת (single-flight) ----------
     cb(session|""). "" = לא הצלחנו; הקורא ממשיך בלי מושב והשרת יענה
     "אין הרשאה" כרגיל (עם ההסבר של authNote). הקריאה הבאה תנסה שוב. */
  var sessWaiters = null, sessGen = 0, sessFailAt = 0, SESS_BACKOFF_MS = 15000;
  function permPrint(u) {
    u = u || {};
    return [u.familyId, u.isSuper ? 1 : 0, u.isExternal ? 1 : 0, (u.perms || []).slice().sort().join(","),
            u.family, u.house, u.firstName, u.externalScope || ""].join("|");
  }
  function sessionReady(cb) {
    cb = cb || function () {};
    if (window.CBA.authSession) return cb(window.CBA.authSession);
    if (!currentUser || currentUser.via !== "fb") return cb("");
    if (sessWaiters) { sessWaiters.push(cb); return; }
    /* (צוות אדום L2) כישלון אחרון לפני פחות מ-15 שניות — לא מפציצים את השרת
       בבקשת מושב לפני כל קריאה. */
    if (sessFailAt && (Date.now() - sessFailAt) < SESS_BACKOFF_MS) return cb("");
    sessWaiters = [cb];
    var gen = ++sessGen, forEmail = String(currentUser.email || "").toLowerCase();
    var done = false;
    function settle(sess) {
      if (done || gen !== sessGen) return;
      done = true; clearTimeout(timer);
      sessFailAt = sess ? 0 : Date.now();
      var list = sessWaiters || []; sessWaiters = null;
      list.forEach(function (fn) { try { fn(sess); } catch (e) {} });
    }
    var timer = setTimeout(function () { bootMark("מושב לא חזר בזמן"); settle(""); }, 30000);
    bootMark("מבקש מושב (ברקע)");
    CBA.fb.authReady(function (fu) {
      if (!fu) return settle("");
      CBA.fb.idToken(function (err, tok) {
        if (err || !tok) return settle("");
        fetch(CBA.sheets.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
                                body: JSON.stringify({ action: "loginFb", idToken: tok }) })
          .then(function (r) { return r.json(); })
          .then(function (d) {
            /* (צוות אדום L2) תשובה שהגיעה אחרי תקרת הזמן — עדיין שלנו אם זה אותו
               ניסיון (sessGen) — נשמרת, כדי שהקריאה הבאה לא תצטרך בקשה חדשה. */
            if (gen !== sessGen) return;
            if (!currentUser || String(currentUser.email || "").toLowerCase() !== forEmail) return settle("");
            if (d && d.ok && d.authorized && d.session &&
                String(d.email || "").toLowerCase() === forEmail) {
              var before = permPrint(currentUser);
              ["perms", "isSuper", "isExternal", "externalScope", "family", "house", "familyId", "firstName"].forEach(function (k) {
                if (d[k] !== undefined) currentUser[k] = d[k];
              });
              currentUser.session = d.session;
              window.CBA.authSession = d.session;
              saveSession(currentUser);
              sessFailAt = 0;
              bootMark("מושב התקבל");
              /* השרת יודע יותר מהמסמך (עריכה ישירה בגיליון) — מעדכנים מסך. */
              if (permPrint(currentUser) !== before) { try { applyUser(); renderControls(); } catch (e) {} }
              return settle(d.session);
            }
            if (d && d.ok && d.authorized === false) { settle(""); return sessionRevoked(d.reason); }
            if (done) return;
            settle("");
          })
          ["catch"](function () { settle(""); });
      });
    }, 8000);
  }
  window.CBA.sessionReady = sessionReady;
  /* השרת ענה "אין הרשאה" (המושב פג — למשל טאב פתוח יותר מ-24 שעות). למשתמש
     מ-Firebase: שוכחים את המושב, והקריאה הבאה מביאה חדש דרך sessionReady.
     משתמש מהדרך הרגילה — כמו קודם (ההודעה מסבירה לצאת ולהיכנס). */
  window.CBA.sessionExpired = function () {
    if (!currentUser || currentUser.via !== "fb" || !window.CBA.authSession) return;
    window.CBA.authSession = "";
    currentUser.session = "";
    sessFailAt = 0;
    saveSession(currentUser);
  };

  /* השרת אמר "לא ברשימה"/"עזב" — המסמך ב-Firestore עוד לא התעדכן (עריכה
     ישירה בגיליון). יוצאים, ומסבירים למה. */
  function sessionRevoked(reason) {
    identForget();
    logout();
    /* "relogin" = עברו 30 יום מכניסת Google האחרונה, או שהמנהל ניתק את כולם.
       לא חסימה — רק התחברות מחדש (One Tap האוטומטי נשאר דלוק). */
    if (reason === "relogin") { loginError = "צריך להתחבר שוב עם Google."; showLoginGate(); return; }
    loginError = reason === "inactive"
      ? "המשתמש מסומן כ'עזב' — הגישה חסומה."
      : "האימייל שלך כבר לא ברשימת התושבים. אם זו טעות — פנו לוועד.";
    blockGisAuto();
    showLoginGate();
  }

  function onGoogleLogin(resp) {
    /* 🔴 תשובה אוטומטית אחרי שכבר נדחינו = עוד סבב בלולאה. מתעלמים. */
    if (gisAutoBlocked && resp && /^auto/.test(String(resp.select_by || ""))) return;
    /* 🔴 24.9 — התחברות אוטומטית (auto_select) שמגיעה כשהמשתמש כבר בפנים מפעילה מחדש את כל
       מסלול הכניסה: מסך "מתחבר…", משיכת מטען מלאה וניתוב מחדש — בדיוק "הדף מתרענן ועובר
       דרך מטען פתיחה", ומוחק עריכה פתוחה. אותו משתמש כבר מחובר — מתעלמים. */
    /* גל 1 — גם לפני הציור הראשון: כניסה מזהות Firebase כבר קבעה משתמש. */
    if (currentUser && resp && /^auto/.test(String(resp.select_by || ""))) return;
    gisDisarm();   // התשובה הגיעה — אין "תקיעה" (ר' רשת הביטחון מעל hideLoginGate)
    try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("Google אישר"); } catch (e) {}
    loginError = null;
    showLoginConnecting();   // גוגל כבר סיימה; עכשיו מחכים לשרת שלנו — תראו את זה, לא מסך ריק
    /* גל 1 (3.10.26) — קודם Firebase + members/{uid}; רק אם זה לא מספיק — השרת. */
    fbFirstLogin(resp, function (handled) { if (!handled) classicLogin(resp); });
  }

  /* הכניסה הרגילה דרך Apps Script — כמו עד גל 1. משמשת את מי שעוד אין לו
     רשומת חבר מלאה (כניסה ראשונה, לא ברשימה, עזב) או כש-Firebase איטי. */
  function classicLogin(resp) {
    /* LGB1 (גל 9, 1.10.26) — טוקן Google בגוף POST ולא בכתובת. ⚠️ שרת שעוד לא עבר דיפלוי
       עונה ל-POST "אין הרשאה" (שער doPost) — אז ניסיון אחד חוזר ב-GET הישן (resp._viaGet). */
    (resp && resp._viaGet
      ? fetch(CBA.sheets.url + "?action=login&token=" + encodeURIComponent(resp.credential))
      : fetch(CBA.sheets.url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
                                body: JSON.stringify({ action: "login", token: resp.credential }) }))
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (data && data.ok === false && data.error === "אין הרשאה" && !(resp && resp._viaGet)) {
          return classicLogin(Object.assign({}, resp, { _viaGet: true }));
        }
        if (data && data.ok && data.authorized) {
          try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("השרת אישר כניסה"); } catch (e) {}
          /* כל מה שהיה כאן עבר ל-enterApp — משותף לשלושת מסלולי הכניסה. */
          enterApp(data, { credential: resp.credential });
        } else {
          // מייל מאומת שאינו ברשימת התושבים — מציעים לו לבקש הרשמה (2026-08-07).
          // שומרים את הטוקן כדי שהבקשה תישלח מאומתת, בלי סיסמת מנהל.
          const notListed = data && data.ok && data.authorized === false && data.reason !== "inactive";
          signupToken = notListed ? resp.credential : null;
          signupPrefill = notListed ? { email: data.email || "", name: data.name || "" } : null;
          loginError = (data && data.ok && data.authorized === false)
            ? (data.reason === "inactive"
                ? "המשתמש מסומן כ'עזב' — הגישה חסומה."
                /* ר' ממצא 04 — ניסוח שמוביל לצעד הבא ולא לקיר. */
                : "האימייל שלך עדיין לא ברשימת התושבים. אפשר לשלוח בקשת הרשמה לוועד:")
            : ((data && data.error) || "ההתחברות נכשלה.");
          currentUser = null;
          /* גל 1 (צוות אדום L3) — fbFirstLogin כבר חיבר אותו ל-Firebase; מי שנדחה
             לא נשאר מחובר שם (ההתחברות שם נשמרת במכשיר). */
          try { if (window.CBA && CBA.fb && CBA.fb.signOut) CBA.fb.signOut(); } catch (e) {}
          blockGisAuto();   // 🔴 ר' gisAutoBlocked — עוצר את לולאת ההתחברות
          showLoginGate();
        }
      })
      .catch(function () { try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("כניסה נכשלה", "שגיאת תקשורת"); } catch (e) {} loginError = "שגיאת תקשורת מול השרת."; blockGisAuto(); showLoginGate(); });
  }

  /* ============================================================================
   *  ניקוי הנתונים מהזיכרון ומהמסך       (2026-09-17, ממצא 03 בצוות האדום)
   * ----------------------------------------------------------------------------
   *  🔴 עד היום "יציאה" מחקה את **המושב** בלבד. הנתונים נשארו ב-CBA.mock
   *  והמסך המצויר נשאר במקומו מאחורי שער הכניסה: טבלת התושבים המלאה על 73
   *  משקי הבית — שמות, מספרי בתים ומיילים — הייתה עדיין ב-DOM ובעץ הנגישות,
   *  והניווט בין המסכים המשיך לעבוד ולצייר נתונים.
   *
   *  שער הכניסה הוא position:fixed עם רקע אטום, ולכן העין לא רואה את זה —
   *  אבל קורא מסך כן, ו-CBA.mock בקונסולה בוודאי. במכשיר משפחתי משותף זו
   *  בדיוק הפעולה שאנשים סומכים עליה.
   *
   *  ⚠️ לא delete על CBA.mock: ל-categories/income/transactions/budget/notes/
   *  groups יש accessors שקוראים years[currentYear][k], וכל מסך שירוץ אחרי
   *  המחיקה היה זורק. במקום זה — שלד ריק שכל ה-accessors מחזירים ממנו כלום.
   * ========================================================================== */
  function wipeMemoryData() {
    try {
      var m = window.CBA && CBA.mock;
      if (!m) return;
      m.years = { "": {
        categories: [], income: [], transactions: [],
        budget: { phase: "draft", lockedAt: null, baseline: null },
        notes: { content: "", editedBy: "", editedAt: "" },
        groups: []
      } };
      m.currentYear = "";
      m.yearList = [];
      m.budgetUpdates = [];
      m.notesLog = [];
      /* כל המטא שנכתב ע"י sheets.js (_source, _settings, _serverVersion,
         _partial, _txFsOn, _logsLoaded…) — אחת אחת, לפי התחילית. */
      Object.keys(m).forEach(function (k) {
        if (k.charAt(0) === "_") { try { delete m[k]; } catch (e) {} }
      });
    } catch (e) {}
  }

  function wipeScreen() {
    ["app-main", "app-nav", "app-controls", "year-switch"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = "";
    });
    /* חיווי השמירה יושב בכותרת ונוצר על פי דרישה — מסירים אותו לגמרי, כדי
       שלא יישאר "נשמר ✓" מרחף מעל מסך הכניסה. */
    var ind = document.getElementById("cba-save-indicator");
    if (ind && ind.parentNode) ind.parentNode.removeChild(ind);
    /* כל שכבה צפה שנפתחה מעל האפליקציה — מודל, מגירה, גיליון פעולות, טוסט.
       ⚠️ לא רשימת מחלקות: מדדתי 20+ שמות שונים ברחבי המסכים (cba-modal,
       drawer-backdrop, gt-sheet, gym-wiz__backdrop, tx-peek-overlay…), ורשימה
       כזאת תתיישן במסך הבא שייבנה. הכלל היציב הוא הפוך — שומרים את שלד
       האפליקציה, ומסירים כל ילד ישיר אחר של body. */
    var SHELL = { "login-gate": 1 };
    var KEEP_TAGS = { SCRIPT: 1, NOSCRIPT: 1, TEMPLATE: 1, LINK: 1, STYLE: 1 };
    Array.prototype.slice.call(document.body.children).forEach(function (el) {
      if (KEEP_TAGS[el.tagName]) return;
      if (el.tagName === "HEADER" || el.tagName === "MAIN") return;
      if (el.id && SHELL[el.id]) return;
      if (el.parentNode) el.parentNode.removeChild(el);
    });
  }

  function logout() {
    if (googleReady && google.accounts.id.disableAutoSelect) google.accounts.id.disableAutoSelect();
    if (window.CBA && CBA.fb) { try { CBA.fb.signOut(); } catch (e) {} }   // יציאה = יציאה משתי המערכות
    clearSession();
    identForget();                       // גל 1 — יציאה = גם בלי שחזור מ-Firebase
    (function () {                       // בקשת מושב שבדרך כבר לא שלנו — משחררים את הממתינים ריקים
      var w = sessWaiters; sessGen++; sessWaiters = null;
      (w || []).forEach(function (fn) { try { fn(""); } catch (e) {} });
    })();
    clearRoute();
    if (CBA.sheets.clearCache) CBA.sheets.clearCache();
    currentUser = null; loginError = null;
    /* הסדר חשוב: קודם מנקים את המסך ואת הזיכרון, ורק אז מציירים את השער.
       הפוך — וצייר מחדש כלשהו שירוץ באמצע עוד רואה נתונים. */
    wipeScreen();
    wipeMemoryData();
    renderControls();
    showLoginGate();
  }

  /* בדיקת עדכון גרסה יזומה (2026-09-16, יועד: "אני מרגיש שבאפליקציה PWA
     זה תמיד עובד בדיליי גדול"). אומת חי: ל-service worker אצל יועד עצמו
     היה פער של כשלושה שבועות בין ה-VERSION בקובץ לבין מה שהדפדפן שלו
     בפועל הריץ — אז אי אפשר לסמוך על שהדפדפן ישים לב לבד. הכפתור הזה
     לא "מנחש" שיש עדכון: הוא תמיד מבקש מה-service worker לבדוק מול
     השרת עכשיו (reg.update), מפעיל אותו אם נמצא (SKIP_WAITING — התהליך
     שכבר קיים ב-service-worker.js), ומרענן. גם מנקה את מטמון הנתונים
     המקומי (cba_data_v2) כדי שהרענון יביא גם תוכן טרי, לא רק קוד טרי. */
  function checkForAppUpdate() {
    /* 🔴 גרסה שנייה (16.9.2026) — הראשונה נשענה על reg.update(), ונבדקה
       חיה בייצור: **לא עובדת על GitHub Pages**. הסיבה: GH Pages מגיש את
       service-worker.js עם Cache-Control: max-age=600 קבוע (אי אפשר
       לשנות בלי שרת משלנו), ו-reg.update() לפי הספרייה התקנית של
       הדפדפן רשאי להסתפק בעותק הזה מהמטמון בתוך חלון עשר הדקות — כך
       שהוא "בודק" ותמיד עונה "אין חדש", גם כשיש. אומת ישירות: fetch
       ידני עם cache:'no-store' + פרמטר אקראי כן מביא את הקובץ העדכני,
       אבל reg.update() לא.
       הפתרון האמין: לא "לבדוק אם יש עדכון" — פשוט לבטל את כל הרישום
       (unregister) ולרענן. אחרי ביטול, אין יותר service worker שמיירט
       בקשות; הרענון הבא הוא בקשת רשת רגילה לגמרי (לא כפופה לבאג
       העדכון), הדפדפן מביא index.html/app.js טריים ישירות מהשרת, ורק
       *אז* נרשם ה-service worker החדש מחדש מאפס. פחות "אלגנטי" מ-
       SKIP_WAITING, אבל זה היחיד שבאמת נבדק ועבד. */
    CBA.ui.toast("מעדכן…");
    if (CBA.sheets.clearCache) CBA.sheets.clearCache();
    if (!("serviceWorker" in navigator)) { location.reload(); return; }
    var reloaded = false;
    function doReload() { if (reloaded) return; reloaded = true; location.reload(); }
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      if (!regs.length) { doReload(); return; }
      Promise.all(regs.map(function (r) { return r.unregister().catch(function () {}); }))
        .then(doReload).catch(doReload);
    }).catch(doReload);
    // רשת איטית שלא עונה — לא משאירים את המשתמש תקוע על "מעדכן".
    setTimeout(doReload, 5000);
  }

  /* --- מתג השנה --- */
  /* ⚠️ 2026-09-15 (יועד: "להעביר מקסימום מהתכולה לתפריט משתמש") — ההדר
     הגלובלי הפך לתג תצוגה בלבד. כל מה שהיה כאן (מיתוג הצפייה, ההגדרה
     כשנת עבודה, ויצירת שנה) עבר: המיתוג ל-yearPanelHTML/הפאנל למטה,
     ויצירת שנה למסך "בניית תקציב" (ר' planning.js). */
  /* 🔴 (24.9.26, הערב של דר) עד שאין מטען אמיתי — **אין שנה בכותרת.**
     `CBA.mock.currentYear` הוא 'תשפ"ו' קשיח מ-mock.js, וכל עוד הטעינה לא
     הסתיימה (או נכשלה) זה מה שהיה מוצג — ודר "התעוררה על תשפ"ו". שנה של
     דמו היא נתון דמו, ואסור להציג אותו כאילו הוא אמיתי (הכלל של יועד).
     השבב נשאר ריק עד ש-`isConnected()` — ואז `apply()` כבר שם את השנה
     מהשרת. אותו שער חל על רשימת "שנת צפייה" בתפריט המשתמש. */
  function renderYearSwitch() {
    if (!yearBox) return;
    if (!CBA.sheets.isConnected()) { yearBox.innerHTML = ""; return; }
    const cur = CBA.data.getCurrentYear();
    yearBox.innerHTML =
      '<span class="year-switch__chip" title="שנה מוצגת — להחלפה: תפריט המשתמש">' +
        CBA.esc(cur) +
      '</span>';
  }

  /* שורת "שנת צפייה" בתפריט המשתמש — תפריט החלקה (accordion): ראש קבוע
     שמראה את השנה הנוכחית, ומתחתיו רשימת שבבים שנפתחת/נסגרת. פחות משנה
     אחת בכלל — אין מה להחליף, אז לא מוצג שורה ריקה. */
  function yearPanelHTML() {
    if (!CBA.sheets.isConnected()) return "";   // שנות דמו אינן שנים (ר' renderYearSwitch)
    const years = CBA.data.getYears();
    if (!years || years.length < 2) return "";
    const cur     = CBA.data.getCurrentYear();
    const working = CBA.data.getWorkingYear ? CBA.data.getWorkingYear() : cur;
    return (
      '<div class="up-year">' +
        '<div class="up-year__label">שנת צפייה</div>' +
        '<div class="up-year__track">' +
          years.map(function (y) {
            return '<button type="button" class="up-year__chip' + (y === cur ? " is-on" : "") +
              '" data-year="' + CBA.esc(y) + '">' + CBA.esc(y) + '</button>';
          }).join("") +
        '</div>' +
        (working !== cur
          ? '<div class="up-year__note">צופה בלבד · שנת העבודה היא <b>' + CBA.esc(working) + '</b></div>' +
            (can(PERM.BUDGET)
              ? '<button type="button" class="lg lg-pill up-year__set" data-panel-year-set>הגדר את ' +
                  CBA.esc(cur) + ' כשנת העבודה</button>'
              : "")
          : "") +
      '</div>'
    );
  }

  /* מיתוג שנת הצפייה בפועל — הועבר מ-onChange של ה-select הישן ללחיצה על
     שבב. אותה לוגיקה בדיוק (כולל דיאטת המטען מ-14.9), רק שהקריאה מגיעה
     מ-renderControls במקום מ-renderYearSwitch. */
  function switchViewYear(y, panel, btn) {
    var prev = CBA.data.getCurrentYear();
    if (y === prev) return;
    function apply() {
      CBA.data.setCurrentYear(y);
      renderYearSwitch();
      renderControls();   // מרענן את תפריט המשתמש (שבב נבחר, הערה) בלי לסגור אותו
      showScreen(currentScreen);
    }
    if (!CBA.sheets.yearLoaded || CBA.sheets.yearLoaded(y)) { apply(); return; }
    main.innerHTML = skeletonScreen();
    CBA.sheets.loadYear(y, function (ok, err) {
      if (!ok) {
        CBA.ui.toast("לא הצלחנו לטעון את " + y + (err ? " — " + err : ""), "error");
        showScreen(currentScreen);
        return;
      }
      apply();
    });
  }

  window.CBA = window.CBA || {};
  window.CBA.navigate = showScreen;

  /* ציור מחדש של המסך הנוכחי בלי לנווט (PHASE 4.2). נולד בשביל ההחזרה לאחור
     של תנועה שנדחתה בשרת: אחרי שהמערך המקומי חוזר לקדמותו, המסך עדיין מציג
     את המצב האופטימי. silent=true שומר על מיקום הגלילה ועל הפעימה העדינה,
     בדיוק כמו רענון רקע — זו לא "כניסה מחדש למסך". */
  window.CBA.redraw = function () {
    if (currentScreen) showScreen(currentScreen, { silent: true });
  };

  /* רענון התג בהדר + תוכן תפריט המשתמש בלי לפתוח אותו — נולד בשביל
     "יצירת שנה" שעברה למסך בניית תקציב (planning.js, 15.9.26): שם, אחרי
     הוספת שנה, צריך גם לעדכן את התג וגם לרענן את רשימת השבבים בפאנל,
     בלי לגעת בתוכן המסך עצמו (ה-render של planning כבר דואג לזה בעצמו). */
  window.CBA.refreshHeaderYear = function () {
    renderYearSwitch();
    renderControls(); // בונה מחדש את הפאנל *עם* החיווט שלו, לא רק ה-HTML — ומשמר אם היה פתוח
  };

  /* שמו של מסך בעברית, מתוך הגדרת הטאבים עצמה (2026-09-09). נולד בשביל
     חלונית הדיווחים, שצריכה לרשום "התושב היה במסך X" — ו"budget" אינו משפט
     שתושב מבין. ⚠️ בכוונה נגזר מ-AREAS_ALL ולא מטבלת שמות שנייה: טבלה כזאת
     הייתה נשארת מאחור בכל פעם שטאב מתווסף או משנה שם, ובשקט. */
  window.CBA.screenLabel = function (name) {
    var found = "";
    Object.keys(AREAS_ALL).forEach(function (areaKey) {
      (AREAS_ALL[areaKey].tabs || []).forEach(function (tab) {
        if (Array.isArray(tab)) {
          if (!found && tab[0] === name) found = tab[1];
        } else {
          (tab.items || []).forEach(function (it) { if (!found && it[0] === name) found = it[1]; });
        }
      });
    });
    return found || name || "";
  };

  /* קפיצה לאזור הניהול ממקום שאינו התפריט (עמוד הקבלה). בכוונה אותו מסלול
     בדיוק של [data-panel-goto] בתפריט המשתמש — כולל המקרה המיוחד של
     "expenses-pending" — כדי שלא ייווצרו שתי דרכים שונות להגיע לאותו מקום. */
  /* (3.10.2026) "הוצאות ממתינות" — expenses.js נטען לפי דרישה (js/lazy.js), ולכן
     קודם מוודאים שהוא בזיכרון ורק אז קוראים ל-showPending. בלי זה הקיצור
     מהתפריט ומהמייל היה "לא עושה כלום" בפעם הראשונה. */
  function gotoExpensesPending() {
    var run = function () {
      if (CBA.screens.expenses && CBA.screens.expenses.showPending) CBA.screens.expenses.showPending();
      else showScreen("expenses");
    };
    if (CBA.lazy && CBA.lazy.groupFor("expenses") && !CBA.lazy.isReady("expenses")) {
      main.innerHTML = skeletonScreen();
      CBA.lazy.load("expenses").then(run, function () { showScreen("expenses"); });
    } else run();
  }
  window.CBA.gotoAdmin = function (target) {
    if (currentArea !== "admin" && hasAnyAdmin()) setArea("admin");
    if (target === "expenses-pending") gotoExpensesPending();
    else showScreen(target);
  };
  /* חזרה לעמוד הקבלה — מהלוגו בכותרת ומהטאב "בית" */
  window.CBA.goHome = function () {
    if (currentArea !== "resident") setArea("resident");
    else showScreen("resHome");
  };
  /* ספירות ההתראות שכבר נאספו ממילא לפעמון ולתגיות הניווט. עמוד הקבלה קורא
     אותן ולא סופר בעצמו — כדי שלא יהיו שני מקורות אמת לאותו מספר. */
  window.CBA.alerts = function () {
    return {
      pendingExpenses: notif.pendingExpenses, reviewExpenses: notif.reviewExpenses,
      overBudget: notif.overBudget, pendingClub: notif.pendingClub
    };
  };

  /* יעדי הניווט של האזור הנוכחי, כבר מסוננים לפי ההרשאות (AREAS נבנה ב-
     rebuildAreas). החיפוש הגלובלי (js/ui/search.js) נשען על זה כדי לא לבצע
     שום בדיקת הרשאה משלו — מה שלא מופיע בניווט, לא ניתן לחיפוש. */
  window.CBA.navTargets = function () {
    var a = AREAS[currentArea];
    if (!a || !a.tabs) return [];
    var out = [];
    a.tabs.forEach(function (t) {
      if (t && t.group) {
        (t.items || []).forEach(function (it) { out.push({ key: it[0], label: it[1], group: t.label }); });
      } else if (t) {
        out.push({ key: t[0], label: t[1], group: "" });
      }
    });
    return out;
  };

  /* הלוגו כדרך חזרה (2026-08-27) — ההתנהגות שכל אתר מלמד: לוחצים על השם
     בפינה וחוזרים הביתה. נשאר div ב-HTML ומקבל תפקיד/מיקוד כאן, כדי לא
     לשנות את מבנה הכותרת שכל הפריסה נשענת עליו. */
  var brandEl = document.querySelector(".app-brand");
  if (brandEl) {
    brandEl.setAttribute("role", "button");
    brandEl.setAttribute("tabindex", "0");
    brandEl.setAttribute("title", "לעמוד הבית");
    brandEl.setAttribute("aria-label", "לעמוד הבית");
    brandEl.classList.add("app-brand--link");
    brandEl.addEventListener("click", function () { if (window.CBA.goHome) CBA.goHome(); });
    brandEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (window.CBA.goHome) CBA.goHome(); }
    });
  }

  nav.addEventListener("click", (e) => {
    const groupBtn = e.target.closest("[data-group]");
    if (groupBtn) { toggleGroup(groupBtn.dataset.group); return; }
    const tab = e.target.closest(".app-nav__tab[data-screen]");
    if (tab) showScreen(tab.dataset.screen);
  });

  // אתחול: מושב מתמשך + מטמון מקומי → תצוגה מיידית, ורענון ברקע (stale-while-revalidate)
  let inited = false;
  let headerReady = false;
  // (2026-08-09) הניווט העליון קבוע ב-index.html וכבר "נראה" לחיץ מהרגע
  // הראשון, הרבה לפני ש-inited הופך ל-true (ר' ההערה ב-showScreen). הקלאס
  // הזה (מוגדר ב-loading.css) מעמעם אותו ומכבה לחיצות עד שהאפליקציה באמת
  // מוכנה — כדי שלחיצה מוקדמת לא "תיעלם" בלי הסבר, אלא פשוט תיראה לא-פעילה.
  document.body.classList.add("app-booting");
  currentUser = loadSession();          // מושב שמור ותקף? נחשוף את האפליקציה מיד — בלי מסך כניסה
  main.innerHTML = skeletonScreen();    // שלד shimmer במקום "טוען נתונים…"
  /* גל 1 — אין מושב שמור, אבל Firebase זוכר אותנו ⇒ נכנסים בלי מסך כניסה.
     fbRestoreStart מציג בעצמו את מסך הכניסה אם השחזור נכשל. */
  if (!currentUser && !fbRestoreStart()) { bootDismiss(); showLoginGate(); }    // אין מושב תקף — חוסמים עד התחברות מאומתת

  // מעטפת האפליקציה (ניווט/משתמש/בורר שנה) לא תלויה במספרי התקציב עצמם —
  // מוכנים ברגע שיש לנו כל נתונים בפועל (מטמון או רשת), גם אם עוד לא ברור
  // אם התוכן של המסך כבר "מאושר". נקראת פעם אחת בלבד (idempotent).
  function ensureHeaderShell() {
    if (headerReady) return;
    headerReady = true;
    applyUser();
    renderControls();
    renderYearSwitch();
    initGoogle();
    renderGateButton();
  }

  // מסך "לא הצלחנו לטעון" — מוצג רק כשאין שום נתונים אמיתיים להראות (לא
  // מטמון מפעם קודמת ולא תשובה מהרשת). לא נופלים חזרה לנתוני הדמו המקוריים
  // מ-mock.js (אלה נבנו בתחילת הפיתוח כדי לעצב את המסכים, לפני שהייתה בכלל
  // אינטגרציה עם הגיליון) — יועד ביקש במפורש שלא להציג אותם כאילו הם אמיתיים.
  /* הפאנל "אין נתוני תקציב" — מוצג **בתוך המסך שצריך אותם**, לא במקום
     האפליקציה כולה (2026-09-14).

     ⚠️ עד היום כישלון של המשיכה הראשית מחק את כל המסך, גם למי שנחת על
     עמוד הבית או על הגינון — מסכים שאינם נוגעים בתקציב כלל ומושכים את
     הנתונים שלהם בקריאות נפרדות משלהם. נמדד: **97%** ממטען הפתיחה (99KB)
     הם נתוני תקציב, ו-71% ממנו הן תנועות של *שנה שעברה*. כלומר האפליקציה
     כולה הייתה תלויה בנתון שרוב המסכים לא צריכים.

     מה שקובע "יש נתונים אמיתיים?" הוא `CBA.sheets.isConnected()`, כלומר
     `CBA.mock._source === "sheets"` — הדגל הזה כבר קיים ומתרומם רק כש-apply()
     החיל מטען אמיתי. **בכוונה לא הומצא דגל חדש**: דגל שני היה יכול להיפרד
     מהראשון ולהציג נתוני דמו כאילו הם אמיתיים, וזה בדיוק מה שיועד אסר. */
  function dataUnavailableHTML(sub, title) {
    return '<div class="load-error">' +
        '<div class="load-error__title">' + CBA.esc(title || "לא הצלחנו לטעון את נתוני התקציב") + '</div>' +
        '<div class="load-error__sub">' + CBA.esc(sub || "ייתכן שיש בעיית חיבור לאינטרנט. אפשר לנסות שוב.") + '</div>' +
        '<button type="button" class="btn-primary" data-data-retry>נסה שוב</button>' +
      '</div>';
  }

  /* מחבר את כפתור "נסה שוב" בכל פאנל כזה שנמצא ב-root. */
  function wireDataRetry(root) {
    var btn = root && root.querySelector("[data-data-retry]");
    if (!btn) return;
    btn.addEventListener("click", function () {
      btn.disabled = true;
      btn.textContent = "טוען…";
      CBA.sheets.load(function (ok, info) {
        sheetsLoadHandler(ok, info);
        if (CBA.sheets.isConnected()) {
          /* ⚠️ **חייבים לצייר מחדש כאן במפורש.** נמדד חי בייצור 14.9.26:
             הניסיון החוזר הצליח, `isConnected()` הפך ל-true — והפאנל נשאר
             על המסך והכפתור נתקע על "טוען…". הסיבה: המסלול ב-sheetsLoadHandler
             מצייר מחדש רק `if (changed)` לפי טביעת אצבע של הנתונים, ואם
             הנתונים שחזרו זהים לאלה שכבר בזיכרון — אין שינוי, אין ציור,
             והמשתמש נשאר מול שגיאה שכבר לא קיימת. הציור כאן אינו תלוי
             בהשוואת נתונים אלא בעובדה שעברנו ממצב "אין נתונים" ל"יש". */
          showScreen(currentScreen);
        } else if (btn.isConnected) {
          btn.disabled = false;
          btn.textContent = "נסה שוב";
        }
      });
    });
  }
  // חשוף כדי שמסכים יוכלו להציג את אותו פאנל בעצמם (עמוד הבית עושה זאת)
  CBA.dataUnavailableHTML = dataUnavailableHTML;
  CBA.wireDataRetry = wireDataRetry;

  /* המסכים שכל תוכנם נגזר מנתוני התקציב. מסך שאינו ברשימה נפתח כרגיל גם
     כשהמשיכה נכשלה, כי הוא מביא את הנתונים שלו בעצמו.
     ⚠️ `resRequests` נמצא כאן אף שהוא מסך תושב — כל תוכנו הוא תנועות.
     ⚠️ `residents` **אינו** כאן במכוון: רק סכום אחד בשורה נגזר מתנועות,
        והוא מוצג כ-"—" במקום לחסום ספר טלפונים שלם. */
  var BUDGET_SCREENS = ["budget", "expenses", "planning", "reconcile", "resRequests"];
  function screenNeedsBudget(name) { return BUDGET_SCREENS.indexOf(name) !== -1; }
  /* 🔴 "הטעינה הראשונה נכשלה ועדיין אין נתונים" (23.9.26). נדלק רק
     ב-sheetsLoadHandler כשהמטען נכשל ואין מטמון; נכבה ברגע ש-isConnected()
     — בכל showScreen. ר' השער בתחילת showScreen. */
  var bootDataFailed = false;

  /* 🔴 מסכים שסורקים תנועות של **כל השנים יחד**, ולא רק את השנה המוצגת
     (2026-09-14). ⚠️ אחרי שהמטען יפסיק לשלוח שנים ישנות, מסך כזה לא יזרוק
     שגיאה — הוא פשוט יחשב על פחות נתונים ויציג **תשובה שגויה שנראית תקינה**:
       • `reconcile` — משווה את קובץ החיובים החודשי מול `getAllTransactions()`.
         החזר שנרשם בתשפ"ו שהחיוב שלו הגיע בתשפ"ז הוא מקרה רגיל, והוא היה
         מסומן כ"לא נמצאה התאמה".
       • `resRequests` — `myRequestsAllYears()` מזינה את היסטוריית ההחזרים
         של המשפחה, שנבנתה במפורש כחוצת-שנים.
     לכן הם ממתינים ל-`loadAllYears` לפני הציור. לתושב רגיל זו פעולה ריקה
     (DATA_MIN ממילא שולח לו את שורות משפחתו מכל השנים). */
  var ALL_YEARS_SCREENS = ["reconcile", "resRequests"];
  function screenNeedsAllYears(name) { return ALL_YEARS_SCREENS.indexOf(name) !== -1; }
  function allYearsReady() {
    if (!CBA.sheets.yearLoaded) return true;
    return ((CBA.mock && CBA.mock.yearList) || []).every(function (y) { return CBA.sheets.yearLoaded(y); });
  }

  function sheetsLoadHandler(ok, info) {
    try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark((ok ? "מטען חזר" : "מטען נכשל"), info && info.source); } catch (e) {}   /* שעון העלייה */
    window.CBA.connected = CBA.sheets.isConnected();

    if (info && info.source === "cache") {
      // יש מטמון מקומי אמיתי (נשלף בעבר מהגיליון בפועל), אבל הוא עלול להיות
      // לא עדכני — לא מציגים אותו כתוכן "מאושר" (בלי מספרים שעלולים להיות
      // שגויים, כמו שיועד ביקש). מכינים רק את המעטפת; תוכן המסך נשאר שלד/שימר
      // עד שהרשת תאשר, אלא אם היא בסוף תיכשל — או אז נשתמש במטמון הזה עצמו
      // כגיבוי אמיתי (ר' "cache-kept" למטה), ולא בנתוני דמו.
      ensureHeaderShell();
      return;   // מחכים לקריאה הבאה (תוצאת הרשת) לפני שמציגים תוכן
    }

    /* 🔴 (23.9.26) המטען נכשל ואין שום נתון אמיתי ביד ⇒ כל מסך יציג את
       פאנל "נסה שוב" (ר' showScreen). כשל של רענון רקע אחרי שכבר יש נתונים
       אינו נכנס לכאן — הנתונים הישנים נשארים על המסך כמו היום. */
    bootDataFailed = !ok && !CBA.sheets.isConnected();
    if (bootDataFailed) {
      try { if (window.CBA.diag) CBA.diag.log("הטעינה הראשונה נכשלה — מוצג פאנל נסה שוב"); } catch (e) {}
    }

    if (!inited) {
      /* אין מטמון ואין תשובה מהרשת — אין שום נתון תקציבי אמיתי.
         ⚠️ **עד 14.9.26 עצרנו כאן והצגנו מסך שגיאה במקום האפליקציה כולה.**
         זו הייתה טעות ארכיטקטונית: עמוד הבית, הגינון, המועדון, המכון, המפה
         וספר התושבים מושכים את הנתונים שלהם בקריאות נפרדות משלהם ולא נוגעים
         בתקציב — ובכל זאת נפלו יחד איתו. מהיום האפליקציה **עולה כרגיל**,
         והפאנל מוצג רק בתוך המסכים שבאמת תלויים בתקציב (BUDGET_SCREENS).
         נתוני הדמו מ-mock.js עדיין יושבים ב-CBA.mock, ולכן השער ב-showScreen
         הוא מה שמונע מהם להיראות כאילו הם אמיתיים — ולא העצירה הזו. */
      // ציור ראשון — יש לנו נתונים אמיתיים (מהרשת עכשיו, או מהמטמון כגיבוי
      // אחרי שהרשת נכשלה — "cache-kept" למעלה כבר החיל אותם על CBA.mock)
      inited = true;
      try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("ציור ראשון"); } catch (e) {}
      /* 🔴 הפעימה החיה — כאן הזהות כבר משוחזרת בוודאות. */
      if (window.CBA.startPulse) window.CBA.startPulse();
      document.body.classList.remove("app-booting");   // הניווט הופך לפעיל בדיוק עכשיו, לא לפני
      ensureHeaderShell();
      if (currentUser) { routeByRole(); }
      else { applyUser(); AREAS = JSON.parse(JSON.stringify(AREAS_ALL)); initialRoute("resident"); }   // אורח מאחורי הגייט — שלד מלא, לא נגיש בפועל
      bootReveal();
      /* (3.10.2026) חימום מטמון למסכי הניהול לפי דרישה — למנהלים בלבד, 6 שניות
         אחרי הציור הראשון, ובלי להריץ את הקבצים (ר' CBA.lazy.warm). תושב רגיל:
         אפס עבודה. ⚠️ לא לפני הציור — זה בדיוק מה שהורדנו מהנתיב הקריטי. */
      if (CBA.lazy && hasAnyAdmin()) {
        setTimeout(function () { try { CBA.lazy.warm(CBA.perms, CBA.isSuper === true); } catch (e) {} }, 6000);
      }
      setTimeout(function () { try { refreshLawnEdits(); } catch (e) {} }, 7000);
      /* שעון העלייה (2.10.26): "מוכן" = עמוד הבית קיבל גם את homeExtras (או תקרה של 12ש'). */
      hxWait(function () { try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("עמוד הבית מוכן"); } catch (e) {} try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("boot-done"); } catch (e) {} }, 12000);
      /* ⏱️ שתי הקריאות האלה נדחות בכוונה (2026-09-09).
         נמדד חי: ברגע שהמטען הראשי חוזר, **שמונה** קריאות משנה יוצאות באותה
         שנייה. ל-Apps Script יש תור פר-משתמש, וכולן נלחמות עליו — באותה
         מדידה `profileChanges` לקחה 13.8 שניות שרובן המתנה, והמסך התייצב
         רק אחרי 18.3 שניות.
         שתי הקריאות כאן לא מציירות שום דבר שהמשתמש מסתכל עליו ברגע הנחיתה:
         `refreshAlerts` ממלאת תגית ספירה בכותרת, והסיור בודק אם יש גרסה
         חדשה להציג. לכן הן מפנות את התור לקריאות שכן מציירות את המסך.
         ⚠️ ההשהיה היא לא "כדי שיהיה יפה" — היא מה שמקצר את זמן הצביעה
            בפועל, כי התור משותף. לא לקצר בלי למדוד מחדש.
         ⚠️ `refreshAlertsLocal` (המקומי, בלי רשת) ממשיך לרוץ מיד — רק החלק
            שפונה לרשת נדחה. */
      refreshAlertsLocal();
      /* (2026-09-09) הבדיקה `!notif.clubChecked`: כשעמוד הבית נפתח הוא כבר
         הביא את רשימת השריונים בתוך `homeExtras` והזין אותה דרך
         `seedClubAlerts` — ואז קריאה נוספת כאן היא בדיוק אותו מידע בפעם
         השנייה, בעלות של עוד ~1.5 שניות. מי שנוחת על מסך ניהול (ולא על
         עמוד הבית) לא עבר בהזרעה, `clubChecked` נשאר false, והקריאה יוצאת
         כרגיל. הרענון התקופתי כל 45 שניות ממשיך לעדכן בכל מקרה. */
      /* (2026-09-15) היה כאן `setTimeout(..., 2500)`. נמדד ש-`homeExtras`
         לוקחת 7–8 שניות, ולכן השעון צלצל לפני ההזרעה והקריאה
         הכפולה יצאה בכל עלייה. עכשיו ממתינים לאירוע. ר' השער
         ב-dataService.js. 2500 נשאר כ-graceMs — הזמן לעמוד הבית לצאת
         לדרך — כך שמי שנוחת על מסך ניהול מקבל את ההתנהגות הישנה. */
      hxWait(function () { if (!notif.clubChecked) refreshAlertsClub(); }, 2500);
      /* סיור היכרות (2026-08-28) — אחרי שהמסך הראשון כבר צויר ולא לפניו:
         סיור שנפתח מעל מסך ריק נראה כמו תקלה. הפונקציה עצמה בודקת שזו באמת
         כניסה ראשונה ושאין מסך כניסה פתוח.
         (2026-09-09) 600ms -> 3200ms מאותה סיבה בדיוק: ב-600ms הוא נחת בדיוק
         בתוך הצרור. */
      /* (2026-09-15) גם כאן הוחלף שעון קבוע בהמתנה להזרעה: הסיור
         שולח `action=tour` רק אם לא הוזרע, וההזרעה מגיעה מ-`homeExtras`. */
      if (currentUser && window.CBA.tour) hxWait(function () { CBA.tour.maybeAutoStart(); }, 3200);
      lastDataFingerprint = dataFingerprint();
    } else {
      // הגיע עדכון נוסף — מציגים רק אם הנתונים בפועל שונים, ובעדינות (פולס
      // על המספרים, לא ריצוד של המסך). אותו שיקול "לא לגנוב הקלדה" כמו ב-doPoll.
      var fp = dataFingerprint();
      var changed = fp === null || fp !== lastDataFingerprint;
      if (changed) {
        if (userIsEditingMain()) {
          pendingSilentRefresh = true;
        } else {
          lastDataFingerprint = fp;
          renderYearSwitch();
          showScreen(currentScreen, { silent: true });
          if (info && info.source === "fresh" && info.hadCache) toastRefreshed();
        }
      }
      window.CBA.refreshAlerts();
    }
  }

  /* (2026-08-23 — תיקון אבטחה) בלי מושב חתום השרת דוחה את המשיכה, ולכן אין
     טעם לשלוח אותה. אורח שלא התחבר רואה את מסך הכניסה בלבד; הטעינה מתחילה
     ב-onGoogleLogin ברגע שההתחברות אושרה. */
  /* 🔴🔴 **הזהות נקבעת לפני המשיכה, לא אחריה** (16.9.2026)
     עד היום `applyUser()` רץ רק בתוך `ensureHeaderShell()`, כלומר רק
     אחרי שהמטען חזר — ולכן `CBA.user` / `CBA.perms` / `CBA.isSuper`
     היו **לא מוגדרים** בכל החלון של הקריאה הראשונה.
     זה לא הפריע כל עוד רק ה-Apps Script משך נתונים (ההרשאות
     שם נגזרות בשרת מהמושב החתום), אבל הטעינה הקרה מ-Firestore
     גוזרת את השאילתה **בלקוח** — מזהה המשפחה והרשאת התקציב.
     בלי השורה הזאת מנהל-על היה מקבל תוכנית ריקה, ותושב אפס
     תנועות — בדיוק אותה משפחת התקלות שנתפסה שלוש פעמים:
     מסלול שרץ לפני המטען נגע במצב שהמטען עצמו ממלא.
     ⚠️ `applyUser` אידמפוטנטית ותלויה רק ב-`currentUser` שכבר נטען
        מ-`loadSession()` למעלה — היא לא נוגעת בשום נתון מהגיליון. */
  if (currentUser) { try { if (window.CBA && CBA.diag && CBA.diag.mark) CBA.diag.mark("מושב שמור — מושכים מטען"); } catch (e) {} applyUser(); CBA.sheets.load(sheetsLoadHandler); }

  /* --- רענון תקופתי (2026-08-05, כמה סבבים לבקשת יועד — קצב הלך והואץ, ולבסוף
     ביקש שהקצב המהיר יפעל רק כל עוד הוא בפועל משתמש באפליקציה, כדי לא "לבזבז"
     קצב מהיר על טאב פתוח שלא נוגעים בו):
     - כל עוד יש פעילות (עכבר/מקלדת/מגע/גלילה) בעשרות השניות האחרונות — רענון כל
       3 שניות. ברגע שאין פעילות מעל IDLE_MS (2 דקות) — עוצרים לגמרי (לא שולחים
       בקשות מיותרות ברקע על טאב "נטוש", גם אם הוא עדיין גלוי).
     - ברגע שחוזרת פעילות אחרי הפסקה, או שחוזרים לטאב אחרי שהיה ברקע — רענון
       מיידי, בלי לחכות למחזור הבא. זה גם פותר את "יש מקרים שמחכים הרבה זמן":
       השהייה הכי ארוכה האפשרית היא בדיוק הזמן שבו לא נגעת באפליקציה בכלל. */
  /* (2026-09-08) הורד מ-3 שניות ל-15. מה שאפשר את זה: עד היום הסקר היה
     הדרך **היחידה** שבה האמת של השרת חוזרת אחרי שמירה, ולכן הוא היה חייב
     להיות תכוף. מעכשיו כל כתיבה מוצלחת יורה `cba:write-settled` ומריצה
     מחזור מיד (ר' למטה) — כך שהפעולות שלך מתעדכנות בלי קשר לקצב, והסקר
     נשאר רק בשביל לראות מה *אחרים* עשו.
     נמדד לפני השינוי (לוח ההפעלות, 8.9.26): כ-29 קריאות ב-47 שניות, כל
     אחת בעלות רצפה של ~0.5ש' שרת גם כשהתשובה היא "לא השתנה כלום". */
  var POLL_MS = 15000;
  var IDLE_MS = 120000;   // 2 דקות בלי פעילות = "לא באפליקציה כרגע"
  var pollInFlight = false;
  var lastActivity = Date.now();
  var wasIdle = false;

  /* (2026-08-09, לבקשת יועד — "עדכון מהיר לצד יציבות, לעולם לא לאבד נתונים")
     גם בלי שום שמירה בעיצומה (isDirty), אם המשתמש כרגע ממש מקליד/עורך שדה
     במסך (input/select/textarea בתוך #app-main) — רענון רקע לא אמור "לגנוב"
     לו את זה. markDirty/isDirty מכסים את הפער בין עריכה לשמירה בפועל, אבל
     יש מסכים (למשל טופס הגשת קבלה של תושב) שבהם המשתמש ממלא טופס ארוך
     *לפני* שיש בכלל מה לשמור — אין עדיין isDirty, אבל יש עדיין משהו יקר
     לאבד. userIsEditingMain בודק את זה ישירות, בלי שכל מסך יצטרך לדווח על
     עצמו: אם הפוקוס כרגע בתוך שדה קלט במסך הראשי, מדלגים על ציור-מחדש הפעם
     (אבל עדיין קולטים את הנתונים ל-CBA.mock ברקע — רק לא מציירים) וממתינים
     למחזור הבא, או עד שהמשתמש עוזב את השדה (ר' listener ה-blur למטה). */
  /* ==========================================================================
   *  🔴 X1 (1.10.2026, ספר האבנים חלק ב׳ — אושר ע"י יועד)
   * --------------------------------------------------------------------------
   *  עד היום "באמצע עריכה" = רק פוקוס בשדה בתוך #app-main. אבל מגירות, חלונות
   *  וגיליונות יושבים על body, גרירה לא מזיזה פוקוס, ובחירות מסומנות הן לא
   *  שדה — ולכן ציור-מחדש ברקע מחק עריכות פתוחות, קיפץ סינונים, ביטל גרירה
   *  באמצע (ושמר שעה שלא נראתה) ומחק בחירות. חזר ב-12 מתוך 20 מסכי הניהול.
   *  עכשיו מדלגים (ומשלימים מיד כשזה נסגר — ר' הבדיקה כל 1.5 שניות למטה) גם כש:
   *    • יש שכבה צפה גלויה (מגירה/חלון/גיליון) — אותה רשימה ש-pwa.js כבר
   *      משתמש בה כדי לא לרענן גרסה באמצע עבודה;
   *    • מסך ביקש "עצור" במפורש: CBA.holdRefresh(key, true/false) — למשל
   *      גרירה בסידור השבועי, או בחירות מסומנות באישור מרובה.
   * ======================================================================== */
  var refreshHolds = {};
  window.CBA.holdRefresh = function (key, on) {
    if (on) refreshHolds[key] = true; else delete refreshHolds[key];
  };
  var OVERLAY_SEL = ".cba-dlg-backdrop, .gt-sheet-wrap, .drawer, .drawer-backdrop, #cba-drawer, #cba-modal, " +
    ".gym-wiz__backdrop, .tx-peek-overlay, [role=dialog], [aria-modal=true]";
  function overlayOpen() {
    try {
      var list = document.querySelectorAll(OVERLAY_SEL);
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        if (el.closest && el.closest("#nav-sheet, .nav-sheet, .gs")) continue;   // תפריט ניווט / חיפוש — לא עריכה
        if (el.hidden || !el.getClientRects().length) continue;                 // קיים אבל מוסתר
        return true;
      }
    } catch (e) {}
    return false;
  }
  function userIsEditingMain() {
    if (Object.keys(refreshHolds).length) return true;
    var el = document.activeElement;
    if (el && main && main.contains(el) && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return true;
    /* פוקוס בשדה בתוך שכבה צפה (מגירה על body) — גם זו עריכה */
    if (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) && el !== document.body) {
      if (el.closest && el.closest(OVERLAY_SEL)) return true;
    }
    return overlayOpen();
  }
  /* X1(ב) — "המסך עדיין פתוח?" לפני ציור מאוחר (תשובה משרת שהגיעה אחרי
     שהמשתמש כבר עבר מסך). בלי זה המסך הישן נצבע מעל החדש. */
  window.CBA.onScreen = function (name) {
    return document.body && document.body.dataset.screen === name;
  };
  /* (2026-08-20, PWA) נחשפת גם החוצה. js/pwa.js משתמש בה כדי להחליט מתי
     מותר לרענן לגרסה חדשה — במכוון אותו שער בדיוק שבו doPoll משתמש, כדי
     שלא יהיה מגן שני עם התנהגות אחרת. ר' מסמך אפיון PWA, סעיף 5. */
  window.CBA.userIsEditingMain = userIsEditingMain;
  /* 24.9 — לשער הרענון של pwa.js: כמה זמן עבר מאז נגיעה אחרונה של המשתמש. */
  window.CBA.msSinceActivity = function () { return Date.now() - lastActivity; };
  var pendingSilentRefresh = false;

  /* ==========================================================================
   *  🔴🔴 **הפעימה החיה** — צעד 10, 2026-09-15
   * --------------------------------------------------------------------------
   *  כשהמאזין ל-`appConfig/rev` חי, **הסקר שותק**: הוא יורד
   *  ממחזור כל 15 שניות לדופק איטי של שתי דקות, והעדכונים
   *  מגיעים מיד במקום לחכות לטיק הבא.
   *
   *  ⚠️ **הדופק האיטי אינו קישוט.** שתי סיבות: (א) שינוי שנעשה
   *     **ישירות בגיליון** אינו מרים שום מונה ולכן אינו מפיק
   *     פעימה; (ב) כתיבת הפעימה היא "שגר ושכח" ועלולה
   *     להיכשל בשקט. הדופק הוא מה שסוגר את שני החורים.
   *  ⚠️ שגיאה במאזין מחזירה אותנו מיד לסקר המלא — זו הנפילה
   *     לאחור, והיא אוטומטית.
   * ======================================================================== */
  var PULSE_SLOW_MS = 120000;      // הדופק האיטי כשהמאזין חי
  var pulseOn = false;
  var pulseStop = null;
  var lastCycleAt = 0;

  /* ==========================================================================
   *  🔴🔴 **רישום "איזה מסך צריך איזה תחום"**   (16.9.2026)
   * --------------------------------------------------------------------------
   *  הבאג שזה מתקן, כפי שיועד דיווח אותו: **מחק משימות גינון
   *  בנייד, ובמחשב הן נשארו עד רענון ידני.** הסיבה: הסקר
   *  (ועכשיו הפעימה) מרעננים את **המטען הראשי** בלבד, וכל
   *  מסך שטוען לעצמו (גינון, מועדון, שירותים, תושבים, מכון)
   *  החזיק את הנתונים אצלו בלי שאף אחד יאמר לו שהתיישנו.
   *
   *  עכשיו כל מסך מצהיר מאיזה תחום הוא ניזון, וכשהמונה של
   *  התחום הזה זז — המסך מצויר מחדש, והציור מריץ את `load()`
   *  שלו. זה בדיוק המנגנון מאפיון הביצועים שיועד אישר ב-8.9.
   *
   *  ⚠️ **שמות התחומים חייבים להתאים ל-`ACTION_DOMAIN` ב-Code.gs.**
   *     שם שגוי כאן אינו שגיאה — המסך פשוט לא יתרענן, וזה
   *     בדיוק הכשל השקט שתיקננו. יש בדיקה שמצליבה את השתיים.
   *  ⚠️ מסך שאינו במפה מתנהג כמו קודם בדיוק — מתרענן רק עם
   *     המטען הראשי. אין רגרסיה למסך ששכחתי לרשום.
   * ======================================================================== */
  var SCREEN_DOMAINS = {
    /* תקציב — כבר מכוסה ע"י המטען הראשי, נרשם למען השלמות */
    budget: ["budget"], planning: ["budget"], expenses: ["budget"],
    reconcile: ["budget"], resSubmit: ["budget"], resRequests: ["budget"],
    /* גינון — המסך שבו התגלה הבאג */
    gardenTasks: ["garden"], gardenInbox: ["garden"], gardenPlan: ["garden"],
    gardenStats: ["garden"], resGarden: ["garden"], resGardenNew: ["garden"],
    /* 🌱 4.10 — רענון שקט בלבד: המסך מושך נתונים מחדש בלי לבנות את עצמו
       (טיוטה באמצע ציור לא נמחקת). ר' render ב-gardenLawn.js. */
    gardenLawn: ["garden"],
    resMap: ["garden"],
    /* מועדון */
    clubAdmin: ["club"], resReserve: ["club"],
    /* ועד השיכון */
    committeeAdmin: ["committee"], resCommittee: ["committee"],
    /* תושבים */
    residents: ["residents"], resDirectory: ["residents"], resMe: ["residents"],
    /* שירותים */
    servicesAdmin: ["services"], resServices: ["services"], resRecommendations: ["services"],
    /* מכון כושר */
    gymAdmin: ["gym"], resGym: ["gym"],
    /* דיווחי תקלות על האפליקציה */
    appReports: ["appReports"],
    /* עמוד הבית מרכז מונים מכמה תחומים */
    /* ⚠️ "תושבים" נוסף 16.9 — עמוד הבית מציג שתי תגיות
       מהתחום הזה (בקשות הרשמה, בקשות שינוי פרטים) והוא
       לא היה רשום — אישור במכשיר אחר לא ריענן את המסך הפתוח. */
    resHome: ["garden", "club", "services", "gym", "budget", "residents"],
    /* גל 2 — "תפקיד ועד" עבר ללוח הניהול, עם אותם מונים */
    adminBoard: ["garden", "club", "gym", "budget", "residents"]
  };

  function screenNeedsMovedDomain(screen, moved) {
    if (!screen || !moved || !moved.length) return false;
    var need = SCREEN_DOMAINS[screen];
    if (!need) return false;
    for (var i = 0; i < need.length; i++) {
      if (moved.indexOf(need[i]) !== -1) return true;
    }
    return false;
  }
  /* חשיפה לבדיקות ולאבחון. */
  window.CBA.screenDomains = SCREEN_DOMAINS;

  function applyRefreshResult(ok, info) {
      pollInFlight = false;
      if (!ok) return;
      var moved = info && info.moved;
      if (info && info.source === "unchanged") {
        /* 🔴 המטען לא השתנה — אבל אולי התחום של המסך הפתוח
           כן. ציור מחדש מריץ את `load()` של המסך, וזה מה
           שמביא מחיקה שנעשתה במכשיר אחר.
           ⚠️ לא מציירים באמצע הקלדה — אותו שער כמו למטה. */
        if (screenNeedsMovedDomain(currentScreen, moved)) {
          if (userIsEditingMain()) pendingSilentRefresh = true;
          else showScreen(currentScreen, { silent: true });
        }
        refreshAlertsLocal();
        return;
      }
      window.CBA.connected = CBA.sheets.isConnected();
      // מציירים את המסך מחדש רק אם הנתונים שהגיעו באמת שונים ממה שכבר על המסך —
      // קודם זה קרה בכל מחזור (כל 3 שניות) גם בלי שינוי, וזה מה שגרם ל"תזוזת עמוד".
      var fp = dataFingerprint();
      var changed = fp === null || fp !== lastDataFingerprint;
      if (changed) {
        if (userIsEditingMain()) {
          // המשתמש באמצע הקלדה — לא מציירים עכשיו. lastDataFingerprint נשאר
          // בכוונה ישן, כדי שהמחזור הבא (או ה-blur listener) עדיין "יראה"
          // שינוי וישלים את הציור בפועל ברגע שבטוח.
          pendingSilentRefresh = true;
        } else {
          lastDataFingerprint = fp;
          renderYearSwitch();
          showScreen(currentScreen, { silent: true });   // עדכון רקע — פולס על מה שהשתנה, לא רענון מסך מלא
          if (info && info.source === "fresh") toastRefreshed();
        }
      } else if (screenNeedsMovedDomain(currentScreen, moved)) {
        /* ⚠️ המטען נמשך ולא השתנה בו כלום (טביעת האצבע זהה),
           אבל תחום של מסך שטוען לעצמו כן זז — וזה לא
           משתקף בטביעת האצבע של CBA.mock. בלי הענף הזה,
           רשת הביטחון של FULL_EVERY_MS היתה "מבלעת" את השינוי. */
        if (userIsEditingMain()) pendingSilentRefresh = true;
        else showScreen(currentScreen, { silent: true });
      }
      refreshAlertsLocal();   // מקומי בלבד (זול) — שריוני מועדון מתעדכנים בקצב נמוך יותר, ראה מעלה
  }

  /* מחזור אחד — מהסקר או מהפעימה. כל השערים זהים בכוונה:
     שער שיתקיים רק באחד מהמסלולים הוא בדיוק הדרך שבה שניהם
     מתחילים להתנהג שונה בלי שאף אחד ישים לב. */
  function runCycle(force, pulseDoc) {
    if (document.hidden || !inited || !currentUser || pollInFlight) return;
    // יש עריכה מקומית שטרם אושרה בשרת (למשל במסך התכנון) — מדלגים על המחזור
    // הזה כדי לא לדרוס אותה; ר' ההסבר המלא ב-sheets.js (markDirty/apply).
    if (CBA.sheets.isDirty && CBA.sheets.isDirty()) return;
    if (Date.now() - lastActivity > IDLE_MS) { wasIdle = true; return; }   // לא פעילים — משהים רענון
    /* המאזין חי ⇒ הטיק התקופתי מדלג, חוץ מהדופק האיטי. */
    if (!force && !pulseDoc && pulseOn && (Date.now() - lastCycleAt) < PULSE_SLOW_MS) return;
    lastCycleAt = Date.now();
    pollInFlight = true;
    if (pulseDoc && CBA.sheets.applyPulse) { CBA.sheets.applyPulse(pulseDoc, applyRefreshResult); return; }
    // (2026-08-19, ממצא 2.3) refreshIfChanged במקום refresh: קודם שאלה זולה
    // "האם משהו השתנה?", ומשיכה מלאה של הגיליון רק כשהתשובה חיובית. נופל
    // אוטומטית חזרה למשיכה מלאה מול שרת שעוד לא פורסם — ר' sheets.js.
    (CBA.sheets.refreshIfChanged || CBA.sheets.refresh)(applyRefreshResult);
  }

  function doPoll(force) { runCycle(force === true, null); }
  // ברגע שעוזבים שדה (blur) ואין יותר עריכה פעילה במסך — אם היה רענון ממתין
  // שדילגנו עליו, מריצים אותו מיד, כדי שהנתונים לא יישארו מיושנים מיותר מדי
  // זמן (עקרון: עדכון מהיר ברגע שבטוח, לא רק יציבות). capture:true כי blur
  // לא מבעבע (bubble) כמו רוב האירועים.
  main.addEventListener("blur", function () {
    if (pendingSilentRefresh && !userIsEditingMain()) {
      pendingSilentRefresh = false;
      doPoll(true);
    }
  }, true);
  /* X1 — כשמגירה/חלון נסגרים או כשגרירה מסתיימת אין blur במסך, ולכן בודקים
     כל 1.5 שניות אם רענון שדילגנו עליו כבר יכול לרוץ. זול: רק שני תנאים. */
  setInterval(function () {
    if (pendingSilentRefresh && !document.hidden && !userIsEditingMain()) {
      pendingSilentRefresh = false;
      doPoll(true);
    }
  }, 1500);
  /* 🔴 רשת ביטחון נגד "הקפאה" של iOS/Safari ב-PWA (יועד, 16.9.2026 — מקרה
     מורן: היא עברה לוואטסאפ ו-11 דקות אח"כ עדיין ראתה נתונים ישנים).
     wasIdle (למטה) תלוי בכך ש-runCycle *ירוץ* ויבחין שעבר זמן רב — אבל אם
     iOS הקפיא את כל הטיימרים של הדף (setInterval כולל), runCycle לא רץ
     בכלל ו-wasIdle נשאר false. STALE_RESUME_MS הוא בדיקה ישירה בזמן החזרה
     עצמה — לא תלויה בשום טיימר שיכול היה לקפוא: ברגע שיש אינטראקציה כלשהי
     (מגע/קליק/פוקוס), משווים ישירות מול lastCycleAt. */
  var STALE_RESUME_MS = 60000;   // דקה בלי מחזור מוצלח = לרענן עכשיו, לא לחכות
  function markActive() {
    lastActivity = Date.now();
    if (wasIdle || (lastCycleAt && Date.now() - lastCycleAt > STALE_RESUME_MS)) {
      wasIdle = false;
      doPoll(true);   // חוזרים אחרי הפסקה (או אחרי הקפאה) — רענון מיידי, לא מחכים למחזור
    }
  }
  ["mousemove", "mousedown", "keydown", "touchstart", "scroll"].forEach(function (ev) {
    document.addEventListener(ev, markActive, { passive: true });
  });
  setInterval(doPoll, POLL_MS);

  /* 🔴 הדלקת הפעימה (צעד 10). ר' ההערה הארוכה ליד PULSE_SLOW_MS.
     ⚠️ **ברירת המחדל בקוד היא `false`, וזה מכוון:** הסקר הרגיל
        עובד ואין שום דחיפות להחליף אותו לפני שהשרת באמת
        כותב את המסמך. ואין כאן מלכודת הקיצור של `fsFirstRead`:
        הקבוע הוא **ברירת המחדל שמועברת ל-`flag()`**, לא שער. */
  var PULSE_DEFAULT = false;

  /* 🔴🔴 **לא ניסיון אחד בטעינת המודול — נתפס בייצור (15.9).**
     `startPulse` נקראה פעם אחת כשהסקריפט נטען, והתחרת בשחזור
     הזהות של Firebase: `authReady` ממתינה עד 4 שניות ואז מחזירה
     את מה שידוע — ובטעינה רגילה זה **עדיין `null`**, כי ההתחברות
     קורית אחרי כן. התוצאה: המאזין פשוט לא עלה אף פעם,
     בלי שום שגיאה — הסקר המשיך לעבוד ואיש לא היה מרגיש.
     ⚠️ לכן קוראים לה **גם אחרי התחברות וגם אחרי הציור הראשון**,
        והיא אידמפוטנטית (`pulseStop` הוא השער). */
  function startPulse() {
    if (pulseStop || !(CBA.fb && CBA.fb.watchDoc && CBA.fb.ensureDb)) return;
    CBA.fb.authReady(function (user) {
      if (!user) return;
      CBA.fb.ensureDb(function (err) {
        if (err) return;
        if (CBA.fb.flag && !CBA.fb.flag("pulseToFirestore", PULSE_DEFAULT)) return;
        pulseStop = CBA.fb.watchDoc("appConfig", "rev", function (err2, doc) {
          if (err2) {
            /* המאזין מת — חוזרים מיד לסקר המלא. */
            pulseOn = false;
            try { console.warn("[CBA] הפעימה נפלה, חוזרים לסקר:", err2 && (err2.code || err2.message)); } catch (e) {}
            return;
          }
          pulseOn = true;
          if (doc) runCycle(false, doc);
        });
        try { CBA.perf = CBA.perf || {}; CBA.perf.pulse = { on: true, at: new Date().toISOString() }; } catch (e) {}
      });
    });
  }
  startPulse();
  window.CBA.startPulse = startPulse;   /* נקראת שוב אחרי התחברות ואחרי הציור הראשון */
  /* חשיפה לאבחון בלבד — כדי שאפשר יהיה לראות בייצור מה באמת רץ. */
  window.CBA.pulseState = function () { return { on: pulseOn, slowMs: PULSE_SLOW_MS, lastCycleAt: lastCycleAt }; };
  /* כתיבה שהסתיימה = רענון מיד, בלי לחכות לטיק הבא (2026-09-08). מריץ את
     doPoll עצמו ולא רענון משלו, כדי לרשת את כל ההגנות שכבר יש בו:
     isDirty, userIsEditingMain, טביעת האצבע ושמירת מצב המסך. האירוע נורה
     מ-sheets.js אחרי כתיבה מוצלחת, מקובץ ב-900ms. */
  window.addEventListener("cba:write-settled", function () { markActive(); doPoll(true); });
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { markActive(); doPoll(true); refreshAlertsClub(); }   // חזרה לטאב — רענון מיידי במקום לחכות למחזור הבא
  });
  /* 🔴 שכבה נוספת מעל visibilitychange, לא תחתיה (16.9.2026, מקרה מורן).
     ב-iOS, אפליקציית PWA שהודחקה לרקע לפעמים לא מיידעת את visibilitychange
     בכלל כשחוזרים אליה — המערכת "מקפיאה" את התהליך ומעירה אותו בלי אירוע
     תקין. שני מאזינים משלימים, כל אחד תופס מקרה שהשני מפספס:
     - "focus" בחלון: כמה גרסאות iOS/Safari כן מיידעות focus גם כשה-
       visibilitychange לא נורה כראוי.
     - "pageshow": iOS משתמש הרבה ב-bfcache (שחזור עמוד "קפוא" מהזיכרון
       במקום טעינה מחדש אמיתית). event.persisted===true אומר שה-JS שרץ כרגע
       הוא בדיוק אותו מצב-זיכרון מלפני ההשהיה — עדיף רענון מלא (כמו כפתור
       "עדכון גרסה") מאשר לסמוך על טיימרים/מאזינים שאולי גם הם "קפואים". */
  window.addEventListener("focus", function () { markActive(); doPoll(true); });
  window.addEventListener("pageshow", function (e) {
    if (e && e.persisted) { location.reload(); return; }
    markActive(); doPoll(true);
  });

  // שריוני מועדון ממתינים: קריאת רשת נפרדת (Calendar), בקצב נמוך בהרבה מרענון
  // הנתונים הרגיל (כדי לא להעמיס) — כל 45 שניות, ורק כשמנהל פעיל ורואה את הטאב.
  var CLUB_ALERT_MS = 45000;
  setInterval(function () {
    if (document.hidden || !inited || !currentUser) return;
    if (Date.now() - lastActivity > IDLE_MS) return;
    refreshAlertsClub();
  }, CLUB_ALERT_MS);
})();
