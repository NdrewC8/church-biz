// 공통 도우미. 사용자 입력은 화면에 넣기 전에 반드시 esc() 를 거친다 (v1의 XSS 문제 해결).

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
export const nl2br = (v) => esc(v).replace(/\n/g, "<br>");

// http(s) 주소만 링크로 허용
export function safeUrl(u) {
  const s = String(u || "").trim();
  if (!s || /\s/.test(s)) return ""; // 띄어쓰기가 있으면 주소가 아님 (브라우저는 이런 주소도 통과시킴)
  const withProto = /^https?:\/\//i.test(s) ? s : "https://" + s;
  try {
    const url = new URL(withProto);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    // 도메인은 점이 있어야 하고(예: naver.com), 깨진 글자(%)가 없어야 함. 한글 도메인은 xn-- 로 바뀌어 통과
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(url.hostname)) return "";
    return url.href;
  } catch { return ""; }
}

// 입력 오류: 틀린 칸에 빨간 테두리를 두르고 그 칸으로 이동, 문구는 버튼 위 오류 영역에 표시
export function fieldError(root, sel, msg, errEl) {
  root.querySelectorAll("[aria-invalid=true]").forEach((x) => x.removeAttribute("aria-invalid"));
  const el = sel ? root.querySelector(sel) : null;
  if (el) {
    el.setAttribute("aria-invalid", "true");
    el.addEventListener("input", () => el.removeAttribute("aria-invalid"), { once: true });
    el.addEventListener("change", () => el.removeAttribute("aria-invalid"), { once: true });
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }
  if (errEl) errEl.textContent = msg;
  return false;
}
// 로고(서버가 받아 넣거나 관리자가 올린 data URL)만 허용
export const okLogo = (s) => (/^data:image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/=]+$/i.test(s || "") ? s : "");
export const safeImg = (u) => (/^data:image\/(jpeg|png|webp|gif);base64,/.test(u || "") ? u : "");

export const digits = (v) => String(v || "").replace(/\D/g, "");
export function formatPhone(v) {
  const d = digits(v).slice(0, 11);
  if (d.startsWith("02")) {
    if (d.length <= 2) return d;
    if (d.length <= 5) return `${d.slice(0, 2)}-${d.slice(2)}`;
    if (d.length <= 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
    return `${d.slice(0, 2)}-${d.slice(2, 6)}-${d.slice(6, 10)}`;
  }
  if (d.length <= 3) return d;
  if (d.length <= 7) return `${d.slice(0, 3)}-${d.slice(3)}`;
  if (d.length <= 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
}
export const isMobile = (v) => /^01[016789]\d{7,8}$/.test(digits(v));
export const telHref = (v) => "tel:" + digits(v);

export const nowIso = () => new Date().toISOString();
export function fmtDate(iso, withTime = false) {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const p = (n) => String(n).padStart(2, "0");
  const s = `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`;
  return withTime ? `${s} ${p(d.getHours())}:${p(d.getMinutes())}` : s;
}
export function ago(iso) {
  const t = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(t)) return "";
  if (t < 60) return "방금";
  if (t < 3600) return `${Math.floor(t / 60)}분 전`;
  if (t < 86400) return `${Math.floor(t / 3600)}시간 전`;
  if (t < 86400 * 7) return `${Math.floor(t / 86400)}일 전`;
  return fmtDate(iso);
}

// 한글 정렬
export const koSort = (a, b) => String(a || "").localeCompare(String(b || ""), "ko");

// ── 토스트 ─────────────────────────────
let toastTimer;
export function toast(msg, ms = 2200) {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), ms);
}

// ── 시트(모달) ─────────────────────────
// 뒤로가기 버튼으로 닫히도록 history 에 한 단계 쌓는다.
const sheetStack = [];
export function openSheet(html, { title = "", onClose, wide = false } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "sheet-wrap";
  wrap.innerHTML = `
    <div class="sheet-bg" data-close></div>
    <section class="sheet${wide ? " wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="sheet-hd">
        <h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="닫기">${ICON.close}</button>
      </header>
      <div class="sheet-bd">${html}</div>
    </section>`;
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add("on"));
  const entry = { wrap, onClose };
  sheetStack.push(entry);
  history.pushState({ sheet: sheetStack.length }, "");
  wrap.addEventListener("click", (e) => { if (e.target.closest("[data-close]")) history.back(); });
  const first = wrap.querySelector("input,select,textarea,button:not([data-close])");
  if (first && !matchMedia("(pointer:coarse)").matches) first.focus();
  return wrap.querySelector(".sheet-bd");
}
export function closeTopSheet() {
  const entry = sheetStack.pop();
  if (!entry) return false;
  entry.wrap.classList.remove("on");
  setTimeout(() => entry.wrap.remove(), 220);
  entry.onClose?.();
  return true;
}
// 시트는 뒤로가기(history.back)로 닫는다. back 은 비동기라, 닫은 뒤 화면을 옮기려면 반환된 Promise 를 기다릴 것
export const closeSheet = () => new Promise((res) => {
  if (!sheetStack.length) return res();
  addEventListener("popstate", () => setTimeout(res, 0), { once: true });
  history.back();
});
export const sheetOpen = () => sheetStack.length > 0;

export function confirmBox(msg, { ok = "확인", danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const bd = openSheet(`
      <p class="confirm-msg">${nl2br(msg)}</p>
      <div class="btn-row">
        <button class="btn ghost" data-no>취소</button>
        <button class="btn ${danger ? "danger" : "primary"}" data-yes>${esc(ok)}</button>
      </div>`, { title: "확인", onClose: () => { if (!done) resolve(false); } });
    bd.querySelector("[data-yes]").onclick = () => { done = true; resolve(true); closeSheet(); };
    bd.querySelector("[data-no]").onclick = () => closeSheet();
  });
}

export function promptBox(msg, { placeholder = "", type = "text", ok = "확인" } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const bd = openSheet(`
      <p class="confirm-msg">${nl2br(msg)}</p>
      <input class="input" type="${type}" placeholder="${esc(placeholder)}" data-in autocomplete="off">
      <div class="btn-row">
        <button class="btn ghost" data-no>취소</button>
        <button class="btn primary" data-yes>${esc(ok)}</button>
      </div>`, { title: "확인", onClose: () => { if (!done) resolve(null); } });
    const inp = bd.querySelector("[data-in]");
    inp.focus();
    const yes = () => { done = true; resolve(inp.value); closeSheet(); };
    bd.querySelector("[data-yes]").onclick = yes;
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") yes(); });
    bd.querySelector("[data-no]").onclick = () => closeSheet();
  });
}

// ── 이미지 축소 (v1은 5MB 원본을 그대로 저장 → 문서 1MB 한도 문제) ──
export function resizeImage(file, maxSide = 1280, quality = 0.78) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) return reject(new Error("이미지 파일이 아니에요"));
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      let q = quality, out = c.toDataURL("image/jpeg", q);
      while (out.length > 380000 && q > 0.4) { q -= 0.1; out = c.toDataURL("image/jpeg", q); }
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("이미지를 읽지 못했어요")); };
    img.src = url;
  });
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function downloadText(filename, text, mime = "application/json") {
  const blob = new Blob([text], { type: mime + ";charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ── 공유 ──
// 실제 주소(beloved-biz.kr)에서 열면 그 주소로, 로컬·미리보기에서 열면 지금 주소로 링크를 만든다
export function appUrl(hash = "") {
  // ?v=2: 옛 v1 서비스워커가 남은 폰에서도 캐시된 v1 첫 화면 대신 새 화면을 받게 함
  const base = /(^|\.)beloved-biz\.kr$/.test(location.hostname) ? "https://beloved-biz.kr/?v=2" : location.origin + location.pathname;
  return base + (hash ? "#" + hash : "");
}
// 휴대폰: 공유창(카톡 등) → 실패하면 복사. PC: 바로 복사하고 알려 줌
export async function shareLink({ title, text, url }) {
  const mobile = matchMedia("(pointer: coarse)").matches;
  if (mobile && navigator.share) {
    try { await navigator.share({ title, text, url }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); toast("링크를 복사했어요. 카톡 등에 붙여 넣어 주세요"); return; } catch {}
  try {
    const ta = document.createElement("textarea");
    ta.value = url; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;opacity:0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove();
    if (ok) return toast("링크를 복사했어요. 카톡 등에 붙여 넣어 주세요");
  } catch {}
  window.prompt("아래 주소를 복사해 주세요", url);
}

export const ICON = {
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1112 0v5l1.5 2h-15zM10 20a2 2 0 004 0"/></svg>',
  list: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v4H4zM14 15h6v4h-6z"/></svg>',
  jobs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6z"/></svg>',
  search: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg>',
  share: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>',
  heart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/></svg>',
  phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a1 1 0 01-1 1A16 16 0 014 5a1 1 0 011-1z"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6-5.5-6-11a6 6 0 1112 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  chat: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  install: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  textsize: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19l5-14 5 14M5 14h6M15 19l3-8 3 8M16 16.5h4"/></svg>',
};
