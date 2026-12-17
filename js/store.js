// 앱 상태와 Firestore 읽기/쓰기. 문서 단위로 저장한다 (v1처럼 전체 덮어쓰기 하지 않음).
import { auth, db, fs, C, col, ref } from "./fb.js";
import { nowIso, digits } from "./util.js";
import { JOB_DAYS, SHOP_LINKS } from "./config.js";

export const S = {
  authUser: null,     // Firebase Auth 사용자
  member: null,       // biz_members/{uid}
  isAdmin: false,
  ready: false,
  biz: [],
  jobs: [],
  notices: [],
  members: [],        // 관리자만
  notifs: [],         // 관리자만
  chatQs: [],         // 관리자만
  reqIn: [],          // 내 구직 글에 받은 연락 요청
  shop: null,         // biz_config/shop (관리자가 저장한 쇼핑 링크)
  shopStatus: null,   // biz_config/shop_status (관리자만)
  appLogos: null,     // biz_config/app_logos (지도 앱 로고: naver·kakao·tmap)
  reqOut: [],
  appIn: [],          // 내 구인 글에 받은 지원
  appOut: [],         // 내가 보낸 지원         // 내가 보낸 연락 요청
};

const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
let emitQueued = false;
export function emit() {
  if (emitQueued) return;
  emitQueued = true;
  queueMicrotask(() => { emitQueued = false; listeners.forEach((fn) => fn(S)); });
}

let unsubs = [];
function stopAll() { unsubs.forEach((u) => u()); unsubs = []; }

const snapList = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

export async function loadSession(user) {
  stopAll();
  S.authUser = user;
  S.member = null;
  S.isAdmin = false;
  S.jobsReady = false;
  S.biz = S.jobs = S.notices = S.members = S.notifs = S.chatQs = S.reqIn = S.reqOut = S.appIn = S.appOut = [];
  S.shop = S.shopStatus = S.appLogos = null;
  if (!user) { S.ready = true; emit(); return; }

  const [mSnap, aSnap] = await Promise.all([
    fs.getDoc(ref(C.members, user.uid)),
    fs.getDoc(ref(C.admins, user.uid)).catch(() => null),
  ]);
  S.member = mSnap.exists() ? { id: mSnap.id, ...mSnap.data() } : null;
  S.isAdmin = !!aSnap?.exists();

  let contentOn = false;
  const startContent = () => { if (!contentOn) { contentOn = true; subscribeContent(); } };
  unsubs.push(fs.onSnapshot(ref(C.members, user.uid), (s) => {
    S.member = s.exists() ? { id: s.id, ...s.data() } : null;
    // 가입 직후: 로그인 계정이 먼저 생기고 프로필은 조금 뒤에 생긴다 → 프로필이 생기면 그때 목록 구독 시작
    if (S.member) startContent();
    emit();
  }));
  if (S.member || S.isAdmin) startContent();
  if (S.isAdmin) subscribeAdmin();
  S.ready = true;
  emit();
}

function subscribeContent() {
  const err = (e) => console.warn("구독 오류", e.code || e);
  // 회원은 연결된 사업체만 받는다(미연결 업체는 규칙상 관리자·본인만 읽기 가능). 관리자는 전체
  const bizQ = S.isAdmin ? col(C.biz) : fs.query(col(C.biz), fs.where("ownerUid", "!=", null));
  unsubs.push(fs.onSnapshot(bizQ, (s) => { S.biz = snapList(s); emit(); }, err));
  const me = myUid();
  unsubs.push(fs.onSnapshot(fs.query(col(C.reqs), fs.where("seekerUid", "==", me)), (s) => { S.reqIn = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(fs.query(col(C.reqs), fs.where("fromUid", "==", me)), (s) => { S.reqOut = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(fs.query(col(C.apps), fs.where("ownerUid", "==", me)), (s) => { S.appIn = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(fs.query(col(C.apps), fs.where("fromUid", "==", me)), (s) => { S.appOut = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(col(C.jobs), (s) => { S.jobs = snapList(s); S.jobsReady = true; emit(); }, err));
  unsubs.push(fs.onSnapshot(col(C.notices), (s) => { S.notices = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(ref(C.config, "shop"), (s) => { S.shop = s.exists() ? s.data() : null; emit(); }, err));
  unsubs.push(fs.onSnapshot(ref(C.config, "app_logos"), (s) => { S.appLogos = s.exists() ? s.data() : null; emit(); }, err));
}

function subscribeAdmin() {
  const err = (e) => console.warn("관리자 구독 오류", e.code || e);
  unsubs.push(fs.onSnapshot(col(C.members), (s) => { S.members = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(fs.query(col(C.notifs), fs.where("read", "==", false)),
    (s) => { S.notifs = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(col(C.chatQ), (s) => { S.chatQs = snapList(s); emit(); }, err));
  unsubs.push(fs.onSnapshot(ref(C.config, "shop_status"), (s) => { S.shopStatus = s.exists() ? s.data() : null; emit(); }, err));
}

// ── 권한 ───────────────────────────────
export const isMember = () => !!(S.member || S.isAdmin);
// 가입하면 바로 이용 가능. approved === false 는 관리자가 이용을 정지한 회원
export const isActive = () => S.isAdmin || S.member?.approved === true;
export const myUid = () => S.authUser?.uid;

// ── 선택자 ─────────────────────────────
export const linkedBiz = () => S.biz.filter((b) => b.ownerUid);
// 추천 업소는 관리자 계정 소유지만 '내 사업체'가 아니다(탈퇴 시 삭제·구인 글 대상에서 제외)
export const myBiz = () => S.biz.filter((b) => b.ownerUid && b.ownerUid === myUid() && !b.recommended);
export const bizById = (id) => S.biz.find((b) => b.id === id);
export const jobExpired = (j) => j.expiresAt && new Date(j.expiresAt).getTime() < Date.now();
export const activeJobs = () => S.jobs.filter((j) => !jobExpired(j));
export const likes = () => S.member?.likes || [];

// ── 미디어 (이미지·첨부) ────────────────
const mediaCache = new Map();
export async function getMedia(id) {
  if (!id) return null;
  if (mediaCache.has(id)) return mediaCache.get(id);
  const p = fs.getDoc(ref(C.media, id)).then((s) => (s.exists() ? s.data() : null)).catch(() => null);
  mediaCache.set(id, p);
  return p;
}
export async function putMedia(dataUrl, meta = {}) {
  const r = await fs.addDoc(col(C.media), { ownerUid: myUid(), data: dataUrl, ...meta, createdAt: nowIso() });
  mediaCache.set(r.id, Promise.resolve({ data: dataUrl, ...meta }));
  return r.id;
}
export async function deleteMedia(ids = []) {
  await Promise.all(ids.map((id) => fs.deleteDoc(ref(C.media, id)).catch(() => {})));
}

// ── 회원 ───────────────────────────────
export async function updateMyProfile(fields) {
  await fs.updateDoc(ref(C.members, myUid()), { ...fields, updatedAt: nowIso() });
}
export async function toggleLike(bizId) {
  const on = likes().includes(bizId);
  await fs.updateDoc(ref(C.members, myUid()), {
    likes: on ? fs.arrayRemove(bizId) : fs.arrayUnion(bizId), updatedAt: nowIso(),
  });
  return !on;
}

// ── 사업체 ─────────────────────────────
export async function saveBiz(id, data) {
  const m = S.member || {};
  const base = { ...data, updatedAt: nowIso() };
  if (id) {
    await fs.updateDoc(ref(C.biz, id), base);
    return id;
  }
  const r = await fs.addDoc(col(C.biz), {
    ...base, ownerUid: myUid(), ownerName: m.name || "", ownerChurch: m.church || "",
    ownerRole: m.role || "", createdAt: nowIso(),
  });
  return r.id;
}
// 관리자: 사업체 소유자를 회원에게 넘김(추천 업소·미연결 업체를 실제 사장님 계정으로)
export async function transferBiz(b, m) {
  await fs.updateDoc(ref(C.biz, b.id), {
    ownerUid: m.id, ownerName: m.name || "", ownerChurch: m.church || "", ownerRole: m.role || "",
    recommended: false, recommendBy: fs.deleteField(), claimPhone: null, updatedAt: nowIso(),
  });
}
export async function deleteBiz(b) {
  await fs.deleteDoc(ref(C.biz, b.id));
  deleteMedia(b.images || []);
  // 이 사업체로 올린 구인글도 함께 정리
  const related = S.jobs.filter((j) => j.bizId === b.id);
  await Promise.all(related.map((j) => fs.deleteDoc(ref(C.jobs, j.id)).catch(() => {})));
}

// 가입 시 미리 등록된(관리자 업로드) 사업체를 내 계정에 연결
export async function findClaimable() {
  const phone = S.member?.phone;
  if (!phone) return [];
  const s = await fs.getDocs(fs.query(col(C.biz), fs.where("claimPhone", "==", phone), fs.where("ownerUid", "==", null)));
  return snapList(s);
}
export async function claimBiz(list) {
  const m = S.member;
  for (const b of list) {
    await fs.updateDoc(ref(C.biz, b.id), {
      ownerUid: myUid(), ownerName: m.name, ownerChurch: m.church, ownerRole: m.role,
      claimPhone: null, updatedAt: nowIso(),
    });
  }
}

// ── 구인구직 ───────────────────────────
// 구직 글 작성자 이름은 저장할 때부터 가린다(김○○). 화면에서만 가리면 개발자 도구로 보인다
export const maskName = (n) => { const c = Array.from((n || "").trim()); return (c[0] || "회") + "○".repeat(Math.max(1, c.length - 1)); };
export async function saveJob(id, data) {
  const m = S.member || {};
  const authorName = data.kind === "seek" ? maskName(m.name) : m.name || "관리자";
  if (id) {
    // v1 시절 구직 글에 있던 연락처 칸은 수정할 때 지운다(지금은 연락 요청 방식)
    const upd = { ...data, updatedAt: nowIso(), contactPhone: fs.deleteField() };
    if (data.kind === "seek") upd.authorName = authorName;
    await fs.updateDoc(ref(C.jobs, id), upd); return id;
  }
  const now = Date.now();
  const r = await fs.addDoc(col(C.jobs), {
    ...data, ownerUid: myUid(), authorName, authorChurch: m.church || "",
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + JOB_DAYS * 86400000).toISOString(),
  });
  return r.id;
}
export const deleteJob = (id) => fs.deleteDoc(ref(C.jobs, id));

// ── 구직 연락 요청 ─────────────────────
// 사업체 회원이 구직 글에 연락을 요청 → 구직자 마이페이지에 알림. 요청자 이름·사업체·번호가 구직자에게 전달된다
export async function sendContactRequest(job, biz, message) {
  const m = S.member;
  await fs.setDoc(ref(C.reqs, `${job.id}_${myUid()}`), {
    jobId: job.id, jobTitle: job.title, seekerUid: job.ownerUid, bizId: biz.id, bizName: biz.name,
    fromUid: myUid(), fromName: m.name, fromRole: m.role || "", fromChurch: m.church || "", fromPhone: m.phone,
    message: (message || "").slice(0, 300), read: false, createdAt: nowIso(),
  });
}
export async function markReqsRead() {
  const unread = S.reqIn.filter((r) => !r.read);
  if (!unread.length) return;
  const b = fs.writeBatch(db);
  unread.forEach((r) => b.update(ref(C.reqs, r.id), { read: true }));
  await b.commit().catch(() => {});
}
export const deleteReq = (id) => fs.deleteDoc(ref(C.reqs, id));

// ── 구인 지원 ──────────────────────────
// 회원이 구인 글에 지원 → 사장님 마이페이지에 알림. 지원자 이름·교회·번호와 소개가 사장님에게 전달된다
export async function sendApplication(job, biz, { intro, career, avail, seekJob }) {
  const m = S.member;
  const d = {
    jobId: job.id, jobTitle: job.title, ownerUid: job.ownerUid, bizId: job.bizId, bizName: (biz?.name || "사업체").slice(0, 60),
    fromUid: myUid(), fromName: m.name, fromRole: m.role || "", fromChurch: m.church || "", fromPhone: m.phone,
    intro: intro.slice(0, 500), career: (career || "").slice(0, 500), avail: (avail || "").slice(0, 200),
    read: false, createdAt: nowIso(),
  };
  if (seekJob) { d.seekJobId = seekJob.id; d.seekJobTitle = seekJob.title; }
  await fs.setDoc(ref(C.apps, `${job.id}_${myUid()}`), d);
}
export async function markAppsRead() {
  const unread = S.appIn.filter((r) => !r.read);
  if (!unread.length) return;
  const b = fs.writeBatch(db);
  unread.forEach((r) => b.update(ref(C.apps, r.id), { read: true }));
  await b.commit().catch(() => {});
}
export const deleteApp = (id) => fs.deleteDoc(ref(C.apps, id));

// ── 제휴 쇼핑 링크 ─────────────────────
export const shopLinks = () => (S.shop?.links?.length ? S.shop.links : SHOP_LINKS);
// 지도 앱 로고: key = naver | kakao | tmap, logo = data URL 또는 null(지우기 → 다음 점검 때 서버가 다시 받음)
export const saveAppLogo = (key, logo) =>
  fs.setDoc(ref(C.config, "app_logos"), { [key]: logo || fs.deleteField(), updatedAt: nowIso() }, { merge: true });
export const saveShop = (links) =>
  fs.setDoc(ref(C.config, "shop"), { links, updatedAt: nowIso(), updatedBy: S.member?.name || "관리자" });

// ── 공지 ───────────────────────────────
export async function saveNotice(id, data) {
  if (id) { await fs.updateDoc(ref(C.notices, id), { ...data, updatedAt: nowIso() }); return id; }
  const r = await fs.addDoc(col(C.notices), { ...data, author: S.member?.name || "관리자", createdAt: nowIso() });
  return r.id;
}
export async function deleteNotice(n) {
  await fs.deleteDoc(ref(C.notices, n.id));
  deleteMedia([...(n.images || []), ...(n.files || []).map((f) => f.id)]);
}

// ── 관리자 ─────────────────────────────
// 이용 정지/해제: 회원 문서 상태 + 정지 번호 목록(탈퇴 후 같은 번호로 재가입 방지)
export async function setBlocked(m, blocked) {
  const b = fs.writeBatch(db);
  b.update(ref(C.members, m.id), { approved: !blocked, updatedAt: nowIso() });
  if (blocked) b.set(ref(C.blocked, m.phone), { name: m.name || "", at: nowIso() });
  else b.delete(ref(C.blocked, m.phone));
  await b.commit();
}
export async function markNotifsRead() {
  if (!S.notifs.length) return;
  const b = fs.writeBatch(db);
  S.notifs.forEach((n) => b.update(ref(C.notifs, n.id), { read: true }));
  await b.commit().catch(() => {});
}
export async function answerChatQ(q, answer, saveAsFaq) {
  await fs.updateDoc(ref(C.chatQ, q.id), { answer, status: "answered", answeredAt: nowIso() });
  if (saveAsFaq) await fs.setDoc(ref(C.chatQA, q.id), { q: q.q, a: answer, createdAt: nowIso() });
}
export const dismissChatQ = (q) => fs.updateDoc(ref(C.chatQ, q.id), { status: "dismissed" });

// CSV 업로드: 사업체를 "미연결" 상태로 미리 등록. 같은 휴대폰 번호로 가입하면 자동 연결 안내.
export async function importBizRows(rows) {
  let n = 0;
  for (let i = 0; i < rows.length; i += 400) {
    const b = fs.writeBatch(db);
    rows.slice(i, i + 400).forEach((r) => {
      const owner = S.members.find((m) => m.phone === digits(r.mobile));
      b.set(fs.doc(col(C.biz)), {
        name: r.name, cat: r.cat, addr: r.addr || "", desc: r.desc || "", web: r.web || "",
        mobile: digits(r.mobile), mobilePublic: true, bizPhone: digits(r.bizPhone), kw: [], images: [],
        ownerUid: owner ? owner.id : null,
        ownerName: owner ? owner.name : r.ownerName || "",
        ownerChurch: owner ? owner.church : r.church || "",
        ownerRole: owner ? owner.role : r.role || "",
        claimPhone: owner ? null : digits(r.mobile) || null,
        createdAt: nowIso(), updatedAt: nowIso(),
      });
      n++;
    });
    await b.commit();
  }
  return n;
}

export async function exportAll() {
  const names = [C.members, C.biz, C.jobs, C.notices, C.chatQA];
  const out = { app: "biznet", version: 2, exportedAt: nowIso() };
  for (const n of names) out[n] = snapList(await fs.getDocs(col(n)));
  return out;
}
