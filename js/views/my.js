// 로그인 · 가입 · 마이페이지
import { S, myBiz, likes, bizById, isActive, updateMyProfile, findClaimable, claimBiz, deleteBiz, deleteJob, deleteMedia, markReqsRead, deleteReq, markAppsRead, deleteApp } from "../store.js";
import { login, join, logout, changePassword, withdraw, checkPassword, authMsg, createProfile } from "../auth.js";
import { CHURCHES, ROLES, TERMS, KAKAO_OPENCHAT, churchName } from "../config.js";
import { $, $$, esc, nl2br, formatPhone, digits, isMobile, toast, openSheet, closeSheet, confirmBox, fieldError, ICON, telHref, ago } from "../util.js";
import { go } from "../router.js";
import { bizCard, bindBizCards, openBizForm } from "./biz.js";
import { auth } from "../fb.js";

const sel = (id, list, val, ph, label = (x) => x) =>
  `<select class="select" id="${id}"><option value="">${ph}</option>${list.map((x) => `<option value="${esc(x)}" ${x === val ? "selected" : ""}>${esc(label(x))}</option>`).join("")}</select>`;
const pwField = (id, label, ac, hint = "") => `
  <div class="field"><label class="label" for="${id}">${label}</label>
    <div class="pw-wrap"><input class="input" type="password" id="${id}" autocomplete="${ac}">
    <button type="button" class="pw-eye" data-eye="${id}" aria-label="비밀번호 보기">보기</button></div>${hint}</div>`;
function bindEyes(root) {
  $$("[data-eye]", root).forEach((b) => (b.onclick = () => {
    const i = $("#" + b.dataset.eye, root); const show = i.type === "password";
    i.type = show ? "text" : "password"; b.textContent = show ? "숨김" : "보기";
  }));
}
const bindPhone = (inp) => inp.addEventListener("input", () => (inp.value = formatPhone(inp.value)));

// ── 로그인 게이트 (다른 탭에서도 사용) ──
export function gateHtml(msg = "회원 전용 서비스예요") {
  return `<div class="card gate"><div class="ic">🤝</div><h2>${esc(msg)}</h2>
    <p>사랑하는교회 성도들의 사업체와 일자리를 한곳에서 만나요.</p>
    <ul class="gate-list">
      <li>🏪 <b>성도 사업체 찾기</b> · 업종·지역·교회별로 검색하고 바로 전화</li>
      <li>💼 <b>구인구직</b> · 성도 사업장의 일자리, 일자리를 찾는 성도</li>
      <li>📢 <b>소식</b> · 공지와 행사 안내</li>
    </ul>
    <p class="small muted">휴대폰 번호로 가입하면 바로 이용할 수 있어요.</p>
    <div class="btn-row" style="max-width:360px;margin:0 auto"><button class="btn ghost" data-join>회원가입</button><button class="btn primary" data-login>로그인</button></div></div>`;
}
export function bindGate(root) {
  $("[data-login]", root)?.addEventListener("click", openLogin);
  $("[data-join]", root)?.addEventListener("click", openJoin);
}

export function openLogin() {
  const bd = openSheet(`
    <form id="lf" novalidate>
      <div class="field"><label class="label" for="lPhone">휴대폰 번호</label>
        <input class="input" id="lPhone" inputmode="tel" autocomplete="username" placeholder="010-0000-0000"></div>
      ${pwField("lPw", "비밀번호", "current-password")}
      <label class="check"><input type="checkbox" id="lKeep" checked> 로그인 상태 유지</label>
      <p class="err" id="lErr" role="alert"></p>
      <button class="btn primary block" id="lBtn">로그인</button>
      <p class="hint" style="text-align:center;margin-top:14px">비밀번호를 잊으셨나요? 운영자에게 초기화를 요청해 주세요.<br>
        <a href="${KAKAO_OPENCHAT}" target="_blank" rel="noopener noreferrer">카카오톡 오픈채팅 문의</a></p>
      <button type="button" class="btn ghost block" id="toJoin" style="margin-top:8px">처음이신가요? 회원가입</button>
    </form>`, { title: "로그인" });
  bindPhone($("#lPhone", bd)); bindEyes(bd);
  $("#toJoin", bd).onclick = () => { closeSheet(); setTimeout(openJoin, 250); };
  $("#lf", bd).onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#lErr", bd), btn = $("#lBtn", bd);
    const phone = $("#lPhone", bd).value, pw = $("#lPw", bd).value;
    if (!isMobile(phone) || !pw) return (err.textContent = "휴대폰 번호와 비밀번호를 입력해 주세요");
    btn.disabled = true; err.textContent = "";
    try { await login(phone, pw, $("#lKeep", bd).checked); closeSheet(); toast("로그인했어요"); }
    catch (ex) { err.textContent = authMsg(ex); btn.disabled = false; }
  };
}

function termsHtml() {
  return `<div class="terms" id="terms">
    <div class="term-row term-all"><label class="check"><input type="checkbox" id="tAll"> 전체 동의</label></div>
    ${Object.entries(TERMS).map(([k, t]) => `<div class="term-row">
      <label class="check"><input type="checkbox" data-term="${k}"> ${esc(t.title)} <span class="${t.required ? "req" : "opt"}">${t.required ? "필수" : "선택"}</span></label>
      ${k !== "age" ? `<button type="button" class="link-btn" data-view="${k}">보기</button>` : ""}</div>`).join("")}
  </div>`;
}
function bindTerms(root) {
  const boxes = $$("[data-term]", root), all = $("#tAll", root);
  all.onchange = () => boxes.forEach((b) => (b.checked = all.checked));
  boxes.forEach((b) => (b.onchange = () => (all.checked = boxes.every((x) => x.checked))));
  $$("[data-view]", root).forEach((b) => (b.onclick = () => openSheet(`<div class="term-text">${nl2br(TERMS[b.dataset.view].content)}</div>`, { title: TERMS[b.dataset.view].title })));
}
const termsOk = (root) => Object.entries(TERMS).every(([k, t]) => !t.required || $(`[data-term="${k}"]`, root).checked);

export function openJoin() {
  const bd = openSheet(`
    <form id="jf" novalidate>
      <div class="field"><label class="label" for="jName">이름<span class="req">필수</span></label>
        <input class="input" id="jName" maxlength="30" autocomplete="name"></div>
      <div class="field"><label class="label" for="jPhone">휴대폰 번호<span class="req">필수</span></label>
        <input class="input" id="jPhone" inputmode="tel" autocomplete="username" placeholder="010-0000-0000">
        <p class="hint">로그인 아이디로 쓰여요. 운영자 외에는 볼 수 없어요.</p></div>
      ${pwField("jPw", '비밀번호<span class="req">필수</span>', "new-password", '<p class="hint">8자 이상, 영문과 숫자를 함께</p>')}
      ${pwField("jPw2", '비밀번호 확인<span class="req">필수</span>', "new-password")}
      <div class="field"><label class="label" for="jChurch">등록 교회<span class="req">필수</span></label>${sel("jChurch", CHURCHES, "", "선택해 주세요", churchName)}</div>
      <div class="field"><label class="label" for="jRole">직분<span class="req">필수</span></label>${sel("jRole", ROLES, "", "선택해 주세요")}</div>
      <div class="field"><label class="label" for="jNo">교번<span class="opt">선택</span></label><input class="input" id="jNo" maxlength="30"></div>
      ${termsHtml()}
      <p class="err" id="jErr" role="alert"></p>
      <button class="btn primary block" id="jBtn">가입하기</button>
      <p class="hint" style="text-align:center">가입하면 바로 사업체 등록과 구인구직 글쓰기를 할 수 있어요.</p>
    </form>`, { title: "회원가입" });
  bindPhone($("#jPhone", bd)); bindEyes(bd); bindTerms(bd);
  $("#jf", bd).onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#jErr", bd), btn = $("#jBtn", bd);
    const v = (s) => $(s, bd).value.trim();
    const f = { name: v("#jName"), phone: v("#jPhone"), pw: $("#jPw", bd).value, church: v("#jChurch"), role: v("#jRole"), no: v("#jNo") };
    const bad = (s, m) => fieldError(bd, s, m, err);
    if (!f.name) return bad("#jName", "이름을 입력해 주세요");
    if (!isMobile(f.phone)) return bad("#jPhone", "휴대폰 번호 11자리를 확인해 주세요 (예: 010-1234-5678)");
    const pe = checkPassword(f.pw); if (pe) return bad("#jPw", pe);
    if (f.pw !== $("#jPw2", bd).value) return bad("#jPw2", "비밀번호 확인이 위와 달라요");
    if (!f.church) return bad("#jChurch", "등록 교회를 선택해 주세요");
    if (!f.role) return bad("#jRole", "직분을 선택해 주세요");
    if (!termsOk(bd)) return bad("#terms", "필수 약관에 동의해 주세요 (전체 동의를 누르면 편해요)");
    f.marketing = $('[data-term="marketing"]', bd).checked;
    btn.disabled = true; err.textContent = "";
    try {
      await join(f);
      closeSheet();
      setTimeout(() => welcome(f.name), 350);
    } catch (ex) { err.textContent = authMsg(ex); btn.disabled = false; }
  };
}

// 가입 직후 안내: 내 번호로 미리 등록된 사업체가 있으면 연결부터, 없으면 다음 할 일
async function welcome(name) {
  if (await offerClaim({ welcome: name })) return;
  const bd = openSheet(`
    <div class="welcome"><div class="ic">🎉</div><h3>${esc(name)}님, 가입을 환영해요!</h3>
      <p class="muted">지금 바로 이용할 수 있어요.</p></div>
    <div class="stack">
      <button class="btn primary block" data-w="biz">🏪 내 사업체 등록하기</button>
      <button class="btn soft block" data-w="list">🔍 성도 사업체 둘러보기</button>
      <button class="btn ghost block" data-w="jobs">💼 구인구직 보기</button>
    </div>`, { title: "가입 완료" });
  $$("[data-w]", bd).forEach((b) => (b.onclick = () => {
    closeSheet().then(() => {
      if (b.dataset.w === "biz") { go("list"); setTimeout(() => openBizForm(), 300); } else go(b.dataset.w);
    });
  }));
}

// 미리 등록된 사업체 연결 안내 (v1의 "등록된 사업체가 있습니다!"). 안내를 띄웠으면 true
export async function offerClaim({ welcome: name } = {}) {
  let list = [];
  try { list = await findClaimable(); } catch { return false; }
  if (!list.length) return false;
  const bd = openSheet(`
    ${name ? `<div class="welcome"><div class="ic">🎉</div><h3>${esc(name)}님, 가입을 환영해요!</h3></div>` : ""}
    <div class="matchbox">🏪 <b>내 번호로 미리 등록된 사업체가 ${list.length}곳 있어요!</b>
      <ul>${list.map((b) => `<li>${esc(b.name)} (${esc(b.cat)})</li>`).join("")}</ul></div>
    <button class="btn primary block" id="doClaim">내 사업체로 연결하기</button>`, { title: "사업체 연결" });
  $("#doClaim", bd).onclick = async () => {
    try { await claimBiz(list); closeSheet(); toast("사업체를 연결했어요"); }
    catch { toast("연결하지 못했어요. 운영자에게 문의해 주세요"); }
  };
  return true;
}

// 이전 버전에서 옮겨온 회원 등: 약한 비밀번호 → 변경 강제
export function openChangePw(forced = false) {
  const bd = openSheet(`
    <form id="pf" novalidate>
      ${forced ? `<div class="notice-box" style="margin-bottom:14px">보안을 위해 새 비밀번호로 바꿔 주세요.<br>이전 버전의 비밀번호(예: 1111)는 더 이상 안전하지 않아요.</div>` : ""}
      ${pwField("pOld", "현재 비밀번호", "current-password")}
      ${pwField("pNew", "새 비밀번호", "new-password", '<p class="hint">8자 이상, 영문과 숫자를 함께</p>')}
      ${pwField("pNew2", "새 비밀번호 확인", "new-password")}
      <p class="err" id="pErr" role="alert"></p>
      <button class="btn primary block" id="pBtn">변경하기</button>
    </form>`, { title: "비밀번호 변경" });
  bindEyes(bd);
  $("#pf", bd).onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#pErr", bd), nw = $("#pNew", bd).value;
    const pe = checkPassword(nw); if (pe) return (err.textContent = pe);
    if (nw !== $("#pNew2", bd).value) return (err.textContent = "새 비밀번호 확인이 일치하지 않아요");
    $("#pBtn", bd).disabled = true;
    try { await changePassword($("#pOld", bd).value, nw); closeSheet(); toast("비밀번호를 바꿨어요"); }
    catch (ex) { err.textContent = authMsg(ex); $("#pBtn", bd).disabled = false; }
  };
}

function openProfile() {
  const m = S.member;
  const bd = openSheet(`
    <form id="ef" novalidate>
      <div class="field"><label class="label" for="eName">이름</label><input class="input" id="eName" maxlength="30" value="${esc(m.name)}"></div>
      <div class="field"><span class="label">휴대폰 번호</span><div class="input" style="background:var(--card2)">${esc(formatPhone(m.phone))}</div>
        <p class="hint">로그인 아이디라서 직접 바꿀 수 없어요. 번호가 바뀌었으면 운영자에게 문의해 주세요.</p></div>
      <div class="field"><label class="label" for="eChurch">등록 교회</label>${sel("eChurch", CHURCHES, m.church, "선택", churchName)}</div>
      <div class="field"><label class="label" for="eRole">직분</label>${sel("eRole", ROLES, m.role, "선택")}</div>
      <div class="field"><label class="label" for="eNo">교번</label><input class="input" id="eNo" maxlength="30" value="${esc(m.no)}"></div>
      <label class="check"><input type="checkbox" id="eMkt" ${m.consent?.marketing ? "checked" : ""}> 마케팅·알림 수신 동의 (선택)</label>
      <p class="err" id="eErr" role="alert"></p>
      <button class="btn primary block">저장</button>
    </form>`, { title: "내 정보 수정" });
  $("#ef", bd).onsubmit = async (e) => {
    e.preventDefault();
    const v = (s) => $(s, bd).value.trim();
    if (!v("#eName") || !v("#eChurch") || !v("#eRole")) return ($("#eErr", bd).textContent = "이름·교회·직분을 입력해 주세요");
    try {
      await updateMyProfile({
        name: v("#eName"), church: v("#eChurch"), role: v("#eRole"), no: v("#eNo"),
        consent: { ...(m.consent || {}), marketing: $("#eMkt", bd).checked, marketingAt: new Date().toISOString() },
      });
      closeSheet(); toast("저장했어요");
    } catch { $("#eErr", bd).textContent = "저장하지 못했어요"; }
  };
}

function openWithdraw() {
  const m = S.member;
  const bd = openSheet(`
    <div class="notice-box">탈퇴하면 회원 정보, 내 사업체(${myBiz().length}곳), 내가 쓴 구인구직 글, 사진이 모두 <b>즉시 삭제</b>되고 되돌릴 수 없어요.</div>
    <form id="wf" novalidate style="margin-top:14px">
      <div class="field"><label class="label" for="wName">확인을 위해 이름(${esc(m.name)})을 입력해 주세요</label><input class="input" id="wName"></div>
      ${pwField("wPw", "비밀번호", "current-password")}
      <p class="err" id="wErr" role="alert"></p>
      <button class="btn danger block" id="wBtn">탈퇴하기</button>
    </form>`, { title: "회원 탈퇴" });
  bindEyes(bd);
  $("#wf", bd).onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#wErr", bd);
    if ($("#wName", bd).value.trim() !== m.name) return (err.textContent = "이름이 일치하지 않아요");
    $("#wBtn", bd).disabled = true;
    try {
      await withdraw($("#wPw", bd).value, async () => {
        for (const b of myBiz()) await deleteBiz(b);
        for (const j of S.jobs.filter((x) => x.ownerUid === m.id)) await deleteJob(j.id).catch(() => {});
        for (const r of [...S.reqIn, ...S.reqOut]) await deleteReq(r.id).catch(() => {});
        for (const r of [...S.appIn, ...S.appOut]) await deleteApp(r.id).catch(() => {});
      });
      closeSheet(); toast("탈퇴가 완료되었어요. 그동안 감사했습니다.");
    } catch (ex) { err.textContent = authMsg(ex); $("#wBtn", bd).disabled = false; }
  };
}

// 프로필 문서가 없는 로그인 계정 (가입 도중 끊긴 경우)
function profileFixHtml() {
  return `<div class="card pad"><h2 class="h2" style="margin-top:0">가입 정보를 마저 입력해 주세요</h2>
    <form id="fx" novalidate>
      <div class="field"><label class="label" for="fName">이름</label><input class="input" id="fName" maxlength="30"></div>
      <div class="field"><label class="label" for="fChurch">등록 교회</label>${sel("fChurch", CHURCHES, "", "선택", churchName)}</div>
      <div class="field"><label class="label" for="fRole">직분</label>${sel("fRole", ROLES, "", "선택")}</div>
      ${termsHtml()}
      <p class="err" id="fErr"></p><button class="btn primary block">완료</button>
    </form><button class="link-btn" data-logout style="margin-top:10px">로그아웃</button></div>`;
}

// 내 구인 글에 받은 지원
function appHtml() {
  if (!S.appIn.length) return "";
  const list = [...S.appIn].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return `
    <h2 class="h2">📨 받은 지원 <span class="muted small">${list.length}건</span></h2>
    <p class="hint" style="margin-top:-4px">내 구인 글에 온 지원서예요. 소개를 보고 마음에 드는 분께 연락해 주세요.</p>
    <div class="stack" id="apps">${list.map((r) => `
      <div class="card pad rq-card${r.read ? "" : " unread"}">
        <div style="font-weight:700">${r.read ? "" : '<span class="dot" aria-label="새 지원"></span>'}🙋 ${esc(r.fromName)} ${esc(r.fromRole)}</div>
        <div class="muted small">${r.fromChurch ? esc(churchName(r.fromChurch)) + " · " : ""}${esc(ago(r.createdAt))}</div>
        <div class="small" style="margin-top:4px">지원한 글: ${esc(r.jobTitle)}</div>
        <div class="req-msg"><b class="small">소개</b><br>${nl2br(r.intro)}</div>
        ${r.career ? `<div class="req-msg"><b class="small">경력·자격</b><br>${nl2br(r.career)}</div>` : ""}
        ${r.avail ? `<div class="req-msg"><b class="small">가능한 요일·시간</b><br>${nl2br(r.avail)}</div>` : ""}
        <a class="btn block call" style="margin-top:10px" href="${telHref(r.fromPhone)}">${ICON.phone} ${esc(formatPhone(r.fromPhone))} 전화하기</a>
        <div class="btn-row" style="margin-top:8px">
          ${r.seekJobId ? `<button class="btn sm soft" data-aseek="${esc(r.seekJobId)}">구직 글 보기</button>` : ""}
          <button class="btn sm ghost" data-adel="${esc(r.id)}">지우기</button>
        </div>
      </div>`).join("")}</div>`;
}

// 내 구직 글에 받은 연락 요청
function reqHtml() {
  if (!S.reqIn.length) return "";
  const list = [...S.reqIn].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return `
    <h2 class="h2">📩 받은 연락 요청 <span class="muted small">${list.length}건</span></h2>
    <p class="hint" style="margin-top:-4px">내 구직 글을 보고 사업체 회원이 연락을 요청했어요. 연락할지는 직접 정하세요.</p>
    <div class="stack" id="reqs">${list.map((r) => `
      <div class="card pad rq-card${r.read ? "" : " unread"}">
        <div style="font-weight:700">${r.read ? "" : '<span class="dot" aria-label="새 요청"></span>'}🏪 ${esc(r.bizName)}</div>
        <div class="muted small">${esc(r.fromName)} ${esc(r.fromRole)}${r.fromChurch ? " · " + esc(churchName(r.fromChurch)) : ""} · ${esc(ago(r.createdAt))}</div>
        <div class="small" style="margin-top:4px">글: ${esc(r.jobTitle)}</div>
        ${r.message ? `<p class="req-msg">${nl2br(r.message)}</p>` : ""}
        <a class="btn block call" style="margin-top:10px" href="${telHref(r.fromPhone)}">${ICON.phone} ${esc(formatPhone(r.fromPhone))} 전화하기</a>
        <div class="btn-row" style="margin-top:8px">
          <button class="btn sm soft" data-rbiz="${esc(r.bizId)}">사업체 보기</button>
          <button class="btn sm ghost" data-rdel="${esc(r.id)}">지우기</button>
        </div>
      </div>`).join("")}</div>`;
}

export const MyView = {
  mount(el) { this.el = el; this.update(); },
  update() {
    const el = this.el;
    if (!S.authUser) { el.innerHTML = `<h1 class="h1">마이페이지</h1>${gateHtml("로그인이 필요해요")}`; bindGate(el); return; }
    if (!S.member && !S.isAdmin) {
      el.innerHTML = `<h1 class="h1">마이페이지</h1>${profileFixHtml()}`;
      bindTerms(el);
      $("[data-logout]", el).onclick = () => logout();
      $("#fx", el).onsubmit = async (e) => {
        e.preventDefault();
        const v = (s) => $(s, el).value.trim();
        if (!v("#fName") || !v("#fChurch") || !v("#fRole") || !termsOk(el)) return ($("#fErr", el).textContent = "모두 입력하고 필수 약관에 동의해 주세요");
        try {
          await createProfile(auth.currentUser.uid, { name: v("#fName"), phone: digits(auth.currentUser.email.split("@")[0]), church: v("#fChurch"), role: v("#fRole"), marketing: $('[data-term="marketing"]', el).checked });
          location.reload();
        } catch (ex) { $("#fErr", el).textContent = authMsg(ex); }
      };
      return;
    }
    const m = S.member || { name: "관리자", role: "", church: "", phone: "" };
    const mine = myBiz();
    const liked = likes().map(bizById).filter(Boolean);
    el.innerHTML = `
      <h1 class="h1">마이페이지</h1>
      ${m.mustChangePw ? `<div class="notice-box" style="margin-bottom:12px">⚠️ 보안을 위해 비밀번호를 바꿔 주세요. <button class="link-btn" data-pw>지금 변경 ›</button></div>` : ""}
      <div class="card pad">
        <div class="profile">
          <div class="avatar" aria-hidden="true">${esc((m.name || "?").slice(0, 1))}</div>
          <div style="flex:1;min-width:0">
            <div style="font-weight:800;font-size:1.15rem">${esc(m.name)} <span class="muted small">${esc(m.role)}</span></div>
            <div class="muted small">${m.church ? esc(churchName(m.church)) + " · " : ""}${esc(formatPhone(m.phone))}</div>
            <div style="margin-top:6px">${S.isAdmin ? '<span class="status ok">🛡️ 관리자</span>' : m.approved ? "" : '<span class="status wait">⛔ 이용 정지</span>'}</div>
          </div>
        </div>
      </div>
      ${!isActive() ? `<div class="notice-box" style="margin-top:10px">운영자가 이 계정의 이용을 정지했어요. 사업체 등록과 글쓰기를 할 수 없어요. 오픈채팅으로 문의해 주세요.</div>` : ""}

      ${appHtml()}
      ${reqHtml()}
      <h2 class="h2">내 사업체 ${isActive() ? `<button class="btn sm soft" data-addbiz>${ICON.plus} 등록</button>` : ""}</h2>
      <div class="biz-list" id="mine">${mine.length ? mine.map(bizCard).join("") : `<div class="card pad muted small">등록한 사업체가 없어요</div>`}</div>

      <h2 class="h2">❤️ 찜한 사업체</h2>
      <div class="biz-list" id="liked">${liked.length ? liked.map(bizCard).join("") : `<div class="card pad muted small">업체 카드의 ♡를 눌러 찜해 보세요</div>`}</div>

      <h2 class="h2">설정</h2>
      <div class="card menu">
        ${S.member ? `<button data-edit>내 정보 수정 <span>›</span></button>` : ""}
        <button data-pw>비밀번호 변경 <span>›</span></button>
        <button data-claim>내 번호로 등록된 사업체 찾기 <span>›</span></button>
        <a href="${KAKAO_OPENCHAT}" target="_blank" rel="noopener noreferrer">카카오톡 오픈채팅 문의 <span>›</span></a>
        <button data-privacy>개인정보 처리 안내 <span>›</span></button>
        <button data-logout>로그아웃 <span>›</span></button>
        ${S.member ? `<button class="danger" data-withdraw>회원 탈퇴 <span>›</span></button>` : ""}
      </div>
      <p class="hint" style="text-align:center;margin-top:20px">Biz-net v2</p>`;
    bindBizCards($("#mine", el)); bindBizCards($("#liked", el));
    $("#reqs", el)?.addEventListener("click", async (e) => {
      const bz = e.target.closest("[data-rbiz]"); if (bz) return go("biz/" + bz.dataset.rbiz);
      const del = e.target.closest("[data-rdel]");
      if (del && (await confirmBox("이 연락 요청을 지울까요?", { ok: "지우기", danger: true }))) { try { await deleteReq(del.dataset.rdel); } catch { toast("지우지 못했어요"); } }
    });
    $("#apps", el)?.addEventListener("click", async (e) => {
      const sk = e.target.closest("[data-aseek]"); if (sk) return go("jobs/" + sk.dataset.aseek);
      const del = e.target.closest("[data-adel]");
      if (del && (await confirmBox("이 지원서를 지울까요?", { ok: "지우기", danger: true }))) { try { await deleteApp(del.dataset.adel); } catch { toast("지우지 못했어요"); } }
    });
    if (S.appIn.some((r) => !r.read)) setTimeout(markAppsRead, 1500);
    // 화면에 보여 준 요청은 읽음 처리(탭 배지 해제)
    if (S.reqIn.some((r) => !r.read)) setTimeout(markReqsRead, 1500);
    $$("[data-pw]", el).forEach((b) => (b.onclick = () => openChangePw()));
    $("[data-edit]", el)?.addEventListener("click", openProfile);
    $("[data-addbiz]", el)?.addEventListener("click", () => openBizForm());
    $("[data-claim]", el).onclick = async () => { await offerClaim(); if (!document.querySelector(".matchbox")) toast("연결할 사업체가 없어요"); };
    $("[data-privacy]", el).onclick = () => openSheet(`<div class="term-text">${nl2br(TERMS.privacy.content)}</div>`, { title: TERMS.privacy.title });
    $("[data-logout]", el).onclick = async () => { if (await confirmBox("로그아웃할까요?")) { await logout(); toast("로그아웃했어요"); } };
    $("[data-withdraw]", el)?.addEventListener("click", openWithdraw);
  },
};
