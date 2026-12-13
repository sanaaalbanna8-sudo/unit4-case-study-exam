/**
 * =========================================================
 *  دراسة حالة: برنامج واحد بلغتين — الوحدة 4 البرمجة، هدف التعلم (أ)
 *  Google Apps Script (يُلصق داخل Google Sheets)
 * =========================================================
 *
 *  خطوات التركيب والنشر (مرة واحدة فقط):
 *  1) أنشئي جدول Google Sheets جديداً.
 *  2) من القائمة: الإضافات (Extensions) ← Apps Script.
 *  3) احذفي أي كود موجود، والصقي هذا الملف كاملاً، ثم احفظي (Ctrl + S).
 *  4) اختاري الدالة setup من القائمة أعلى المحرر واضغطي «تشغيل» (Run)،
 *     ثم وافقي على الأذونات (Review permissions ← حسابك ← Advanced ← Go to ... ← Allow).
 *     ستُنشأ ورقتان: «إجابات دراسة الحالة» و«المسودات».
 *  5) Deploy ← New deployment ← النوع: Web app
 *     - Execute as: Me
 *     - Who has access: Anyone
 *  6) انسخي رابط تطبيق الويب (ينتهي بـ /exec) والصقيه في ملف config.js داخل:
 *     SCRIPT_URL: 'الرابط هنا',
 *
 *  عند تعديل هذا الكود لاحقاً: Deploy ← Manage deployments ← ✏️ ← Version: New version ← Deploy
 *  (حتى يبقى الرابط نفسه).
 *  للتأكد: افتحي رابط /exec في المتصفح، يجب أن تظهر {"status":"ok", ...}
 *
 *  إدارة الطلاب (من ورقة «المسودات»):
 *  - نسي الطالب رمزه: امسحي خانة «الرمز (مشفّر)» في صفه. أول رمز يكتبه بعدها يصبح رمزه الجديد.
 *  - تريدين فتح دراسة الحالة لطالب بعد التسليم: غيّري «الحالة» من «مُسلَّم» إلى «مسودة».
 *    (إذا سلّم مرة ثانية يظهر له صف جديد في ورقة الإجابات.)
 *  - لا تعدّلي عمود «المفتاح» ولا «الإجابات (JSON)».
 *
 *  ملفات md للتصحيح:
 *  - من قائمة الجدول «📄 دراسة الحالة» ← «تصدير ملفات md للتصحيح».
 *  - يُنشأ ملف md لكل طالب سلّم، وملف «كل الطلاب.md»، داخل مجلد
 *    «دراسة الحالة - ملفات md» في Google Drive. التصدير مرة ثانية يستبدل الملفات القديمة.
 *  - أول مرة يطلب إذناً للوصول إلى Drive: وافقي عليه.
 *  - إضافة القائمة والتصدير لا تحتاج Deploy جديداً.
 */

const RESULTS_SHEET = 'إجابات دراسة الحالة';
const DRAFTS_SHEET = 'المسودات';
const ST_DRAFT = 'مسودة';
const ST_DONE = 'مُسلَّم';

const DRAFT_HEADERS = ['المفتاح', 'اسم الطالب', 'الصف', 'الشعبة', 'الرمز (مشفّر)', 'الحالة',
  'آخر شاشة', 'أسئلة مُجابة', 'بدأت', 'آخر حفظ', 'الإجابات (JSON)'];
const D = { KEY: 1, NAME: 2, GRADE: 3, SECTION: 4, PIN: 5, STATUS: 6, STEP: 7, ANSWERED: 8, STARTED: 9, SAVED: 10, JSON: 11 };
const RESULT_BASE = ['وقت التسليم', 'اسم الطالب', 'الصف', 'الشعبة', 'بدأت', 'المدة (دقيقة)', 'أسئلة مُجابة'];

/** تشغيل يدوي لمرة واحدة: ينشئ الورقتين ويطلب الأذونات */
function setup() {
  drafts_();
  results_();
}

function sheet_(name, headers, widths) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setFontWeight('bold').setFontColor('#ffffff').setBackground('#1d4e89')
      .setHorizontalAlignment('center').setVerticalAlignment('middle').setWrap(true);
    sh.setFrozenRows(1);
    sh.setFrozenColumns(2);
    sh.setRightToLeft(true);
    (widths || []).forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  }
  return sh;
}
function drafts_() { return sheet_(DRAFTS_SHEET, DRAFT_HEADERS, [170, 190, 100, 70, 120, 80, 80, 90, 140, 140, 300]); }
function results_() { return sheet_(RESULTS_SHEET, RESULT_BASE, [140, 190, 100, 70, 140, 90, 90]); }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return json_({ status: 'ok', service: 'u4-case-study', time: new Date().toISOString() });
}

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ status: 'error', message: 'طلب غير صالح' }); }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return json_({ status: 'busy', message: 'الخادم مشغول، حاول بعد لحظات' });
  try {
    if (req.action === 'load') return json_(load_(req));
    if (req.action === 'save') return json_(save_(req));
    if (req.action === 'submit') return json_(submit_(req));
    return json_({ status: 'error', message: 'إجراء غير معروف' });
  } catch (err) {
    return json_({ status: 'error', message: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- أدوات ---------------- */
function line_(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max); }
function text_(s, max) { return String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').slice(0, max); }
/* يمنع تفسير الإجابة كمعادلة في الجدول */
function safe_(s) { s = String(s); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function hash_(key, pin) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key + '#' + pin, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { const v = (b + 256) % 256; return (v < 16 ? '0' : '') + v.toString(16); }).join('');
}

function ident_(req) {
  const key = line_(req.key, 200);
  const pin = String(req.pin || '');
  if (!key || /^[=+\-@]/.test(key) || !/^\d{4}$/.test(pin)) throw new Error('بيانات الدخول ناقصة');
  return { key: key, pin: pin, h: hash_(key, pin) };
}

function findRow_(sh, key) {
  const n = sh.getLastRow();
  if (n < 2) return 0;
  const keys = sh.getRange(2, D.KEY, n - 1, 1).getValues();
  for (let i = 0; i < keys.length; i++) if (String(keys[i][0]) === key) return i + 2;
  return 0;
}
function readRow_(sh, r) { return sh.getRange(r, 1, 1, DRAFT_HEADERS.length).getValues()[0]; }

/* ---------------- الإجراءات ---------------- */
function load_(req) {
  const id = ident_(req);
  const sh = drafts_();
  const r = findRow_(sh, id.key);
  if (!r) return { status: 'new' };
  const row = readRow_(sh, r);
  if (!row[D.PIN - 1]) sh.getRange(r, D.PIN).setValue(id.h);          // رمز جديد بعد أن مسحته المعلمة
  else if (row[D.PIN - 1] !== id.h) return { status: 'badpin' };
  let data = null;
  try { data = JSON.parse(row[D.JSON - 1] || 'null'); } catch (e) { data = null; }
  return { status: 'ok', submitted: row[D.STATUS - 1] === ST_DONE, data: data };
}

function save_(req) {
  const id = ident_(req);
  const sh = drafts_();
  const r = findRow_(sh, id.key);
  const now = new Date();
  const data = (req.data && typeof req.data === 'object') ? req.data : {};
  const step = Number(data.step) || 0;
  const answered = Number(req.answered) || 0;
  if (r) {
    const row = readRow_(sh, r);
    if (row[D.PIN - 1] && row[D.PIN - 1] !== id.h) return { status: 'badpin' };
    if (row[D.STATUS - 1] === ST_DONE) return { status: 'locked' };
    // رقم نسخة يزيد مع كل حفظ، حتى يعرف كل جهاز أي نسخة هي الأحدث دون الاعتماد على ساعته
    let rev = 0;
    try { const old = JSON.parse(row[D.JSON - 1] || 'null'); rev = Number(old && old.rev) || 0; } catch (e) { rev = 0; }
    data.rev = rev + 1;
    const json = JSON.stringify(data);
    if (json.length > 49000) return { status: 'error', message: 'الإجابات أطول من المسموح' };
    if (!row[D.PIN - 1]) sh.getRange(r, D.PIN).setValue(id.h);
    sh.getRange(r, D.STEP, 1, 2).setValues([[step, answered]]);
    sh.getRange(r, D.SAVED, 1, 2).setValues([[now, json]]);
    return { status: 'ok', rev: data.rev, savedAt: now.toISOString() };
  } else {
    data.rev = 1;
    const json = JSON.stringify(data);
    if (json.length > 49000) return { status: 'error', message: 'الإجابات أطول من المسموح' };
    sh.appendRow([id.key, safe_(line_(req.name, 80)), line_(req.grade, 30), line_(req.section, 10), id.h, ST_DRAFT,
      step, answered, now, now, json]);
    return { status: 'ok', rev: 1, savedAt: now.toISOString() };
  }
}

function submit_(req) {
  const s = save_(req);
  if (s.status === 'locked') return { status: 'already' };
  if (s.status !== 'ok') return s;
  const id = ident_(req);
  const dsh = drafts_();
  const r = findRow_(dsh, id.key);
  const row = readRow_(dsh, r);
  const started = row[D.STARTED - 1] instanceof Date ? row[D.STARTED - 1] : new Date();
  const now = new Date();

  const res = results_();
  const headers = res.getRange(1, 1, 1, Math.max(res.getLastColumn(), 1)).getValues()[0].map(String);
  const cols = Array.isArray(req.columns) ? req.columns.slice(0, 200) : [];
  cols.forEach(function (c) {
    const h = line_(c.h, 120);
    if (h && headers.indexOf(h) < 0) {
      headers.push(h);
      res.getRange(1, headers.length).setValue(h).setFontWeight('bold').setFontColor('#ffffff')
        .setBackground('#1d4e89').setWrap(true).setHorizontalAlignment('center');
      res.setColumnWidth(headers.length, 280);
    }
  });
  const out = new Array(headers.length).fill('');
  out[0] = now;
  out[1] = safe_(line_(req.name, 80));
  out[2] = line_(req.grade, 30);
  out[3] = line_(req.section, 10);
  out[4] = started;
  out[5] = Math.round((now - started) / 60000);
  out[6] = (Number(req.answered) || 0) + ' من ' + (Number(req.total) || cols.length);
  cols.forEach(function (c) {
    const i = headers.indexOf(line_(c.h, 120));
    if (i >= 0) out[i] = safe_(text_(c.v, 45000));
  });
  res.appendRow(out);
  res.getRange(res.getLastRow(), 1, 1, headers.length).setWrap(true).setVerticalAlignment('top');
  dsh.getRange(r, D.STATUS).setValue(ST_DONE);
  return { status: 'ok', at: now.toISOString() };
}

/* ---------------- ملفات md للتصحيح ---------------- */
const MD_HEADER = 'نسخة Markdown';
const MD_FOLDER = 'دراسة الحالة - ملفات md';

/** يضيف قائمة «📄 دراسة الحالة» عند فتح الجدول */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('📄 دراسة الحالة')
    .addItem('تصدير ملفات md للتصحيح', 'exportMarkdown')
    .addToUi();
}

/** ينشئ ملف md لكل طالب سلّم، وملفاً واحداً لكل الطلاب، في مجلد على Drive */
function exportMarkdown() {
  const ui = SpreadsheetApp.getUi();
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(RESULTS_SHEET);
  if (!sh || sh.getLastRow() < 2) { ui.alert('لا توجد تسليمات بعد.'); return; }
  const data = sh.getDataRange().getValues();
  const col = data[0].map(String).indexOf(MD_HEADER);
  if (col < 0) { ui.alert('لا يوجد عمود «' + MD_HEADER + '» بعد. يظهر مع أول تسليم من النسخة الجديدة.'); return; }

  // آخر تسليم لكل طالب هو المعتمد
  const byName = {};
  const missing = [];
  for (let r = 1; r < data.length; r++) {
    const md = String(data[r][col] || '');
    const name = String(data[r][1] || '').trim();
    if (!name) continue;
    if (!md) { missing.push(name); continue; }
    byName[fileName_(name + ' - ' + data[r][3])] = md;
  }
  const names = Object.keys(byName).sort();
  if (!names.length) { ui.alert('لا توجد تسليمات فيها نسخة Markdown.'); return; }

  const it = DriveApp.getFoldersByName(MD_FOLDER);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(MD_FOLDER);
  const all = [];
  names.concat(['كل الطلاب']).forEach(function (n) {
    const old = folder.getFilesByName(n + '.md');
    while (old.hasNext()) old.next().setTrashed(true);
  });
  names.forEach(function (n) {
    folder.createFile(n + '.md', byName[n], 'text/markdown');
    all.push(byName[n]);
  });
  folder.createFile('كل الطلاب.md', all.join('\n\n---\n\n'), 'text/markdown');
  sh.hideColumns(col + 1);

  ui.alert('تم تصدير ' + names.length + ' ملف md، وملف «كل الطلاب.md».\n\nالمجلد في Drive: «' + MD_FOLDER + '»\n' + folder.getUrl() +
    (missing.length ? '\n\nتسليمات قديمة بلا نسخة Markdown: ' + missing.join('، ') : ''));
}

function fileName_(s) { return String(s).replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120); }
