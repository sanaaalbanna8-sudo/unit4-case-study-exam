/* =========================================================
   منطق الاختبار: الدخول، التنقل، الحفظ المحلي والسحابي، التسليم
   ========================================================= */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const LS = 'u4cs:';

  /* ترقيم الأسئلة عبر كل الأجزاء */
  const ALLQ = [];
  PARTS.forEach((p, pi) => p.questions.forEach(q => { q.n = ALLQ.length + 1; q.part = pi; ALLQ.push(q); }));
  const QBY = Object.fromEntries(ALLQ.map(q => [q.id, q]));

  /* الشاشات بالترتيب: المقدمة، الأجزاء، المراجعة */
  const STEPS = [{ id: 'intro', label: 'المقدمة' }]
    .concat(PARTS.map((p, i) => ({ id: p.id, label: (i + 1) + '. ' + p.short, part: i })))
    .concat([{ id: 'review', label: 'المراجعة والتسليم' }]);

  const S = { key: '', pin: '', name: '', grade: '', section: '', answers: {}, step: 0,
    startedAt: '', updatedAt: 0, rev: 0, unsynced: false, submitted: false, dirty: false, saving: false, timer: 0, retry: 0, offline: false };

  /* ---------------- أدوات ---------------- */
  const norm = s => String(s || '').trim().replace(/\s+/g, ' ').replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/[ً-ْـ]/g, '');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hhmm = d => new Date(d).toLocaleTimeString('ar-JO', { hour: '2-digit', minute: '2-digit' });
  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms || 3500);
  }
  function setSave(cls, msg) { const s = $('#save'); s.className = 'save ' + (cls || ''); s.textContent = msg; }

  /* ---------------- الحقول والاكتمال ---------------- */
  function fieldKeys(q) {
    const keys = [];
    q.fields.forEach(f => {
      if (f.t === 'table') {
        const inputs = f.head.length;
        f.rows.forEach((row, r) => { for (let c = row.length; c < inputs; c++) keys.push(f.k + '_' + r + '_' + c); });
      } else keys.push(f.k);
    });
    return keys;
  }
  const val = (q, k) => ((S.answers[q.id] || {})[k] || '').trim();
  function qState(q) {
    const ks = fieldKeys(q); const n = ks.filter(k => val(q, k)).length;
    return n === 0 ? 'empty' : n === ks.length ? 'full' : 'part';
  }
  function partState(pi) {
    const st = PARTS[pi].questions.map(qState);
    if (st.every(s => s === 'full')) return 'full';
    if (st.every(s => s === 'empty')) return 'empty';
    return 'part';
  }
  const answeredCount = () => ALLQ.filter(q => qState(q) !== 'empty').length;

  /* نص الإجابة كما يظهر في جدول المعلمة */
  function compose(q) {
    const out = [];
    q.fields.forEach(f => {
      if (f.t === 'table') {
        f.rows.forEach((row, r) => {
          const cells = [];
          for (let c = row.length; c < f.head.length; c++) {
            const v = val(q, f.k + '_' + r + '_' + c);
            cells.push(f.head[c] + ': ' + (v || '—'));
          }
          const lead = row.length ? row.join(' / ') + ' ← ' : (f.rows.length > 1 ? '(' + (r + 1) + ') ' : '');
          out.push(lead + cells.join(' | '));
        });
      } else {
        const v = val(q, f.k);
        out.push((f.label ? f.label.replace(/\s+$/, '') + ' ' : '') + '⟵ ' + (v || '—'));
      }
    });
    return out.join('\n');
  }

  /* ---------------- التخزين المحلي ---------------- */
  const localKey = () => LS + 'data:' + S.key;
  function readLocal(key) { try { return JSON.parse(localStorage.getItem(LS + 'data:' + key) || 'null'); } catch (e) { return null; } }
  function writeLocal() {
    try { localStorage.setItem(localKey(), JSON.stringify(snapshot())); } catch (e) { /* ممتلئ */ }
  }
  const snapshot = () => ({ answers: S.answers, step: S.step, startedAt: S.startedAt, updatedAt: S.updatedAt, rev: S.rev, unsynced: S.unsynced });

  /* ---------------- الاتصال بالجدول ---------------- */
  const hasUrl = () => /^https:\/\/script\.google\.com\//.test((CONFIG.SCRIPT_URL || '').trim());
  async function api(body) {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), CONFIG.REQUEST_TIMEOUT || 20000);
    try {
      const r = await fetch(CONFIG.SCRIPT_URL.trim(), { method: 'POST', redirect: 'follow', signal: ctrl.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
      return await r.json();
    } finally { clearTimeout(t); }
  }
  const base = () => ({ key: S.key, pin: S.pin, name: S.name, grade: S.grade, section: S.section });

  function markDirty() {
    S.updatedAt = Date.now(); S.dirty = true; S.unsynced = true; writeLocal();
    if (!hasUrl()) { setSave('warn', 'محفوظ على هذا الجهاز فقط (رابط الجدول غير مضبوط).'); return; }
    setSave('', 'تغييرات لم تُرفع بعد…');
    clearTimeout(S.timer); S.timer = setTimeout(cloudSave, CONFIG.AUTOSAVE_MS || 4000);
  }

  async function cloudSave() {
    clearTimeout(S.timer);
    if (!hasUrl() || S.submitted || !S.key) return;
    if (S.saving) { S.timer = setTimeout(cloudSave, 1500); return; }
    if (!S.dirty) return;
    S.saving = true; S.dirty = false; setSave('', 'جاري الحفظ على السحابة…');
    try {
      const res = await api(Object.assign(base(), { action: 'save', data: snapshot(), answered: answeredCount() }));
      if (res.status === 'ok') { S.offline = false; S.rev = res.rev || S.rev; S.unsynced = S.dirty; writeLocal(); setSave('ok', '✓ محفوظ على السحابة ' + hhmm(Date.now()) + ' · تقدرين تكملي من أي جهاز'); }
      else if (res.status === 'locked') { S.submitted = true; showDone(true); }
      else if (res.status === 'badpin') { setSave('bad', 'الرمز لا يطابق هذا الاسم. لم يُحفظ على السحابة.'); }
      else throw new Error(res.message || res.status);
    } catch (e) {
      S.dirty = true; S.offline = true;
      setSave('warn', 'محفوظ على هذا الجهاز فقط، لا يوجد اتصال. سنعيد المحاولة تلقائياً.');
      clearTimeout(S.retry); S.retry = setTimeout(cloudSave, 30000);
    } finally { S.saving = false; }
  }

  /* حفظ أخير عند إغلاق الصفحة */
  window.addEventListener('pagehide', () => {
    if (S.dirty && hasUrl() && S.key && !S.submitted && navigator.sendBeacon) {
      const body = JSON.stringify(Object.assign(base(), { action: 'save', data: snapshot(), answered: answeredCount() }));
      navigator.sendBeacon(CONFIG.SCRIPT_URL.trim(), new Blob([body], { type: 'text/plain;charset=utf-8' }));
    }
  });

  /* ---------------- الدخول ---------------- */
  function prefill() {
    try {
      const last = JSON.parse(localStorage.getItem(LS + 'last') || 'null');
      if (last) { $('#fName').value = last.name || ''; $('#fGrade').value = last.grade || ''; $('#fSection').value = last.section || ''; }
    } catch (e) {}
  }
  function loginErr(m) { const e = $('#loginErr'); e.textContent = m; e.hidden = !m; }

  $('#loginForm').addEventListener('submit', async ev => {
    ev.preventDefault(); loginErr('');
    const name = $('#fName').value.trim().replace(/\s+/g, ' '), grade = $('#fGrade').value, section = $('#fSection').value, pin = $('#fPin').value.trim();
    if (name.split(' ').length < 2) return loginErr('اكتبي اسمك الثلاثي.');
    if (!grade || !section) return loginErr('اختاري الصف والشعبة.');
    if (!/^\d{4}$/.test(pin)) return loginErr('الرمز السري 4 أرقام بالإنجليزية (مثل 2580).');
    Object.assign(S, { name, grade, section, pin, key: norm(name) + '|' + grade + '|' + section });
    localStorage.setItem(LS + 'last', JSON.stringify({ name, grade, section }));
    const local = readLocal(S.key);
    const btn = $('#loginBtn'); btn.disabled = true; btn.textContent = 'جاري التحقق…';
    try {
      if (!hasUrl()) { start(local, null); setSave('warn', 'محفوظ على هذا الجهاز فقط (رابط الجدول غير مضبوط).'); return; }
      let res;
      try { res = await api(Object.assign(base(), { action: 'load' })); }
      catch (e) {
        start(local, null); S.offline = true; S.dirty = true;
        setSave('warn', 'لا يوجد اتصال الآن. إجاباتك تُحفظ على هذا الجهاز وتُرفع عند عودة الاتصال.');
        clearTimeout(S.retry); S.retry = setTimeout(cloudSave, 30000);
        return;
      }
      if (res.status === 'badpin') return loginErr('الرمز السري غير صحيح لهذا الاسم والصف والشعبة. إذا نسيتِه راجعي المعلمة.');
      if (res.status === 'ok' && res.submitted) { start(null, res.data); S.submitted = true; showDone(true); return; }
      if (res.status === 'new') { start(local, null); S.dirty = true; await cloudSave(); if (!local) toast('أهلاً ' + name.split(' ')[0] + '! بدأ حفظ عملك.'); return; }
      if (res.status === 'ok') {
        start(local, res.data);
        toast('رجعتِ لآخر مكان وصلتِ له. عملك محفوظ.');
        setSave('ok', '✓ محمّل من السحابة · تقدرين تكملي من أي جهاز');
        return;
      }
      loginErr('تعذّر الدخول: ' + (res.message || res.status));
    } finally { btn.disabled = false; btn.textContent = 'ابدئي / تابعي الحل'; }
  });

  /* يختار الأحدث بين نسخة الجهاز ونسخة السحابة */
  function start(local, server) {
    // نسخة الجهاز تُعتمد فقط إن كان فيها تعديلات لم تُرفع، ومبنية على آخر نسخة في السحابة
    let d = server || local;
    if (local && local.unsynced && (!server || (local.rev || 0) === (server.rev || 0))) { d = local; S.dirty = true; }
    d = d || {};
    S.rev = (server && server.rev) || d.rev || 0; S.unsynced = !!(d === local && local && local.unsynced);
    S.answers = d.answers || {}; S.step = Math.min(d.step || 0, STEPS.length - 1);
    S.startedAt = d.startedAt || new Date().toISOString(); S.updatedAt = d.updatedAt || Date.now();
    writeLocal();
    $('#whoName').textContent = S.name; $('#whoClass').textContent = 'الصف ' + S.grade + ' · الشعبة ' + S.section;
    $('#bar').hidden = false; $('#s-login').hidden = true;
    go(S.step, true);
    if (S.dirty) cloudSave();
  }

  /* ---------------- التنقل ---------------- */
  function renderSteps() {
    $('#steps').innerHTML = STEPS.map((s, i) => {
      const st = s.part != null ? partState(s.part) : '';
      return `<button type="button" data-go="${i}" class="${i === S.step ? 'cur' : ''} ${st}">${s.part != null ? '<span class="dot"></span>' : ''}${esc(s.label)}</button>`;
    }).join('');
  }
  function go(i, quiet) {
    if (S.submitted) return;
    S.step = Math.max(0, Math.min(i, STEPS.length - 1));
    $$('.screen').forEach(s => { s.hidden = true; if (s.id !== 's-login') s.innerHTML = ''; });
    const st = STEPS[S.step];
    if (st.id === 'intro') renderIntro();
    else if (st.id === 'review') renderReview();
    else renderPart(st.part);
    renderSteps();
    window.scrollTo(0, 0);
    if (!quiet) { S.updatedAt = Date.now(); writeLocal(); S.dirty = true; cloudSave(); }
  }
  document.addEventListener('click', ev => {
    const g = ev.target.closest('[data-go]'); if (g) { go(+g.dataset.go); return; }
    const j = ev.target.closest('[data-jump]');
    if (j) { const q = QBY[j.dataset.jump]; go(q.part + 1); setTimeout(() => { const el = document.getElementById('q-' + q.id); if (el) { el.scrollIntoView({ block: 'start' }); const f = el.querySelector('textarea,input'); if (f) f.focus({ preventScroll: true }); } }, 30); return; }
    const o = ev.target.closest('[data-open]'); if (o) { openCode(o.dataset.open); return; }
    const r = ev.target.closest('.ref'); if (r) { openCode(r.dataset.lang, +r.dataset.a, +r.dataset.b); return; }
    if (ev.target.closest('[data-logout]')) logout();
  });
  function navHtml() {
    const prev = S.step > 0 ? `<button type="button" class="secondary big" data-go="${S.step - 1}">→ السابق</button>` : '<span></span>';
    const next = S.step < STEPS.length - 1 ? `<button type="button" class="primary big" data-go="${S.step + 1}">التالي: ${esc(STEPS[S.step + 1].label)} ←</button>` : '';
    return `<div class="nav">${prev}<span class="spacer"></span>${next}</div>`;
  }

  /* ---------------- الشاشات ---------------- */
  function renderIntro() {
    const el = $('#s-intro'); el.hidden = false;
    el.innerHTML = `
    <div class="card parthead">
      <div class="kicker">الوحدة 4: البرمجة · هدف التعلم (أ): دراسة مهارات التفكير الحسابي ومبادئ البرمجة الحاسوبية</div>
      <h2>دراسة حالة: برنامج واحد بلغتين</h2>
      <div class="chips"><span class="spec">أ1 · مهارات التفكير الحسابي</span><span class="spec">أ3 · ميزات وخصائص لغات البرمجة</span><span class="spec">أ4 · البُنى والتقنيات وتنفيذها بلغات مختلفة</span><span class="spec">أ5 · مبادئ المنطق المطبقة على تصميم البرنامج</span><span class="spec">أ6 · جودة التطبيقات البرمجية</span></div>
    </div>
    <div class="card">
      <h2>التعليمات</h2>
      <ul class="rules">
        <li>الاختبار ${PARTS.length} أجزاء، كل جزء في شاشة. تنقّلي بزرّي «التالي» و«السابق»، أو من الشريط العلوي.</li>
        <li>أزرار <b>كود Python</b> و<b>كود C#</b> في الأعلى تفتح الكود في أي وقت، وزر <b>«رجوع إلى الأسئلة»</b> يعيدك لمكانك. الأزرار الصغيرة داخل الأسئلة (مثل ${R('py', 18)}) تفتح الكود على السطر المقصود.</li>
        <li>الأسئلة المعلّمة <span class="badge infer">سؤال استنتاجي</span> تسألك «ماذا لو…؟»: فكّري ماذا سيتغير، ولا تكتفي بوصف الموجود.</li>
        <li>عملك يُحفظ تلقائياً. لتكملي من جهاز آخر ادخلي بنفس الاسم والصف والشعبة والرمز السري.</li>
        <li>اكتبي في كل إجابة: <b>المصطلح من المواصفة</b>، و<b>مثالاً من الكود برقم السطر</b>، و<b>الأثر</b> على المستخدم أو على جودة البرنامج.</li>
        <li>بعد آخر جزء تأتي شاشة «المراجعة والتسليم». بعد التسليم لا يمكن التعديل.</li>
      </ul>
    </div>
    <div class="card">
      <h2>السيناريو</h2>
      <p style="margin:0">طلبت <b>مدرسة الأمل</b> من مبرمج برنامجاً صغيراً يساعد المعلمين في إصدار تقرير سريع لكل طالب. البرنامج:</p>
      <ol class="scen">
        <li>يطلب اسم الطالب، ثم علاماته في 4 مواد: <span class="ltr">Arabic · English · Math · IT</span>.</li>
        <li>يرفض أي علامة ليست عدداً صحيحاً من 0 إلى 100، ويطلبها مرة أخرى.</li>
        <li>يحسب المعدل.</li>
        <li>ينجح الطالب إذا كان <b>المعدل 50 أو أكثر</b> <u>و</u> <b>لا تقل أي مادة عن 40</b>.</li>
        <li>يطبع اسم المدرسة، واسم الطالب مع الحرف الأول من اسمه، والمعدل، والنتيجة.</li>
      </ol>
      <p>كتب المبرمج البرنامج مرتين: مرة بلغة <span class="ltr">Python</span> (${CODE_PY.split('\n').length} سطراً) ومرة بلغة <span class="ltr">C#</span> (${CODE_CS.split('\n').length} سطراً).</p>
      <div class="codeCall"><button type="button" class="codebtn py" data-open="py">افتحي كود Python</button><button type="button" class="codebtn cs" data-open="cs">افتحي كود C#</button><button type="button" class="codebtn both" data-open="both">الكودان معاً</button></div>
    </div>
    <div class="card">
      <h2>تشغيل البرنامجين بالمدخلات نفسها</h2>
      <p style="margin:0">الاسم <code class="en">sara</code>، والعلامات <code class="en">90</code>، ثم <code class="en">abc</code> و<code class="en">150</code> (مرفوضتان)، ثم <code class="en">85</code>، <code class="en">77</code>، <code class="en">60</code>:</p>
      <div class="run">
        <div><h4 style="color:var(--py)">مخرجات <span class="ltr">Python</span></h4><pre>${esc(RUN('78.0'))}</pre></div>
        <div><h4 style="color:var(--cs)">مخرجات <span class="ltr">C#</span></h4><pre>${esc(RUN('78'))}</pre></div>
      </div>
    </div>
    ${navHtml()}`;
  }
  const RUN = avg => `Student name: sara
Mark for Arabic: 90
Mark for English: abc
Enter a whole number from 0 to 100.
Mark for English: 150
Enter a whole number from 0 to 100.
Mark for English: 85
Mark for Math: 77
Mark for IT: 60
Al-Amal School
Student: sara (S)
Average: ${avg}
Result: PASS`;

  function fieldHtml(q, f) {
    if (f.t === 'text') {
      return `<div class="fld">${f.label ? `<span class="lbl">${esc(f.label)}</span>` : ''}<textarea rows="${f.lines}" data-q="${q.id}" data-k="${f.k}" aria-label="${esc(f.label || ('إجابة السؤال ' + q.n))}"></textarea></div>`;
    }
    if (f.t === 'radio') {
      return `<div class="fld"><span class="lbl">${esc(f.label)}</span><div class="radios">${f.options.map(o =>
        `<label><input type="radio" name="${q.id}_${f.k}" value="${esc(o)}" data-q="${q.id}" data-k="${f.k}">${esc(o)}</label>`).join('')}</div></div>`;
    }
    const head = f.head.map(h => `<th>${/^[A-Za-z#]/.test(h) ? `<span class="ltr">${esc(h)}</span>` : esc(h)}</th>`).join('');
    const body = f.rows.map((row, r) => {
      let tds = row.map(c => `<td class="fixed">${/^[A-Za-z0-9" -]+$/.test(c) || /^\d/.test(c) ? `<span class="ltr">${esc(c)}</span>` : esc(c)}</td>`).join('');
      for (let c = row.length; c < f.head.length; c++) tds += `<td><textarea rows="2" data-q="${q.id}" data-k="${f.k}_${r}_${c}" aria-label="${esc((row[0] || '') + ' ' + f.head[c])}"></textarea></td>`;
      return `<tr>${tds}</tr>`;
    }).join('');
    return `<div class="fld tbl"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  const stLabel = { empty: 'لم تُجب بعد', part: 'إجابة ناقصة', full: '✓ مُجاب' };
  function qHtml(q) {
    const st = qState(q);
    return `<article class="q ${q.infer ? 'infer' : ''}" id="q-${q.id}">
      <header><span class="qn">س${q.n}</span><h3>${esc(q.title)}</h3>${q.infer ? '<span class="badge infer">سؤال استنتاجي</span>' : ''}<span class="qstate ${st}" id="st-${q.id}">${stLabel[st]}</span></header>
      <div class="prompt">${q.prompt}</div>
      ${q.fields.map(f => fieldHtml(q, f)).join('')}
    </article>`;
  }
  function renderPart(pi) {
    const p = PARTS[pi]; const el = $('#s-part'); el.hidden = false;
    el.innerHTML = `
      <div class="card parthead">
        <div class="kicker">الجزء ${pi + 1} من ${PARTS.length}</div>
        <h2>${esc(p.title)}</h2>
        <div class="chips">${p.spec.map(s => `<span class="spec">${esc(s)}</span>`).join('')}<span class="crit">${esc(p.crit)}</span></div>
      </div>
      ${p.questions.map(qHtml).join('')}
      ${navHtml()}`;
    el.querySelectorAll('[data-q]').forEach(inp => {
      const v = (S.answers[inp.dataset.q] || {})[inp.dataset.k] || '';
      if (inp.type === 'radio') inp.checked = inp.value === v; else { inp.value = v; grow(inp); }
    });
  }
  function grow(t) { if (t.tagName !== 'TEXTAREA') return; t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; }

  function onInput(ev) {
    const t = ev.target; if (!t.dataset || !t.dataset.q || S.submitted) return;
    const a = S.answers[t.dataset.q] || (S.answers[t.dataset.q] = {});
    a[t.dataset.k] = t.value.slice(0, 3000);
    grow(t);
    const q = QBY[t.dataset.q]; const st = qState(q); const lab = $('#st-' + q.id);
    if (lab) { lab.className = 'qstate ' + st; lab.textContent = stLabel[st]; }
    renderSteps();
    markDirty();
  }
  $('#main').addEventListener('input', onInput);
  $('#main').addEventListener('change', ev => { if (ev.target.type === 'radio') onInput(ev); });

  function renderReview() {
    const el = $('#s-review'); el.hidden = false;
    const counts = { full: 0, part: 0, empty: 0 }; ALLQ.forEach(q => counts[qState(q)]++);
    el.innerHTML = `
      <div class="card parthead"><h2>المراجعة والتسليم</h2>
        <p class="muted" style="margin:0">اضغطي على أي سؤال لتذهبي إليه. الأخضر مُجاب، والأصفر ناقص، والأحمر فارغ.</p>
        <div class="summary"><span style="color:var(--ok)">مُجاب: ${counts.full}</span><span style="color:var(--warn)">ناقص: ${counts.part}</span><span style="color:var(--bad)">فارغ: ${counts.empty}</span><span>المجموع: ${ALLQ.length}</span></div>
      </div>
      <div class="card">${PARTS.map((p, pi) => `<div class="revpart"><h3>${esc(p.title)}</h3><div class="revlist">${p.questions.map(q =>
        `<button type="button" class="${qState(q)}" data-jump="${q.id}">س${q.n} · ${esc(q.title)}</button>`).join('')}</div></div>`).join('')}</div>
      <div class="card">
        <h2>تسليم الاختبار</h2>
        <p style="margin-top:0">بعد التسليم تصل إجاباتك إلى المعلمة، <b>ولا يمكن التعديل</b>. إذا لم تنتهي بعد، اخرجي الآن وعملك محفوظ، وأكملي لاحقاً.</p>
        <button type="button" class="primary big" id="submitBtn">تسليم الإجابات نهائياً</button>
        <p class="err" id="submitErr" hidden></p>
      </div>
      ${navHtml()}`;
    $('#submitBtn').onclick = submit;
  }

  async function submit() {
    const empty = ALLQ.filter(q => qState(q) !== 'full').length;
    const msg = empty ? `لديكِ ${empty} سؤالاً غير مكتمل. هل تريدين التسليم النهائي رغم ذلك؟` : 'هل تريدين التسليم النهائي؟ لا يمكن التعديل بعده.';
    if (!confirm(msg)) return;
    const err = $('#submitErr'); err.hidden = true;
    if (!hasUrl()) { err.textContent = 'رابط جدول المعلمة غير مضبوط، لا يمكن التسليم. أخبري المعلمة.'; err.hidden = false; return; }
    const btn = $('#submitBtn'); btn.disabled = true; btn.textContent = 'جاري التسليم…';
    clearTimeout(S.timer);
    try {
      S.updatedAt = Date.now();
      const columns = ALLQ.map(q => ({ h: 'س' + q.n + ' · ' + q.title, v: compose(q) }));
      const res = await api(Object.assign(base(), { action: 'submit', data: snapshot(), answered: answeredCount(), total: ALLQ.length, columns }));
      if (res.status === 'ok' || res.status === 'already') {
        S.submitted = true; S.dirty = false;
        try { localStorage.removeItem(localKey()); } catch (e) {}
        showDone(res.status === 'already');
      } else if (res.status === 'badpin') { throw new Error('الرمز السري لا يطابق.'); }
      else throw new Error(res.message || res.status);
    } catch (e) {
      err.textContent = 'لم يتم التسليم: ' + (e.name === 'AbortError' ? 'انتهت مهلة الاتصال' : e.message) + '. إجاباتك محفوظة، حاولي مرة أخرى.'; err.hidden = false;
    } finally { btn.disabled = false; btn.textContent = 'تسليم الإجابات نهائياً'; }
  }

  function showDone(already) {
    $$('.screen').forEach(s => { s.hidden = true; });
    $('#steps').innerHTML = ''; $('#save').textContent = '';
    const el = $('#s-done'); el.hidden = false;
    el.innerHTML = `<div class="card narrow" style="text-align:center">
      <div class="done-ic">✓</div>
      <h1>${already ? 'سلّمتِ هذا الاختبار سابقاً' : 'وصلت إجاباتك إلى المعلمة'}</h1>
      <p>${esc(S.name)} · الصف ${esc(S.grade)} · الشعبة ${esc(S.section)}</p>
      <p class="muted">يمكنك فتح الكود للمراجعة من الأعلى. إذا احتجتِ تعديلاً بعد التسليم، راجعي المعلمة.</p>
      <button type="button" class="secondary" data-logout>خروج</button>
    </div>`;
  }
  async function logout() {
    if (S.dirty && !S.submitted) await cloudSave();
    Object.assign(S, { key: '', pin: '', answers: {}, submitted: false, dirty: false });
    $('#fPin').value = ''; $('#bar').hidden = true; $$('.screen').forEach(s => { s.hidden = true; });
    $('#s-login').hidden = false; prefill();
  }

  /* ---------------- نافذة الكود ---------------- */
  function codeBlock(lang) {
    const src = lang === 'py' ? CODE_PY : CODE_CS; const lines = src.split('\n');
    return `<div class="code ${lang}" id="code-${lang}"><div class="hd"><span>البرنامج (${lang === 'py' ? '1' : '2'}): <span class="ltr">${lang === 'py' ? 'Python' : 'C#'}</span></span><span>${lines.length} سطراً</span></div><pre>${lines.map((l, i) => `<span class="ln" data-n="${i + 1}">${esc(l)}</span>`).join('')}</pre></div>`;
  }
  $('#cvBody').innerHTML = codeBlock('py') + codeBlock('cs');
  let cvOpen = false, lastFocus = null;
  function openCode(tab, a, b) {
    lastFocus = document.activeElement;
    const body = $('#cvBody'); body.classList.toggle('both', tab === 'both');
    $('#code-py').hidden = tab === 'cs'; $('#code-cs').hidden = tab === 'py';
    $$('.cv-tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
    $$('.code .ln.hl').forEach(x => x.classList.remove('hl'));
    $('#codeview').hidden = false; document.body.style.overflow = 'hidden';
    if (!cvOpen) { history.pushState({ cv: 1 }, ''); cvOpen = true; }
    if (a) {
      const lines = $$('#code-' + tab + ' .ln');
      for (let n = a; n <= (b || a); n++) if (lines[n - 1]) lines[n - 1].classList.add('hl');
      if (lines[a - 1]) lines[a - 1].scrollIntoView({ block: 'center' });
    } else body.scrollTop = 0;
    $('#cvBack').focus();
  }
  function hideCode() {
    $('#codeview').hidden = true; document.body.style.overflow = ''; cvOpen = false;
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function closeCode() { if (history.state && history.state.cv) history.back(); else hideCode(); }
  window.addEventListener('popstate', () => { if (cvOpen) hideCode(); });
  $('#cvBack').onclick = closeCode;
  $$('.cv-tabs button').forEach(b => { b.onclick = () => openCode(b.dataset.tab); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && cvOpen) closeCode(); });

  /* زر خروج صغير في الشريط */
  $('.who').insertAdjacentHTML('beforeend', '<button type="button" data-logout style="border:0;background:none;color:var(--accent);text-decoration:underline;cursor:pointer;padding:0;font-size:12.5px;text-align:start">خروج (عملك محفوظ)</button>');
  prefill();
})();
