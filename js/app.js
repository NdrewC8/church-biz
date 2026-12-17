// Biz-net v2 진입점
import { auth, fa } from "./fb.js";
import { S, onChange, loadSession, isMember, isActive } from "./store.js";
import { parse, onRoute, go } from "./router.js";
import { $, esc, toast, closeTopSheet, sheetOpen, shareLink, appUrl, ICON } from "./util.js";
import { ListView, DetailView } from "./views/biz.js";
import { NoticeView } from "./views/notices.js";
import { JobsView } from "./views/jobs.js";
import { MyView, gateHtml, bindGate, openChangePw } from "./views/my.js";
import { AdminView } from "./views/admin.js";
import { initChat, setChatVisible } from "./chat.js";

const TABS = [
  { name: "notice", label: "공지", icon: ICON.bell, view: NoticeView, gated: true },
  { name: "list", label: "업체", icon: ICON.list, view: ListView, gated: true },
  { name: "jobs", label: "구인구직", icon: ICON.jobs, view: JobsView, gated: true },
  { name: "my", label: "마이", icon: ICON.user, view: MyView },
  { name: "admin", label: "관리", icon: ICON.shield, view: AdminView, admin: true },
];
const SWIPE_ORDER = ["notice", "list", "jobs", "my"];

const view = $("#view");
let current = { name: null, id: null, view: null, gate: false };
let lastTabIdx = 1;

// ── 탭바 ───────────────────────────────
function renderTabbar() {
  const r = parse();
  const active = r.name === "biz" ? "list" : r.name;
  const pending = S.isAdmin ? S.notifs.length + S.chatQs.filter((q) => q.status === "open").length : 0;
  const newReqs = S.reqIn.filter((r) => !r.read).length + S.appIn.filter((r) => !r.read).length; // 새 연락 요청 + 새 지원
  $("#tabbar").innerHTML = TABS.filter((t) => !t.admin || S.isAdmin).map((t) => `
    <button class="tab" data-tab="${t.name}" ${active === t.name ? 'aria-current="page"' : ""}>
      ${t.icon}<span>${t.label}</span>${t.admin && pending ? `<span class="badge">${pending}</span>` : ""}${t.name === "my" && newReqs ? `<span class="badge">${newReqs}</span>` : ""}
    </button>`).join("");
}
$("#tabbar").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]"); if (!b) return;
  const r = parse();
  if (r.name === b.dataset.tab) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  go(b.dataset.tab, { replace: r.name !== "biz" });
});

// ── 화면 전환 ──────────────────────────
function show(r, force = false) {
  if (!S.ready) return;
  if (r.name === "admin" && !S.isAdmin) return go("list", { replace: true });
  const tab = TABS.find((t) => t.name === r.name);
  const gate = (tab?.gated || r.name === "biz") && !isMember();
  const active = isActive(); // 가입 완료·이용 정지 시 글쓰기 버튼 등 머리글이 바뀌므로 다시 그림
  if (!force && current.name === r.name && current.id === r.id && current.gate === gate && current.active === active) return current.view?.update?.();

  const idx = SWIPE_ORDER.indexOf(r.name === "biz" ? "list" : r.name);
  const dir = r.name === "biz" ? "r" : idx >= 0 && idx < lastTabIdx ? "l" : "r";
  if (idx >= 0) lastTabIdx = idx;

  current = { name: r.name, id: r.id, view: null, gate, active };
  view.className = "";
  void view.offsetWidth;
  view.classList.add("view-enter-" + dir);
  window.scrollTo(0, 0);

  if (gate) {
    view.innerHTML = gateHtml(S.authUser ? "가입 정보를 먼저 완성해 주세요" : "회원 전용 서비스예요");
    if (S.authUser) {
      view.querySelector(".btn-row").innerHTML = `<button class="btn primary" data-go-my>마이페이지로</button>`;
      view.querySelector("[data-go-my]").onclick = () => go("my");
    } else {
      bindGate(view);
    }
  } else if (r.name === "biz") {
    current.view = DetailView; DetailView.mount(view, r.id);
  } else {
    current.view = tab.view; tab.view.mount(view, r.id);
  }
  renderTabbar();
  setChatVisible(isMember() && r.name !== "admin");
}

onRoute((r) => show(r));
onChange(() => {
  renderTabbar();
  const r = parse();
  show(r);
});

// ── 뒤로가기: 열린 시트부터 닫기 ─────────
window.addEventListener("popstate", () => {
  if (document.querySelector(".viewer")) return;
  if (sheetOpen()) closeTopSheet();
});

// ── 탭 스와이프 (상세·시트·가로 스크롤 영역 제외) ──
let sx = 0, sy = 0, swipeOk = false;
document.addEventListener("touchstart", (e) => {
  const t = e.touches[0]; sx = t.clientX; sy = t.clientY;
  swipeOk = !sheetOpen() && !e.target.closest(".tabbar,.chips,.gallery,.slider,.table-wrap,input,textarea,select,.viewer") && parse().name !== "biz";
}, { passive: true });
document.addEventListener("touchend", (e) => {
  if (!swipeOk) return;
  const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
  if (Math.abs(dx) < 70 || Math.abs(dy) > Math.abs(dx) * 0.6) return;
  const i = SWIPE_ORDER.indexOf(parse().name);
  if (i < 0) return;
  const next = SWIPE_ORDER[i + (dx < 0 ? 1 : -1)];
  if (next) go(next, { replace: true });
}, { passive: true });

// ── 앱 설치 (매매주 방식) ──────────────
let deferredPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredPrompt = e; });
$("#installBtn").addEventListener("click", async () => {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return go("notice");
  if (deferredPrompt) { deferredPrompt.prompt(); await deferredPrompt.userChoice; deferredPrompt = null; return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const { openSheet } = await import("./util.js");
  openSheet(ios
    ? `<ol class="stack"><li>Safari 아래쪽 <b>공유 버튼(□↑)</b>을 누르세요</li><li><b>'홈 화면에 추가'</b>를 누르세요</li><li>오른쪽 위 <b>'추가'</b>를 누르면 끝!</li></ol>`
    : `<ol class="stack"><li>브라우저 오른쪽 위 <b>⋮ 메뉴</b>를 누르세요</li><li><b>'앱 설치'</b> 또는 <b>'홈 화면에 추가'</b>를 누르세요</li></ol>`,
    { title: "홈 화면에 앱 설치" });
});

// ── 공유 · 글자 크기 ───────────────────
$("#shareBtn").innerHTML = ICON.share;
$("#shareBtn").onclick = () => shareLink({ title: "사랑하는교회 Biz-net", text: "사랑하는교회 성도 비즈니스 네트워크", url: appUrl() });
const fontBtn = $("#fontBtn");
fontBtn.innerHTML = ICON.textsize;
const applyFont = (on) => {
  document.documentElement.classList.toggle("fs-lg", on);
  fontBtn.setAttribute("aria-pressed", on);
  fontBtn.setAttribute("aria-label", on ? "글자 보통으로" : "글자 크게");
};
applyFont(localStorage.getItem("biz_fs") === "lg");
fontBtn.onclick = () => {
  const on = !document.documentElement.classList.contains("fs-lg");
  localStorage.setItem("biz_fs", on ? "lg" : "md"); applyFont(on); toast(on ? "글자를 크게 했어요" : "글자를 보통으로 했어요");
};

// ── 로그인 상태 ────────────────────────
let mustPwShown = false;
fa.onAuthStateChanged(auth, async (user) => {
  try { await loadSession(user); }
  catch (e) { console.error(e); toast("데이터를 불러오지 못했어요. 인터넷 연결을 확인해 주세요", 4000); S.ready = true; }
  if (!location.hash) go(user ? "notice" : "list", { replace: true });
  show(parse(), true);
  if (user) initChat();
  if (S.member?.mustChangePw && !mustPwShown) { mustPwShown = true; setTimeout(() => openChangePw(true), 600); }
});

// ── 서비스워커 ─────────────────────────
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}
