// 업체 목록 · 상세 · 등록/수정
import { S, linkedBiz, bizById, myUid, isActive, likes, toggleLike, getMedia, putMedia, deleteMedia, saveBiz, deleteBiz, emit } from "../store.js";
import { CATS, CAT_MAP, CHURCHES, churchName } from "../config.js";
import {
  $, $$, esc, nl2br, safeUrl, safeImg, formatPhone, digits, telHref, isMobile, koSort, toast, openSheet, closeSheet,
  confirmBox, resizeImage, shareLink, appUrl, fieldError, ICON, okLogo,
} from "../util.js";
import { go } from "../router.js";

const F = { q: "", cat: "", church: "", sort: "name", likedOnly: false };
let catsOpen = false; // 업종 칸: 처음엔 2줄(7개 + 더보기)만
const CAT_FOLD = 7;
// 업종 칸(4열 타일): 이모지 위, 이름 아래. "비즈니스/전문서비스"처럼 긴 이름은 / 뒤에서 줄바꿈
function catTiles() {
  const all = [{ key: "", emoji: "🗂️", label: "전체" }, ...CATS.map((c) => ({ key: c.key, emoji: c.emoji, label: c.key }))];
  const selIdx = all.findIndex((c) => c.key === F.cat);
  const open = catsOpen || selIdx >= CAT_FOLD;
  const shown = open ? all : all.slice(0, CAT_FOLD);
  return shown.map((c) => `<button class="cat-tile" data-cat="${esc(c.key)}" aria-pressed="${F.cat === c.key}">
      <span class="ce" aria-hidden="true">${c.emoji}</span><span class="cl">${esc(c.label).replace("/", "/<wbr>")}</span></button>`).join("")
    + `<button class="cat-tile more" data-more aria-expanded="${open}"><span class="ce" aria-hidden="true">${open ? "▴" : "▾"}</span><span class="cl">${open ? "접기" : "더보기"}</span></button>`;
}

const catOf = (b) => CAT_MAP[b.cat] || CAT_MAP["기타"]; // 목록에 없는 업종(예전 지교회 등)은 기타
// 교회가 직접 운영하는 곳(추천인 칸에 '운영'이 들어 있음, 예: 사랑하는교회 운영)
const churchRun = (b) => b.recommended && /운영/.test(b.recommendBy || "");
// 전화 버튼 이름: 휴양관은 예약 전화
const callLabel = (b) => (CAT_MAP[b.cat]?.key === "휴양관" ? "예약 전화" : "매장 전화");
const ownerLine = (b) =>
  b.recommended ? (churchRun(b) ? `⛪ ${(b.recommendBy || "").trim().replace(/\s*추천$/, "")}` : `⭐ ${(b.recommendBy || "운영자").split(/\s*,\s*/).join("·")} 추천`)
  : [churchName(b.ownerChurch), b.ownerName, b.ownerRole].filter(Boolean).join(" ");

function matches(b) {
  if (F.cat && catOf(b).key !== F.cat) return false;
  if (F.church && !((!b.recommended && b.ownerChurch === F.church) || (b.addr || "").includes(F.church))) return false;
  if (F.likedOnly && !likes().includes(b.id)) return false;
  if (F.q) {
    const q = F.q.toLowerCase();
    const blob = [b.name, b.recommended ? b.recommendBy : b.ownerName, b.cat, b.addr, b.desc, b.recommended ? "" : b.ownerChurch, ...(b.kw || [])].join(" ").toLowerCase();
    if (!q.split(/\s+/).every((t) => blob.includes(t))) return false;
  }
  return true;
}

export function bizCard(b) {
  const c = catOf(b);
  const liked = likes().includes(b.id);
  const thumb = safeImg(b.thumb);
  return `
  <article class="card biz-card" data-biz="${esc(b.id)}" tabindex="0" role="button" aria-label="${esc(b.name)} 상세 보기">
    <div class="biz-thumb" style="background:${c.color}1a">${thumb ? `<img src="${thumb}" alt="" loading="lazy">` : c.emoji}</div>
    <div class="biz-main">
      <span class="cat-badge" style="background:${c.color}">${esc(c.key)}</span>
      <div class="biz-name">${esc(b.name)}</div>
      ${ownerLine(b) ? `<div class="biz-owner${b.recommended ? " rec" : ""}">${esc(ownerLine(b))}</div>` : ""}
      ${b.addr ? `<div class="biz-addr">📍 ${esc(b.addr)}</div>` : ""}
      ${b.desc ? `<div class="biz-desc">${esc(b.desc)}</div>` : ""}
    </div>
    <button class="like-btn${liked ? " on" : ""}" data-like="${esc(b.id)}" aria-label="찜하기" aria-pressed="${liked}">${ICON.heart}</button>
  </article>`;
}

export function bindBizCards(root) {
  root.addEventListener("click", async (e) => {
    const lb = e.target.closest("[data-like]");
    if (lb) {
      e.stopPropagation();
      try { const on = await toggleLike(lb.dataset.like); toast(on ? "찜 목록에 담았어요" : "찜을 해제했어요"); }
      catch { toast("저장하지 못했어요"); }
      return;
    }
    const card = e.target.closest("[data-biz]");
    if (card) go("biz/" + card.dataset.biz);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-biz]")) go("biz/" + e.target.dataset.biz);
  });
}

// ── 목록 ───────────────────────────────
export const ListView = {
  mount(el) {
    el.innerHTML = `
      <h1 class="h1">성도 사업체 ${isActive() ? `<button class="btn sm primary" id="addBiz">${ICON.plus} 등록</button>` : ""}</h1>
      <div class="search">${ICON.search}<input class="input" id="q" type="search" placeholder="업체명, 성도명, 지역, 키워드" value="${esc(F.q)}" aria-label="검색"></div>
      <div class="cat-grid" id="cats" role="group" aria-label="업종">${catTiles()}</div>
      <div class="filter-row">
        <select class="select" id="church" aria-label="교회">
          <option value="">전체 교회</option>
          ${CHURCHES.map((c) => `<option value="${esc(c)}" ${F.church === c ? "selected" : ""}>${esc(churchName(c))}</option>`).join("")}
        </select>
        <select class="select" id="sort" aria-label="정렬">
          <option value="name" ${F.sort === "name" ? "selected" : ""}>이름순</option>
          <option value="new" ${F.sort === "new" ? "selected" : ""}>최근 등록순</option>
        </select>
        <button class="chip" id="liked" aria-pressed="${F.likedOnly}">❤️ 찜</button>
      </div>
      <div class="count" id="count" aria-live="polite"></div>
      <div class="biz-list" id="list"></div>`;
    const rerender = () => this.update();
    $("#q", el).addEventListener("input", (e) => { F.q = e.target.value.trim(); rerender(); });
    $("#cats", el).addEventListener("click", (e) => {
      if (e.target.closest("[data-more]")) { catsOpen = !catsOpen; $("#cats", el).innerHTML = catTiles(); return; }
      const b = e.target.closest("[data-cat]"); if (!b) return;
      F.cat = b.dataset.cat;
      $$("[data-cat]", el).forEach((x) => x.setAttribute("aria-pressed", x.dataset.cat === F.cat));
      rerender();
    });
    $("#church", el).onchange = (e) => { F.church = e.target.value; rerender(); };
    $("#sort", el).onchange = (e) => { F.sort = e.target.value; rerender(); };
    $("#liked", el).onclick = (e) => { F.likedOnly = !F.likedOnly; e.currentTarget.setAttribute("aria-pressed", F.likedOnly); rerender(); };
    $("#addBiz", el)?.addEventListener("click", () => openBizForm());
    bindBizCards($("#list", el));
    this.el = el;
    this.update();
  },
  update() {
    const el = this.el; if (!el) return;
    let list = linkedBiz().filter(matches);
    list.sort(F.sort === "new" ? (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) : (a, b) => koSort(a.name, b.name));
    $("#count", el).textContent = `${list.length}곳`;
    $("#list", el).innerHTML = list.length
      ? list.map(bizCard).join("")
      : (S.biz.length || !S.ready ? `<div class="empty">조건에 맞는 사업체가 없어요</div>` : `<div class="skel"></div><div class="skel"></div>`);
  },
};

// ── 상세 ───────────────────────────────
// 지도 앱 아이콘: 서버가 받아 둔 실제 로고(biz_config/app_logos), 없으면 이모지
const mapIc = (key, emoji) => {
  const l = okLogo(S.appLogos?.[key]);
  return l ? `<img class="mlogo" src="${l}" alt="" data-emoji="${emoji}">` : `${emoji} `;
};
function mapSheet(addr) {
  const q = encodeURIComponent(addr);
  const sh = openSheet(`
    <div class="menu card">
      <a href="https://map.naver.com/p/search/${q}" target="_blank" rel="noopener noreferrer"><span class="ml">${mapIc("naver", "🟢")}네이버 지도</span> <span>›</span></a>
      <a href="https://map.kakao.com/link/search/${q}" target="_blank" rel="noopener noreferrer"><span class="ml">${mapIc("kakao", "🟡")}카카오맵</span> <span>›</span></a>
      <a href="tmap://search?name=${q}"><span class="ml">${mapIc("tmap", "🔵")}티맵</span> <span>›</span></a>
      <button data-copy>📋 주소 복사 <span>›</span></button>
    </div>`, { title: "지도 앱 선택" });
  // 로고 그림이 깨지면 이모지로(CSP 상 onerror 속성은 못 씀)
  sh.addEventListener("error", (e) => { const i = e.target.closest?.("img.mlogo"); if (i) i.replaceWith(i.dataset.emoji + " "); }, true);
  sh.querySelector("[data-copy]").onclick = async () => {
      try { await navigator.clipboard.writeText(addr); toast("주소를 복사했어요"); } catch { window.prompt("주소", addr); }
    };
}

export function openViewer(src) {
  const v = document.createElement("div");
  v.className = "viewer";
  v.innerHTML = `<img src="${safeImg(src)}" alt="확대 이미지"><button class="icon-btn" aria-label="닫기">${ICON.close}</button>`;
  document.body.appendChild(v);
  history.pushState({ viewer: 1 }, "");
  const close = () => { v.remove(); window.removeEventListener("popstate", close); };
  window.addEventListener("popstate", close);
  v.onclick = () => history.back();
}

export const DetailView = {
  mount(el, id) {
    this.el = el; this.id = id;
    this.update();
  },
  update() {
    const el = this.el;
    const b = bizById(this.id);
    if (!b) {
      el.innerHTML = S.biz.length ? `<div class="empty">삭제되었거나 찾을 수 없는 사업체예요.<br><br><button class="btn ghost" data-back>목록으로</button></div>` : `<div class="skel"></div>`;
      el.querySelector("[data-back]")?.addEventListener("click", () => go("list"));
      return;
    }
    const c = catOf(b);
    const mine = b.ownerUid === myUid() && !b.recommended;
    const canEdit = mine || S.isAdmin;
    const liked = likes().includes(b.id);
    const web = safeUrl(b.web);
    const showMobile = b.mobile && b.mobilePublic !== false && !b.recommended;
    el.innerHTML = `
      <div class="detail-top">
        <button class="icon-btn" data-back aria-label="뒤로">${ICON.back}</button>
        <span class="sp"></span>
        <button class="icon-btn" data-share aria-label="공유">${ICON.share}</button>
        <button class="like-btn${liked ? " on" : ""}" data-like="${esc(b.id)}" aria-label="찜하기" aria-pressed="${liked}">${ICON.heart}</button>
      </div>
      <div class="gallery${(b.images || []).length === 1 ? " single" : ""}" id="gal" ${(b.images || []).length ? "" : "hidden"}></div>
      <div class="card pad">
        <span class="cat-badge" style="background:${c.color}">${c.emoji} ${esc(c.key)}</span>
        <div class="biz-name" style="font-size:1.3rem">${esc(b.name)}</div>
        ${ownerLine(b) ? `<div class="biz-owner${b.recommended ? " rec" : ""}">${esc(ownerLine(b))}</div>` : ""}
        ${b.recommended ? `<p class="hint" style="margin:6px 0 0">${churchRun(b) ? "교회가 직접 운영하는 곳이에요. 이용 전에 전화로 확인해 주세요." : "회원 사업체가 아닌 추천 업소예요. 방문 전에 매장에 직접 확인해 주세요."}</p>` : ""}
        <div class="call-row">
          ${showMobile ? `<a class="btn call" href="${telHref(b.mobile)}">${ICON.phone} 휴대폰</a>` : ""}
          ${b.bizPhone ? `<a class="btn call2" href="${telHref(b.bizPhone)}">${ICON.phone} ${callLabel(b)}</a>` : ""}
        </div>
        <dl class="info-rows">
          ${showMobile ? `<div class="info-row"><dt>휴대폰</dt><dd>${esc(formatPhone(b.mobile))}</dd></div>` : ""}
          ${b.bizPhone ? `<div class="info-row"><dt>일반전화</dt><dd>${esc(formatPhone(b.bizPhone))}</dd></div>` : ""}
          ${b.addr ? `<div class="info-row"><dt>주소</dt><dd><button class="link-btn" data-map style="text-align:left">${esc(b.addr)} ›</button></dd></div>` : ""}
          ${b.regNo ? `<div class="info-row"><dt>사업자번호</dt><dd>${esc(b.regNo)}</dd></div>` : ""}
          ${web ? `<div class="info-row"><dt>홈페이지</dt><dd><a href="${esc(web)}" target="_blank" rel="noopener noreferrer">${esc(b.web)}</a></dd></div>` : ""}
          ${(b.kw || []).length ? `<div class="info-row"><dt>키워드</dt><dd><div class="tags" style="margin:0">${b.kw.map((k) => `<span class="tag">#${esc(k)}</span>`).join("")}</div></dd></div>` : ""}
        </dl>
        ${b.desc ? `<h2 class="h2">소개</h2><p style="margin:0">${nl2br(b.desc)}</p>` : ""}
      </div>
      ${canEdit ? `<div class="btn-row"><button class="btn ghost" data-edit>수정</button><button class="btn ghost" data-del style="color:var(--danger)">삭제</button></div>` : ""}
    `;
    el.querySelector("[data-back]").onclick = () => (history.length > 1 ? history.back() : go("list"));
    el.querySelector("[data-share]").onclick = () =>
      shareLink({ title: b.name, text: `사랑하는교회 Biz-net · ${b.name}`, url: appUrl("biz/" + b.id) });
    el.querySelector("[data-like]").onclick = async () => { try { await toggleLike(b.id); } catch { toast("저장하지 못했어요"); } };
    el.querySelector("[data-map]")?.addEventListener("click", () => mapSheet(b.addr));
    el.querySelector("[data-edit]")?.addEventListener("click", () => openBizForm(b));
    el.querySelector("[data-del]")?.addEventListener("click", async () => {
      if (!(await confirmBox(`'${b.name}'을(를) 삭제할까요?\n이 사업체로 올린 구인 글도 함께 삭제돼요.`, { ok: "삭제", danger: true }))) return;
      try { await deleteBiz(b); toast("삭제했어요"); go("list"); } catch { toast("삭제하지 못했어요"); }
    });
    const gal = el.querySelector("#gal");
    (b.images || []).forEach(async (mid) => {
      const m = await getMedia(mid);
      const src = safeImg(m?.data);
      if (!src || !gal.isConnected) return;
      const img = document.createElement("img");
      img.src = src; img.alt = `${b.name} 사진`; img.loading = "lazy";
      img.onclick = () => openViewer(src);
      gal.appendChild(img);
    });
  },
};

// ── 등록/수정 폼 ───────────────────────
export function openBizForm(b = null) {
  if (!b && !isActive()) return toast("이용이 정지된 계정이에요. 오픈채팅으로 문의해 주세요");
  const m = S.member || {};
  // 추천 업소 표시: 관리자가 새로 등록하거나, 관리자 소유(추천) 업체를 고칠 때만
  const recOk = S.isAdmin && (!b || b.recommended || b.ownerUid === myUid());
  const photos = []; // {id?, data}
  const bd = openSheet(`
    <form id="bizForm" novalidate>
      <div class="field"><label class="label" for="bName">업체명<span class="req">필수</span></label>
        <input class="input" id="bName" maxlength="60" value="${esc(b?.name)}" required></div>
      <div class="field"><label class="label" for="bCat">업종<span class="req">필수</span></label>
        <select class="select" id="bCat" required><option value="">선택해 주세요</option>
          ${CATS.map((c) => `<option value="${esc(c.key)}" ${b && catOf(b).key === c.key ? "selected" : ""}>${c.emoji} ${esc(c.key)}</option>`).join("")}
        </select></div>
      ${recOk ? `<div class="field rec-box"><label class="check"><input type="checkbox" id="bRec" ${b?.recommended ? "checked" : ""}> ⭐ 추천 업소로 등록 <span class="opt">관리자</span></label>
        <div id="recWrap" ${b?.recommended ? "" : "hidden"}><input class="input" id="bRecBy" maxlength="60" value="${esc(b?.recommendBy)}" placeholder="예: 변승우 목사님 / 교회가 운영하면: 사랑하는교회 운영">
        <p class="hint">회원이 아닌 사장님의 업소를 추천할 때 써요. 개인 휴대폰은 저장·공개하지 않고 <b>매장 전화</b>만 보여요.
        사장님이 가입하면 관리자 &gt; 사업체에서 소유자를 넘길 수 있어요.</p></div></div>` : ""}
      <div class="field" id="mobileField"><label class="label" for="bMobile">휴대폰<span class="opt">선택</span></label>
        <input class="input" id="bMobile" inputmode="tel" value="${esc(formatPhone(b ? b.mobile : m.phone))}">
        <label class="check"><input type="checkbox" id="bMobilePublic" ${b?.mobilePublic === false ? "" : "checked"}> 회원에게 휴대폰 번호 공개</label></div>
      <div class="field"><label class="label" for="bPhone">매장 전화<span class="opt">선택</span></label>
        <input class="input" id="bPhone" inputmode="tel" value="${esc(formatPhone(b?.bizPhone))}"></div>
      <div class="field"><label class="label" for="bAddr">주소<span class="opt">선택</span></label>
        <input class="input" id="bAddr" maxlength="200" value="${esc(b?.addr)}"></div>
      <div class="field"><label class="label" for="bDesc">소개<span class="opt">선택</span></label>
        <textarea class="textarea" id="bDesc" maxlength="2000">${esc(b?.desc)}</textarea></div>
      <div class="field"><label class="label" for="bKw">키워드<span class="opt">쉼표로 구분, 최대 10개</span></label>
        <input class="input" id="bKw" value="${esc((b?.kw || []).join(", "))}" placeholder="예: 인테리어, 도배, 리모델링"></div>
      <div class="field"><label class="label" for="bWeb">홈페이지·SNS<span class="opt">선택</span></label>
        <input class="input" id="bWeb" inputmode="url" maxlength="300" value="${esc(b?.web)}" placeholder="예: instagram.com/내계정, blog.naver.com/내블로그"></div>
      <div class="field"><label class="label" for="bReg">사업자번호<span class="opt">선택</span></label>
        <input class="input" id="bReg" maxlength="20" inputmode="numeric" value="${esc(b?.regNo)}">
        <p class="hint">입력하면 상세 화면에서 회원 모두에게 보여요. 신뢰를 주고 싶을 때만 적어 주세요.</p></div>
      <div class="field"><span class="label">사진<span class="opt">최대 5장, 자동으로 줄여서 저장</span></span>
        <div class="photo-grid" id="photos"></div>
        <input type="file" id="photoIn" accept="image/*" multiple hidden></div>
      <p class="err" id="bErr" role="alert"></p>
      <button class="btn primary block" type="submit" id="bSave">${b ? "수정 완료" : "등록하기"}</button>
    </form>`, { title: b ? "사업체 수정" : "사업체 등록" });

  const grid = $("#photos", bd);
  const drawPhotos = () => {
    grid.innerHTML = photos.map((p, i) => `<div class="ph"><img src="${safeImg(p.data)}" alt=""><button type="button" data-rm="${i}" aria-label="사진 삭제">✕</button></div>`).join("")
      + (photos.length < 5 ? `<label class="photo-add" for="photoIn">${ICON.plus}</label>` : "");
  };
  (b?.images || []).forEach(async (id) => { const md = await getMedia(id); if (md?.data) { photos.push({ id, data: md.data }); drawPhotos(); } });
  drawPhotos();
  grid.onclick = (e) => { const r = e.target.closest("[data-rm]"); if (r) { photos.splice(+r.dataset.rm, 1); drawPhotos(); } };
  $("#photoIn", bd).onchange = async (e) => {
    for (const f of [...e.target.files].slice(0, 5 - photos.length)) {
      try { photos.push({ data: await resizeImage(f) }); } catch (err) { toast(err.message); }
    }
    e.target.value = ""; drawPhotos();
  };
  const recBox = $("#bRec", bd);
  const syncRec = () => { const on = !!recBox?.checked; $("#recWrap", bd)?.toggleAttribute("hidden", !on); $("#mobileField", bd).hidden = on; };
  if (recBox) { recBox.onchange = syncRec; syncRec(); }
  ["#bMobile", "#bPhone"].forEach((s) => $(s, bd).addEventListener("input", (e) => (e.target.value = formatPhone(e.target.value))));

  $("#bizForm", bd).onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#bErr", bd);
    const v = (s) => $(s, bd).value.trim();
    const data = {
      name: v("#bName"), cat: v("#bCat"), mobile: digits(v("#bMobile")), mobilePublic: $("#bMobilePublic", bd).checked,
      bizPhone: digits(v("#bPhone")), addr: v("#bAddr"), desc: v("#bDesc"), web: v("#bWeb"), regNo: v("#bReg"),
      kw: v("#bKw").split(",").map((x) => x.trim().replace(/^#/, "")).filter(Boolean).slice(0, 10),
    };
    const bad = (s, m) => fieldError(bd, s, m, err);
    if (recOk) {
      data.recommended = !!recBox.checked;
      data.recommendBy = data.recommended ? v("#bRecBy") : "";
      if (data.recommended) { data.mobile = ""; data.mobilePublic = false; } // 회원 아닌 사장님 휴대폰은 저장하지 않음
    }
    if (!data.name) return bad("#bName", "업체명을 입력해 주세요");
    if (data.recommended && !data.recommendBy) return bad("#bRecBy", "추천하신 분을 적어 주세요 (예: 변승우 목사님)");
    if (!data.cat) return bad("#bCat", "업종을 선택해 주세요");
    if (data.mobile && !isMobile(data.mobile)) return bad("#bMobile", "휴대폰 번호 11자리를 확인해 주세요");
    if (data.web && !safeUrl(data.web)) return bad("#bWeb", "홈페이지 주소를 확인해 주세요. 띄어쓰기 없이 'instagram.com/계정'처럼 적어 주세요");
    const btn = $("#bSave", bd); btn.disabled = true; err.textContent = "";
    try {
      const keepIds = photos.filter((p) => p.id).map((p) => p.id);
      const newIds = [];
      for (const p of photos.filter((p) => !p.id)) newIds.push(await putMedia(p.data, { kind: "biz" }));
      const removed = (b?.images || []).filter((id) => !keepIds.includes(id));
      data.images = [...keepIds, ...newIds];
      data.thumb = photos[0] ? await makeThumb(photos[0].data) : "";
      const id = await saveBiz(b?.id, data);
      deleteMedia(removed);
      toast(b ? "수정했어요" : "등록했어요");
      closeSheet().then(() => { if (!b) { go("biz/" + id); if (!data.recommended) setTimeout(() => afterFirstBiz(data.name), 400); } });
      emit();
    } catch (ex) {
      console.error(ex);
      err.textContent = ex.code === "permission-denied" ? "저장 권한이 없어요. 이용이 정지되었는지 마이페이지에서 확인해 주세요" : "저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요";
      btn.disabled = false;
    }
  };
}

// 사업체 등록 직후: 다음 할 일 안내(구인 글)
function afterFirstBiz(name) {
  const bd = openSheet(`
    <div class="welcome"><div class="ic">✅</div><h3>${esc(name)} 등록 완료!</h3>
      <p class="muted">이제 회원들이 검색해서 연락할 수 있어요.<br>함께 일할 사람을 찾고 있다면 구인 글도 올려 보세요.</p></div>
    <div class="stack">
      <button class="btn primary block" data-a="job">💼 구인 글 올리기</button>
      <button class="btn ghost block" data-a="close">나중에 할게요</button>
    </div>`, { title: "다음 단계" });
  $$("[data-a]", bd).forEach((x) => (x.onclick = () => {
    closeSheet().then(() => {
      if (x.dataset.a === "job") { go("jobs"); setTimeout(() => import("./jobs.js").then((m) => m.openJobForm(null, "hire")), 300); }
    });
  }));
}

// 목록용 작은 썸네일 (사업체 문서 안에 저장, 약 10KB)
function makeThumb(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = 160, c = document.createElement("canvas");
      c.width = c.height = s;
      const r = Math.max(s / img.width, s / img.height);
      const w = img.width * r, h = img.height * r;
      c.getContext("2d").drawImage(img, (s - w) / 2, (s - h) / 2, w, h);
      resolve(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => resolve("");
    img.src = dataUrl;
  });
}
