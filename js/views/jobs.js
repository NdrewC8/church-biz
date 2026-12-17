// 구인구직: v1의 구인(사업체 명의) + 새로 추가한 구직(승인 회원 누구나). 게시 기간 10일.
import { S, activeJobs, myBiz, myUid, isApproved, bizById, saveJob, deleteJob } from "../store.js";
import { JOB_TYPES, JOB_DAYS } from "../config.js";
import { $, $$, esc, fmtDate, ago, toast, openSheet, closeSheet, confirmBox, ICON } from "../util.js";
import { go } from "../router.js";

let kind = "hire";
const SECTIONS = [["duty", "담당업무"], ["qual", "지원자격"], ["pref", "우대사항"], ["cond", "근무조건"]];
const SEEK_SECTIONS = [["duty", "희망 업무"], ["qual", "경력·자격"], ["cond", "희망 조건"]];

function dday(j) {
  if (!j.deadline) return "";
  const d = Math.ceil((new Date(j.deadline + "T23:59:59").getTime() - Date.now()) / 86400000);
  return d < 0 ? "마감" : d === 0 ? "오늘 마감" : `D-${d}`;
}

function jobCard(j) {
  const b = j.bizId ? bizById(j.bizId) : null;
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
      ${j.deadline ? `<span>📅 ~${esc(j.deadline)}</span>` : ""}
    </div>
    ${secs.filter(([k]) => j[k]).map(([k, label]) => `<div class="job-sec"><b>${label}</b><p>${esc(j[k])}</p></div>`).join("")}
    <div class="job-meta" style="margin-top:12px">
      <span>${esc(j.authorChurch ? j.authorChurch + "교회 " : "")}${esc(j.authorName)} · ${esc(ago(j.createdAt))}</span>
      <span class="muted">게시 종료 ${esc(fmtDate(j.expiresAt))}</span>
    </div>
    <div class="btn-row" style="margin-top:12px">
      ${b ? `<button class="btn sm soft" data-biz="${esc(b.id)}">사업체 보기</button>` : ""}
      ${canEdit ? `<button class="btn sm ghost" data-edit="${esc(j.id)}">수정</button><button class="btn sm ghost" data-del="${esc(j.id)}" style="color:var(--danger)">삭제</button>` : ""}
    </div>
  </article>`;
}

export const JobsView = {
  mount(el) {
    this.el = el;
    el.innerHTML = `
      <h1 class="h1">구인구직 ${isApproved() ? `<button class="btn sm primary" id="addJob">${ICON.plus} 글쓰기</button>` : ""}</h1>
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

function openJobForm(j = null, k = j?.kind || "hire") {
  if (!isApproved()) return toast("운영자 승인 후 글을 쓸 수 있어요");
  const bizList = S.isAdmin ? S.biz.filter((b) => b.ownerUid) : myBiz();
  if (k === "hire" && !bizList.length) {
    return toast("구인 글은 사업체를 먼저 등록해야 쓸 수 있어요");
  }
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
        <input class="input" type="date" id="jDead" value="${esc(j?.deadline)}"></div>` : ""}
      <p class="hint">연락은 사업체 상세의 전화 버튼으로 받아요. ${k === "seek" ? "구직 글에는 작성자 이름과 교회만 표시돼요. 연락처를 적지 않도록 주의해 주세요." : ""}</p>
      <p class="err" id="jErr" role="alert"></p>
      <button class="btn primary block" id="jSave" type="submit">${j ? "수정 완료" : "올리기"}</button>
    </form>`, { title: j ? "글 수정" : k === "hire" ? "구인 글쓰기" : "구직 글쓰기" });

  $("#jForm", bd).onsubmit = async (e) => {
    e.preventDefault();
    const v = (s) => ($(s, bd)?.value || "").trim();
    const data = { kind: k, title: v("#jTitle"), type: v("#jType"), salary: v("#jSalary"), location: v("#jLoc") };
    secs.forEach(([key]) => (data[key] = v("#j_" + key)));
    if (k === "hire") { data.bizId = v("#jBiz"); data.deadline = v("#jDead"); }
    const err = $("#jErr", bd);
    if (!data.title || !data.duty) return (err.textContent = `제목과 ${secs[0][1]}은(는) 필수예요`);
    const btn = $("#jSave", bd); btn.disabled = true;
    try { await saveJob(j?.id, data); closeSheet(); toast(j ? "수정했어요" : "올렸어요"); }
    catch (ex) { console.error(ex); err.textContent = "저장하지 못했어요"; btn.disabled = false; }
  };
}
