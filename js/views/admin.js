// 관리자: 통계 · 회원(이용 정지) · 사업체 · CSV 미리 등록 · 챗봇 답변 · 쇼핑 링크 · 백업
// 가입은 승인 없이 바로 이용. 가짜 가입은 매일 텔레그램 가입자 명단으로 확인 후 '이용 정지'.
import {
  S, setBlocked, markNotifsRead, answerChatQ, dismissChatQ, importBizRows, exportAll, deleteBiz, transferBiz, activeJobs, jobExpired, deleteJob, shopLinks, saveShop, saveAppLogo,
} from "../store.js";
import { api } from "../auth.js";
import { CATS, CAT_MAP, churchName } from "../config.js";
import { $, $$, esc, safeUrl, ago, resizeImage, okLogo, formatPhone, digits, isMobile, fmtDate, koSort, toast, openSheet, closeSheet, confirmBox, downloadText, promptBox } from "../util.js";
import { openBizForm } from "./biz.js";
import { go } from "../router.js";

let tab = "members";
const MF = { q: "", show: "all", sort: "new" };
const DAY = 86400000;
const isNew = (m, days = 1) => Date.now() - new Date(m.createdAt || 0).getTime() < days * DAY;
let csvRows = [];

const TABS = [["stats", "📊 통계"], ["members", "👥 회원"], ["biz", "🏪 사업체"], ["chat", "💬 챗봇"], ["upload", "📥 업로드"], ["shop", "🛍️ 쇼핑"], ["backup", "💾 백업"]];
let shopDraft = null; // 쇼핑 링크 편집 중인 값(저장 전)

export const AdminView = {
  mount(el) {
    this.el = el;
    if (!S.isAdmin) { el.innerHTML = `<div class="empty">관리자만 볼 수 있어요</div>`; return; }
    markNotifsRead();
    el.innerHTML = `
      <h1 class="h1">관리자</h1>
      <div class="chips" id="atabs" role="tablist">${TABS.map(([k, l]) => `<button class="chip" role="tab" data-t="${k}" aria-pressed="${tab === k}">${l}<span data-cnt="${k}"></span></button>`).join("")}</div>
      <div id="abody" style="margin-top:10px"></div>`;
    $("#atabs", el).onclick = (e) => {
      const b = e.target.closest("[data-t]"); if (!b) return;
      tab = b.dataset.t;
      $$("[data-t]", el).forEach((x) => x.setAttribute("aria-pressed", x.dataset.t === tab));
      this.update(true);
    };
    this.update(true);
  },
  update(force) {
    const body = $("#abody", this.el); if (!body) return;
    const pending = S.members.filter((m) => isNew(m)).length; // 최근 24시간 가입
    const openQ = S.chatQs.filter((q) => q.status === "open").length;
    const cnt = (k, n) => { const s = this.el.querySelector(`[data-cnt="${k}"]`); if (s) s.textContent = n ? ` ${n}` : ""; };
    cnt("members", pending); cnt("chat", openQ);
    // 입력 중인 폼이 있으면 다시 그리지 않음
    if (!force && body.contains(document.activeElement) && document.activeElement.matches("input,textarea,select")) return;
    ({ stats, members, biz, chat, upload, shop, backup })[tab](body, force);
  },
};

// ── 통계 ───────────────────────────────
function stats(body) {
  const linked = S.biz.filter((b) => b.ownerUid);
  const byCat = CATS.map((c) => [c, linked.filter((b) => (CAT_MAP[b.cat]?.key || "기타") === c.key).length]).filter(([, n]) => n);
  const max = Math.max(1, ...byCat.map(([, n]) => n));
  const expired = S.jobs.filter(jobExpired);
  body.innerHTML = `
    <div class="stats">
      <div class="card stat"><b>${S.members.length}</b><span>전체 회원</span></div>
      <div class="card stat"><b>${S.members.filter((m) => isNew(m, 7)).length}</b><span>최근 7일 가입</span></div>
      <div class="card stat"><b>${S.members.filter((m) => !m.approved).length}</b><span>이용 정지</span></div>
      <div class="card stat"><b>${linked.length}</b><span>등록 사업체</span></div>
      <div class="card stat"><b>${S.biz.length - linked.length}</b><span>미연결 사업체</span></div>
      <div class="card stat"><b>${activeJobs().length}</b><span>게시 중인 구인구직</span></div>
      <div class="card stat"><b>${S.members.filter((m) => m.mustChangePw).length}</b><span>비밀번호 변경 필요</span></div>
    </div>
    <h2 class="h2">업종별 사업체</h2>
    <div class="card pad">${byCat.map(([c, n]) => `<div class="bar-row"><span class="lb">${c.emoji} ${esc(c.key)}</span><span class="bar"><i style="width:${(n / max) * 100}%"></i></span><span class="n">${n}</span></div>`).join("") || '<p class="muted">아직 없어요</p>'}</div>
    ${expired.length ? `<h2 class="h2">기간 지난 구인구직 ${expired.length}건 <button class="btn sm ghost" id="purge">정리</button></h2>` : ""}`;
  $("#purge", body)?.addEventListener("click", async () => {
    if (!(await confirmBox(`기간이 지난 글 ${expired.length}건을 삭제할까요?`, { ok: "삭제", danger: true }))) return;
    await Promise.all(expired.map((j) => deleteJob(j.id).catch(() => {})));
    toast("정리했어요");
  });
}

// ── 회원 ───────────────────────────────
function members(body) {
  const q = MF.q.toLowerCase();
  let list = S.members.filter((m) =>
    (MF.show === "all" || (MF.show === "new" ? isNew(m, 7) : !m.approved)) &&
    (!q || [m.name, m.phone, m.church, m.role, m.no].join(" ").toLowerCase().includes(q)));
  list.sort(MF.sort === "name" ? (a, b) => koSort(a.name, b.name)
    : MF.sort === "church" ? (a, b) => koSort(a.church, b.church) || koSort(a.name, b.name)
    : (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const fresh = S.members.filter((m) => isNew(m)).length;
  body.innerHTML = `
    <div class="notice-box" style="margin-bottom:10px">가입은 승인 없이 바로 이용돼요. 매일 아침 텔레그램으로 오는 가입자 명단을 보고,
      가짜로 보이는 회원은 <b>이용 정지</b>해 주세요. 정지하면 글쓰기가 막히고 같은 번호로 다시 가입할 수 없어요.
      ${fresh ? `<br>🆕 최근 24시간 가입 <b>${fresh}명</b>` : ""}</div>
    <input class="input" id="mq" type="search" placeholder="이름, 전화번호, 교회, 직분" value="${esc(MF.q)}">
    <div class="filter-row">
      <select class="select" id="mshow"><option value="all">전체</option><option value="new" ${MF.show === "new" ? "selected" : ""}>최근 7일 가입</option><option value="blocked" ${MF.show === "blocked" ? "selected" : ""}>이용 정지</option></select>
      <select class="select" id="msort"><option value="new">가입순</option><option value="name" ${MF.sort === "name" ? "selected" : ""}>이름순</option><option value="church" ${MF.sort === "church" ? "selected" : ""}>교회순</option></select>
    </div>
    <div class="count">${list.length}명</div>
    <div class="card" id="mlist">${list.map((m) => `
      <div class="row-item">
        <div class="grow">${isNew(m) ? "🆕 " : ""}<b>${esc(m.name)}</b> ${m.approved ? "" : '<span class="status wait">정지</span>'} <span class="sub">${esc(m.role)} · ${esc(churchName(m.church))}${m.no ? " · " + esc(m.no) : ""}</span>
          <div class="sub">${esc(formatPhone(m.phone))} · 가입 ${esc(fmtDate(m.createdAt))} ${m.mustChangePw ? "· 🔑변경필요" : ""}</div></div>
        <div class="row-actions">
          ${m.approved ? `<button class="btn sm ghost" data-block="${esc(m.id)}" style="color:var(--danger)">이용 정지</button>` : `<button class="btn sm soft" data-unblock="${esc(m.id)}">정지 해제</button>`}
          <button class="btn sm ghost" data-more="${esc(m.id)}" aria-label="더보기">⋯</button>
        </div>
      </div>`).join("") || '<div class="empty">회원이 없어요</div>'}</div>`;
  const mq = $("#mq", body);
  mq.oninput = () => { MF.q = mq.value; members(body); const n = $("#mq", body); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  $("#mshow", body).onchange = (e) => { MF.show = e.target.value; members(body); };
  $("#msort", body).onchange = (e) => { MF.sort = e.target.value; members(body); };
  $("#mlist", body).onclick = async (e) => {
    const bl = e.target.closest("[data-block]"), ub = e.target.closest("[data-unblock]"), mo = e.target.closest("[data-more]");
    const who = (el, k) => S.members.find((m) => m.id === el.dataset[k]);
    try {
      if (bl) {
        const m = who(bl, "block");
        if (await confirmBox(`${m.name}님(${formatPhone(m.phone)})의 이용을 정지할까요?\n사업체 등록·글쓰기가 막히고, 같은 번호로 다시 가입할 수 없어요.\n이미 올린 사업체·글은 필요하면 따로 삭제해 주세요.`, { ok: "이용 정지", danger: true })) {
          await setBlocked(m, true); toast("이용을 정지했어요");
        }
      }
      if (ub) { await setBlocked(who(ub, "unblock"), false); toast("정지를 해제했어요"); }
    } catch (ex) { console.error(ex); toast("변경하지 못했어요"); }
    if (mo) memberMenu(S.members.find((m) => m.id === mo.dataset.more));
  };
}

function memberMenu(m) {
  if (!m) return;
  const bd = openSheet(`
    <p><b>${esc(m.name)}</b> ${esc(m.role)} · ${esc(churchName(m.church))}<br><span class="muted small">${esc(formatPhone(m.phone))}</span></p>
    <div class="card menu">
      <button data-reset>🔑 임시 비밀번호 발급 <span>›</span></button>
      <button class="danger" data-del>회원 삭제 <span>›</span></button>
    </div>
    <p class="hint">비밀번호는 암호화되어 있어 운영자도 볼 수 없어요. 잊어버린 회원에게는 임시 비밀번호를 발급해 주세요.</p>`, { title: "회원 관리" });
  $("[data-reset]", bd).onclick = async () => {
    if (!(await confirmBox(`${m.name}님에게 임시 비밀번호를 발급할까요?\n기존 비밀번호는 사용할 수 없게 돼요.`))) return;
    try {
      const r = await api("/api/admin/reset-password", { uid: m.id });
      openSheet(`<p>${esc(m.name)}님의 임시 비밀번호</p>
        <p style="font-size:1.6rem;font-weight:800;letter-spacing:.08em;text-align:center;margin:16px 0">${esc(r.tempPassword)}</p>
        <p class="hint">본인에게만 직접 전달해 주세요. 로그인 후 비밀번호 변경 안내가 표시돼요. 이 창을 닫으면 다시 볼 수 없어요.</p>`, { title: "임시 비밀번호" });
    } catch (e) { toast(e.status === 403 ? "관리자 권한이 없어요" : "서버에 연결하지 못했어요"); }
  };
  $("[data-del]", bd).onclick = async () => {
    const typed = await promptBox(`${m.name}님의 회원 정보와 로그인 계정을 삭제해요.\n확인을 위해 '삭제'라고 입력해 주세요.`);
    if (typed !== "삭제") return;
    try {
      await api("/api/admin/delete-member", { uid: m.id });
      toast("삭제했어요");
    } catch { toast("서버에 연결하지 못해 삭제하지 못했어요"); }
  };
}

// ── 사업체 ─────────────────────────────
function biz(body) {
  const f = biz.f || (biz.f = { q: "", show: "linked" });
  const q = f.q.toLowerCase();
  const list = S.biz.filter((b) => (f.show === "linked" ? b.ownerUid && !b.recommended : f.show === "rec" ? b.recommended : !b.ownerUid))
    .filter((b) => !q || [b.name, b.cat, b.ownerName, b.addr, b.claimPhone, b.mobile].join(" ").toLowerCase().includes(q))
    .sort((a, b) => koSort(a.name, b.name));
  body.innerHTML = `
    <input class="input" id="bq" type="search" placeholder="업체명, 업종, 대표, 번호" value="${esc(f.q)}">
    <div class="filter-row">
      <select class="select" id="bshow"><option value="linked">회원 연결됨</option><option value="rec" ${f.show === "rec" ? "selected" : ""}>⭐ 추천 업소</option><option value="un" ${f.show === "un" ? "selected" : ""}>미연결 (가입 대기)</option></select>
      <button class="btn sm primary" id="badd">+ 등록</button>
    </div>
    <div class="count">${list.length}곳 ${f.show === "un" ? "· 해당 번호로 가입하면 본인이 연결할 수 있어요" : ""}</div>
    <div class="card" id="blist">${list.map((b) => `
      <div class="row-item">
        <div class="grow"><b>${CAT_MAP[b.cat]?.emoji || "🏪"} ${esc(b.name)}</b>
          <div class="sub">${esc(b.cat)} · ${b.recommended ? "⭐ " + esc(b.recommendBy || "") + " 추천" : esc(b.ownerName || "-")} ${b.claimPhone ? "· 연결대기 " + esc(formatPhone(b.claimPhone)) : ""}</div></div>
        <div class="row-actions">
          <button class="btn sm ghost" data-view="${esc(b.id)}">보기</button>
          <button class="btn sm ghost" data-edit="${esc(b.id)}">수정</button>
          ${b.recommended || !b.ownerUid ? `<button class="btn sm ghost" data-xfer="${esc(b.id)}">소유자 넘기기</button>` : ""}
          <button class="btn sm ghost" data-del="${esc(b.id)}" style="color:var(--danger)">삭제</button>
        </div>
      </div>`).join("") || '<div class="empty">없어요</div>'}</div>`;
  const bq = $("#bq", body);
  bq.oninput = () => { f.q = bq.value; biz(body); const n = $("#bq", body); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  $("#bshow", body).onchange = (e) => { f.show = e.target.value; biz(body); };
  $("#badd", body).onclick = () => openBizForm();
  $("#blist", body).onclick = async (e) => {
    const v = e.target.closest("[data-view]"), ed = e.target.closest("[data-edit]"), d = e.target.closest("[data-del]");
    const xf = e.target.closest("[data-xfer]");
    if (xf) return transferSheet(S.biz.find((b) => b.id === xf.dataset.xfer));
    if (v) go("biz/" + v.dataset.view);
    if (ed) openBizForm(S.biz.find((b) => b.id === ed.dataset.edit));
    if (d) {
      const b = S.biz.find((x) => x.id === d.dataset.del);
      if (await confirmBox(`'${b.name}'을(를) 삭제할까요?`, { ok: "삭제", danger: true })) {
        try { await deleteBiz(b); toast("삭제했어요"); } catch { toast("삭제하지 못했어요"); }
      }
    }
  };
}

// 추천 업소·미연결 업체를 실제 사장님(가입 회원) 계정으로 넘김
function transferSheet(b) {
  const bd = openSheet(`
    <p><b>${esc(b.name)}</b>을(를) 사장님 계정으로 넘겨요.<br>넘긴 뒤에는 사장님이 직접 수정하고 구인 글을 올릴 수 있어요.</p>
    <div class="field"><label class="label" for="xPhone">사장님 휴대폰 번호 (가입한 번호)</label>
      <input class="input" id="xPhone" inputmode="tel" placeholder="010-0000-0000"></div>
    <div id="xWho" class="muted small"></div>
    <p class="err" id="xErr" role="alert"></p>
    <button class="btn primary block" id="xGo" disabled>넘기기</button>`, { title: "소유자 넘기기" });
  let who = null;
  const inp = $("#xPhone", bd), info = $("#xWho", bd), go_ = $("#xGo", bd);
  inp.oninput = () => {
    inp.value = formatPhone(inp.value);
    who = S.members.find((m) => m.phone === digits(inp.value)) || null;
    info.textContent = who ? `→ ${who.name} ${who.role} · ${churchName(who.church)}` : digits(inp.value).length >= 10 ? "이 번호로 가입한 회원이 없어요" : "";
    go_.disabled = !who;
  };
  go_.onclick = async () => {
    if (!who || !(await confirmBox(`'${b.name}'을(를) ${who.name}님에게 넘길까요?${b.recommended ? "\n추천 표시는 사라지고 회원 사업체가 돼요." : ""}`))) return;
    try { await transferBiz(b, who); closeSheet(); toast("넘겼어요"); }
    catch { $("#xErr", bd).textContent = "넘기지 못했어요. 다시 시도해 주세요"; }
  };
}

// ── 챗봇 답변 ──────────────────────────
function chat(body) {
  const open = S.chatQs.filter((q) => q.status === "open").sort((a, b) => (b.times || 0) - (a.times || 0));
  const done = S.chatQs.filter((q) => q.status === "answered").sort((a, b) => String(b.answeredAt).localeCompare(String(a.answeredAt))).slice(0, 20);
  body.innerHTML = `
    <p class="hint">AI 도우미가 답하지 못해 회원이 "확인 요청"한 질문이에요. 답변하면 질문한 회원 앱에 🔔 알림이 떠요.</p>
    <div class="stack">${open.map((q) => `
      <div class="card pad">
        <b>Q. ${esc(q.q)}</b> <span class="muted small">(${q.times || 1}명)</span>
        <textarea class="textarea" data-ans="${esc(q.id)}" style="min-height:80px;margin-top:8px" placeholder="답변 입력"></textarea>
        <label class="check"><input type="checkbox" data-faq="${esc(q.id)}" checked> 같은 질문에 자동으로 이 답변 사용</label>
        <div class="btn-row"><button class="btn sm ghost" data-skip="${esc(q.id)}">무시</button><button class="btn sm primary" data-send="${esc(q.id)}">답변 보내기</button></div>
      </div>`).join("") || '<div class="empty">대기 중인 질문이 없어요</div>'}</div>
    ${done.length ? `<h2 class="h2">최근 답변</h2><div class="card">${done.map((q) => `<div class="row-item"><div class="grow"><b>${esc(q.q)}</b><div class="sub">${esc(q.answer)}</div></div></div>`).join("")}</div>` : ""}`;
  body.onclick = async (e) => {
    const s = e.target.closest("[data-send]"), k = e.target.closest("[data-skip]");
    if (s) {
      const q = S.chatQs.find((x) => x.id === s.dataset.send);
      const a = body.querySelector(`[data-ans="${s.dataset.send}"]`).value.trim();
      if (!a) return toast("답변을 입력해 주세요");
      try { await answerChatQ(q, a, body.querySelector(`[data-faq="${s.dataset.send}"]`).checked); toast("답변했어요"); chat(body); }
      catch { toast("저장하지 못했어요"); }
    }
    if (k) { await dismissChatQ(S.chatQs.find((x) => x.id === k.dataset.skip)).catch(() => {}); chat(body); }
  };
}

// ── CSV 미리 등록 ──────────────────────
function parseCSV(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

function upload(body) {
  body.innerHTML = `
    <div class="card pad">
      <p style="margin-top:0"><b>엑셀(CSV)로 사업체 미리 등록</b></p>
      <p class="small muted">열 순서: <code>이름, 휴대폰, 교회, 직분, 업종, 업체명, 주소, 소개, 홈페이지, 매장전화</code><br>
      첫 줄(제목 행)은 건너뜁니다. 회원 계정은 만들지 않아요(비밀번호 보안). 해당 휴대폰 번호로 가입한 회원은 자기 사업체로 연결할 수 있어요. 이미 가입한 회원의 번호면 바로 연결돼요.</p>
      <label class="btn soft block" for="csvIn">CSV 파일 선택</label><input type="file" id="csvIn" accept=".csv,text/csv" hidden>
      <label class="check"><input type="checkbox" id="skip2"> 앞의 2줄 건너뛰기 (v1 양식)</label>
    </div>
    <div id="csvOut"></div>`;
  $("#csvIn", body).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    let text = await f.text();
    if (text.includes("\uFFFD")) { const buf = await f.arrayBuffer(); text = new TextDecoder("euc-kr").decode(buf); }
    const rows = parseCSV(text).slice($("#skip2", body).checked ? 2 : 1);
    const catKeys = CATS.map((c) => c.key);
    csvRows = rows.map((r) => {
      const [ownerName, mobile, church, role, cat, name, addr, desc, web, bizPhone] = r;
      const row = { ownerName, mobile, church, role, cat: catKeys.includes(cat) ? cat : "기타", name, addr, desc, web, bizPhone };
      row.status = !name ? "업체명 없음" : mobile && !isMobile(mobile) ? "휴대폰 형식 오류" : S.biz.some((b) => b.name === name && digits(b.mobile) === digits(mobile)) ? "이미 있음" : "OK";
      return row;
    });
    const ok = csvRows.filter((r) => r.status === "OK");
    $("#csvOut", body).innerHTML = `
      <p class="count">${csvRows.length}행 중 등록 가능 ${ok.length}건</p>
      <div class="table-wrap card"><table class="preview"><tr><th>상태</th><th>업체명</th><th>업종</th><th>대표</th><th>휴대폰</th><th>주소</th></tr>
      ${csvRows.slice(0, 200).map((r) => `<tr><td>${r.status === "OK" ? "✓" : esc(r.status)}</td><td>${esc(r.name)}</td><td>${esc(r.cat)}</td><td>${esc(r.ownerName)}</td><td>${esc(formatPhone(r.mobile))}</td><td>${esc(r.addr)}</td></tr>`).join("")}</table></div>
      <button class="btn primary block" id="csvGo" style="margin-top:10px" ${ok.length ? "" : "disabled"}>${ok.length}건 등록</button>`;
    $("#csvGo", body).onclick = async (ev) => {
      ev.target.disabled = true;
      try { const n = await importBizRows(ok); toast(`${n}건 등록했어요`); csvRows = []; upload(body); }
      catch (er) { console.error(er); toast("등록하지 못했어요"); ev.target.disabled = false; }
    };
  };
}

// ── 쇼핑 링크 ──────────────────────────
// 공지 탭 아래 제휴 쇼핑 칸. 서버가 매일 09시에 링크를 열어 보고 결과를 텔레그램·이 화면에 남긴다.
const MAP_APPS = [["naver", "네이버 지도", "🟢"], ["kakao", "카카오맵", "🟡"], ["tmap", "티맵", "🔵"]];
const ST_LABEL = { ok: ["ok", "정상"], broken: ["danger", "교체 필요"], unknown: ["warn", "자동 확인 불가"] };
function shop(body, force) {
  if (force || !shopDraft) shopDraft = shopLinks().map((l) => ({ ...l }));
  const st = S.shopStatus;
  const stOf = (url) => (st?.results || []).find((r) => r.url === url);
  body.innerHTML = `
    <div class="card pad">
      <p style="margin-top:0"><b>공지 탭 아래 쇼핑 칸</b> <span class="muted small">${shopDraft.length}칸 · 2열</span></p>
      <p class="small muted">새 링크를 받으면 주소 칸에 붙여넣고 <b>저장</b>을 누르세요. 바로 모든 회원 화면에 반영돼요.<br>
      로고는 서버가 매일 9시에 쇼핑몰 아이콘을 받아 비어 있는 칸에 채워요. 직접 올린 로고는 그대로 두고, 다른 쇼핑몰로 바꿀 땐 <b>로고 지우기</b>.<br>
      매일 오전 9시에 서버가 링크를 열어 보고, 끊긴 링크는 텔레그램으로 알려 드려요.
      ${st?.at ? `<br>마지막 확인: ${esc(ago(st.at))}` : "<br>아직 서버 확인 기록이 없어요(저장 후 다음 날 9시부터)."}</p>
    </div>
    <div class="stack" id="shopRows" style="margin-top:10px">${shopDraft.map((l, i) => {
      const r = stOf(l.url); const [cls, lab] = ST_LABEL[r?.state] || [];
      return `
      <div class="card pad" data-i="${i}">
        <div class="shop-row">
          ${okLogo(l.logo) ? `<span class="lg"><img src="${okLogo(l.logo)}" alt="${i + 1}번 로고"></span>`
            : `<input class="input" aria-label="${i + 1}번 아이콘(로고가 없을 때)" data-f="icon" value="${esc(l.icon || "")}" maxlength="4" style="text-align:center">`}
          <input class="input" aria-label="${i + 1}번 이름" data-f="name" value="${esc(l.name || "")}" maxlength="20" placeholder="쇼핑몰 이름">
        </div>
        <input class="input" style="margin-top:8px" aria-label="${i + 1}번 링크" data-f="url" value="${esc(l.url || "")}" inputmode="url" placeholder="https://… 수익(트래킹) 링크">
        ${r ? `<div class="shop-st"><span class="status ${cls}">${lab}</span> <span class="muted">${esc(r.reason || "")}</span></div>` : ""}
        <div class="btn-row" style="margin-top:8px">
          <button class="btn sm ghost" data-mv="-1" ${i ? "" : "disabled"} aria-label="위로">▲</button>
          <button class="btn sm ghost" data-mv="1" ${i < shopDraft.length - 1 ? "" : "disabled"} aria-label="아래로">▼</button>
          ${safeUrl(l.url) ? `<a class="btn sm soft" href="${esc(safeUrl(l.url))}" target="_blank" rel="noopener noreferrer">열기</a>` : ""}
          <label class="btn sm ghost">로고<input type="file" accept="image/*" data-logo hidden></label>
          ${okLogo(l.logo) ? `<button class="btn sm ghost" data-unlogo>로고 지우기</button>` : ""}
          <button class="btn sm ghost" data-rm style="color:var(--danger)">빼기</button>
        </div>
      </div>`; }).join("")}</div>
    <div class="btn-row" style="margin-top:10px">
      <button class="btn soft" id="shopAdd" ${shopDraft.length >= 12 ? "disabled" : ""}>＋ 칸 추가</button>
      <button class="btn primary" id="shopSave" style="flex:1">저장</button>
    </div>
    <p class="hint" id="shopErr" role="alert"></p>
    <div class="card pad" style="margin-top:18px" id="appLogos">
      <p style="margin-top:0"><b>🗺️ 지도 앱 로고</b> <span class="muted small">업체 상세 → 길찾기 화면</span></p>
      <p class="small muted">서버가 매일 9시에 비어 있는 로고를 받아 채워요. 못 받은 칸은 직접 올려 주세요(바로 저장돼요).</p>
      ${MAP_APPS.map(([k, name, emoji]) => {
        const l = okLogo(S.appLogos?.[k]);
        return `<div class="row" style="display:flex;align-items:center;gap:10px;margin-top:10px">
          <span class="shop-row"><span class="lg">${l ? `<img src="${l}" alt="${name} 로고">` : emoji}</span></span>
          <b style="flex:1">${name}</b>
          <label class="btn sm ghost">로고<input type="file" accept="image/*" data-app="${k}" hidden></label>
          ${l ? `<button class="btn sm ghost" data-unapp="${k}">지우기</button>` : ""}
        </div>`; }).join("")}
    </div>`;
  const al = $("#appLogos", body);
  al.onchange = async (e) => {
    const k = e.target.dataset.app; const f = e.target.files?.[0]; if (!k || !f) return;
    try { await saveAppLogo(k, await resizeImage(f, 128, 0.9)); toast("로고를 저장했어요"); }
    catch (er) { toast(er.message || "저장하지 못했어요"); }
  };
  al.onclick = async (e) => {
    const b = e.target.closest("[data-unapp]"); if (!b) return;
    try { await saveAppLogo(b.dataset.unapp, null); toast("지웠어요. 다음 점검 때 서버가 다시 받아요"); } catch { toast("지우지 못했어요"); }
  };
  const rows = $("#shopRows", body);
  rows.onchange = async (e) => {
    if (!e.target.matches("[data-logo]")) return;
    const c = e.target.closest("[data-i]"); const f = e.target.files[0]; if (!c || !f) return;
    try { shopDraft[+c.dataset.i].logo = await resizeImage(f, 128, 0.9); shop(body); toast("로고를 넣었어요. 저장을 눌러 주세요"); }
    catch (er) { toast(er.message || "이미지를 읽지 못했어요"); }
  };
  rows.oninput = (e) => {
    const f = e.target.dataset.f; const c = e.target.closest("[data-i]"); if (!f || !c) return;
    shopDraft[+c.dataset.i][f] = e.target.value;
  };
  rows.onclick = (e) => {
    const c = e.target.closest("[data-i]"); if (!c) return; const i = +c.dataset.i;
    const mv = e.target.closest("[data-mv]");
    if (mv) { const j = i + +mv.dataset.mv; [shopDraft[i], shopDraft[j]] = [shopDraft[j], shopDraft[i]]; return shop(body); }
    if (e.target.closest("[data-rm]")) { shopDraft.splice(i, 1); return shop(body); }
    if (e.target.closest("[data-unlogo]")) { delete shopDraft[i].logo; return shop(body); }
  };
  $("#shopAdd", body).onclick = () => { shopDraft.push({ name: "", icon: "🛍️", url: "" }); shop(body); };
  $("#shopSave", body).onclick = async (e) => {
    const err = $("#shopErr", body);
    const links = shopDraft.map((l) => ({
      name: (l.name || "").trim(), icon: (l.icon || "").trim() || "🛍️", url: safeUrl(l.url),
      ...(/^#[0-9a-f]{3,8}$/i.test(l.color || "") ? { color: l.color } : {}),
      ...(okLogo(l.logo) && l.logo.length < 80000 ? { logo: l.logo } : {}),
    }));
    const bad = links.findIndex((l) => !l.name || !l.url);
    if (bad >= 0) { err.textContent = `${bad + 1}번 칸의 ${links[bad].name ? "링크 주소를" : "이름을"} 확인해 주세요.`; return; }
    err.textContent = ""; e.target.disabled = true;
    try { await saveShop(links); shopDraft = null; toast("저장했어요"); } catch { err.textContent = "저장하지 못했어요. 잠시 후 다시 시도해 주세요."; }
    e.target.disabled = false;
  };
}

// ── 백업 ───────────────────────────────
function backup(body) {
  body.innerHTML = `
    <div class="card pad">
      <p style="margin-top:0"><b>전체 데이터 백업 (JSON)</b></p>
      <p class="small muted">회원·사업체·구인구직·공지·챗봇 답변을 내려받아요. 사진·첨부파일은 용량 때문에 제외돼요.<br>
      ⚠️ 회원 전화번호가 들어 있으니 안전한 곳에 보관하고 공유하지 마세요. 비밀번호는 포함되지 않아요.</p>
      <button class="btn primary block" id="bk">백업 파일 받기</button>
    </div>`;
  $("#bk", body).onclick = async (e) => {
    e.target.disabled = true;
    try {
      const data = await exportAll();
      const d = new Date(), p = (n) => String(n).padStart(2, "0");
      downloadText(`biznet_backup_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`, JSON.stringify(data, null, 1));
    } catch { toast("백업하지 못했어요"); }
    e.target.disabled = false;
  };
}
