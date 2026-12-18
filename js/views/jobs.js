// 구인구직: v1의 구인(사업체 명의) + 새로 추가한 구직(회원 누구나). 게시 기간 10일.
import { S, activeJobs, myBiz, myUid, isActive, bizById, saveJob, deleteJob, sendContactRequest, sendApplication, maskName } from "../store.js";
import { JOB_TYPES, JOB_DAYS, churchName } from "../config.js";
import { $, $$, esc, fmtDate, ago, toast, openSheet, closeSheet, confirmBox, fieldError, telHref, formatPhone, ICON, shareLink, appUrl } from "../util.js";
import { go } from "../router.js";

let kind = "hire";
let focusId = null; // 공유 링크(#jobs/<id>)로 들어온 글
const SECTIONS = [["duty", "담당업무"], ["qual", "지원자격"], ["pref", "우대사항"], ["cond", "근무조건"]];
const SEEK_SECTIONS = [["duty", "희망 업무"], ["qual", "경력·자격"], ["cond", "희망 조건"]];

function dday(j) {
  if (!j.deadline) return "";
  const d = Math.ceil((new Date(j.deadline + "T23:59:59").getTime() - Date.now()) / 86400000);
  return d < 0 ? "마감" : d === 0 ? "오늘 마감" : `D-${d}`;
}

// 전화 버튼에 쓸 번호: 구인 글에서 사장님이 '전화 문의도 받기'를 켰을 때만(휴대폰 공개 시 휴대폰, 아니면 매장 전화).
// 구직은 번호 없음(연락 요청 방식)
function jobPhone(j, b) {
  if (j.kind === "seek" || !j.allowCall) return "";
  if (!b) return "";
  return b.mobile && b.mobilePublic !== false ? b.mobile : b.bizPhone || "";
}
const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };

// 구직 글 아래 버튼: 작성자 본인 → 받은 요청 수, 사업체 회원 → 연락 요청, 그 외 → 안내
function seekAction(j) {
  if (j.ownerUid === myUid()) {
    const n = S.reqIn.filter((r) => r.jobId === j.id).length;
    return `<button class="btn sm soft" data-myreq>📩 받은 연락 요청 ${n}건</button>`;
  }
  if (S.reqOut.some((r) => r.jobId === j.id)) return `<span class="status ok">📩 연락 요청함</span>`;
  if (isActive() && myBiz().length) return `<button class="btn sm primary" data-req="${esc(j.id)}">📩 연락 요청</button>`;
  return `<span class="muted small">사업체를 등록한 회원이 연락을 요청할 수 있어요</span>`;
}

// 구인 글 아래 버튼: 작성자 본인 → 받은 지원 수, 지원한 글 → 지원함, 그 외 활성 회원 → 지원하기
function hireAction(j) {
  if (j.ownerUid === myUid()) {
    const n = S.appIn.filter((r) => r.jobId === j.id).length;
    return `<button class="btn sm soft" data-myreq>📨 받은 지원 ${n}건</button>`;
  }
  if (S.appOut.some((r) => r.jobId === j.id)) return `<span class="status ok">📨 지원함</span>`;
  if (isActive()) return `<button class="btn sm primary" data-apply="${esc(j.id)}">📨 지원하기</button>`;
  return "";
}

function applySheet(j) {
  const m = S.member || {};
  const b = j.bizId ? bizById(j.bizId) : null;
  const mySeek = activeJobs().filter((x) => x.kind === "seek" && x.ownerUid === myUid());
  const bd = openSheet(`
    <p><b>${esc(j.title)}</b>${b ? `<br><span class="muted small">🏪 ${esc(b.name)}</span>` : ""}</p>
    <div class="field"><label class="label" for="aIntro">간단한 소개<span class="req">필수</span></label>
      <textarea class="textarea" id="aIntro" maxlength="500" style="min-height:90px" placeholder="예: 안녕하세요. ○○교회 집사입니다. 성실하게 일하겠습니다."></textarea></div>
    <div class="field"><label class="label" for="aCareer">경력·자격<span class="opt">선택</span></label>
      <textarea class="textarea" id="aCareer" maxlength="500" style="min-height:70px" placeholder="예: 카페 2년, 바리스타 자격증"></textarea></div>
    <div class="field"><label class="label" for="aAvail">가능한 요일·시간<span class="opt">선택</span></label>
      <input class="input" id="aAvail" maxlength="200" placeholder="예: 평일 오전, 주말 모두 가능"></div>
    ${mySeek.length ? `<div class="field"><label class="label" for="aSeek">내 구직 글 함께 보내기<span class="opt">선택</span></label>
      <select class="select" id="aSeek"><option value="">보내지 않음</option>${mySeek.map((x) => `<option value="${esc(x.id)}">${esc(x.title)}</option>`).join("")}</select></div>` : ""}
    <div class="notice-box">지원하면 사장님에게 <b>내 이름·직분·교회, 휴대폰 번호(${esc(formatPhone(m.phone))})</b>와 적은 내용이 전달돼요.
      사장님이 확인하고 연락을 드려요. 주민번호·주소 같은 개인정보는 적지 마세요.</div>
    <p class="err" id="aErr" role="alert"></p>
    <button class="btn primary block" id="aGo">지원서 보내기</button>`, { title: "지원하기" });
  $("#aGo", bd).onclick = async () => {
    const v = (s) => ($(s, bd)?.value || "").trim();
    const err = $("#aErr", bd);
    if (v("#aIntro").length < 2) return fieldError(bd, "#aIntro", "간단한 소개를 적어 주세요", err);
    $("#aGo", bd).disabled = true;
    try {
      await sendApplication(j, b, { intro: v("#aIntro"), career: v("#aCareer"), avail: v("#aAvail"), seekJob: mySeek.find((x) => x.id === v("#aSeek")) });
      closeSheet(); toast("지원서를 보냈어요");
    } catch (ex) { console.error(ex); err.textContent = "보내지 못했어요. 이미 지원했거나 글이 삭제되었을 수 있어요"; $("#aGo", bd).disabled = false; }
  };
}

function requestSheet(j) {
  const list = myBiz();
  const m = S.member || {};
  const bd = openSheet(`
    <p><b>${esc(j.title)}</b><br>${esc(j.authorName)}님에게 연락을 요청해요.</p>
    ${list.length > 1 ? `<div class="field"><label class="label" for="rBiz">어느 사업체로 요청할까요?</label>
      <select class="select" id="rBiz">${list.map((b) => `<option value="${esc(b.id)}">${esc(b.name)}</option>`).join("")}</select></div>`
      : `<p class="muted small">🏪 ${esc(list[0].name)}</p>`}
    <div class="field"><label class="label" for="rMsg">전할 말<span class="opt">선택, 300자</span></label>
      <textarea class="textarea" id="rMsg" maxlength="300" style="min-height:80px" placeholder="예: 주말 매장 업무 가능하신지 궁금해요. 편하실 때 연락 주세요."></textarea></div>
    <div class="notice-box">요청하면 구직자에게 <b>내 이름·직분·교회, 사업체명, 휴대폰 번호(${esc(formatPhone(m.phone))})</b>가 전달돼요.
      연락할지는 구직자가 정해요. 이력서는 연락이 닿은 뒤 직접 주고받아 주세요.</div>
    <p class="err" id="rErr" role="alert"></p>
    <button class="btn primary block" id="rGo">연락 요청 보내기</button>`, { title: "연락 요청" });
  $("#rGo", bd).onclick = async () => {
    const b = list.length > 1 ? list.find((x) => x.id === $("#rBiz", bd).value) : list[0];
    $("#rGo", bd).disabled = true;
    try { await sendContactRequest(j, b, $("#rMsg", bd).value.trim()); closeSheet(); toast("연락 요청을 보냈어요"); }
    catch (ex) { console.error(ex); $("#rErr", bd).textContent = "보내지 못했어요. 이미 요청했거나 글이 삭제되었을 수 있어요"; $("#rGo", bd).disabled = false; }
  };
}

function jobCard(j) {
  const b = j.bizId ? bizById(j.bizId) : null;
  const tel = jobPhone(j, b);
  const canEdit = j.ownerUid === myUid() || S.isAdmin;
  const secs = j.kind === "seek" ? SEEK_SECTIONS : SECTIONS;
  return `
  <article class="card job" id="job-${esc(j.id)}">
    ${j.kind === "seek" ? `<div class="seek-who">🙋 <b>${esc(j.authorName)}</b>${[j.gender, j.age ? j.age + "세" : "", churchName(j.authorChurch)].filter(Boolean).map((x) => ` · ${esc(x)}`).join("")}</div>` : ""}
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      ${j.type ? `<span class="type-badge">${esc(j.type)}</span>` : ""}
      ${dday(j) ? `<span class="dday">${esc(dday(j))}</span>` : ""}
    </div>
    <div class="job-head">
      <div class="job-t">${esc(j.title)}</div>
      <button class="icon-btn job-share" data-sharejob="${esc(j.id)}" aria-label="이 글 공유">${ICON.share}</button>
    </div>
    <div class="job-meta">
      ${b ? `<span>🏪 ${esc(b.name)}</span>` : ""}
      ${j.salary ? `<span>💰 ${esc(j.salary)}</span>` : ""}
      ${j.location ? `<span>📍 ${esc(j.location)}</span>` : ""}
      <span>📅 ${j.deadline ? `${esc(j.deadline.slice(5).replace("-", "/"))} 마감` : `${esc(fmtDate(j.expiresAt))}까지 게시`}</span>
    </div>
    ${secs.filter(([k]) => j[k]).map(([k, label]) => `<div class="job-sec"><b>${label}</b><p>${esc(j[k])}</p></div>`).join("")}
    <div class="job-meta" style="margin-top:12px">
      <span>${j.kind === "seek" ? "" : esc(j.authorChurch ? churchName(j.authorChurch) + " " : "") + esc(j.authorName) + " · "}${esc(ago(j.createdAt))}</span>
    </div>
    <div class="btn-row" style="margin-top:12px">
      ${tel ? `<a class="btn sm call" href="${telHref(tel)}">${ICON.phone} 전화하기</a>` : ""}
      ${b ? `<button class="btn sm soft" data-biz="${esc(b.id)}">사업체 보기</button>` : ""}
      ${j.kind === "seek" ? seekAction(j) : hireAction(j)}
      ${canEdit ? `<button class="btn sm ghost" data-edit="${esc(j.id)}">수정</button><button class="btn sm ghost" data-del="${esc(j.id)}" style="color:var(--danger)">삭제</button>` : ""}
    </div>
  </article>`;
}

export const JobsView = {
  mount(el, id) {
    this.el = el;
    focusId = id || null;
    el.innerHTML = `
      <h1 class="h1">구인구직 ${isActive() ? `<button class="btn sm primary" id="addJob">${ICON.plus} 글쓰기</button>` : ""}</h1>
      <div class="seg" role="group" aria-label="구분">
        <button data-kind="hire" aria-pressed="${kind === "hire"}">구인</button>
        <button data-kind="seek" aria-pressed="${kind === "seek"}">구직</button>
      </div>
      <p class="hint">글은 ${JOB_DAYS}일 동안 게시돼요.</p>
      <div class="stack" id="jlist" style="margin-top:10px"></div>`;
    $$("[data-kind]", el).forEach((b) => (b.onclick = () => {
      kind = b.dataset.kind;
      $$("[data-kind]", el).forEach((x) => x.setAttribute("aria-pressed", x.dataset.kind === kind));
      this.update();
    }));
    $("#addJob", el)?.addEventListener("click", () => openJobForm(null, kind));
    $("#jlist", el).addEventListener("click", async (e) => {
      const bz = e.target.closest("[data-biz]"); if (bz) return go("biz/" + bz.dataset.biz);
      const ap = e.target.closest("[data-apply]"); if (ap) return applySheet(S.jobs.find((j) => j.id === ap.dataset.apply));
      const rq = e.target.closest("[data-req]"); if (rq) return requestSheet(S.jobs.find((j) => j.id === rq.dataset.req));
      if (e.target.closest("[data-myreq]")) return go("my");
      const sh = e.target.closest("[data-sharejob]");
      if (sh) {
        const j = S.jobs.find((x) => x.id === sh.dataset.sharejob); if (!j) return;
        const head = j.kind === "seek" ? "구직" : "구인";
        return shareLink({ title: j.title, text: `사랑하는교회 Biz-net ${head} · ${j.title}`, url: appUrl("jobs/" + j.id) });
      }
      const ed = e.target.closest("[data-edit]"); if (ed) return openJobForm(S.jobs.find((j) => j.id === ed.dataset.edit));
      const del = e.target.closest("[data-del]");
      if (del && (await confirmBox("이 글을 삭제할까요?", { ok: "삭제", danger: true }))) {
        try { await deleteJob(del.dataset.del); toast("삭제했어요"); } catch { toast("삭제하지 못했어요"); }
      }
    });
    this.update();
  },
  update() {
    const box = $("#jlist", this.el); if (!box) return;
    const target = focusId && activeJobs().find((j) => j.id === focusId);
    if (target && (target.kind || "hire") !== kind) {
      kind = target.kind || "hire";
      $$("[data-kind]", this.el).forEach((x) => x.setAttribute("aria-pressed", x.dataset.kind === kind));
    }
    const list = activeJobs().filter((j) => (j.kind || "hire") === kind)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    box.innerHTML = list.length ? list.map(jobCard).join("")
      : `<div class="empty">${kind === "hire" ? "진행 중인 구인 글이 없어요" : "등록된 구직 글이 없어요"}</div>`;
    if (target) {
      focusId = null;
      const card = document.getElementById("job-" + target.id);
      if (card) requestAnimationFrame(() => { card.scrollIntoView({ block: "center" }); card.classList.add("hl"); });
    } else if (focusId && S.jobsReady) {
      focusId = null; toast("마감됐거나 삭제된 글이에요");
    }
  },
};

export function openJobForm(j = null, k = j?.kind || "hire") {
  if (!isActive()) return toast("이용이 정지된 계정이에요. 오픈채팅으로 문의해 주세요");
  const bizList = S.isAdmin ? S.biz.filter((b) => b.ownerUid) : myBiz();
  if (k === "hire" && !bizList.length) {
    const sd = openSheet(`
      <p>구인 글은 <b>내 사업체 이름으로</b> 올라가요.<br>사업체를 먼저 등록해 주세요. 1분이면 돼요.</p>
      <p class="muted small">일자리를 찾고 있다면 사업체 없이 <b>구직 글</b>을 올릴 수 있어요.</p>
      <div class="stack" style="margin-top:14px">
        <button class="btn primary block" data-n="biz">🏪 사업체 먼저 등록하기</button>
        <button class="btn soft block" data-n="seek">🙋 구직 글 쓰기</button>
      </div>`, { title: "사업체가 필요해요" });
    $$("[data-n]", sd).forEach((x) => (x.onclick = () => {
      closeSheet().then(() => {
        if (x.dataset.n === "biz") { go("list"); setTimeout(() => import("./biz.js").then((m) => m.openBizForm()), 300); }
        else openJobForm(null, "seek");
      });
    }));
    return;
  }
  const today = ymd(Date.now());
  const maxDay = ymd(j ? new Date(j.expiresAt).getTime() : Date.now() + JOB_DAYS * 86400000);
  const secs = k === "seek" ? SEEK_SECTIONS : SECTIONS;
  const bd = openSheet(`
    <form id="jForm" novalidate>
      ${k === "hire" ? `<div class="field"><label class="label" for="jBiz">사업체<span class="req">필수</span></label>
        <select class="select" id="jBiz">${bizList.map((b) => `<option value="${esc(b.id)}" ${j?.bizId === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></div>` : ""}
      ${k === "seek" ? `<div class="field-row">
        <div class="field"><label class="label" for="jGender">성별<span class="req">필수</span></label>
          <select class="select" id="jGender"><option value="">선택</option>${["남", "여"].map((g) => `<option ${j?.gender === g ? "selected" : ""}>${g}</option>`).join("")}</select></div>
        <div class="field"><label class="label" for="jAge">나이<span class="req">필수</span></label>
          <input class="input" id="jAge" type="number" inputmode="numeric" min="14" max="99" value="${esc(j?.age ?? "")}" placeholder="예: 45"></div>
      </div>` : ""}
      <div class="field"><label class="label" for="jTitle">제목<span class="req">필수</span></label>
        <input class="input" id="jTitle" maxlength="80" value="${esc(j?.title)}" placeholder="${k === "hire" ? "예: 주방 보조 구합니다" : "예: 경리·회계 업무 구합니다"}"></div>
      <div class="field"><label class="label" for="jType">고용 형태</label>
        <select class="select" id="jType"><option value="">선택 안 함</option>${JOB_TYPES.map((t) => `<option ${j?.type === t ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      ${secs.map(([key, label], i) => `<div class="field"><label class="label" for="j_${key}">${label}${i === 0 ? '<span class="req">필수</span>' : '<span class="opt">선택</span>'}</label>
        <textarea class="textarea" id="j_${key}" style="min-height:80px" maxlength="2000">${esc(j?.[key])}</textarea></div>`).join("")}
      <div class="field"><label class="label" for="jSalary">${k === "hire" ? "급여" : "희망 급여"}<span class="opt">선택</span></label>
        <input class="input" id="jSalary" maxlength="80" value="${esc(j?.salary)}"></div>
      <div class="field"><label class="label" for="jLoc">${k === "hire" ? "근무지" : "희망 지역"}<span class="opt">선택</span></label>
        <input class="input" id="jLoc" maxlength="120" value="${esc(j?.location)}"></div>
      ${k === "hire" ? `<div class="field"><label class="label" for="jDead">마감일<span class="opt">선택</span></label>
        <input class="input" type="date" id="jDead" min="${today}" max="${maxDay}" value="${esc(j?.deadline)}">
        <p class="hint">글은 ${JOB_DAYS}일 동안(${esc(maxDay)}까지) 게시돼요. 마감일은 그 안에서 고를 수 있어요.</p></div>` : ""}
      ${k === "seek" ? `<div class="notice-box">🔒 이름은 <b>${esc(maskName(S.member?.name))}</b>처럼 일부만 보이고, 휴대폰 번호는 공개되지 않아요.
          사업체 회원이 [연락 요청]을 보내면 마이페이지에 알림이 오고, 요청한 사장님 연락처를 볼 수 있어요.
          <br>본문에 연락처·주소·생년월일 같은 개인정보는 적지 마세요.</div>`
      : `<div class="field"><label class="check"><input type="checkbox" id="jCall" ${j?.allowCall ? "checked" : ""}> 전화 문의도 받기</label>
          <p class="hint">기본은 [지원하기]로 소개·경력을 받아 마이페이지에서 확인하는 방식이에요. 켜면 사업체 번호로 거는 [전화하기] 버튼도 함께 보여요.</p></div>`}
      <p class="err" id="jErr" role="alert"></p>
      <button class="btn primary block" id="jSave" type="submit">${j ? "수정 완료" : "올리기"}</button>
    </form>`, { title: j ? "글 수정" : k === "hire" ? "구인 글쓰기" : "구직 글쓰기" });

  $("#jForm", bd).onsubmit = async (e) => {
    e.preventDefault();
    const v = (s) => ($(s, bd)?.value || "").trim();
    const data = { kind: k, title: v("#jTitle"), type: v("#jType"), salary: v("#jSalary"), location: v("#jLoc") };
    secs.forEach(([key]) => (data[key] = v("#j_" + key)));
    if (k === "hire") { data.bizId = v("#jBiz"); data.deadline = v("#jDead"); data.allowCall = !!$("#jCall", bd)?.checked; }
    const err = $("#jErr", bd), bad = (s, m) => fieldError(bd, s, m, err);
    if (k === "seek") {
      data.gender = v("#jGender"); data.age = parseInt(v("#jAge"), 10);
      if (!data.gender) return bad("#jGender", "성별을 골라 주세요");
      if (!(data.age >= 14 && data.age <= 99)) return bad("#jAge", "나이를 숫자로 적어 주세요(14~99)");
    }
    if (!data.title) return bad("#jTitle", "제목을 입력해 주세요");
    if (!data.duty) return bad("#j_duty", `${secs[0][1]}를 입력해 주세요`);
    if (data.deadline && (data.deadline < today || data.deadline > maxDay)) return bad("#jDead", `마감일은 오늘부터 ${maxDay} 사이로 골라 주세요`);
    const btn = $("#jSave", bd); btn.disabled = true;
    try { await saveJob(j?.id, data); closeSheet(); toast(j ? "수정했어요" : "올렸어요"); }
    catch (ex) { console.error(ex); err.textContent = "저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요"; btn.disabled = false; }
  };
}
