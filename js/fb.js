// Firebase 모듈 SDK (매매주와 같은 v10.12.0, 빌드 없이 CDN ES 모듈)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider, deleteUser,
  setPersistence, browserLocalPersistence, browserSessionPersistence,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  getFirestore, connectFirestoreEmulator, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, writeBatch, arrayUnion, arrayRemove, limit, deleteField,
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { FIREBASE_CONFIG, LOGIN_DOMAIN } from "./config.js";

export const app = initializeApp(FIREBASE_CONFIG);
export const auth = getAuth(app);
// 오프라인 영구 캐시는 쓰지 않는다: 공용 기기에 다른 회원 연락처가 남지 않도록 메모리 캐시만 사용
export const db = getFirestore(app);

// 개발용: localhost 에서 ?emu=1 로 열면 Firebase 에뮬레이터에 연결 (운영 데이터 안 건드림)
if (["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("emu")) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

export const fa = {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider, deleteUser,
  setPersistence, browserLocalPersistence, browserSessionPersistence,
};
export const fs = {
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, writeBatch, arrayUnion, arrayRemove, limit, deleteField,
};

export const C = {
  admins: "biz_admins",
  members: "biz_members",
  biz: "biz_businesses",
  jobs: "biz_jobs",
  notices: "biz_notices",
  media: "biz_media",
  notifs: "biz_notifications",
  chatQ: "biz_chat_questions",
  chatQA: "biz_chat_qa",
  blocked: "biz_blocked", // 이용 정지된 휴대폰 번호
  reqs: "biz_contact_requests", // 구직 글에 사업체 회원이 보낸 연락 요청
  apps: "biz_applications",     // 구인 글에 회원이 보낸 지원서
  config: "biz_config", // shop(쇼핑 링크), shop_status(서버 점검 결과), app_logos(지도 앱 로고)
};

export const phoneToEmail = (digits) => `${digits}@${LOGIN_DOMAIN}`;
export const col = (name) => collection(db, name);
export const ref = (name, id) => doc(db, name, id);
