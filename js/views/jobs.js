// 구인구직: v1의 구인(사업체 명의) + 새로 추가한 구직(회원 누구나). 게시 기간 10일.
import { S, activeJobs, myBiz, myUid, isActive, bizById, saveJob, deleteJob } from "../store.js";
import { JOB_TYPES, JOB_DAYS } from "../config.js";
import { $, $$, esc, fmtDate, ago, toast, openSheet, closeSheet, confirmBox, fieldError, telHref, formatPhone, ICON } from "../util.js";
import { go } from "../router.js";

let kind = "hire";
const SECTIONS = [["duty", "담당업무"], ["qual", "지원자격"], ["pref", "우대사항"], ["cond", "근무조건"]];
const SEEK_SECTIONS = [["duty", "희망 업무"], ["qual", "경력·자격"], ["cond", "희망 조건"]];

function dday(j) {
  if (!j.deadline) return "";
  const d = Math.ceil((new Date(j.deadline + "T23:59:59").getTime() - Date.now()) / 86400000);
  return d < 0 ? "마감" : d === 0 ? "오늘 마감" : `D-${d}`;
}

// 전화 버튼에 쓸 번호: 구인은 사업체(휴대폰 공개 시 휴대폰, 아니면 매장 전화), 구직은 작성자가 공개한 번호
function jobPhone(j, b) {
  if (j.kind === "seek") return j.contactPhone || "";
  if (!b) return "";
  return b.mobile && b.mobilePublic !== false ? b.mobile : b.bizPhone || "";
}
const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };

function jobCard(j) {
  const b = j.bizId ? bizById(j.bizId) : null;
  const tel = jobPhone(j, b);
  const canEdit = j.ownerUid === myUid() || S.isAdmin;
  const secs = j.kind === "seek" ? SEEK_SECTIONS : SECTIONS;
  return `
  <article class="card job">
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      ${j.type ? `<span class="type-badge">${esc(j.type)}</span>` : ""}
      ${dday(j) ? `<span class="dday">${esc(dday(j))}</span>` : ""}
    </div>
    <div class="job-t" style="margin-top:6px">${esc(j.title)}</div>
    <div class="job-meta">
      ${b ? `<span>🏪 ${esc(b.name)}</span>` : ""}
      ${j.salary ? `<span>💰 ${esc(j.salary)}</span>` : ""}
      ${j.location ? `<span>📍 ${esc(j.location)}</span>` : ""}
      <span>📅 ${j.deadline ? `${esc(j.deadline.slice(5).replace("-", "/"))} 마감` : `${esc(fmtDate(j.expiresAt))}까지 게시`}</span>
    </div>
    ${secs.filter(([k]) => j[k]).map(([k, label]) => `<div class="job-sec"><b>${label}</b><p>${esc(j[k])}</p></div>`).join("")}
    <div class="job-meta" style="margin-top:12px">
      <span>${esc(j.authorChurch ? j.authorChurch + "교회 " : "")}${esc(j.authorName)} · ${esc(ago(j.createdAt))}</span>
    </div>
    <div class="btn-row" style="margin-top:12px">
      ${tel ? `<a class="btn sm call" href="${telHref(tel)}">${ICON.phone} 전화하기</a>` : ""}
      ${b ? `<button class="btn sm soft" data-biz="${esc(b.id)}">사업체 보기</button>` : ""}
      ${!tel && j.kind === "seek" ? `<span class="muted small">연락처 비공개</span>` : ""}
      ${canEdit ? `<button class="btn sm ghost" data-edit="${esc(j.id)}">수정</button><button class="btn sm ghost" data-del="${esc(j.id)}" style="color:var(--danger)">삭제</button>` : ""}
    </div>
  </article>`;
}

export const JobsView = {
  mount(el) {
    this.el = el;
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
    const list = activeJobs().filter((j) => (j.kind || "hire") === kind)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    box.innerHTML = list.length ? list.map(jobCard).join("")
      : `<div class="empty">${kind === "hire" ? "진행 중인 구인 글이 없어요" : "등록된 구직 글이 없어요"}</div>`;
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
  const myPhone = S.member?.phone || "";
  const secs = k === "seek" ? SEEK_SECTIONS : SECTIONS;
  const bd = openSheet(`
    <form id="jForm" novalidate>
      ${k === "hire" ? `<div class="field"><label class="label" for="jBiz">사업체<span class="req">필수</span></label>
        <select class="select" id="jBiz">${bizList.map((b) => `<option value="${esc(b.id)}" ${j?.bizId === b.id ? "selected" : ""}>${esc(b.name)}</option>`).join("")}</select></div>` : ""}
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
      ${k === "seek" ? `<div class="field"><label class="check"><input type="checkbox" id="jContact" ${j?.contactPhone || !j ? "checked" : ""} ${myPhone ? "" : "disabled"}>
          회원에게 내 휴대폰 번호 공개 (${esc(formatPhone(myPhone))})</label>
        <p class="hint">공개하면 글에 [전화하기] 버튼이 생겨요. 끄면 연락받을 방법이 없으니, 본문에 연락처를 적지 않는 대신 이 칸을 켜 두세요.</p></div>`
      : `<p class="hint">글에는 사업체 연락처로 거는 [전화하기] 버튼이 붙어요.</p>`}
      <p class="err" id="jErr" role="alert"></p>
      <button class="btn primary block" id="jSave" type="submit">${j ? "수정 완료" : "올리기"}</button>
    </form>`, { title: j ? "글 수정" : k === "hire" ? "구인 글쓰기" : "구직 글쓰기" });

  $("#jForm", bd).onsubmit = async (e) => {
    e.preventDefault();
    const v = (s) => ($(s, bd)?.value || "").trim();
    const data = { kind: k, title: v("#jTitle"), type: v("#jType"), salary: v("#jSalary"), location: v("#jLoc") };
    secs.forEach(([key]) => (data[key] = v("#j_" + key)));
    if (k === "hire") { data.bizId = v("#jBiz"); data.deadline = v("#jDead"); }
    if (k === "seek" && $("#jContact", bd)?.checked && myPhone) data.contactPhone = myPhone;
    const err = $("#jErr", bd), bad = (s, m) => fieldError(bd, s, m, err);
    if (!data.title) return bad("#jTitle", "제목을 입력해 주세요");
    if (!data.duty) return bad("#j_duty", `${secs[0][1]}를 입력해 주세요`);
    if (data.deadline && (data.deadline < today || data.deadline > maxDay)) return bad("#jDead", `마감일은 오늘부터 ${maxDay} 사이로 골라 주세요`);
    const btn = $("#jSave", bd); btn.disabled = true;
    try { await saveJob(j?.id, data); closeSheet(); toast(j ? "수정했어요" : "올렸어요"); }
    catch (ex) { console.error(ex); err.textContent = "저장하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요"; btn.disabled = false; }
  };
}
