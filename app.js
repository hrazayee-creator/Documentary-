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

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toLatin = (s) => String(s || '').replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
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
}

async function reloadItems() {
  items = await V.listItems();
  render();
}

function passesFilter(it) {
  if (filter === 'soon') return it.expiry && daysLeft(it.expiry) >= 0 && daysLeft(it.expiry) <= SOON_DAYS;
  if (filter === 'expired') return it.expiry && daysLeft(it.expiry) < 0;
  return true;
}

function render() {
  const q = query.trim().toLowerCase();
  const list = items
    .filter(passesFilter)
    .filter((it) => !q || (it.title || '').toLowerCase().includes(q) || (it.note || '').toLowerCase().includes(q))
    .sort((a, b) => {
      if (!a.expiry && !b.expiry) return (a.title || '').localeCompare(b.title || '');
      if (!a.expiry) return 1;
      if (!b.expiry) return -1;
      return a.expiry.localeCompare(b.expiry);
    });

  $('#list').innerHTML = list.map((it) => `
    <li><button class="item" data-id="${esc(it.id)}">
      <span>
        <span class="t">${esc(it.title)}</span>
        <div class="s">${esc(it.category || '')}</div>
      </span>
      ${badge(it.expiry)}
    </button></li>`).join('');
  $('#empty').hidden = list.length > 0;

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
  renderFamilies();
}

function renderFamilies() {
  $('#family-list').innerHTML = families.map((p) => `
    <li><button class="item family-item" data-id="${esc(p.id)}">${p.photo ? `<img class="family-avatar" src="${p.photo}" alt="">` : `<span class="family-avatar family-avatar-empty">${esc((p.name||'?').slice(0,1))}</span>`}<span class="family-main"><span class="t">${esc(p.name)}</span><div class="s">${esc(p.relation || 'سایر')}</div></span><span class="badge ok">مشاهده پروفایل ←</span></button></li>`).join('');
  $('#family-empty').hidden = families.length > 0;
}

async function openFamilyArea() {
  await reloadFamilies();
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
    <li class="document-card"><div class="document-card-head"><span class="document-type-pill">${esc(d.category || 'سایر')}</span><small>${fmtNum(Math.max(1, Math.round((d.size || 0) / 1024)))} کیلوبایت</small></div>${(d.type || '').startsWith('image/') ? `<img class="document-thumb" src="data:${esc(d.type)};base64,${d.data}" alt="تصویر ${esc(d.name)}">` : `<div class="document-file-icon">PDF / FILE</div>`}<strong>${esc(d.name)}</strong><div class="document-card-actions"><button class="ghost small" data-open-doc="${esc(d.id)}">مشاهده</button><button class="ghost small" data-edit-doc="${esc(d.id)}">ویرایش</button><button class="ghost small" data-save-doc="${esc(d.id)}">ذخیره در گوشی</button><button class="ghost small" data-share-doc="${esc(d.id)}">اشتراک‌گذاری</button><button class="danger small" data-delete-doc="${esc(d.id)}">حذف</button></div></li>`).join('');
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
    await V.saveDocument(currentFamily.id, namedFile);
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
  const d = await V.getDocument(id); if (!d) return toast('فایل پیدا نشد');
  const bytes = Uint8Array.from(atob(d.data), c => c.charCodeAt(0));
  const file = new File([bytes], d.name || 'document', {type:d.type || 'application/octet-stream'});
  if (navigator.canShare && navigator.canShare({files:[file]})) { await navigator.share({files:[file], title:d.name}); }
  else { await downloadStoredDocument(id); toast('اشتراک‌گذاری فایل در این مرورگر پشتیبانی نمی‌شود؛ فایل ذخیره شد'); }
}
async function editStoredDocument(id) {
  const d = await V.getDocument(id); if (!d) return;
  const name = prompt('عنوان مدرک را ویرایش کن:', d.name); if (name === null) return;
  const category = prompt('نوع مدرک را وارد کن:', d.category || 'سایر'); if (category === null) return;
  await V.updateDocumentMeta(id, name, category); await renderDocuments(); toast('مشخصات مدرک ویرایش شد');
}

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
  $('#btn-forgot').onclick = () => { msg('#recover-msg', ''); show('v-recover'); };
  $('#recover-ok').onclick = onRecover;
  $('#recover-back').onclick = () => showUnlock();

  $('#btn-add').onclick = () => openItem(null);
  $('#btn-family').onclick = openFamilyArea;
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
  $('#document-add').onclick = () => { $('#document-form').reset(); msg('#document-msg', ''); $('#dlg-document').showModal(); };
  $('#document-form').onsubmit = onDocumentSubmit;
  $('#document-file').onchange = async (e) => { const f=e.target.files[0]; const wrap=$('#document-image-preview-wrap'); if (f && f.type.startsWith('image/')) { const u=URL.createObjectURL(f); $('#document-image-preview').src=u; wrap.hidden=false; } else wrap.hidden=true; };
  $('#document-cancel').onclick = () => $('#dlg-document').close();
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
  $('#search').oninput = (e) => { query = e.target.value; render(); };
  $('#chips').onclick = (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    filter = b.dataset.f;
    for (const c of $$('.chip')) c.classList.toggle('on', c === b);
    render();
  };
  $('#list').onclick = (e) => {
    const b = e.target.closest('.item');
    if (!b) return;
    openItem(items.find((i) => i.id === b.dataset.id));
  };

  $('#item-form').onsubmit = onItemSubmit;
  $('#item-cancel').onclick = () => $('#dlg-item').close();
  $('#item-delete').onclick = onItemDelete;

  $('#st-close').onclick = () => $('#dlg-settings').close();
  $('#st-pin').onclick = () => { $('#dlg-settings').close(); showNewPin('change', true); };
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
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

async function boot() {
  mountKeypads();
  const sel = document.querySelector('#f-cat');
  sel.innerHTML = CATEGORIES.map((c) => `<option>${esc(c)}</option>`).join('');
  bind();
  registerSW();
  if (await V.hasVault()) showUnlock();
  else showWelcome();
}

boot();
