import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInAnonymously, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, DEMO } from "./firebase-config.js";

const fapp = initializeApp(firebaseConfig);
const auth = getAuth(fapp);
let db;
try { db = initializeFirestore(fapp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch (e) { db = initializeFirestore(fapp, {}); }

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const nf = n => Number(n).toLocaleString('ar-EG');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayISO = (d = new Date()) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };
const fmtDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
const DAYN = ['الأحد', 'الاثنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
let toastT;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }
window.addEventListener('online', () => document.body.classList.remove('off'));
window.addEventListener('offline', () => document.body.classList.add('off'));
if (!navigator.onLine) document.body.classList.add('off');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });

/* ---------- state ---------- */
const S = { user: null, role: null, sid: null, name: '', ready: false, lock: false, brand: { name: 'أ. محمد سمير', sub: 'رياضيات' } };
const D = { courses: [], students: [], bookings: [], payments: [], attendance: [], grades: [], notes: {}, student: null };
let unsubs = [];
const COVERS = [['#0f4c5c', '#1b6b7e', '∑'], ['#7a3b12', '#c0732a', '∫'], ['#2c5d3a', '#4f9a64', 'π'], ['#4a2c6d', '#7e57a8', '△'], ['#0b3a47', '#d08c1d', '√']];
const cv = c => COVERS[(c.cover || 0) % COVERS.length];
const course = id => D.courses.find(c => c.id === id);
const studentById = id => D.students.find(s => s.id === id);
const bk = { cid: null, gid: 'g2', name: '', phone: '', year: 'تانية ثانوي', pm: 'vf' };
const GROUPS = [
  { id: 'g1', n: 'مجموعة أ', w: 'السبت والثلاثاء — ٥:٠٠ م', left: 4 },
  { id: 'g2', n: 'مجموعة ب', w: 'الأحد والأربعاء — ٧:٠٠ م', left: 9 },
  { id: 'g3', n: 'مجموعة ج', w: 'الاثنين والخميس — ٣:٠٠ م', left: 0 },
  { id: 'g4', n: 'مجموعة أونلاين', w: 'الجمعة — ٦:٠٠ م (مباشر)', left: 15 }
];
const YEARS = ['تالتة إعدادي', 'أولى ثانوي', 'تانية ثانوي', 'تالتة ثانوي'];

/* ---------- data subscriptions ---------- */
let rt;
function rerender() { clearTimeout(rt); rt = setTimeout(() => { if (!S.lock) route(true); }, 120); }
function sub(q, key) { unsubs.push(onSnapshot(q, snap => { D[key] = snap.docs.map(d => ({ id: d.id, ...d.data() })); rerender(); }, e => console.warn(key, e.code))); }
function stopAll() { unsubs.forEach(u => u()); unsubs = []; D.courses = []; D.students = []; D.bookings = []; D.payments = []; D.attendance = []; D.grades = []; D.notes = {}; D.student = null; }
function startSubs() {
  stopAll();
  const C = n => collection(db, n);
  unsubs.push(onSnapshot(doc(db, 'meta', 'brand'), s => { if (s.exists()) { S.brand = s.data(); $('#brandName').textContent = S.brand.name + ' — ' + S.brand.sub; } rerender(); }, () => { }));
  sub(C('courses'), 'courses');
  if (S.role === 'teacher') {
    sub(C('students'), 'students'); sub(C('bookings'), 'bookings'); sub(C('payments'), 'payments');
    sub(C('attendance'), 'attendance'); sub(C('grades'), 'grades');
    unsubs.push(onSnapshot(C('notes'), snap => { D.notes = {}; snap.docs.forEach(d => D.notes[d.id] = d.data()); rerender(); }, () => { }));
  } else if ((S.role === 'student' || S.role === 'parent') && S.sid) {
    unsubs.push(onSnapshot(doc(db, 'students', S.sid), s => { D.student = s.exists() ? { id: s.id, ...s.data() } : null; rerender(); }, e => console.warn('student', e.code)));
    sub(query(C('attendance'), where('studentId', '==', S.sid)), 'attendance');
    sub(query(C('grades'), where('studentId', '==', S.sid)), 'grades');
    unsubs.push(onSnapshot(doc(db, 'notes', S.sid), s => { D.notes = s.exists() ? { [S.sid]: s.data() } : {}; rerender(); }, () => { }));
  } else if (S.user) {
    sub(query(C('bookings'), where('uid', '==', S.user.uid)), 'bookings');
  }
}

/* ---------- auth ---------- */
let busy = false;
onAuthStateChanged(auth, async u => {
  S.user = u; S.role = null; S.sid = null; S.name = '';
  if (u && !u.isAnonymous) {
    try {
      const s = await getDoc(doc(db, 'users', u.uid));
      if (s.exists()) { const d = s.data(); S.role = d.role; S.sid = d.studentId || null; S.name = d.name || ''; }
    } catch (e) { console.warn('user doc', e.code); }
  }
  S.ready = true;
  startSubs();
  headerUI();
  if (S.role === 'teacher') seedIfNeeded();
  const h = location.hash;
  if (!h || h === '#/' || h === '#/login') location.hash = home();
  else route();
});
const home = () => S.role === 'teacher' ? '#/t' : S.role === 'student' ? '#/s' : S.role === 'parent' ? '#/p' : '#/login';

async function ensureVisitor() { if (!auth.currentUser) await signInAnonymously(auth); }
async function loginAs(role, email, pass, name, studentId) {
  if (busy) return; busy = true;
  try {
    let cred;
    try { cred = await signInWithEmailAndPassword(auth, email, pass); }
    catch (e) {
      const demo = [DEMO.teacher, DEMO.student, DEMO.parent].includes(email);
      if (demo && ['auth/invalid-credential', 'auth/user-not-found', 'auth/invalid-login-credentials'].includes(e.code)) {
        cred = await createUserWithEmailAndPassword(auth, email, pass);
      } else throw e;
    }
    const ref = doc(db, 'users', cred.user.uid);
    const ex = await getDoc(ref);
    if (!ex.exists()) {
      const data = { role, name: name || ({ teacher: 'أ. محمد سمير', student: 'يوسف أحمد', parent: 'أحمد عبد الله (ولي أمر يوسف)' })[role], email, createdAt: serverTimestamp() };
      if (role !== 'teacher') data.studentId = studentId || 's1';
      await setDoc(ref, data);
    }
    // re-read role (onAuthStateChanged may have run before the doc existed)
    const d = (await getDoc(ref)).data();
    S.role = d.role; S.sid = d.studentId || null; S.name = d.name;
    startSubs(); headerUI();
    if (S.role === 'teacher') seedIfNeeded();
    location.hash = home();
  } catch (e) {
    toast(errMsg(e));
  } finally { busy = false; }
}
function errMsg(e) {
  const m = { 'auth/invalid-credential': 'الإيميل أو كلمة السر غلط', 'auth/email-already-in-use': 'الإيميل ده مسجل قبل كده', 'auth/weak-password': 'كلمة السر لازم ٦ حروف على الأقل', 'auth/invalid-email': 'الإيميل غير صحيح', 'auth/network-request-failed': 'مفيش إنترنت دلوقتي', 'permission-denied': 'مفيش صلاحية للعملية دي' };
  return m[e.code] || ('حصل خطأ: ' + (e.code || e.message));
}
async function logout() { await signOut(auth); S.role = null; S.sid = null; location.hash = '#/login'; }

/* ---------- header / nav ---------- */
function navItems() {
  if (S.role === 'teacher') return [['#/t', 'الرئيسية', '⌂', 't'], ['#/t/courses', 'الكورسات', '▤', 'courses'], ['#/t/students', 'الطلاب', '☺', 'students'], ['#/t/attendance', 'الحضور', '☑', 'attendance'], ['#/t/bookings', 'الحجوزات', '✉', 'bookings']];
  if (S.role === 'student') return [['#/s', 'لوحتي', '⌂', 's'], ['#/s/courses', 'كورساتي', '▤', 'courses']];
  if (S.role === 'parent') return [['#/p', 'التقرير', '☰', 'p']];
  return [['#/courses', 'الكورسات', '▤', 'courses'], ['#/login', 'دخول', '☺', 'login']];
}
function headerUI() {
  const n = navItems();
  $('#deskNav').innerHTML = n.map(x => `<a href="${x[0]}" data-k="${x[3]}">${x[1]}</a>`).join('');
  $('#tabs').innerHTML = n.map(x => `<a href="${x[0]}" data-k="${x[3]}"><i>${x[2]}</i>${x[1]}</a>`).join('');
  $('#tabs').style.display = n.length < 2 && S.role ? 'none' : '';
  $('#hdrUser').innerHTML = S.role ? `<div class="av">${esc((S.name || '؟').replace(/^أ\.\s*/, '').charAt(0))}</div><button class="ibtn" data-a="logout">خروج</button>` : `<a class="btn sm" href="#/courses">احجز مكانك</a>`;
}
function markNav(k) { document.querySelectorAll('[data-k]').forEach(a => a.classList.toggle('on', a.dataset.k === k)); }

/* ---------- seed ---------- */
const LESSONS = {
  c1: ['مراجعة المعادلات والمتباينات', 'الدوال: المفهوم والتمثيل البياني', 'النهايات: الفكرة والتطبيق', 'قواعد الاشتقاق', 'تطبيقات الاشتقاق: القيم العظمى والصغرى', 'المتتابعات والمتسلسلات', 'حل أسئلة الكتاب المدرسي', 'مراجعة عامة ونماذج امتحانات'],
  c2: ['التفاضل: مراجعة سريعة', 'تكامل الدوال الأساسية', 'طرق التكامل بالتعويض', 'المساحات والحجوم', 'المعادلات التفاضلية البسيطة', 'الأعداد المركبة', 'الهندسة التحليلية: الدائرة', 'نماذج الثانوية العامة'],
  c3: ['الأعداد والعمليات', 'المعادلات من الدرجة الأولى', 'النسبة والتناسب', 'الهندسة: المثلثات', 'الإحصاء وتمثيل البيانات', 'مراجعة نهاية الترم']
};
const NAMES = [['s1', 'يوسف أحمد', 'تانية ثانوي'], ['s2', 'مريم محمود', 'تانية ثانوي'], ['s3', 'عمر خالد', 'تالتة ثانوي'], ['s4', 'نور الدين حسن', 'تالتة ثانوي'], ['s5', 'ملك إبراهيم', 'تانية ثانوي'], ['s6', 'آدم مصطفى', 'تالتة إعدادي'], ['s7', 'سلمى عبد الله', 'تالتة ثانوي'], ['s8', 'زياد طارق', 'تالتة إعدادي']];
const ENR = { s1: ['c1'], s2: ['c1'], s3: ['c2'], s4: ['c2', 'c1'], s5: ['c1'], s6: ['c3'], s7: ['c2'], s8: ['c3'] };
async function seedIfNeeded(force) {
  try {
    const m = await getDoc(doc(db, 'meta', 'seed'));
    if (m.exists() && !force) return;
    toast('جاري تجهيز بيانات الديمو…');
    if (force) await wipe();
    const b = writeBatch(db);
    b.set(doc(db, 'meta', 'brand'), { name: 'أ. محمد سمير', sub: 'رياضيات' });
    const CS = [
      { id: 'c1', title: 'رياضيات تانية ثانوي — الجبر والتفاضل', level: 'تانية ثانوي', price: 600, cover: 0, days: [6, 2], time: '17:00', desc: 'شرح المنهج كله خطوة بخطوة مع تدريبات أسبوعية ومتابعة لكل طالب.' },
      { id: 'c2', title: 'رياضيات تالتة ثانوي — المنهج الكامل', level: 'تالتة ثانوي', price: 750, cover: 1, days: [0, 3], time: '19:00', desc: 'كورس مركّز للثانوية العامة: شرح، حل نماذج، وامتحانات شهرية.' },
      { id: 'c3', title: 'تأسيس رياضيات للإعدادي', level: 'تالتة إعدادي', price: 400, cover: 2, days: [1, 4], time: '15:00', desc: 'نبني الأساس صح قبل الثانوي، بأسلوب بسيط وتدريبات خفيفة.' }
    ];
    CS.forEach(c => { const { id, ...rest } = c; b.set(doc(db, 'courses', id), { ...rest, lessons: LESSONS[id].map((t, i) => ({ title: t, min: 14 + (i * 5) % 17 })) }); });
    NAMES.forEach(([id, name, year], i) => {
      const courses = {}; ENR[id].forEach(cid => { courses[cid] = { done: id === 's1' ? [0, 1, 2, 3, 4] : Array.from({ length: (i * 2 + 1) % 5 }, (_, k) => k) }; });
      b.set(doc(db, 'students', id), { name, year, phone: '0100000' + String(1100 + i * 37).slice(-4), courses, joined: todayISO(new Date(Date.now() - (60 - i * 5) * 86400000)) });
    });
    await b.commit();
    const b2 = writeBatch(db);
    // attendance: last 6 sessions per enrolled course
    const dates = Array.from({ length: 6 }, (_, k) => todayISO(new Date(Date.now() - (k * 3 + 1) * 86400000)));
    let n = 0;
    NAMES.forEach(([sid]) => ENR[sid].forEach(cid => dates.forEach((dt, k) => {
      const v = sid === 's1' ? (k === 2 ? 'a' : k === 4 ? 'l' : 'p') : ((n++ % 11 === 4) ? 'a' : (n % 13 === 6 ? 'l' : 'p'));
      b2.set(doc(db, 'attendance', `${sid}_${cid}_${dt}`), { studentId: sid, courseId: cid, date: dt, status: v });
    })));
    await b2.commit();
    const b3 = writeBatch(db);
    const GT = ['كويز الوحدة الأولى', 'كويز الوحدة التانية', 'امتحان الشهر'];
    const GM = [20, 20, 50];
    NAMES.forEach(([sid], i) => ENR[sid].forEach(cid => GT.forEach((t, k) => {
      const sc = sid === 's1' && cid === 'c1' ? [18, 15, 42][k] : Math.round(GM[k] * (0.6 + ((i * 7 + k * 5 + cid.charCodeAt(1)) % 36) / 100));
      b3.set(doc(db, 'grades', `${sid}_${cid}_${k}`), { studentId: sid, courseId: cid, title: t, score: sc, max: GM[k], date: dates[5 - k * 2] });
    })));
    b3.set(doc(db, 'notes', 's1'), { text: 'يوسف مجتهد ومنتظم، وفهمه للجبر اتحسن بشكل واضح الشهر ده. محتاج تركيز أكتر في مسائل التفاضل، وهنركز عليها في الحصص الجاية. ننصح بحل ٣ تمارين يومياً من ملف التدريبات.', author: 'أ. محمد سمير', date: todayISO() });
    b3.set(doc(db, 'notes', 's2'), { text: 'مريم متفوقة، ممكن تاخد أسئلة إضافية للمتفوقين.', author: 'أ. محمد سمير', date: todayISO() });
    const BK = [
      ['MT-24101', 'c2', 'هدى سامي', '01012345601', 'تالتة ثانوي', 'g1', 'pending', 'vf'],
      ['MT-24102', 'c1', 'كريم وائل', '01012345602', 'تانية ثانوي', 'g2', 'pending', 'cd'],
      ['MT-24097', 'c1', 'مريم محمود', '01012345603', 'تانية ثانوي', 'g2', 'confirmed', 'vf'],
      ['MT-24098', 'c3', 'زياد طارق', '01012345604', 'تالتة إعدادي', 'g4', 'confirmed', 'fw']
    ];
    BK.forEach(([no, cid, name, phone, year, gid, status, pm], i) => {
      const c = CS.find(x => x.id === cid), g = GROUPS.find(x => x.id === gid);
      b3.set(doc(db, 'bookings', no), { no, cid, courseTitle: c.title, name, phone, year, gid, group: g.n, when: g.w, price: c.price, method: pm, status, uid: 'seed', ts: Date.now() - (i + 1) * 3600000 * 5 });
      b3.set(doc(db, 'payments', no), { no, amount: c.price, method: pm, name, uid: 'seed', ts: Date.now() - (i + 1) * 3600000 * 5, status: 'paid' });
    });
    b3.set(doc(db, 'meta', 'seed'), { at: Date.now(), v: 1 });
    await b3.commit();
    toast('تم تجهيز بيانات الديمو ✓');
  } catch (e) { console.warn('seed', e); toast('تعذر تجهيز البيانات: ' + (e.code || e.message)); }
}
async function wipe() {
  for (const col of ['courses', 'students', 'bookings', 'payments', 'attendance', 'grades', 'notes', 'meta']) {
    const s = await getDocs(collection(db, col));
    let b = writeBatch(db), c = 0;
    for (const d of s.docs) { b.delete(d.ref); if (++c % 400 === 0) { await b.commit(); b = writeBatch(db); } }
    await b.commit();
  }
}

/* ---------- shared UI bits ---------- */
const cover = (c, h) => { const [a, b2, s] = cv(c); return `<div class="cover" style="background:linear-gradient(135deg,${a},${b2});${h ? 'height:' + h + 'px' : ''}">${s}</div>`; };
const prog = p => `<div class="prog"><i style="width:${p}%"></i></div>`;
const crumb = (...x) => `<div class="crumb">${x.join(' › ')}</div>`;
const spin = () => '<div class="loading"><div><div class="spin"></div>جاري التحميل…</div></div>';
function pctOf(sRec, cid) { const c = course(cid); if (!c || !sRec?.courses?.[cid]) return 0; const n = c.lessons?.length || 1; return Math.round((sRec.courses[cid].done?.length || 0) / n * 100); }
function nextSession(c) {
  if (!c?.days?.length) return null;
  const now = new Date();
  for (let k = 0; k < 8; k++) { const d = new Date(now.getTime() + k * 86400000); if (c.days.includes(d.getDay())) { const [h, m] = (c.time || '17:00').split(':'); const at = new Date(d); at.setHours(+h, +m, 0, 0); if (at > now) return at; } }
  return null;
}
const fmtNext = d => d ? d.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' }) + ' — ' + d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }) : 'لسه مفيش ميعاد';
const payName = { vf: 'فودافون كاش', cd: 'كارت بنكي', fw: 'فوري' };

/* ---------- views ---------- */
const V = {};

V.login = () => {
  S.lock = true;
  const mode = V._mode || 'teacher';
  const em = { teacher: DEMO.teacher, student: DEMO.student, parent: DEMO.parent }[mode];
  const lbl = { teacher: 'أستاذ', student: 'طالب', parent: 'ولي أمر' };
  return `<div class="wrap page login"><div class="logo">∑</div><h2 class="h center">أهلاً بيك في المنصة</h2><p class="sub center">اختار دخولك كـ:</p>
  <div class="tabs-row" id="roleTabs">${['teacher', 'student', 'parent'].map(r => `<button data-a="role" data-r="${r}" class="${r === mode ? 'on' : ''}">${lbl[r]}</button>`).join('')}</div>
  <button class="btn block" data-a="demo" data-r="${mode}">دخول تجريبي سريع كـ ${lbl[mode]}</button>
  <p class="sample" style="margin:8px 0 14px">حساب تجريبي جاهز ببيانات حقيقية الشكل — مفيش حاجة تكتبها.</p>
  <div class="card"><label class="l" style="margin-top:0">الإيميل</label><input class="in" id="lE" type="email" dir="ltr" style="text-align:right" value="${em}" autocomplete="username">
  <label class="l">كلمة السر</label><input class="in" id="lP" type="password" dir="ltr" style="text-align:right" value="${DEMO.password}" autocomplete="current-password">
  <button class="btn dark block" style="margin-top:14px" data-a="login" data-r="${mode}">دخول</button></div>
  <p style="text-align:center;margin-top:16px"><a class="btn sec sm" href="#/courses">أنا زائر — عايز أحجز كورس</a></p></div>`;
};

V.courses = () => {
  S.lock = false;
  if (!D.courses.length) return `<div class="wrap page">${spin()}</div>`;
  return `<div class="wrap page"><h2 class="h">الكورسات المتاحة</h2><p class="sub">${esc(S.brand.name)} — ${esc(S.brand.sub)}. اختار الكورس واحجز مكانك.</p><div class="grid g3">${D.courses.map(c => `<article class="card course">${cover(c)}<div class="body"><h3>${esc(c.title)}</h3><div class="meta"><span>${esc(c.level)}</span><span>${nf(c.lessons?.length || 0)} درس</span></div><p style="color:var(--mut);font-size:14.5px">${esc(c.desc)}</p><div class="foot"><div class="price">${nf(c.price)} ج.م <small>/ شهر</small></div><a class="btn sm" href="#/book/${c.id}">احجز</a></div></div></article>`).join('')}</div></div>`;
};

V.book = id => {
  S.lock = true;
  const c = course(id); if (!c) return `<div class="wrap page">${spin()}</div>`;
  bk.cid = id;
  const g = GROUPS.map(x => `<button class="opt${x.id === bk.gid ? ' on' : ''}" data-a="grp" data-g="${x.id}" ${x.left === 0 ? 'disabled style="opacity:.55"' : ''}><span class="dot"></span><span><b>${x.n}</b><small>${x.w}</small></span>${x.left === 0 ? '<em>اكتملت</em>' : `<em style="color:var(--ok)">متبقي ${nf(x.left)}</em>`}</button>`).join('');
  return `<div class="wrap page" style="max-width:620px">${crumb('<a href="#/courses">الكورسات</a>', esc(c.title))}
  <div class="stepper"><i class="on"></i><i></i><i></i></div><div class="stepper-l"><b>١. المجموعة والبيانات</b><span>٢. الدفع</span><span>٣. التأكيد</span></div>
  <h2 class="h">احجز مكانك</h2><p class="sub">${esc(c.title)}</p><div id="grp">${g}</div>
  <label class="l">اسم الطالب</label><input class="in" id="fN" value="${esc(bk.name)}" placeholder="مثال: يوسف أحمد"><div class="err" id="eN"></div>
  <label class="l">رقم الموبايل (واتساب)</label><input class="in" id="fP" inputmode="numeric" dir="ltr" style="text-align:right" value="${esc(bk.phone)}" placeholder="01XXXXXXXXX"><div class="err" id="eP"></div>
  <label class="l">السنة الدراسية</label><select class="in" id="fY">${YEARS.map(y => `<option${y === bk.year ? ' selected' : ''}>${y}</option>`).join('')}</select>
  <div class="sum" style="margin-top:18px" id="sumBox">${sumHTML()}</div>
  <button class="btn block" style="margin-top:16px" data-a="toPay">التالي: الدفع ›</button></div>`;
};
function sumHTML() { const c = course(bk.cid), g = GROUPS.find(x => x.id === bk.gid); if (!c) return ''; return `<div class="r"><span>الكورس</span><b>${esc(c.title)}</b></div><div class="r"><span>المجموعة</span><b>${g.n}</b></div><div class="r"><span>الميعاد</span><b style="font-size:14px">${g.w}</b></div><div class="r t"><span>الإجمالي</span><span>${nf(c.price)} ج.م</span></div>`; }

V.pay = () => {
  S.lock = true;
  if (!bk.cid || !bk.name) return `<div class="wrap page center"><p class="sub">ابدأ باختيار كورس.</p><a class="btn" href="#/courses">الكورسات</a></div>`;
  const c = course(bk.cid); if (!c) return `<div class="wrap page">${spin()}</div>`;
  return `<div class="wrap page" style="max-width:620px">${crumb(`<a href="#/book/${bk.cid}">‹ رجوع للحجز</a>`)}
  <div class="stepper"><i class="on"></i><i class="on"></i><i></i></div><div class="stepper-l"><span>١. المجموعة والبيانات</span><b>٢. الدفع</b><span>٣. التأكيد</span></div>
  <h2 class="h">الدفع</h2><p class="sub">دفع تجريبي لعرض الخطوات — مفيش أي مبلغ هيتخصم. الحجز بيتسجل فعلاً في قاعدة البيانات ويظهر عند المدرس.</p>
  <div id="pms">${[['vf', 'فودافون كاش', 'حوّل من محفظتك'], ['cd', 'كارت بنكي', 'فيزا / ماستركارد'], ['fw', 'فوري', 'ادفع بالكود في أي منفذ']].map(p => `<button class="opt${p[0] === bk.pm ? ' on' : ''}" data-a="pm" data-p="${p[0]}"><span class="dot"></span><span><b>${p[1]}</b><small>${p[2]}</small></span></button>`).join('')}</div>
  <div class="sum" style="margin-top:14px"><div class="r"><span>الطالب</span><b>${esc(bk.name)}</b></div>${sumHTML()}</div>
  <button class="btn block" style="margin-top:16px" data-a="payNow" id="payBtn">ادفع ${nf(c.price)} ج.م</button></div>`;
};

V.done = () => {
  S.lock = false;
  let l = null; try { l = JSON.parse(sessionStorage.getItem('tp_last')); } catch (e) { }
  if (!l) return `<div class="wrap page center"><p class="sub">مفيش حجز حديث.</p><a class="btn" href="#/courses">احجز دلوقتي</a></div>`;
  return `<div class="wrap page center" style="max-width:560px"><div class="ok-ring">✓</div><h2 class="h">تم الحجز بنجاح</h2><p class="sub">أهلاً ${esc(l.name)}! حجزك اتسجل واستاذ ${esc(S.brand.name.replace(/^أ\.\s*/, ''))} هيتواصل معاك على واتساب.</p>
  <div>رقم الحجز</div><div class="bk">${esc(l.no)}</div>
  <div class="sum" style="text-align:right;margin-top:14px"><div class="r"><span>الكورس</span><b>${esc(l.courseTitle)}</b></div><div class="r"><span>المجموعة</span><b>${esc(l.group)}</b></div><div class="r"><span>الميعاد</span><b style="font-size:14px">${esc(l.when)}</b></div><div class="r"><span>طريقة الدفع</span><b>${payName[l.method]}</b></div><div class="r t"><span>تم دفع</span><span>${nf(l.price)} ج.م</span></div></div>
  <div class="stepper" style="margin-top:20px"><i class="on"></i><i class="on"></i><i class="on"></i></div>
  <a class="btn block" style="margin-top:12px" href="#/courses">حجز كورس تاني</a><a class="btn sec block" style="margin-top:10px" href="#/login">دخول المنصة</a></div>`;
};

/* ----- teacher ----- */
V.t = () => {
  S.lock = false;
  const pend = D.bookings.filter(b => b.status === 'pending');
  const att = D.attendance.filter(a => a.date === todayISO());
  const avg = D.grades.length ? Math.round(D.grades.reduce((s, g) => s + g.score / g.max, 0) / D.grades.length * 100) : 0;
  const rev = D.payments.reduce((s, p) => s + (p.amount || 0), 0);
  return `<div class="wrap page"><div class="hero2"><h2>أهلاً ${esc(S.name || S.brand.name)} 👋</h2><p>${esc(S.brand.sub)} — لوحة التحكم</p></div>
  <div class="kpis"><div class="kpi"><b>${nf(D.students.length)}</b><small>طالب</small></div><div class="kpi"><b>${nf(D.courses.length)}</b><small>كورس</small></div><div class="kpi"><b>${nf(pend.length)}</b><small>حجز جديد</small></div><div class="kpi"><b>${nf(avg)}٪</b><small>متوسط الدرجات</small></div></div>
  <div class="two rev" style="margin-top:18px"><div class="card"><h3 style="margin-bottom:8px">حجوزات محتاجة رد</h3>${pend.length ? `<div class="list">${pend.map(bookingItem).join('')}</div>` : '<div class="empty">مفيش حجوزات جديدة</div>'}<a class="btn sm sec block" style="margin-top:12px" href="#/t/bookings">كل الحجوزات</a></div>
  <div class="card"><h3 style="margin-bottom:8px">شغل سريع</h3><div class="list">
  <a class="item" href="#/t/attendance"><div class="grow"><b>تسجيل حضور اليوم</b><small>${nf(att.length)} طالب اتسجل النهارده</small></div>›</a>
  <a class="item" href="#/t/grades"><div class="grow"><b>إدخال درجات كويز</b><small>الدرجات بتظهر لولي الأمر فوراً</small></div>›</a>
  <a class="item" href="#/t/course/new"><div class="grow"><b>إنشاء كورس جديد</b><small>بالدروس والسعر</small></div>›</a>
  <a class="item" href="#/t/settings"><div class="grow"><b>الإعدادات وبيانات الديمو</b><small>إيراد مسجّل: ${nf(rev)} ج.م</small></div>›</a></div></div></div></div>`;
};
function bookingItem(b) {
  return `<div class="item"><div class="grow"><b>${esc(b.name)} <span class="badge ${b.status === 'confirmed' ? 'ok' : b.status === 'rejected' ? 'bad' : ''}">${b.status === 'confirmed' ? 'مؤكد' : b.status === 'rejected' ? 'مرفوض' : 'جديد'}</span></b><small>${esc(b.courseTitle)} — ${esc(b.group)}</small><small dir="ltr" style="text-align:right">${esc(b.phone)} · ${esc(b.no)} · ${nf(b.price)} ج.م</small></div>${b.status === 'pending' ? `<div style="display:grid;gap:6px"><button class="ibtn" data-a="accept" data-id="${b.id}">قبول</button><button class="ibtn del" data-a="reject" data-id="${b.id}">رفض</button></div>` : ''}</div>`;
}
V.tbookings = () => {
  S.lock = false;
  const L = [...D.bookings].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  return `<div class="wrap page"><h2 class="h">الحجوزات</h2><p class="sub">كل حجز بييجي من الموقع أو من الزوار بيظهر هنا فوراً. «قبول» بيضيف الطالب للكورس.</p><div class="list">${L.length ? L.map(bookingItem).join('') : '<div class="empty">مفيش حجوزات</div>'}</div>
  <h3 style="margin:22px 0 8px">المدفوعات</h3><div class="list">${D.payments.length ? [...D.payments].sort((a, b) => (b.ts || 0) - (a.ts || 0)).map(p => `<div class="item"><div class="grow"><b>${esc(p.name || '')}</b><small>${esc(p.no)} · ${payName[p.method] || ''}</small></div><b style="flex:none;color:var(--teal)">${nf(p.amount)} ج.م</b></div>`).join('') : '<div class="empty">مفيش مدفوعات</div>'}</div></div>`;
};
V.tcourses = () => {
  S.lock = false;
  return `<div class="wrap page"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px"><h2 class="h" style="margin:0">الكورسات</h2><a class="btn sm" href="#/t/course/new">+ كورس جديد</a></div><div class="grid g3">${D.courses.map(c => { const n = D.students.filter(s => s.courses?.[c.id]).length; return `<article class="card course">${cover(c)}<div class="body"><h3>${esc(c.title)}</h3><div class="meta"><span>${esc(c.level)}</span><span>${nf(c.lessons?.length || 0)} درس</span><span>${nf(n)} طالب</span></div><div class="foot"><div class="price">${nf(c.price)} ج.م</div><a class="btn sm sec" href="#/t/course/${c.id}">تعديل</a></div></div></article>`; }).join('') || '<div class="empty">مفيش كورسات — اضغط «كورس جديد»</div>'}</div></div>`;
};
let draft = null;
V.tcourse = id => {
  S.lock = true;
  if (!draft || draft._id !== id) {
    const c = id === 'new' ? { title: '', level: 'تانية ثانوي', price: 500, cover: 0, days: [6], time: '17:00', desc: '', lessons: [{ title: '', min: 20 }] } : JSON.parse(JSON.stringify(course(id) || {}));
    if (id !== 'new' && !course(id)) return `<div class="wrap page">${spin()}</div>`;
    draft = { ...c, _id: id };
  }
  const c = draft;
  return `<div class="wrap page" style="max-width:720px">${crumb('<a href="#/t/courses">الكورسات</a>', id === 'new' ? 'كورس جديد' : 'تعديل')}<h2 class="h">${id === 'new' ? 'إنشاء كورس' : 'تعديل الكورس'}</h2>
  <div class="card"><label class="l" style="margin-top:0">اسم الكورس</label><input class="in" id="cT" value="${esc(c.title)}" placeholder="مثال: رياضيات تالتة ثانوي">
  <div class="row2"><div><label class="l">المرحلة</label><select class="in" id="cL">${YEARS.map(y => `<option${y === c.level ? ' selected' : ''}>${y}</option>`).join('')}</select></div><div><label class="l">السعر (ج.م / شهر)</label><input class="in" id="cP" inputmode="numeric" value="${c.price}"></div></div>
  <label class="l">وصف قصير</label><textarea class="in" id="cD" rows="2">${esc(c.desc)}</textarea>
  <label class="l">أيام الحصص</label><div class="seg" id="days" style="flex-wrap:wrap">${DAYN.map((d, i) => `<button type="button" data-a="day" data-d="${i}" class="${c.days?.includes(i) ? 'p on' : ''}" style="flex:1 0 22%">${d}</button>`).join('')}</div>
  <label class="l">الساعة</label><input class="in" id="cTm" type="time" dir="ltr" style="text-align:right" value="${c.time || '17:00'}">
  <label class="l">لون الغلاف</label><div class="seg" id="covers">${COVERS.map((x, i) => `<button type="button" data-a="cov" data-i="${i}" style="background:linear-gradient(135deg,${x[0]},${x[1]});color:#fff;${(c.cover || 0) === i ? 'outline:3px solid var(--gold)' : ''}">${x[2]}</button>`).join('')}</div></div>
  <h3 style="margin:20px 0 8px">الدروس</h3><div class="card" id="lessons">${lessonsHTML()}</div>
  <button class="btn sec block" style="margin-top:10px" data-a="addLesson">+ إضافة درس</button>
  <button class="btn block" style="margin-top:14px" data-a="saveCourse">حفظ الكورس</button>
  ${id !== 'new' ? '<button class="btn sec block" style="margin-top:10px;color:var(--bad);border-color:var(--bad)" data-a="delCourse">حذف الكورس</button>' : ''}</div>`;
};
function lessonsHTML() { return draft.lessons.map((l, i) => `<div class="ledit"><div class="n">${nf(i + 1)}</div><input class="in" data-li="${i}" data-f="title" value="${esc(l.title)}" placeholder="عنوان الدرس"><input class="in mini" data-li="${i}" data-f="min" inputmode="numeric" value="${l.min || 20}" aria-label="دقائق"><button class="ibtn" data-a="up" data-i="${i}">↑</button><button class="ibtn del" data-a="delLesson" data-i="${i}">✕</button></div>`).join('') || '<div class="empty">أضف أول درس</div>'; }

V.tstudents = () => {
  S.lock = false;
  return `<div class="wrap page"><h2 class="h">الطلاب</h2><p class="sub">${nf(D.students.length)} طالب مسجل.</p><div class="list">${[...D.students].sort((a, b) => a.name.localeCompare(b.name, 'ar')).map(s => { const a = D.attendance.filter(x => x.studentId === s.id); const pr = a.length ? Math.round(a.filter(x => x.status !== 'a').length / a.length * 100) : 0; return `<a class="item" href="#/t/student/${s.id}"><div class="av">${esc(s.name.charAt(0))}</div><div class="grow"><b>${esc(s.name)}</b><small>${esc(s.year)} · ${Object.keys(s.courses || {}).map(k => esc(course(k)?.title.split('—')[0] || '')).join('، ')}</small></div><span class="badge ${pr >= 85 ? 'ok' : pr < 70 ? 'bad' : ''}">حضور ${nf(pr)}٪</span></a>`; }).join('') || '<div class="empty">مفيش طلاب</div>'}</div></div>`;
};
V.tstudent = id => {
  S.lock = true;
  const s = studentById(id); if (!s) return `<div class="wrap page">${spin()}</div>`;
  const a = D.attendance.filter(x => x.studentId === id).sort((x, y) => y.date.localeCompare(x.date));
  const g = D.grades.filter(x => x.studentId === id);
  return `<div class="wrap page" style="max-width:760px">${crumb('<a href="#/t/students">الطلاب</a>', esc(s.name))}
  <div class="card" style="display:flex;gap:14px;align-items:center;margin-bottom:14px"><div class="av" style="width:54px;height:54px;font-size:22px">${esc(s.name.charAt(0))}</div><div><h2 class="h" style="font-size:20px;margin:0">${esc(s.name)}</h2><div style="color:var(--mut);font-size:14px">${esc(s.year)} · <span dir="ltr">${esc(s.phone || '')}</span></div></div></div>
  <div class="card" style="margin-bottom:14px"><h3 style="margin-bottom:8px">الكورسات</h3>${Object.keys(s.courses || {}).map(k => `<div class="cmini"><div class="in-"><b>${esc(course(k)?.title || k)}</b>${prog(pctOf(s, k))}</div><div class="pc">${nf(pctOf(s, k))}٪</div></div>`).join('') || '<div class="empty">مش مسجل في كورسات</div>'}</div>
  <div class="card" style="margin-bottom:14px"><h3 style="margin-bottom:8px">آخر حضور</h3><div class="att">${a.slice(0, 8).map(x => `<div class="${x.status}" title="${x.date}">${x.status === 'p' ? 'ح' : x.status === 'a' ? 'غ' : 'ت'}</div>`).join('')}</div></div>
  <div class="card" style="margin-bottom:14px"><h3 style="margin-bottom:8px">الدرجات</h3>${g.map(x => `<div class="item" style="margin-bottom:6px"><div class="grow"><b>${esc(x.title)}</b><small>${esc(course(x.courseId)?.title.split('—')[0] || '')}</small></div><b style="color:var(--teal)"><bdi dir="ltr">${nf(x.score)}/${nf(x.max)}</bdi></b></div>`).join('') || '<div class="empty">مفيش درجات</div>'}<a class="btn sm sec block" style="margin-top:8px" href="#/t/grades">إدخال درجات</a></div>
  <div class="card"><h3 style="margin-bottom:8px">رسالة لولي الأمر</h3><textarea class="in" id="noteT" rows="4" placeholder="اكتب ملاحظتك عن مستوى الطالب…">${esc(D.notes[id]?.text || '')}</textarea><button class="btn block" style="margin-top:10px" data-a="saveNote" data-id="${id}">حفظ وإرسال لولي الأمر</button></div></div>`;
};

let attState = null;
V.tattendance = () => {
  S.lock = true;
  if (!D.courses.length) return `<div class="wrap page">${spin()}</div>`;
  if (!attState) attState = { cid: D.courses[0].id, date: todayISO(), map: null };
  const A = attState, enrolled = D.students.filter(s => s.courses?.[A.cid]);
  if (!A.map) { A.map = {}; enrolled.forEach(s => { A.map[s.id] = D.attendance.find(x => x.id === `${s.id}_${A.cid}_${A.date}`)?.status || 'p'; }); }
  const cnt = k => Object.values(A.map).filter(v => v === k).length;
  return `<div class="wrap page" style="max-width:760px"><h2 class="h">تسجيل الحضور</h2>
  <div class="row2"><div><label class="l" style="margin-top:0">الكورس</label><select class="in" id="aC">${D.courses.map(c => `<option value="${c.id}"${c.id === A.cid ? ' selected' : ''}>${esc(c.title)}</option>`).join('')}</select></div><div><label class="l" style="margin-top:0">التاريخ</label><input class="in" type="date" id="aD" value="${A.date}" dir="ltr" style="text-align:right"></div></div>
  <div class="card" style="margin-top:14px">${enrolled.map(s => `<div class="att-row"><b>${esc(s.name)}</b><div class="seg" data-sid="${s.id}"><button class="p${A.map[s.id] === 'p' ? ' on' : ''}" data-a="mark" data-v="p" data-id="${s.id}">حاضر</button><button class="l${A.map[s.id] === 'l' ? ' on' : ''}" data-a="mark" data-v="l" data-id="${s.id}">متأخر</button><button class="a${A.map[s.id] === 'a' ? ' on' : ''}" data-a="mark" data-v="a" data-id="${s.id}">غايب</button></div></div>`).join('') || '<div class="empty">مفيش طلاب في الكورس ده</div>'}</div>
  <p class="sync" id="attSum">حاضر ${nf(cnt('p'))} · متأخر ${nf(cnt('l'))} · غايب ${nf(cnt('a'))}</p>
  <button class="btn block" style="margin-top:10px" data-a="saveAtt">حفظ الحضور</button></div>`;
};
let grState = null;
V.tgrades = () => {
  S.lock = true;
  if (!D.courses.length) return `<div class="wrap page">${spin()}</div>`;
  if (!grState) grState = { cid: D.courses[0].id, title: 'كويز الوحدة الرابعة', max: 20, map: {} };
  const G = grState, enrolled = D.students.filter(s => s.courses?.[G.cid]);
  return `<div class="wrap page" style="max-width:760px"><h2 class="h">إدخال الدرجات</h2>
  <label class="l" style="margin-top:0">الكورس</label><select class="in" id="gC">${D.courses.map(c => `<option value="${c.id}"${c.id === G.cid ? ' selected' : ''}>${esc(c.title)}</option>`).join('')}</select>
  <div class="row2"><div><label class="l">اسم الاختبار</label><input class="in" id="gT" value="${esc(G.title)}"></div><div><label class="l">الدرجة النهائية</label><input class="in" id="gM" inputmode="numeric" value="${G.max}"></div></div>
  <div class="card" style="margin-top:14px">${enrolled.map(s => `<div class="item" style="margin-bottom:8px"><div class="grow"><b>${esc(s.name)}</b></div><input class="in scorein" inputmode="numeric" data-gs="${s.id}" value="${G.map[s.id] ?? ''}" placeholder="—"></div>`).join('') || '<div class="empty">مفيش طلاب</div>'}</div>
  <button class="btn block" style="margin-top:14px" data-a="saveGr">حفظ الدرجات</button></div>`;
};
V.tsettings = () => {
  S.lock = true;
  return `<div class="wrap page" style="max-width:620px"><h2 class="h">الإعدادات</h2><div class="card"><h3 style="margin-bottom:6px">هوية المنصة</h3><label class="l">اسم المدرس</label><input class="in" id="sN" value="${esc(S.brand.name)}"><label class="l">المادة</label><input class="in" id="sS" value="${esc(S.brand.sub)}"><button class="btn dark block" style="margin-top:12px" data-a="saveBrand">حفظ</button></div>
  <div class="card" style="margin-top:14px"><h3 style="margin-bottom:6px">بيانات الديمو</h3><p class="sub" style="margin-bottom:10px">بيمسح كل البيانات الحالية ويرجّع بيانات الديمو الأصلية (٣ كورسات، ٨ طلاب، حجوزات، حضور، درجات).</p><button class="btn sec block" style="color:var(--bad);border-color:var(--bad)" data-a="reset">إعادة ضبط بيانات الديمو</button></div></div>`;
};

/* ----- student ----- */
V.s = () => {
  S.lock = false;
  const s = D.student; if (!s) return `<div class="wrap page">${spin()}</div>`;
  const ids = Object.keys(s.courses || {}).filter(k => course(k));
  const first = ids[0], fc = first && course(first), ni = fc ? Math.min(fc.lessons.length - 1, s.courses[first].done?.length || 0) : 0;
  const g = D.grades, avg = g.length ? Math.round(g.reduce((a, x) => a + x.score / x.max, 0) / g.length * 100) : 0;
  const at = D.attendance, ap = at.length ? Math.round(at.filter(x => x.status !== 'a').length / at.length * 100) : 0;
  const done = ids.reduce((a, k) => a + (s.courses[k].done?.length || 0), 0);
  return `<div class="wrap page"><h2 class="h">أهلاً ${esc(s.name.split(' ')[0])} 👋</h2><p class="sub">دي لوحتك: كورساتك، مواعيدك، وتقدمك.</p>
  <div class="kpis"><div class="kpi"><b>${nf(ids.length)}</b><small>كورسات</small></div><div class="kpi"><b>${nf(done)}</b><small>دروس خلصتها</small></div><div class="kpi"><b>${nf(ap)}٪</b><small>الحضور</small></div><div class="kpi"><b>${nf(avg)}٪</b><small>متوسط الدرجات</small></div></div>
  <div class="two rev" style="margin-top:18px"><div class="grid" style="gap:14px">
  ${fc ? `<div class="card" style="background:var(--teal);color:#fff;border:0"><small style="opacity:.8">الدرس الجاي</small><h3 style="margin:2px 0 4px">${esc(fc.lessons[ni].title)}</h3><p style="opacity:.8;font-size:14px;margin-bottom:14px">${esc(fc.title)} — الدرس ${nf(ni + 1)}</p><a class="btn sm" href="#/s/player/${first}/${ni}">كمّل المذاكرة ›</a></div>` : ''}
  <div class="card"><h3 style="margin-bottom:4px">كورساتي</h3>${ids.map(k => { const c = course(k), p = pctOf(s, k); return `<a class="cmini" href="#/s/course/${k}"><div class="cv" style="background:linear-gradient(135deg,${cv(c)[0]},${cv(c)[1]})">${cv(c)[2]}</div><div class="in-"><b>${esc(c.title)}</b>${prog(p)}</div><div class="pc">${nf(p)}٪</div></a>`; }).join('') || '<div class="empty">مفيش كورسات</div>'}</div></div>
  <div class="card"><h3 style="margin-bottom:4px">الحصص الجاية</h3>${ids.map(k => { const c = course(k), n = nextSession(c); return `<div class="sess"><div class="date"><b>${n ? nf(n.getDate()) : '—'}</b><small>${n ? n.toLocaleDateString('ar-EG', { month: 'short' }) : ''}</small></div><div><b style="font-size:15px">${esc(c.title.split('—')[0])}</b><div style="color:var(--mut);font-size:13.5px">${fmtNext(n)}</div></div></div>`; }).join('') || '<div class="empty">—</div>'}
  <h3 style="margin:14px 0 4px">آخر الدرجات</h3>${g.slice(0, 4).map(x => `<div class="sess"><div><b style="font-size:15px">${esc(x.title)}</b></div><div style="margin-inline-start:auto;font-weight:800;color:var(--teal)"><bdi dir="ltr">${nf(x.score)}/${nf(x.max)}</bdi></div></div>`).join('') || '<div class="empty">—</div>'}</div></div></div>`;
};
V.scourses = () => {
  S.lock = false; const s = D.student; if (!s) return `<div class="wrap page">${spin()}</div>`;
  const ids = Object.keys(s.courses || {}).filter(k => course(k));
  return `<div class="wrap page"><h2 class="h">كورساتي</h2><div class="grid g3">${ids.map(k => { const c = course(k); return `<article class="card course">${cover(c)}<div class="body"><h3>${esc(c.title)}</h3>${prog(pctOf(s, k))}<div class="foot"><span class="meta">${nf(pctOf(s, k))}٪ خلصت</span><a class="btn sm" href="#/s/course/${k}">دروس</a></div></div></article>`; }).join('') || '<div class="empty">مفيش كورسات</div>'}</div></div>`;
};
V.scourse = id => {
  S.lock = false; const s = D.student, c = course(id); if (!s || !c) return `<div class="wrap page">${spin()}</div>`;
  const dn = s.courses?.[id]?.done || [];
  return `<div class="wrap page" style="max-width:760px">${crumb('<a href="#/s/courses">كورساتي</a>', esc(c.title))}${cover(c, 130)}<h2 class="h" style="margin-top:12px">${esc(c.title)}</h2><div style="margin-bottom:14px">${prog(pctOf(s, id))}</div><div class="lessons">${c.lessons.map((l, i) => `<a class="lesson${dn.includes(i) ? ' done' : ''}" href="#/s/player/${id}/${i}"><div class="n">${dn.includes(i) ? '✓' : nf(i + 1)}</div><div class="tt">${esc(l.title)}<small>${nf(l.min || 20)} دقيقة</small></div></a>`).join('')}</div></div>`;
};
let pl = { t: null, p: 0, on: false };
V.splayer = (id, i) => {
  S.lock = false; const s = D.student, c = course(id); if (!s || !c) return `<div class="wrap page">${spin()}</div>`;
  i = Math.max(0, Math.min(c.lessons.length - 1, parseInt(i, 10) || 0));
  const dn = s.courses?.[id]?.done || [];
  const next = i < c.lessons.length - 1 ? `<a class="btn dark" href="#/s/player/${id}/${i + 1}">الدرس التالي ›</a>` : `<a class="btn dark" href="#/s">لوحتي ›</a>`;
  return `<div class="wrap page">${crumb('<a href="#/s/courses">كورساتي</a>', `<a href="#/s/course/${id}">${esc(c.title)}</a>`, 'الدرس ' + nf(i + 1))}<div class="two"><div>
  <div class="video"><div class="ttl">${esc(c.lessons[i].title)}</div><div class="board">∑ π √</div><button class="play" data-a="play" id="playBtn" aria-label="تشغيل">▶</button><div class="bar"><span id="vt">00:00</span><div class="tr"><i id="vp"></i></div><span>${String(c.lessons[i].min || 18).padStart(2, '0')}:00</span></div></div>
  <h2 class="h" style="margin-top:14px;font-size:21px">${esc(c.lessons[i].title)}</h2><p class="sub" style="margin-bottom:12px">الدرس ${nf(i + 1)} من ${nf(c.lessons.length)} — فيديو تجريبي لعرض شكل المشغّل.</p>
  <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:18px"><button class="btn sm sec" data-a="doneLesson" data-c="${id}" data-i="${i}">${dn.includes(i) ? '✓ تم إنهاء الدرس' : 'تم إنهاء الدرس'}</button>${next}</div>
  <div class="card" style="margin-bottom:14px"><div style="display:flex;justify-content:space-between;margin-bottom:8px;font-weight:700"><span>تقدمك في الكورس</span><span>${nf(pctOf(s, id))}٪</span></div>${prog(pctOf(s, id))}</div>
  <h3 style="margin-bottom:10px">ملفات الدرس</h3><div class="grid" style="gap:8px">${['ملخص الدرس', 'تدريبات على الدرس', 'نموذج إجابة التدريبات'].map(n => `<div class="file"><div class="pdf">PDF</div><div class="nm">${n}<small>PDF — ملف تجريبي</small></div><button class="btn sm sec" data-a="dl">تحميل</button></div>`).join('')}</div>
  </div><aside><h3 style="margin-bottom:10px">دروس الكورس</h3><div class="lessons">${c.lessons.map((l, k) => `<a class="lesson${dn.includes(k) ? ' done' : ''}${k === i ? ' cur' : ''}" href="#/s/player/${id}/${k}"><div class="n">${dn.includes(k) ? '✓' : nf(k + 1)}</div><div class="tt">${esc(l.title)}</div></a>`).join('')}</div></aside></div></div>`;
};

/* ----- parent ----- */
V.p = () => {
  S.lock = false; const s = D.student; if (!s) return `<div class="wrap page">${spin()}</div>`;
  const at = [...D.attendance].sort((a, b) => a.date.localeCompare(b.date)), g = [...D.grades].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const ap = at.length ? Math.round(at.filter(x => x.status !== 'a').length / at.length * 100) : 0;
  const avg = g.length ? Math.round(g.reduce((a, x) => a + x.score / x.max, 0) / g.length * 100) : 0;
  const ids = Object.keys(s.courses || {}).filter(k => course(k));
  const tot = ids.reduce((a, k) => a + (course(k).lessons?.length || 0), 0), dn = ids.reduce((a, k) => a + (s.courses[k].done?.length || 0), 0);
  const note = D.notes[S.sid];
  return `<div class="wrap page" style="max-width:760px"><div class="card" style="margin-bottom:14px;display:flex;gap:14px;align-items:center"><div class="av" style="width:54px;height:54px;font-size:22px">${esc(s.name.charAt(0))}</div><div><div style="color:var(--mut);font-size:13px">تقرير ولي الأمر — محدّث لحظياً</div><h2 class="h" style="font-size:21px;margin:0">${esc(s.name)}</h2><div style="color:var(--mut);font-size:14px">${esc(s.year)}</div></div></div>
  <div class="kpis" style="margin-bottom:14px"><div class="kpi"><b>${nf(ap)}٪</b><small>نسبة الحضور</small></div><div class="kpi"><b>${nf(avg)}٪</b><small>متوسط الدرجات</small></div><div class="kpi"><b><bdi dir="ltr">${nf(dn)}/${nf(tot)}</bdi></b><small>دروس مكتملة</small></div><div class="kpi"><b>${nf(at.length)}</b><small>حصص مسجلة</small></div></div>
  <div class="card" style="margin-bottom:14px"><h3 style="margin-bottom:10px">الحضور والغياب (آخر ${nf(Math.min(8, at.length))} حصص)</h3><div class="att">${at.slice(-8).map(x => `<div class="${x.status}" title="${x.date}">${x.status === 'p' ? 'ح' : x.status === 'a' ? 'غ' : 'ت'}</div>`).join('') || '—'}</div><div class="legend"><span><i style="background:var(--ok)"></i>ح حضر</span><span><i style="background:#e8a33a"></i>ت متأخر</span><span><i style="background:var(--bad)"></i>غ غاب</span></div></div>
  <div class="card bars" style="margin-bottom:14px"><h3 style="margin-bottom:12px">درجات الاختبارات</h3>${g.map(x => { const p = Math.round(x.score / x.max * 100); return `<div class="b"><div class="top"><span>${esc(x.title)} <small style="color:var(--mut)">· ${esc(course(x.courseId)?.title.split('—')[0] || '')}</small></span><b><bdi dir="ltr">${nf(x.score)}/${nf(x.max)}</bdi></b></div><div class="prog"><i style="width:${p}%${p < 80 ? ';background:linear-gradient(90deg,#e8a33a,#f2c477)' : ''}"></i></div></div>`; }).join('') || '<div class="empty">لسه مفيش درجات</div>'}</div>
  <div class="card" style="margin-bottom:14px"><h3 style="margin-bottom:10px">ملاحظة المدرس</h3>${note ? `<div class="note">${esc(note.text)}</div><div style="margin-top:10px;color:var(--mut);font-size:13.5px">— ${esc(note.author || S.brand.name)}${note.date ? ' · ' + fmtDate(note.date) : ''}</div>` : '<div class="empty">مفيش ملاحظات جديدة</div>'}</div></div>`;
};

/* ---------- router ---------- */
const app = $('#app');
let lastKey = '';
function route(soft) {
  if (!S.ready) return;
  clearInterval(pl.t);
  const h = (location.hash || '#/').replace(/^#\/?/, ''); const p = h.split('/');
  const r = p[0] || '', r2 = p[1];
  const pub = ['login', 'courses', 'book', 'pay', 'done'];
  let html, k = r || 'login';
  const role = S.role;
  if (!role && !pub.includes(r)) { location.hash = '#/login'; return; }
  if (role && pub.includes(r) && r !== 'courses' && r !== 'done') { if (r === 'login') { location.hash = home(); return; } }
  if (r === 'login') html = V.login();
  else if (r === 'courses') html = V.courses();
  else if (r === 'book') html = V.book(r2);
  else if (r === 'pay') html = V.pay();
  else if (r === 'done') html = V.done();
  else if (r === 't' && role === 'teacher') {
    k = r2 || 't';
    if (!r2) html = V.t();
    else if (r2 === 'courses') html = V.tcourses();
    else if (r2 === 'course') html = V.tcourse(p[2]);
    else if (r2 === 'students') html = V.tstudents();
    else if (r2 === 'student') html = V.tstudent(p[2]);
    else if (r2 === 'attendance') html = V.tattendance();
    else if (r2 === 'grades') html = V.tgrades();
    else if (r2 === 'bookings') html = V.tbookings();
    else if (r2 === 'settings') html = V.tsettings();
    else html = V.t();
    if (r2 !== 'course') draft = null;
    if (r2 !== 'attendance') attState = null;
    if (r2 !== 'grades') grState = null;
  } else if (r === 's' && role === 'student') {
    k = r2 === 'course' || r2 === 'player' ? 'courses' : (r2 || 's');
    html = !r2 ? V.s() : r2 === 'courses' ? V.scourses() : r2 === 'course' ? V.scourse(p[2]) : r2 === 'player' ? V.splayer(p[2], p[3]) : V.s();
  } else if (r === 'p' && role === 'parent') { html = V.p(); k = 'p'; }
  else { location.hash = home(); return; }
  const key = location.hash;
  const scroll = soft && key === lastKey ? window.scrollY : 0;
  app.innerHTML = html; lastKey = key;
  window.scrollTo(0, scroll);
  markNav(k);
  headerUI.k = k;
}
window.addEventListener('hashchange', () => route(false));

/* ---------- actions ---------- */
const val = id => ($('#' + id)?.value || '').trim();
document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a;
  try {
    if (a === 'logout') return logout();
    if (a === 'role') { V._mode = b.dataset.r; return route(); }
    if (a === 'demo') { const r = b.dataset.r; return loginAs(r, DEMO[r], DEMO.password); }
    if (a === 'login') { const r = b.dataset.r; return loginAs(r, val('lE'), $('#lP').value); }
    if (a === 'dl') return toast('ملف تجريبي — هيتحمّل هنا بعد رفع ملفاتك');
    /* booking */
    if (a === 'grp') { if (b.disabled) return; bk.gid = b.dataset.g; document.querySelectorAll('#grp .opt').forEach(o => o.classList.toggle('on', o === b)); $('#sumBox').innerHTML = sumHTML(); return; }
    if (a === 'toPay') {
      const n = val('fN'), ph = val('fP').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
      $('#eN').textContent = ''; $('#eP').textContent = ''; let ok = true;
      if (n.length < 3) { $('#eN').textContent = 'اكتب اسم الطالب'; ok = false; }
      if (!/^01[0125][0-9]{8}$/.test(ph)) { $('#eP').textContent = 'اكتب رقم موبايل مصري صحيح (١١ رقم)'; ok = false; }
      if (!ok) return;
      bk.name = n; bk.phone = ph; bk.year = val('fY'); location.hash = '#/pay'; return;
    }
    if (a === 'pm') { bk.pm = b.dataset.p; document.querySelectorAll('#pms .opt').forEach(o => o.classList.toggle('on', o === b)); return; }
    if (a === 'payNow') {
      b.disabled = true; b.textContent = 'جاري تأكيد الدفع…';
      const c = course(bk.cid), g = GROUPS.find(x => x.id === bk.gid);
      await ensureVisitor();
      const uid = auth.currentUser.uid;
      const no = 'MT-' + (30000 + Math.floor(Math.random() * 60000));
      const rec = { no, cid: bk.cid, courseTitle: c.title, name: bk.name, phone: bk.phone, year: bk.year, gid: bk.gid, group: g.n, when: g.w, price: c.price, method: bk.pm, status: 'pending', uid, ts: Date.now() };
      await setDoc(doc(db, 'bookings', no), rec);
      await setDoc(doc(db, 'payments', no), { no, amount: c.price, method: bk.pm, name: bk.name, uid, ts: Date.now(), status: 'paid' });
      sessionStorage.setItem('tp_last', JSON.stringify(rec));
      bk.name = ''; bk.phone = '';
      location.hash = '#/done'; return;
    }
    /* teacher: bookings */
    if (a === 'accept') {
      const bo = D.bookings.find(x => x.id === b.dataset.id); if (!bo) return;
      const yr = bo.year; const sid = 's_' + bo.no.toLowerCase().replace(/[^a-z0-9]/g, '');
      const bt = writeBatch(db);
      bt.update(doc(db, 'bookings', bo.id), { status: 'confirmed' });
      const ex = D.students.find(s => s.name === bo.name && s.phone === bo.phone);
      if (ex) bt.update(doc(db, 'students', ex.id), { ['courses.' + bo.cid]: { done: [] } });
      else bt.set(doc(db, 'students', sid), { name: bo.name, year: yr, phone: bo.phone, courses: { [bo.cid]: { done: [] } }, joined: todayISO() });
      await bt.commit(); return toast('تم قبول الحجز وإضافة الطالب ✓');
    }
    if (a === 'reject') { await updateDoc(doc(db, 'bookings', b.dataset.id), { status: 'rejected' }); return toast('تم رفض الحجز'); }
    /* teacher: course editor */
    if (a === 'day') { const d = +b.dataset.d; draft.days = draft.days || []; draft.days = draft.days.includes(d) ? draft.days.filter(x => x !== d) : [...draft.days, d]; b.classList.toggle('p'); b.classList.toggle('on'); return; }
    if (a === 'cov') { draft.cover = +b.dataset.i; document.querySelectorAll('#covers button').forEach((x, i) => x.style.outline = i === draft.cover ? '3px solid var(--gold)' : ''); return; }
    if (a === 'addLesson') { readDraft(); draft.lessons.push({ title: '', min: 20 }); $('#lessons').innerHTML = lessonsHTML(); return; }
    if (a === 'delLesson') { readDraft(); draft.lessons.splice(+b.dataset.i, 1); $('#lessons').innerHTML = lessonsHTML(); return; }
    if (a === 'up') { readDraft(); const i = +b.dataset.i; if (i > 0) { [draft.lessons[i - 1], draft.lessons[i]] = [draft.lessons[i], draft.lessons[i - 1]]; $('#lessons').innerHTML = lessonsHTML(); } return; }
    if (a === 'saveCourse') {
      readDraft();
      if (draft.title.length < 3) return toast('اكتب اسم الكورس');
      const lessons = draft.lessons.filter(l => l.title.trim()).map(l => ({ title: l.title.trim(), min: +l.min || 20 }));
      if (!lessons.length) return toast('أضف درس واحد على الأقل');
      const data = { title: draft.title, level: draft.level, price: +draft.price || 0, cover: draft.cover || 0, days: draft.days || [], time: draft.time || '17:00', desc: draft.desc || '', lessons };
      const id = draft._id === 'new' ? 'c_' + Date.now().toString(36) : draft._id;
      await setDoc(doc(db, 'courses', id), data); draft = null; toast('تم حفظ الكورس ✓'); location.hash = '#/t/courses'; return;
    }
    if (a === 'delCourse') { if (!confirm('حذف الكورس؟')) return; await deleteDoc(doc(db, 'courses', draft._id)); draft = null; location.hash = '#/t/courses'; return toast('تم الحذف'); }
    /* teacher: attendance / grades / notes */
    if (a === 'mark') { attState.map[b.dataset.id] = b.dataset.v; const row = b.closest('.seg'); row.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); const c = k => Object.values(attState.map).filter(v => v === k).length; $('#attSum').textContent = `حاضر ${nf(c('p'))} · متأخر ${nf(c('l'))} · غايب ${nf(c('a'))}`; return; }
    if (a === 'saveAtt') { const bt = writeBatch(db); Object.entries(attState.map).forEach(([sid, v]) => bt.set(doc(db, 'attendance', `${sid}_${attState.cid}_${attState.date}`), { studentId: sid, courseId: attState.cid, date: attState.date, status: v })); await bt.commit(); return toast('تم حفظ الحضور ✓'); }
    if (a === 'saveGr') {
      readGr(); const bt = writeBatch(db); let n = 0; const stamp = Date.now();
      Object.entries(grState.map).forEach(([sid, v]) => { if (v === '' || isNaN(+v)) return; n++; bt.set(doc(db, 'grades', `${sid}_${grState.cid}_${stamp}`), { studentId: sid, courseId: grState.cid, title: grState.title, score: Math.min(+v, grState.max), max: grState.max, date: todayISO() }); });
      if (!n) return toast('اكتب درجة واحدة على الأقل'); await bt.commit(); grState.map = {}; route(); return toast('تم حفظ الدرجات ✓');
    }
    if (a === 'saveNote') { await setDoc(doc(db, 'notes', b.dataset.id), { text: val('noteT'), author: S.name || S.brand.name, date: todayISO() }); return toast('اتبعتت لولي الأمر ✓'); }
    if (a === 'saveBrand') { await setDoc(doc(db, 'meta', 'brand'), { name: val('sN') || 'أ. محمد سمير', sub: val('sS') || 'رياضيات' }); return toast('تم الحفظ ✓'); }
    if (a === 'reset') { if (!confirm('هيتمسح كل شيء ويرجع الديمو الأصلي. متأكد؟')) return; b.disabled = true; await seedIfNeeded(true); b.disabled = false; return; }
    /* student */
    if (a === 'play') {
      pl.on = !pl.on; b.textContent = pl.on ? '❚❚' : '▶'; clearInterval(pl.t);
      if (pl.on) pl.t = setInterval(() => { pl.p = Math.min(100, pl.p + 1.5); const vp = $('#vp'); if (vp) vp.style.width = pl.p + '%'; const vt = $('#vt'); if (vt) { const s = Math.floor(pl.p / 100 * 1110); vt.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); } if (pl.p >= 100) { clearInterval(pl.t); pl.on = false; b.textContent = '▶'; } }, 400);
      return;
    }
    if (a === 'doneLesson') {
      const cid = b.dataset.c, i = +b.dataset.i, d = new Set(D.student.courses?.[cid]?.done || []); d.add(i);
      await updateDoc(doc(db, 'students', S.sid), { ['courses.' + cid + '.done']: [...d].sort((x, y) => x - y) }); return toast('برافو! اتسجل الدرس ضمن تقدمك');
    }
  } catch (e) { console.warn(e); toast(errMsg(e)); const pb = $('#payBtn'); if (pb) { pb.disabled = false; pb.textContent = 'حاول تاني'; } }
});
function readDraft() {
  draft.title = val('cT'); draft.level = val('cL'); draft.price = val('cP').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); draft.desc = $('#cD').value; draft.time = $('#cTm').value;
  document.querySelectorAll('[data-li]').forEach(el => { const i = +el.dataset.li; draft.lessons[i][el.dataset.f] = el.value; });
}
function readGr() { grState.title = val('gT'); grState.max = +val('gM') || 20; document.querySelectorAll('[data-gs]').forEach(el => grState.map[el.dataset.gs] = el.value.trim()); }
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.id === 'aC') { attState.cid = t.value; attState.map = null; route(); }
  if (t.id === 'aD') { attState.date = t.value; attState.map = null; route(); }
  if (t.id === 'gC') { readGr(); grState.cid = t.value; grState.map = {}; route(); }
});
// safety: if auth never reports, show login
setTimeout(() => { if (!S.ready) { S.ready = true; route(); } }, 6000);
