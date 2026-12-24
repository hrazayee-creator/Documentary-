import * as V from './vault.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const CATEGORIES = ['هویت', 'بیمه', 'قرارداد و اجاره', 'بانک و پرداخت', 'تحصیلی', 'سلامت', 'خودرو', 'سایر'];
const SOON_DAYS = 30;
const LOCK_AFTER_MS = 60000;

let items = [];
let families = [];
let currentFamily = null;
let filter = 'all';
let query = '';
let pinMode = 'setup';   // setup | change
let pinStep = 1;
let pinFirst = '';
let recDone = null;
let recCancellable = false;
let hiddenAt = 0;
let welcomeMsgAfterImport = '';
let calendarDate = new Date();
let selectedHomeMonth = null;
let clockTimer = null;
let deferredInstallPrompt = null;
let pendingShareFile = null;
let pendingShareDocumentId = null;
const JALALI_MONTHS = ['فروردین','اردیبهشت','خرداد','تیر','مرداد','شهریور','مهر','آبان','آذر','دی','بهمن','اسفند'];
const PAYMENT_TYPES = { rent:'کرایه خانه', electricity:'قبض برق', water:'قبض آب', gas:'قبض گاز' };
const OFFICIAL_HOLIDAYS_1405 = {
 '1405-1-1':'عید فطر و آغاز نوروز','1405-1-2':'تعطیل عید فطر و نوروز','1405-1-3':'عید نوروز','1405-1-4':'عید نوروز','1405-1-12':'روز جمهوری اسلامی','1405-1-13':'روز طبیعت','1405-1-25':'شهادت امام جعفر صادق (ع)',
 '1405-3-6':'عید قربان','1405-3-14':'عید غدیر و رحلت امام خمینی','1405-3-15':'قیام ۱۵ خرداد','1405-4-3':'تاسوعای حسینی','1405-4-4':'عاشورای حسینی',
 '1405-5-13':'اربعین حسینی','1405-5-21':'رحلت پیامبر و شهادت امام حسن مجتبی','1405-5-22':'شهادت امام رضا','1405-5-30':'شهادت امام حسن عسکری','1405-6-8':'میلاد پیامبر و امام جعفر صادق',
 '1405-8-22':'شهادت حضرت فاطمه زهرا','1405-10-2':'ولادت امام علی و روز پدر','1405-10-16':'مبعث پیامبر','1405-11-4':'ولادت امام زمان','1405-11-22':'پیروزی انقلاب اسلامی','1405-12-9':'شهادت امام علی','1405-12-19':'عید فطر','1405-12-20':'تعطیل عید فطر','1405-12-29':'ملی شدن صنعت نفت'
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toLatin = (s) => String(s || '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
const formatThousands = (value) => { const digits=toLatin(value).replace(/[^0-9]/g,''); return digits ? new Intl.NumberFormat('en-US').format(Number(digits)).replace(/[0-9]/g,d=>'۰۱۲۳۴۵۶۷۸۹'[Number(d)]) : ''; };
const rawDigits = (value) => toLatin(value).replace(/[^0-9]/g,'');
const msg = (sel, text) => { $(sel).textContent = text || ''; };

function toast(text, ms = 2600) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, ms);
}

function show(id) {
  for (const s of $$('.screen')) s.hidden = s.id !== id;
  window.scrollTo(0, 0);
  requestAnimationFrame(() => window.scrollTo({top:0,left:0,behavior:'instant'}));
}

// ---------- تاریخ ----------

const dayOf = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const todayMidnight = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
};
const daysLeft = (iso) => Math.round((dayOf(iso) - todayMidnight()) / 86400000);
const fmtJalali = (iso) => new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' }).format(dayOf(iso));
const fmtNum = (n) => new Intl.NumberFormat('fa-IR').format(n);
const jalaliFmt = new Intl.DateTimeFormat('en-US-u-ca-persian', { year:'numeric', month:'numeric', day:'numeric' });
function jalaliParts(date) { const p=jalaliFmt.formatToParts(date); return { year:+p.find(x=>x.type==='year').value, month:+p.find(x=>x.type==='month').value, day:+p.find(x=>x.type==='day').value }; }
function jalaliKey(date) { const p=jalaliParts(date); return `${p.year}-${p.month}-${p.day}`; }
function findJalaliMonthStart(year, month, around=new Date()) { const base=new Date(around); base.setHours(12,0,0,0); for(let i=-430;i<=430;i++){const d=new Date(base);d.setDate(base.getDate()+i);const p=jalaliParts(d);if(p.year===year&&p.month===month&&p.day===1)return d;} return new Date(); }
function findJalaliDate(year,month,day,around=null) {
  year=Number(year); month=Number(month); day=Number(day);
  if(!Number.isInteger(year)||year<1||year>3000||!Number.isInteger(month)||month<1||month>12||!Number.isInteger(day)||day<1||day>31)return null;
  // هر سال شمسی نزدیک ۲۱ مارسِ سال میلادیِ year+621 آغاز می‌شود؛
  // جست‌وجو را نزدیک همان سال انجام می‌دهیم تا تاریخ‌های قدیمی هم درست تبدیل شوند.
  const anchor=around||new Date(year+621,2,21,12,0,0,0);
  const start=findJalaliMonthStart(year,month,anchor);
  const p0=jalaliParts(start);
  if(p0.year!==year||p0.month!==month||p0.day!==1)return null;
  const d=new Date(start);d.setDate(d.getDate()+day-1);
  const p=jalaliParts(d);
  return p.year===year&&p.month===month&&p.day===day?d:null;
}
function isoLocal(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;}
function parseJalaliInput(value){const raw=toLatin(value).trim().replace(/[.\-]/g,'/');const m=raw.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);if(!m)return null;const y=+m[1],mo=+m[2],d=+m[3];if(mo<1||mo>12||d<1||d>(mo<=6?31:mo<=11?30:30))return null;const date=findJalaliDate(y,mo,d);return date?isoLocal(date):null;}
function jalaliInputFromISO(iso){if(!iso)return '';const p=jalaliParts(dayOf(iso));return `${p.year}/${String(p.month).padStart(2,'0')}/${String(p.day).padStart(2,'0')}`;}
function startClock(){const tick=()=>{const n=new Date();$('#live-clock').textContent=new Intl.DateTimeFormat('fa-IR',{hour:'2-digit',minute:'2-digit',second:'2-digit'}).format(n);$('#today-jalali').textContent=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(n);$('#today-gregorian').textContent=new Intl.DateTimeFormat('fa-IR',{year:'numeric',month:'long',day:'numeric'}).format(n);};tick();if(clockTimer)clearInterval(clockTimer);clockTimer=setInterval(tick,1000);}
function renderCalendar(){const p=jalaliParts(calendarDate);$('#calendar-title').textContent=`${JALALI_MONTHS[p.month-1]} ${fmtNum(p.year)}`;const first=findJalaliMonthStart(p.year,p.month,calendarDate);const offset=(first.getDay()+1)%7;const cells=[];for(let i=0;i<42;i++){const d=new Date(first);d.setDate(first.getDate()+i-offset);const jp=jalaliParts(d);const same=jp.year===p.year&&jp.month===p.month;const key=jalaliKey(d);const holiday=OFFICIAL_HOLIDAYS_1405[key];const friday=d.getDay()===5;const today=isoLocal(d)===isoLocal(new Date());cells.push(`<button class="calendar-day ${same?'':'muted'} ${holiday?'holiday':''} ${friday?'friday':''} ${today?'today':''}" data-date="${isoLocal(d)}" ${same?'':'disabled'} title="${esc(holiday||'')}">${fmtNum(jp.day)}</button>`);}$('#calendar-days').innerHTML=cells.join('');$('#calendar-event').textContent='برای دیدن مناسبت، یک روز را انتخاب کن.';}
function renderHomeMonths(){const p=jalaliParts(new Date());const year=p.year;$('#home-year-label').textContent=`سال ${fmtNum(year)}`;$('#home-months').innerHTML=JALALI_MONTHS.map((m,i)=>{const key=`${year}-${i+1}`;const rec=items.filter(x=>x.kind==='home-payment'&&x.month===key);const total=rec.length;const paid=rec.filter(x=>x.status==='paid').length;const state=total>0&&paid===total?'paid':'unpaid';const label=total===0?'پرداخت نشده':paid===total?'همه پرداخت‌ها انجام شد':`${fmtNum(paid)} از ${fmtNum(total)} پرداخت`;return `<button class="home-month ${state}" data-home-month="${key}"><strong>${m}</strong><small>${label}</small><i>${state==='paid'?'✓':'!'}</i></button>`;}).join('');const yearRows=items.filter(x=>x.kind==='home-payment'&&x.month.startsWith(`${year}-`));$('#home-paid-count').textContent=fmtNum(yearRows.filter(x=>x.status==='paid').length);$('#home-unpaid-count').textContent=fmtNum(yearRows.filter(x=>x.status!=='paid').length);}
function updateBrandLogo(){const self=families.find(p=>p.photo && /حامد|hamed/i.test(p.name||''));const src=self?.photo||'icon.svg';for(const el of ['#brand-logo','#login-logo']){const img=$(el);if(img)img.src=src;}}
function renderDashboard(){startClock();renderCalendar();renderHomeMonths();$('#family-count').textContent=`${fmtNum(families.length)} نفر`;}
function renderHomeMonthDialog(){const [y,m]=selectedHomeMonth.split('-').map(Number);$('#home-month-heading').textContent=`پرداخت‌های ${JALALI_MONTHS[m-1]} ${fmtNum(y)}`;const rec=items.filter(x=>x.kind==='home-payment'&&x.month===selectedHomeMonth);$('#home-month-summary').textContent=rec.length?`${fmtNum(rec.filter(x=>x.status==='paid').length)} پرداخت‌شده از ${fmtNum(rec.length)} مورد`:'هنوز پرداختی برای این ماه ثبت نشده است.';$('#home-month-records').innerHTML=rec.map(x=>`<div class="home-record"><div><strong>${esc(PAYMENT_TYPES[x.paymentType]||x.title)}</strong><small>${esc(formatThousands(x.amount||'—'))} تومان · ${x.status==='paid'?'پرداخت شده':'پرداخت نشده'}</small></div><div class="home-record-actions"><button class="ghost small" data-home-edit="${esc(x.id)}">ویرایش</button>${x.fileData?`<button class="ghost small" data-home-file="${esc(x.id)}">فایل</button>`:''}<button class="danger small" data-home-delete="${esc(x.id)}">حذف</button></div></div>`).join('');}
function openHomePayment(rec=null){$('#home-payment-form').reset();$('#home-payment-form').dataset.id=rec?.id||'';$('#home-payment-heading').textContent=rec?'ویرایش پرداخت':'ثبت هزینه ماهانه';$('#home-payment-type').value=rec?.paymentType||'rent';$('#home-payment-amount').value=formatThousands(rec?.amount||'');$('#home-payment-status').value=rec?.status||'unpaid';$('#home-payment-date').value=rec?.date||'';$('#home-payment-note').value=rec?.note||'';$('#home-payment-file').value='';msg('#home-payment-msg','');$('#dlg-home-payment').showModal();}
async function saveHomePayment(e){e.preventDefault();const type=$('#home-payment-type').value,amount=rawDigits($('#home-payment-amount').value);if(!amount)return msg('#home-payment-msg','مبلغ را وارد کن');const file=$('#home-payment-file').files[0];if(file&&file.size>15*1024*1024)return msg('#home-payment-msg','حجم فایل باید کمتر از ۱۵ مگابایت باشد');let fileData=null,fileType='',fileName='';if(file){fileData=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(file);});fileType=file.type;fileName=file.name;}const id=$('#home-payment-form').dataset.id||undefined;const prev=id?items.find(x=>x.id===id):null;await V.saveItem({id,kind:'home-payment',month:selectedHomeMonth,paymentType:type,title:PAYMENT_TYPES[type],category:'پرداخت خانه',amount,status:$('#home-payment-status').value,date:$('#home-payment-date').value,note:$('#home-payment-note').value.trim(),fileData:fileData??prev?.fileData??null,fileType:fileType||prev?.fileType||'',fileName:fileName||prev?.fileName||''});$('#dlg-home-payment').close();await reloadItems();renderHomeMonthDialog();toast('پرداخت ذخیره شد');}
function updateDateConverter(){
  const val=$('#convert-gregorian').value;
  if(!val){$('#convert-jalali').textContent='--';return;}
  const m=val.match(/^(\\d{4})-(\\d{2})-(\\d{2})$/);
  if(!m){$('#convert-jalali').textContent='تاریخ میلادی معتبر نیست.';return;}
  const d=new Date(+m[1],+m[2]-1,+m[3],12,0,0,0);
  if(d.getFullYear()!==+m[1]||d.getMonth()!==+m[2]-1||d.getDate()!==+m[3]){$('#convert-jalali').textContent='تاریخ میلادی معتبر نیست.';return;}
  $('#convert-jalali').textContent=new Intl.DateTimeFormat('fa-IR-u-ca-persian',{year:'numeric',month:'long',day:'numeric'}).format(d);
}
function convertJalaliToGregorian(){
  const y=+toLatin($('#convert-jy').value),m=+toLatin($('#convert-jm').value),d=+toLatin($('#convert-jd').value);
  const date=findJalaliDate(y,m,d);
  $('#convert-greg-result').textContent=date?`میلادی: ${new Intl.DateTimeFormat('fa-IR',{year:'numeric',month:'long',day:'numeric'}).format(date)} (${isoLocal(date)})`:'تاریخ شمسی معتبر نیست.';
}


function badge(iso) {
  if (!iso) return '<span class="badge">بدون انقضا</span>';
  const d = daysLeft(iso);
  if (d < 0) return '<span class="badge exp">منقضی شده</span>';
  if (d <= SOON_DAYS) return `<span class="badge soon">${fmtNum(d)} روز مانده</span>`;
  return `<span class="badge ok">${fmtJalali(iso)}</span>`;
}

// ---------- ورودی‌های رمز ----------

function mountKeypads() {
  for (const k of $$('.keypad')) {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
    k.innerHTML = keys.map((x) => (x === '' ? '<span></span>' : `<button type="button" data-k="${x}">${x === '⌫' ? '⌫' : x}</button>`)).join('');
    k.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const input = document.getElementById(k.dataset.target);
      const v = b.dataset.k;
      input.value = v === '⌫' ? input.value.slice(0, -1) : (input.value + v).slice(0, 12);
    });
  }
  for (const id of ['newpin-input', 'unlock-input']) {
    const el = document.getElementById(id);
    el.addEventListener('input', () => { el.value = toLatin(el.value).replace(/\D/g, '').slice(0, 12); });
    const okBtn = id === 'unlock-input' ? '#unlock-ok' : '#newpin-ok';
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $(okBtn).click(); } });
  }
  $('#recover-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#recover-ok').click(); });
  $('#rec-verify').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#rec-ok').click(); });
}

// ---------- صفحه‌ها ----------

function showWelcome(message = '') {
  show('v-welcome');
  msg('#welcome-msg', message);
}

function showNewPin(mode, cancellable) {
  pinMode = mode;
  pinStep = 1;
  pinFirst = '';
  $('#newpin-cancel').hidden = !cancellable;
  renderNewPin();
  show('v-newpin');
  $('#newpin-input').value = '';
  $('#newpin-input').focus();
}

function renderNewPin() {
  $('#newpin-title').textContent = pinStep === 1
    ? (pinMode === 'setup' ? 'رمز جدید بساز' : 'رمز جدید را وارد کن')
    : 'رمز را دوباره وارد کن';
  $('#newpin-input').value = '';
  msg('#newpin-msg', '');
}

async function onNewPinOk() {
  const v = $('#newpin-input').value;
  if (!V.isValidPin(v)) return msg('#newpin-msg', 'رمز باید ۶ تا ۱۲ رقم باشد');
  if (pinStep === 1) {
    pinFirst = v;
    pinStep = 2;
    return renderNewPin();
  }
  if (v !== pinFirst) {
    pinStep = 1;
    pinFirst = '';
    renderNewPin();
    return msg('#newpin-msg', 'رمزها یکسان نیستند، دوباره بساز');
  }
  try {
    if (pinMode === 'setup') {
      const code = await V.beginSetup(v);
      showRecovery(code, enterMain, false);
    } else {
      await V.changePin(v);
      toast('رمز تغییر کرد');
      enterMain();
    }
  } catch (e) {
    msg('#newpin-msg', 'خطا در ذخیرهٔ رمز: ' + e.message);
  }
}

function showRecovery(code, onDone, cancellable) {
  recDone = onDone;
  recCancellable = cancellable;
  $('#rec-code-show').textContent = code;
  $('#rec-ack').checked = false;
  $('#rec-verify').value = '';
  $('#rec-cancel').hidden = !cancellable;
  msg('#rec-msg', '');
  show('v-recovery');
}

async function onRecOk() {
  if (!$('#rec-ack').checked) return msg('#rec-msg', 'لطفاً تیک «کد را ذخیره کردم» را بزن');
  try {
    if (await V.confirmRecovery($('#rec-verify').value)) {
      toast('کد بازیابی تأیید شد');
      recDone && recDone();
    } else {
      msg('#rec-msg', 'کد وارد شده با کد بالا یکی نیست');
    }
  } catch (e) {
    msg('#rec-msg', 'خطا: ' + e.message);
  }
}

function showUnlock(message = '') {
  $('#unlock-input').value = '';
  msg('#unlock-msg', message);
  show('v-unlock');
  V.hasBiometric().then(enabled=>{const b=$('#unlock-biometric');b.hidden=!enabled;}).catch(()=>{$('#unlock-biometric').hidden=true;});
  $('#unlock-input').focus();
}

async function onUnlock() {
  const pin = $('#unlock-input').value;
  if (!pin) return;
  $('#unlock-ok').disabled = true;
  try {
    const ok = await V.unlockWithPin(pin);
    if (ok) return enterMain();
    $('#unlock-input').value = '';
    msg('#unlock-msg', 'رمز اشتباه است');
  } catch (e) {
    if (e.message === 'throttled') {
      $('#unlock-input').value = '';
      msg('#unlock-msg', `چند بار اشتباه وارد شد. ${fmtNum(e.seconds)} ثانیهٔ دیگر امتحان کن`);
    } else {
      msg('#unlock-msg', 'خطا: ' + e.message);
    }
  } finally {
    $('#unlock-ok').disabled = false;
  }
}

async function onRecover() {
  const code = $('#recover-input').value;
  try {
    if (await V.unlockWithRecovery(code)) {
      $('#recover-input').value = '';
      msg('#recover-msg', '');
      showNewPin('change', true);
      return;
    }
    msg('#recover-msg', 'کد بازیابی اشتباه است');
  } catch (e) {
    msg('#recover-msg', 'خطا: ' + e.message);
  }
}

// ---------- لیست اصلی ----------

async function enterMain() {
  show('v-main');
  await reloadItems();
  families = await V.listFamilies();
  updateBrandLogo();
  renderDashboard();
}

async function reloadItems() {
  items = await V.listItems();
  render();
  if (!$('#v-main').hidden) renderDashboard();
}

function passesFilter(it) {
  if (filter === 'soon') return it.expiry && daysLeft(it.expiry) >= 0 && daysLeft(it.expiry) <= SOON_DAYS;
  if (filter === 'expired') return it.expiry && daysLeft(it.expiry) < 0;
  return true;
}

function render() {
  const list = items
    .filter((it) => it.kind !== 'home-payment' && it.kind !== 'lease-document')
    .filter(passesFilter)
    .sort((a, b) => {
      if (!a.expiry && !b.expiry) return (a.title || '').localeCompare(b.title || '');
      if (!a.expiry) return 1;
      if (!b.expiry) return -1;
      return a.expiry.localeCompare(b.expiry);
    });

  if ($('#list')) $('#list').innerHTML = list.map((it) => `
    <li><button class="item" data-id="${esc(it.id)}">
      <span>
        <span class="t">${esc(it.title)}</span>
        <div class="s">${esc(it.category || '')}</div>
      </span>
      ${badge(it.expiry)}
    </button></li>`).join('');
  if ($('#empty')) $('#empty').hidden = list.length > 0;

  const soon = items.filter((it) => it.expiry && daysLeft(it.expiry) <= SOON_DAYS).length;
  const banner = $('#banner');
  if (soon > 0) {
    banner.hidden = false;
    banner.className = 'banner warn';
    banner.textContent = `${fmtNum(soon)} مورد تا ${fmtNum(SOON_DAYS)} روز دیگر منقضی می‌شود یا منقضی شده است.`;
  } else {
    banner.hidden = true;
  }
}

// ---------- ویرایش مورد ----------

function openItem(it) {
  const dlg = $('#dlg-item');
  $('#item-heading').textContent = it ? 'ویرایش مورد' : 'مورد جدید';
  $('#f-title').value = it?.title || '';
  $('#f-cat').value = it?.category || CATEGORIES[0];
  $('#f-expiry').value = it?.expiry || '';
  $('#f-note').value = it?.note || '';
  $('#item-delete').hidden = !it;
  $('#item-form').dataset.id = it?.id || '';
  msg('#item-msg', '');
  dlg.showModal();
  $('#f-title').focus();
}

async function onItemSubmit(e) {
  e.preventDefault();
  const title = $('#f-title').value.trim();
  if (!title) return msg('#item-msg', 'عنوان را وارد کن');
  try {
    await V.saveItem({
      id: $('#item-form').dataset.id || undefined,
      title,
      category: $('#f-cat').value,
      expiry: $('#f-expiry').value || null,
      note: $('#f-note').value.trim(),
    });
    $('#dlg-item').close();
    await reloadItems();
    toast('ذخیره شد');
  } catch (err) {
    msg('#item-msg', 'خطا در ذخیره: ' + err.message);
  }
}

async function onItemDelete() {
  const id = $('#item-form').dataset.id;
  if (!id || !confirm('این مورد حذف شود؟')) return;
  await V.deleteItem(id);
  $('#dlg-item').close();
  await reloadItems();
  toast('حذف شد');
}

// ---------- اعضای خانواده و پروفایل مدارک ----------

async function reloadFamilies() {
  families = await V.listFamilies();
  updateBrandLogo();
  renderFamilies();
  const count=$('#family-count'); if(count) count.textContent=`${fmtNum(families.length)} نفر`;
}

function renderFamilies() {
  $('#family-list').innerHTML = families.map((p) => `
    <li><button class="item family-item" data-id="${esc(p.id)}">${p.photo ? `<img class="family-avatar" src="${p.photo}" alt="">` : `<span class="family-avatar family-avatar-empty">${esc((p.name||'?').slice(0,1))}</span>`}<span class="family-main"><span class="t">${esc(p.name)}</span><div class="s">${esc(p.relation || 'سایر')}</div></span><span class="family-open-label">مشاهده پروفایل ←</span></button></li>`).join('');
  $('#family-empty').hidden = families.length > 0;
}

async function openFamilyArea() {
  await reloadFamilies();
  $('#family-count').textContent = `${fmtNum(families.length)} نفر`;
  show('v-family');
}

async function openProfile(id) {
  currentFamily = families.find((p) => p.id === id) || (await V.listFamilies()).find((p) => p.id === id);
  if (!currentFamily) return toast('عضو موردنظر پیدا نشد');
  $('#profile-name').textContent = currentFamily.name;
  $('#profile-photo').hidden = !currentFamily.photo;
  if (currentFamily.photo) $('#profile-photo').src = currentFamily.photo;
  $('#profile-relation').textContent = 'نسبت: ' + (currentFamily.relation || 'سایر');
  $('#profile-note').textContent = currentFamily.note || 'یادداشتی ثبت نشده است.';
  await renderDocuments();
  show('v-profile');
}

async function renderDocuments() {
  const docs = await V.listDocuments(currentFamily.id);
  const fullDocs = await Promise.all(docs.map((d) => V.getDocument(d.id)));
  $('#document-list').innerHTML = fullDocs.filter(Boolean).map((d) => `
    <li class="document-card"><div class="document-card-head"><span class="document-type-pill">${esc(d.category || 'سایر')}</span><small>${fmtNum(Math.max(1, Math.round((d.size || 0) / 1024)))} کیلوبایت</small></div>${(d.type || '').startsWith('image/') ? `<img class="document-thumb" src="data:${esc(d.type)};base64,${d.data}" alt="تصویر ${esc(d.name)}">` : `<div class="document-file-icon">PDF / FILE</div>`}<strong>${esc(d.name)}</strong>${d.documentDate?`<small class="document-date-label">تاریخ مدرک: ${esc(jalaliInputFromISO(d.documentDate))}</small>`:''}<div class="document-card-actions"><button class="ghost small" data-open-doc="${esc(d.id)}">مشاهده</button><button class="ghost small" data-edit-doc="${esc(d.id)}">ویرایش</button><button class="ghost small" data-save-doc="${esc(d.id)}">ذخیره در گوشی</button><button class="ghost small" data-share-doc="${esc(d.id)}">اشتراک‌گذاری</button><button class="danger small" data-delete-doc="${esc(d.id)}">حذف</button></div></li>`).join('');
  $('#document-empty').hidden = docs.length > 0;
}

let pendingFamilyPhoto = '';
function openFamilyForm(person = null) {
  pendingFamilyPhoto = person?.photo || '';
  updateFamilyPhotoPreview();
  $('#family-heading').textContent = person ? 'ویرایش عضو خانواده' : 'افزودن عضو خانواده';
  $('#family-name').value = person?.name || '';
  $('#family-relation').value = person?.relation || 'سایر';
  $('#family-note').value = person?.note || '';
  $('#family-form').dataset.id = person?.id || '';
  $('#family-delete').hidden = !person;
  msg('#family-msg', '');
  $('#dlg-family').showModal();
}

async function onFamilySubmit(e) {
  e.preventDefault();
  try {
    const id = await V.saveFamily({ id: $('#family-form').dataset.id || undefined, name: $('#family-name').value.trim(), relation: $('#family-relation').value, note: $('#family-note').value.trim(), photo: pendingFamilyPhoto });
    $('#dlg-family').close();
    await reloadFamilies();
    if (currentFamily && currentFamily.id === id) await openProfile(id);
    toast('پروفایل ذخیره شد');
  } catch (err) { msg('#family-msg', err.message === 'name-required' ? 'نام شخص را وارد کن' : 'خطا در ذخیره: ' + err.message); }
}

async function onFamilyDelete() {
  const id = $('#family-form').dataset.id;
  if (!id || !confirm('با حذف این عضو، تمام مدارک داخل پروفایل او نیز حذف می‌شود. ادامه می‌دهی؟')) return;
  await V.deleteFamily(id);
  $('#dlg-family').close();
  currentFamily = null;
  await openFamilyArea();
  toast('پروفایل و مدارک آن حذف شد');
}

async function onDocumentSubmit(e) {
  e.preventDefault();
  const file = $('#document-file').files[0];
  if (!file) return msg('#document-msg', 'یک فایل انتخاب کن');
  try {
    const namedFile = new File([file], $('#document-title').value.trim() || file.name, { type: file.type });
    namedFile.category = $('#document-category').value;
    const jy=$('#document-jy').value.trim(),jm=$('#document-jm').value.trim(),jd=$('#document-jd').value.trim();
    const jalaliDate=[jy,jm,jd].some(Boolean);
    const documentDate=jalaliDate?parseJalaliInput(`${jy}/${jm}/${jd}`):null;
    if(jalaliDate&&!documentDate)return msg('#document-msg','تاریخ شمسی معتبر نیست؛ سال، ماه و روز را کامل وارد کن.');
    await V.saveDocument(currentFamily.id, namedFile, documentDate);
    $('#dlg-document').close();
    $('#document-form').reset();
    $('#document-image-preview-wrap').hidden = true;
    await renderDocuments();
    toast('مدرک به پروفایل اضافه شد');
  } catch (err) { msg('#document-msg', err.message === 'file-too-large' ? 'حجم فایل باید حداکثر ۱۵ مگابایت باشد' : 'خطا در ذخیره: ' + err.message); }
}

async function openStoredDocument(id) {
  const d = await V.getDocument(id);
  if (!d) return toast('فایل پیدا نشد');
  const bytes = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: d.type || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}


function updateFamilyPhotoPreview() {
  const img = $('#family-photo-preview');
  img.hidden = !pendingFamilyPhoto;
  if (pendingFamilyPhoto) img.src = pendingFamilyPhoto;
  $('#family-photo-remove').hidden = !pendingFamilyPhoto;
}
async function readImageAsDataUrl(file) {
  if (!file || !file.type.startsWith('image/')) throw new Error('image-required');
  if (file.size > 5 * 1024 * 1024) throw new Error('image-too-large');
  return await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
}
async function downloadStoredDocument(id) {
  const d = await V.getDocument(id); if (!d) return toast('فایل پیدا نشد');
  const bytes = Uint8Array.from(atob(d.data), c => c.charCodeAt(0));
  const blob = new Blob([bytes], {type:d.type || 'application/octet-stream'});
  const url = URL.createObjectURL(blob); const a = document.createElement('a');
  a.href=url; a.download=d.name || 'document'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000); toast('دانلود فایل آغاز شد');
}
async function shareStoredDocument(id) {
  try {
    const d = await V.getDocument(id);
    if (!d) return toast('فایل پیدا نشد');
    const bytes = Uint8Array.from(atob(d.data), c => c.charCodeAt(0));
    pendingShareFile = new File([bytes], d.name || 'document', {type:d.type || 'application/octet-stream'});
    pendingShareDocumentId = id;
    $('#share-document-msg').textContent = d.name || 'مدرک آماده ارسال است.';
    $('#dlg-share-document').showModal();
  } catch (err) {
    toast('آماده‌سازی فایل برای اشتراک‌گذاری انجام نشد.');
  }
}
async function confirmShareDocument() {
  if (!pendingShareFile) return toast('فایلی برای ارسال آماده نیست');
  const file = pendingShareFile;
  if (typeof navigator.share === 'function') {
    // فراخوانی Web Share در همان کلیک کاربر انجام می‌شود تا مجوز اشتراک‌گذاری اندروید از دست نرود.
    try {
      const sharePromise = navigator.share({files:[file], title:file.name, text:'مدرک پیوست‌شده از گنجینه'});
      $('#dlg-share-document').close();
      await sharePromise;
      toast('پنجره اشتراک‌گذاری باز شد؛ واتساپ، پیامک یا برنامه مقصد را انتخاب کن.');
    } catch (err) {
      if (err?.name !== 'AbortError') {
        const id=pendingShareDocumentId;
        if(id) await downloadStoredDocument(id);
        toast('مرورگر ارسال مستقیم فایل را نپذیرفت؛ فایل ذخیره شد تا از بخش پیوست پیام‌رسان انتخابش کنی.');
      }
    } finally { pendingShareFile = null; pendingShareDocumentId = null; }
  } else {
    const id=pendingShareDocumentId;
    $('#dlg-share-document').close();
    pendingShareFile = null; pendingShareDocumentId = null;
    if(id) await downloadStoredDocument(id);
    toast('این مرورگر اشتراک‌گذاری مستقیم فایل را پشتیبانی نمی‌کند؛ فایل در گوشی ذخیره شد.');
  }
}
async function editStoredDocument(id) {
  const d = await V.getDocument(id); if (!d) return;
  const name = prompt('عنوان مدرک را ویرایش کن:', d.name); if (name === null) return;
  const category = prompt('نوع مدرک را وارد کن:', d.category || 'سایر'); if (category === null) return;
  const date = prompt('تاریخ شمسی (سال/ماه/روز)؛ برای خالی گذاشتن پاک کن:', d.documentDate ? jalaliInputFromISO(d.documentDate) : ''); if (date === null) return;
  const isoDate = date.trim() ? parseJalaliInput(date) : null;
  if (date.trim() && !isoDate) return toast('تاریخ شمسی معتبر نیست؛ نمونه: ۱۴۰۵/۰۱/۰۱');
  await V.updateDocumentMeta(id, name, category, isoDate); await renderDocuments(); toast('مشخصات مدرک ویرایش شد');
}

async function openLeaseDocs(){const docs=items.filter(x=>x.kind==='lease-document');$('#lease-list').innerHTML=docs.map(d=>`<div class="home-record"><div><strong>${esc(d.title)}</strong><small>${esc(d.fileName||'مدرک')}</small></div><div class="home-record-actions"><button class="ghost small" data-lease-open="${esc(d.id)}">بازکردن</button><button class="danger small" data-lease-delete="${esc(d.id)}">حذف</button></div></div>`).join('');$('#dlg-lease-docs').showModal();}
async function saveLeaseDoc(){const f=$('#lease-file').files[0];if(!f)return toast('فایل قرارداد را انتخاب کن');if(f.size>15*1024*1024)return toast('حجم فایل حداکثر ۱۵ مگابایت است');const data=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(f);});await V.saveItem({kind:'lease-document',title:$('#lease-title').value.trim()||f.name,category:'مدارک اجاره',fileName:f.name,fileType:f.type,fileData:data});await reloadItems();$('#lease-title').value='';$('#lease-file').value='';await openLeaseDocs();toast('مدرک اجاره ذخیره شد');}
async function openHomeFile(id){const x=items.find(r=>r.id===id);if(!x?.fileData)return;const bytes=Uint8Array.from(atob(x.fileData),c=>c.charCodeAt(0));const blob=new Blob([bytes],{type:x.fileType||'application/octet-stream'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.target='_blank';a.rel='noopener';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);}

// ---------- تنظیمات و پشتیبان ----------

function openSettings() {
  msg('#settings-msg', '');
  $('#dlg-settings').showModal();
}

async function exportBackup() {
  const text = await V.exportBackup();
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const date = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `ganjineh-backup-${date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  msg('#settings-msg', 'فایل پشتیبان ساخته شد. آن را در جای امنی نگه دار.');
}

async function importFromFile(file, { fromWelcome }) {
  if (!file) return;
  if (!confirm('همهٔ اطلاعات فعلی این دستگاه با محتوای پشتیبان جایگزین می‌شود. ادامه می‌دهی؟')) return;
  try {
    const text = await file.text();
    await V.importBackup(text);
    $('#dlg-settings').close();
    showUnlock('پشتیبان بازیابی شد. با رمز یا کد بازیابی همان پشتیبان وارد شو.');
  } catch (e) {
    const m = e.message === 'bad-file' ? 'فایل پشتیبان معتبر نیست' : 'خطا در بازیابی: ' + e.message;
    if (fromWelcome) showWelcome(m); else msg('#settings-msg', m);
  }
}

// ---------- راه‌اندازی ----------

function bind() {
  $('#btn-new').onclick = () => showNewPin('setup', false);
  $('#btn-import-welcome').onclick = () => $('#file-welcome').click();
  $('#file-welcome').onchange = (e) => { importFromFile(e.target.files[0], { fromWelcome: true }); e.target.value = ''; };
  $('#newpin-ok').onclick = onNewPinOk;
  $('#newpin-cancel').onclick = () => { if (pinMode === 'change') enterMain(); else showWelcome(); };
  $('#rec-ok').onclick = onRecOk;
  $('#rec-cancel').onclick = () => { V.cancelStage(); enterMain(); };
  $('#unlock-ok').onclick = onUnlock;
  $('#unlock-biometric').onclick = async () => { const b=$('#unlock-biometric');b.disabled=true;try{await V.unlockWithBiometric();await enterMain();}catch(e){const m=e.message==='biometric-prf-unsupported'?'اثر انگشت این دستگاه از روش امن موردنیاز مرورگر پشتیبانی نمی‌کند.':e.message==='biometric-unavailable'?'ورود زیست‌سنجی روی این مرورگر یا دستگاه در دسترس نیست.':'احراز هویت اثر انگشت انجام نشد؛ با رمز وارد شو.';msg('#unlock-msg',m);}finally{b.disabled=false;} };
  $('#btn-forgot').onclick = () => { msg('#recover-msg', ''); show('v-recover'); };
  $('#recover-ok').onclick = onRecover;
  $('#recover-back').onclick = () => showUnlock();

  $('#btn-add').onclick = () => openItem(null);
  $('#btn-family').onclick = openFamilyArea;
  $('#cal-prev').onclick=()=>{const p=jalaliParts(calendarDate);let y=p.year,m=p.month-1;if(m<1){m=12;y--;}calendarDate=findJalaliMonthStart(y,m,calendarDate);renderCalendar();};
  $('#cal-next').onclick=()=>{const p=jalaliParts(calendarDate);let y=p.year,m=p.month+1;if(m>12){m=1;y++;}calendarDate=findJalaliMonthStart(y,m,calendarDate);renderCalendar();};
  $('#cal-today').onclick=()=>{calendarDate=new Date();renderCalendar();};
  $('#calendar-days').onclick=(e)=>{const b=e.target.closest('[data-date]');if(!b)return;const d=dayOf(b.dataset.date),key=jalaliKey(d),holiday=OFFICIAL_HOLIDAYS_1405[key];$('#calendar-event').textContent=`${new Intl.DateTimeFormat('fa-IR-u-ca-persian',{weekday:'long',day:'numeric',month:'long'}).format(d)}${holiday?' · تعطیل رسمی: '+holiday:''}${d.getDay()===5?' · جمعه':''}`;};
  $('#convert-gregorian').addEventListener('input',updateDateConverter);$('#convert-gregorian').addEventListener('change',updateDateConverter);
  $('#convert-to-greg').onclick=convertJalaliToGregorian;
  for(const id of ['#convert-jy','#convert-jm','#convert-jd']) $(id).addEventListener('input',e=>{e.target.value=toLatin(e.target.value).replace(/\\D/g,'').slice(0,id.endsWith('jy')?4:2);});
  $('#home-payment-amount').addEventListener('input',e=>{const el=e.target;const pos=el.selectionStart;const before=el.value.slice(0,pos);const formatted=formatThousands(el.value);el.value=formatted;try{el.setSelectionRange(formatted.length,formatted.length);}catch(_){}});
  $('#home-months').onclick=(e)=>{const b=e.target.closest('[data-home-month]');if(!b)return;selectedHomeMonth=b.dataset.homeMonth;renderHomeMonthDialog();$('#dlg-home-month').showModal();};
  $('#home-month-close').onclick=()=>$('#dlg-home-month').close();$('#home-add-payment').onclick=()=>openHomePayment();$('#home-payment-form').onsubmit=saveHomePayment;$('#home-payment-cancel').onclick=()=>$('#dlg-home-payment').close();
  $('#home-month-records').onclick=async(e)=>{const edit=e.target.closest('[data-home-edit]'),del=e.target.closest('[data-home-delete]'),file=e.target.closest('[data-home-file]');if(edit)openHomePayment(items.find(x=>x.id===edit.dataset.homeEdit));if(file)openHomeFile(file.dataset.homeFile);if(del&&confirm('این پرداخت حذف شود؟')){await V.deleteItem(del.dataset.homeDelete);await reloadItems();renderHomeMonthDialog();}};
  $('#home-lease-docs').onclick=openLeaseDocs;$('#lease-close').onclick=()=>$('#dlg-lease-docs').close();$('#lease-save').onclick=saveLeaseDoc;
  $('#lease-list').onclick=async(e)=>{const open=e.target.closest('[data-lease-open]'),del=e.target.closest('[data-lease-delete]');if(open)openHomeFile(open.dataset.leaseOpen);if(del&&confirm('مدرک حذف شود؟')){await V.deleteItem(del.dataset.leaseDelete);await reloadItems();await openLeaseDocs();}};
  $('#family-back').onclick = enterMain;
  $('#family-add').onclick = () => openFamilyForm();
  $('#family-list').onclick = (e) => { const b = e.target.closest('.family-item'); if (b) openProfile(b.dataset.id); };
  $('#profile-back').onclick = openFamilyArea;
  $('#profile-edit').onclick = () => openFamilyForm(currentFamily);
  $('#family-form').onsubmit = onFamilySubmit;
  $('#family-gallery').onclick = () => $('#family-photo-gallery-input').click();
  $('#family-camera').onclick = () => $('#family-photo-camera-input').click();
  $('#family-photo-remove').onclick = () => { pendingFamilyPhoto = ''; updateFamilyPhotoPreview(); };
  for (const selector of ['#family-photo-gallery-input','#family-photo-camera-input']) $(selector).onchange = async (e) => { try { pendingFamilyPhoto = await readImageAsDataUrl(e.target.files[0]); updateFamilyPhotoPreview(); } catch(err) { toast(err.message === 'image-too-large' ? 'حجم عکس باید کمتر از ۵ مگابایت باشد' : 'فایل تصویر معتبر نیست'); } e.target.value=''; };
  $('#family-cancel').onclick = () => $('#dlg-family').close();
  $('#family-delete').onclick = onFamilyDelete;
  $('#document-add').onclick = () => { $('#document-form').reset(); const todayJ=jalaliParts(new Date());$('#document-jy').value=todayJ.year;$('#document-jm').value=String(todayJ.month).padStart(2,'0');$('#document-jd').value=String(todayJ.day).padStart(2,'0'); msg('#document-msg', ''); $('#dlg-document').showModal(); };
  $('#document-form').onsubmit = onDocumentSubmit;
  for(const id of ['#document-jy','#document-jm','#document-jd']) $(id).addEventListener('input',e=>{e.target.value=toLatin(e.target.value).replace(/\D/g,'').slice(0,id.endsWith('jy')?4:2);});
  $('#document-file').onchange = async (e) => { const f=e.target.files[0]; const wrap=$('#document-image-preview-wrap'); if (f && f.type.startsWith('image/')) { const u=URL.createObjectURL(f); $('#document-image-preview').src=u; wrap.hidden=false; } else wrap.hidden=true; };
  $('#document-cancel').onclick = () => $('#dlg-document').close();
  $('#share-document-confirm').onclick = confirmShareDocument;
  $('#share-document-cancel').onclick = () => { pendingShareFile=null; pendingShareDocumentId=null; $('#dlg-share-document').close(); };
  $('#document-list').onclick = async (e) => {
    const open = e.target.closest('[data-open-doc]');
    const del = e.target.closest('[data-delete-doc]');
    if (open) await openStoredDocument(open.dataset.openDoc);
    const save = e.target.closest('[data-save-doc]'); if (save) await downloadStoredDocument(save.dataset.saveDoc);
    const share = e.target.closest('[data-share-doc]'); if (share) await shareStoredDocument(share.dataset.shareDoc);
    const edit = e.target.closest('[data-edit-doc]'); if (edit) await editStoredDocument(edit.dataset.editDoc);
    if (del && confirm('این مدرک حذف شود؟')) { await V.deleteDocument(del.dataset.deleteDoc); await renderDocuments(); toast('مدرک حذف شد'); }
  };
  $('#btn-settings').onclick = openSettings;
  $('#btn-lock').onclick = () => { V.lock(); items = []; showUnlock(); };

  $('#item-form').onsubmit = onItemSubmit;
  $('#item-cancel').onclick = () => $('#dlg-item').close();
  $('#item-delete').onclick = onItemDelete;

  $('#st-close').onclick = () => $('#dlg-settings').close();
  $('#st-install').onclick = async () => {
    if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone) {
      $('#install-status').textContent='گنجینه روی صفحه گوشی نصب شده است.'; return;
    }
    if (deferredInstallPrompt) {
      deferredInstallPrompt.prompt();
      const choice=await deferredInstallPrompt.userChoice;
      $('#install-status').textContent=choice?.outcome==='accepted'?'نصب برنامه تأیید شد.':'نصب لغو شد؛ هر زمان خواستی دوباره تلاش کن.';
      deferredInstallPrompt=null;
    } else {
      $('#install-status').textContent='در Chrome: منوی سه‌نقطه مرورگر را باز کن و «Install app» یا «Add to Home screen» را انتخاب کن. سایت باید با HTTPS باز شده باشد.';
    }
  };
  $('#st-pin').onclick = () => { $('#dlg-settings').close(); showNewPin('change', true); };
  $('#st-biometric').onclick = async () => {try{await V.enableBiometric();toast('ورود زیست‌سنجی این دستگاه فعال شد');$('#dlg-settings').close();}catch(e){const m=e.message==='biometric-prf-unsupported'?'این دستگاه/مرورگر از قابلیت امن لازم برای ورود اثر انگشت پشتیبانی نمی‌کند.':'فعال‌سازی اثر انگشت انجام نشد؛ مطمئن شو قفل صفحه و اثر انگشت گوشی فعال است و سایت با HTTPS باز شده.';msg('#settings-msg',m);}};
  $('#st-rec').onclick = async () => {
    try {
      const code = await V.beginRecoveryRegen();
      $('#dlg-settings').close();
      showRecovery(code, enterMain, true);
    } catch (e) { msg('#settings-msg', 'خطا: ' + e.message); }
  };
  $('#st-export').onclick = () => exportBackup().catch((e) => msg('#settings-msg', 'خطا: ' + e.message));
  $('#st-import').onclick = () => $('#file-import').click();
  $('#file-import').onchange = (e) => { importFromFile(e.target.files[0], { fromWelcome: false }); e.target.value = ''; };

  // قفل خودکار بعد از یک دقیقه پنهان بودن برنامه
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (V.isUnlocked() && hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS) {
      V.lock(); items = []; showUnlock('برای امنیت قفل شد.');
    }
  });
}

function registerSW() {
  window.addEventListener('beforeinstallprompt', (event) => { event.preventDefault(); deferredInstallPrompt=event; $('#install-status').textContent='گنجینه آماده نصب است؛ دکمه نصب را بزن.'; });
  window.addEventListener('appinstalled', () => { deferredInstallPrompt=null; const status=$('#install-status'); if(status) status.textContent='گنجینه با موفقیت نصب شد.'; });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function boot() {
  mountKeypads();
  const sel = document.querySelector('#f-cat');
  sel.innerHTML = CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join('');
  bind();
  $('#convert-gregorian').value=isoLocal(new Date());
  updateDateConverter();
  registerSW();
  if (await V.hasVault()) showUnlock();
  else showWelcome();
}

boot();
