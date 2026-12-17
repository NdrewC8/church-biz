// 로그인·가입·비밀번호. 비밀번호는 Firebase Auth 가 해시로 보관하고, 앱/DB 어디에도 평문으로 남기지 않는다.
import { auth, fa, fs, C, ref, col, phoneToEmail } from "./fb.js";
import { S } from "./store.js";
import { API_BASE, PRIVACY_VERSION } from "./config.js";
import { digits, nowIso } from "./util.js";

const MSG = {
  "auth/invalid-credential": "전화번호 또는 비밀번호가 맞지 않아요",
  "auth/wrong-password": "전화번호 또는 비밀번호가 맞지 않아요",
  "auth/user-not-found": "전화번호 또는 비밀번호가 맞지 않아요",
  "auth/invalid-email": "전화번호를 확인해 주세요",
  "auth/email-already-in-use": "이미 가입된 전화번호예요. 로그인해 주세요",
  "auth/weak-password": "비밀번호는 8자 이상, 영문과 숫자를 섞어 주세요",
  "auth/too-many-requests": "시도가 너무 많아요. 잠시 후 다시 시도해 주세요",
  "auth/network-request-failed": "인터넷 연결을 확인해 주세요",
  "auth/requires-recent-login": "보안을 위해 비밀번호를 다시 입력해 주세요",
  "auth/user-disabled": "이용이 정지된 계정이에요. 운영자에게 문의해 주세요",
  "permission-denied": "권한이 없어요",
  "biz/blocked": "이용이 제한된 번호예요. 오픈채팅으로 운영자에게 문의해 주세요",
};
export const authMsg = (e) => MSG[e?.code] || e?.message || "오류가 발생했어요";

export function checkPassword(pw) {
  if (!pw || pw.length < 8) return "비밀번호는 8자 이상이어야 해요";
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return "비밀번호에 영문과 숫자를 함께 넣어 주세요";
  if (/^(.)\1+$/.test(pw)) return "같은 글자만 반복할 수 없어요";
  return "";
}

// v1에서 옮긴 6자 미만 비밀번호(예: 1111)는 Firebase 최소 길이 때문에 이 접두어를 붙여 저장했다.
// (tools/migrate_v1_to_v2.py 의 LEGACY_PREFIX 와 같아야 함. 이런 회원은 로그인 직후 변경이 강제된다)
const LEGACY_PREFIX = "v1-legacy:";
const BAD_PW = ["auth/invalid-credential", "auth/wrong-password", "auth/invalid-login-credentials"];
async function withLegacyRetry(pw, fn) {
  try { return await fn(pw); }
  catch (e) {
    if (pw.length < 6 && BAD_PW.includes(e.code)) return fn(LEGACY_PREFIX + pw);
    throw e;
  }
}

export async function login(phone, pw, keep) {
  await fa.setPersistence(auth, keep ? fa.browserLocalPersistence : fa.browserSessionPersistence);
  const email = phoneToEmail(digits(phone));
  return withLegacyRetry(pw, (p) => fa.signInWithEmailAndPassword(auth, email, p));
}

export async function join({ name, phone, pw, church, role, no, marketing }) {
  const d = digits(phone);
  await fa.setPersistence(auth, fa.browserLocalPersistence);
  const cred = await fa.createUserWithEmailAndPassword(auth, phoneToEmail(d), pw);
  try {
    await createProfile(cred.user.uid, { name, phone: d, church, role, no, marketing });
  } catch (e) {
    // 이용 정지된 번호면 규칙이 프로필 생성을 막는다 → 방금 만든 로그인 계정도 지워 흔적을 남기지 않음
    if (e?.code === "permission-denied") {
      await fa.deleteUser(cred.user).catch(() => {});
      throw Object.assign(new Error("blocked"), { code: "biz/blocked" });
    }
    throw e;
  }
  return cred.user;
}

// 프로필 문서 생성 (가입 중 네트워크가 끊겨 프로필만 빠진 경우에도 다시 호출)
export async function createProfile(uid, { name, phone: d, church, role, no, marketing }) {
  const now = nowIso();
  await fs.setDoc(ref(C.members, uid), {
    name, phone: d, church, role, no: no || "", approved: true /* 가입 즉시 이용. false = 관리자 이용 정지 */, likes: [],
    consent: { terms: now, privacy: PRIVACY_VERSION, privacyAt: now, age14: true, marketing: !!marketing },
    createdAt: now, updatedAt: now,
  });
  // 관리자 앱 내 알림 (전화번호는 넣지 않음)
  await fs.addDoc(col(C.notifs), {
    type: "new_member", uid, name, church, role, createdAt: now, read: false,
  }).catch(() => {});
  // 관리자 텔레그램 알림 (서버가 없거나 실패해도 가입은 완료)
  api("/api/notify/signup", {}).catch(() => {});
}

export const logout = () => fa.signOut(auth);

async function reauth(pw) {
  const u = auth.currentUser;
  await withLegacyRetry(pw, (p) => fa.reauthenticateWithCredential(u, fa.EmailAuthProvider.credential(u.email, p)));
}

export async function changePassword(oldPw, newPw) {
  await reauth(oldPw);
  await fa.updatePassword(auth.currentUser, newPw);
  if (S.member?.mustChangePw) {
    await fs.updateDoc(ref(C.members, auth.currentUser.uid), { mustChangePw: false, updatedAt: nowIso() });
  }
}

// 회원탈퇴: 내 사업체·구인글·사진 → 프로필 → 로그인 계정 순서로 삭제
export async function withdraw(pw, cleanup) {
  await reauth(pw);
  await cleanup();
  await fs.deleteDoc(ref(C.members, auth.currentUser.uid));
  await fa.deleteUser(auth.currentUser);
}

// 서버 API 호출 (Firebase 로그인 토큰을 같이 보냄)
export async function api(path, body, method = "POST") {
  const u = auth.currentUser;
  if (!u) throw new Error("login_required");
  const token = await u.getIdToken();
  const res = await fetch(API_BASE + path, {
    method,
    headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(body || {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || "server_error"); e.status = res.status; e.data = data; throw e; }
  return data;
}
