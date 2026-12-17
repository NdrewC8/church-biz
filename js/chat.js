// AI 안내 도우미 (매매주 챗봇 방식). 회원 전용, 서버가 로그인 토큰을 확인한다.
import { api } from "./auth.js";
import { isMember } from "./store.js";
import { $, esc, toast, openSheet, ICON } from "./util.js";

const TKEY = "biz_tickets";
const QUICK = ["카페 하는 성도 업체 있어요?", "인테리어 업체 추천해 주세요", "최근 공지 알려주세요", "구인 공고 있어요?"];
const log = []; // {who, text, followup?, q?}
let pollTimer;

const tickets = () => {
  try { return JSON.parse(localStorage.getItem(TKEY) || "[]").filter((t) => Date.now() - t.at < 7 * 86400000); } catch { return []; }
};
const saveTickets = (t) => localStorage.setItem(TKEY, JSON.stringify(t));

export function initChat() {
  const fab = $("#chatFab");
  fab.querySelector(".chat-fab-ic").innerHTML = ICON.chat;
  fab.onclick = openChat;
  pollAnswers();
  clearInterval(pollTimer);
  pollTimer = setInterval(pollAnswers, 60000);
}

export function setChatVisible(v) { $("#chatFab").hidden = !v; }

function render(box) {
  box.innerHTML = log.map((m, i) => `
    <div class="msg ${m.who}">${esc(m.text)}${m.followup ? `<br><button class="btn sm soft" data-later="${i}">네, 확인해 주세요</button>` : ""}</div>`).join("")
    || `<div class="msg bot">안녕하세요! Biz-net 안내 도우미예요.\n등록된 성도 사업체, 공지, 구인구직에 대해 물어보세요.</div>`;
  box.scrollTop = box.scrollHeight;
}

function openChat() {
  if (!isMember()) return toast("로그인 후 이용할 수 있어요");
  const answered = tickets().filter((t) => t.answer && !t.seen);
  answered.forEach((t) => { log.push({ who: "me", text: t.q }, { who: "bot", text: "🔔 운영자 답변: " + t.answer }); t.seen = true; });
  if (answered.length) { saveTickets(tickets().map((t) => answered.find((a) => a.id === t.id) || t)); updateDot(); }
  const bd = openSheet(`
    <div class="chat">
      <div class="chat-log" id="clog" aria-live="polite"></div>
      <div class="chips" id="cquick">${QUICK.map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div>
      <form class="chat-in" id="cform"><input class="input" id="cin" maxlength="200" placeholder="질문을 입력하세요" autocomplete="off" aria-label="질문">
        <button class="btn primary" id="csend">보내기</button></form>
      <p class="hint">AI가 등록된 정보만으로 답해요. 정확하지 않을 수 있으니 중요한 내용은 업체에 직접 확인하세요. 개인정보는 입력하지 마세요.</p>
    </div>`, { title: "AI 안내 도우미", wide: true });
  const box = $("#clog", bd);
  render(box);
  const ask = async (q) => {
    q = q.trim(); if (!q) return;
    log.push({ who: "me", text: q });
    log.push({ who: "bot", text: "답변을 찾고 있어요…" });
    render(box);
    $("#csend", bd).disabled = true;
    try {
      const r = await api("/api/chat", { q });
      log[log.length - 1] = { who: "bot", text: r.answer, followup: !!r.followup, q };
    } catch (e) {
      log[log.length - 1] = { who: "bot", text: e.status === 429 ? "질문이 많아요. 잠시 후 다시 시도해 주세요." : "지금은 답변 서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요." };
    }
    $("#csend", bd).disabled = false;
    render(box);
  };
  $("#cform", bd).onsubmit = (e) => { e.preventDefault(); const i = $("#cin", bd); ask(i.value); i.value = ""; };
  $("#cquick", bd).onclick = (e) => { const c = e.target.closest("[data-q]"); if (c) ask(c.dataset.q); };
  box.onclick = async (e) => {
    const b = e.target.closest("[data-later]"); if (!b) return;
    const m = log[+b.dataset.later]; m.followup = false;
    try {
      const r = await api("/api/later", { q: m.q });
      const t = tickets(); if (!t.some((x) => x.id === r.id)) t.push({ id: r.id, q: m.q, at: Date.now() }); saveTickets(t);
      log.push({ who: "bot", text: "운영자에게 전달했어요. 답변이 오면 이 버튼에 🔔 표시가 떠요." });
    } catch { log.push({ who: "bot", text: "전달하지 못했어요. 마이페이지의 오픈채팅으로 문의해 주세요." }); }
    render(box);
  };
}

async function pollAnswers() {
  if (!isMember()) return;
  const t = tickets(); let changed = false;
  for (const x of t.filter((x) => !x.answer)) {
    try {
      const r = await api("/api/answer?id=" + encodeURIComponent(x.id), null, "GET");
      if (r.status === "answered") { x.answer = r.answer; changed = true; }
    } catch { break; }
  }
  if (changed) { saveTickets(t); toast("🔔 문의하신 질문에 답변이 도착했어요"); }
  updateDot();
}

function updateDot() {
  const has = tickets().some((t) => t.answer && !t.seen);
  const dot = document.querySelector(".chat-dot");
  if (dot) dot.hidden = !has;
  $("#chatFab").setAttribute("aria-label", has ? "AI 안내 도우미 (새 답변 있음)" : "AI 안내 도우미 열기");
}
