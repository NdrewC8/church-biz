// 공지: 고정글 우선 정렬, 이미지 슬라이더(매매주 방식), 링크 버튼, 첨부파일
import { S, shopLinks, getMedia, putMedia, deleteMedia, saveNotice, deleteNotice } from "../store.js";
import { $, esc, nl2br, safeUrl, safeImg, fmtDate, ago, toast, openSheet, closeSheet, confirmBox, resizeImage, fileToDataUrl, ICON } from "../util.js";
import { openViewer } from "./biz.js";
import { SHOP_NOTICE } from "../config.js";

const open = new Set();
const sorted = () =>
  [...S.notices].sort((a, b) => (!!b.pinned - !!a.pinned) || String(b.createdAt).localeCompare(String(a.createdAt)));

export const NoticeView = {
  mount(el) {
    this.el = el;
    el.innerHTML = `
      <h1 class="h1">공지사항 ${S.isAdmin ? `<button class="btn sm primary" id="addN">${ICON.plus} 글쓰기</button>` : ""}</h1>
      <div class="stack" id="nlist"></div>
      <div id="shop"></div>`;
    // 로고 그림이 깨지면 이모지로 바꿔 보여 준다(CSP 상 onerror 속성은 못 씀)
    $("#shop", el).addEventListener("error", (e) => {
      const ic = e.target.closest?.(".ic.logo"); if (!ic) return;
      ic.classList.remove("logo"); ic.textContent = ic.dataset.emoji || "🛍️";
    }, true);
    $("#addN", el)?.addEventListener("click", () => openNoticeForm());
    $("#nlist", el).addEventListener("click", (e) => {
      const hd = e.target.closest("[data-toggle]");
      if (hd) { const id = hd.dataset.toggle; open.has(id) ? open.delete(id) : open.add(id); this.update(); return; }
      const ed = e.target.closest("[data-edit]");
      if (ed) return openNoticeForm(S.notices.find((n) => n.id === ed.dataset.edit));
      const del = e.target.closest("[data-del]");
      if (del) return removeNotice(S.notices.find((n) => n.id === del.dataset.del));
      const f = e.target.closest("[data-file]");
      if (f) return downloadFile(f.dataset.file, f.dataset.name);
    });
    this.update();
  },
  update() {
    const sh = $("#shop", this.el); if (sh) { const h = shopHtml(); if (sh.innerHTML !== h) sh.innerHTML = h; }
    const box = $("#nlist", this.el); if (!box) return;
    const list = sorted();
    if (!list.length) { box.innerHTML = `<div class="empty">${S.ready ? "아직 공지가 없어요" : ""}</div>`; return; }
    if (open.size === 0 && list[0]) open.add(list[0].id);
    box.innerHTML = list.map((n) => {
      const isOpen = open.has(n.id);
      const link = safeUrl(n.link?.url);
      return `
      <article class="card notice${n.pinned ? " pinned" : ""}">
        <button class="notice-hd" data-toggle="${esc(n.id)}" aria-expanded="${isOpen}">
          <span class="t">${n.pinned ? `<span class="pin">📌 고정</span> ` : ""}${esc(n.title)}
            <div class="d">${esc(fmtDate(n.createdAt))} · ${esc(ago(n.createdAt))}</div></span>
          <span aria-hidden="true">${isOpen ? "▴" : "▾"}</span>
        </button>
        ${isOpen ? `<div class="notice-bd">
          ${(n.images || []).length ? `<div class="slider" data-slider="${esc(n.id)}"><div class="slider-track"></div><div class="slider-dots">${n.images.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</div></div>` : ""}
          <div class="body">${nl2br(n.content)}</div>
          ${link ? `<a class="btn soft block" style="margin-top:12px" href="${esc(link)}" target="_blank" rel="noopener noreferrer">${esc(n.link.label || "바로가기")} ›</a>` : ""}
          ${(n.files || []).map((f) => `<button class="file-link" data-file="${esc(f.id)}" data-name="${esc(f.name)}">📎 ${esc(f.name)} <span class="muted small">(${Math.ceil((f.size || 0) / 1024)}KB)</span></button>`).join("")}
          ${S.isAdmin ? `<div class="btn-row"><button class="btn sm ghost" data-edit="${esc(n.id)}">수정</button><button class="btn sm ghost" data-del="${esc(n.id)}" style="color:var(--danger)">삭제</button></div>` : ""}
        </div>` : ""}
      </article>`;
    }).join("");
    box.querySelectorAll("[data-slider]").forEach((sl) => fillSlider(sl, S.notices.find((n) => n.id === sl.dataset.slider)));
  },
};

const okColor = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || "") ? c : "var(--card2)");
// 로고: 서버가 매일 쇼핑몰 아이콘을 받아 넣거나 관리자가 올린 data URL. 없으면 이모지
export const okLogo = (s) => (/^data:image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[a-z0-9+/=]+$/i.test(s || "") ? s : "");
function shopHtml() {
  const list = shopLinks().filter((s) => safeUrl(s.url));
  if (!list.length) return "";
  return `
  <section class="shop-sec" aria-labelledby="shopH">
    <h2 class="h2" id="shopH">🛍️ 쇼핑 전에 한 번 눌러 주세요</h2>
    <p class="hint" style="margin-top:-4px">Biz-net 운영에 보탬이 됩니다.</p>
    <div class="shop-grid">${list.map((s) => `
      <a class="shop" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer sponsored">
        ${okLogo(s.logo) ? `<span class="ic logo" data-emoji="${esc(s.icon || "🛍️")}" aria-hidden="true"><img src="${okLogo(s.logo)}" alt=""></span>`
          : `<span class="ic" style="background:${okColor(s.color)}" aria-hidden="true">${esc(s.icon || "🛍️")}</span>`}
        <b class="nm">${esc(s.name)}</b>
      </a>`).join("")}</div>
    <p class="shop-note">${esc(SHOP_NOTICE)}</p>
  </section>`;
}

async function fillSlider(sl, n) {
  const track = sl.querySelector(".slider-track");
  const dots = [...sl.querySelectorAll(".slider-dots i")];
  for (const id of n.images || []) {
    const m = await getMedia(id);
    const src = safeImg(m?.data);
    if (!src || !track.isConnected) continue;
    const img = document.createElement("img");
    img.src = src; img.alt = n.title; img.onclick = () => openViewer(src);
    track.appendChild(img);
  }
  if (dots.length < 2) sl.querySelector(".slider-dots").hidden = true;
  track.addEventListener("scroll", () => {
    const i = Math.round(track.scrollLeft / track.clientWidth);
    dots.forEach((d, k) => d.classList.toggle("on", k === i));
  }, { passive: true });
}

async function downloadFile(id, name) {
  const m = await getMedia(id);
  if (!m?.data) return toast("파일을 불러오지 못했어요");
  const a = document.createElement("a");
  a.href = m.data; a.download = name || "첨부파일"; a.click();
}

async function removeNotice(n) {
  if (!n || !(await confirmBox(`'${n.title}' 공지를 삭제할까요?`, { ok: "삭제", danger: true }))) return;
  try { await deleteNotice(n); toast("삭제했어요"); } catch { toast("삭제하지 못했어요"); }
}

function openNoticeForm(n = null) {
  const images = []; // {id?, data}
  const files = (n?.files || []).map((f) => ({ ...f }));
  const bd = openSheet(`
    <form id="nForm" novalidate>
      <div class="field"><label class="label" for="nTitle">제목<span class="req">필수</span></label>
        <input class="input" id="nTitle" maxlength="100" value="${esc(n?.title)}"></div>
      <div class="field"><label class="label" for="nBody">내용<span class="req">필수</span></label>
        <textarea class="textarea" id="nBody" style="min-height:160px">${esc(n?.content)}</textarea></div>
      <label class="check"><input type="checkbox" id="nPin" ${n?.pinned ? "checked" : ""}> 📌 상단 고정</label>
      <div class="field"><span class="label">사진<span class="opt">여러 장 가능, 슬라이드로 표시</span></span>
        <div class="photo-grid" id="nImgs"></div><input type="file" id="nImgIn" accept="image/*" multiple hidden></div>
      <div class="field"><span class="label">링크 버튼<span class="opt">선택</span></span>
        <input class="input" id="nLinkLabel" placeholder="버튼 이름 (예: 신청하기)" value="${esc(n?.link?.label)}" style="margin-bottom:6px">
        <input class="input" id="nLinkUrl" inputmode="url" placeholder="https://" value="${esc(n?.link?.url)}"></div>
      <div class="field"><span class="label">첨부파일<span class="opt">한 파일 700KB 이하 (PDF, 한글, 엑셀 등)</span></span>
        <div id="nFiles"></div>
        <label class="btn sm ghost" for="nFileIn" style="margin-top:6px">${ICON.plus} 파일 추가</label>
        <input type="file" id="nFileIn" multiple hidden></div>
      <p class="err" id="nErr" role="alert"></p>
      <button class="btn primary block" id="nSave" type="submit">${n ? "수정 완료" : "등록하기"}</button>
    </form>`, { title: n ? "공지 수정" : "공지 작성" });

  const grid = $("#nImgs", bd);
  const draw = () => {
    grid.innerHTML = images.map((p, i) => `<div class="ph"><img src="${safeImg(p.data)}" alt=""><button type="button" data-rm="${i}" aria-label="삭제">✕</button></div>`).join("")
      + `<label class="photo-add" for="nImgIn">${ICON.plus}</label>`;
    $("#nFiles", bd).innerHTML = files.map((f, i) => `<div class="file-link">📎 ${esc(f.name)} <span class="muted small">(${Math.ceil(f.size / 1024)}KB)</span><span style="flex:1"></span><button type="button" class="link-btn" data-frm="${i}">삭제</button></div>`).join("");
  };
  (n?.images || []).forEach(async (id) => { const m = await getMedia(id); if (m?.data) { images.push({ id, data: m.data }); draw(); } });
  draw();
  grid.onclick = (e) => { const r = e.target.closest("[data-rm]"); if (r) { images.splice(+r.dataset.rm, 1); draw(); } };
  $("#nFiles", bd).onclick = (e) => { const r = e.target.closest("[data-frm]"); if (r) { files.splice(+r.dataset.frm, 1); draw(); } };
  $("#nImgIn", bd).onchange = async (e) => {
    for (const f of e.target.files) { try { images.push({ data: await resizeImage(f, 1600) }); } catch (er) { toast(er.message); } }
    e.target.value = ""; draw();
  };
  $("#nFileIn", bd).onchange = async (e) => {
    for (const f of e.target.files) {
      if (f.size > 700 * 1024) { toast(`${f.name}: 700KB를 넘어요`); continue; }
      files.push({ name: f.name, size: f.size, type: f.type, data: await fileToDataUrl(f) });
    }
    e.target.value = ""; draw();
  };
  $("#nForm", bd).onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#nErr", bd);
    const title = $("#nTitle", bd).value.trim(), content = $("#nBody", bd).value.trim();
    if (!title || !content) return (err.textContent = "제목과 내용을 입력해 주세요");
    const url = $("#nLinkUrl", bd).value.trim();
    if (url && !safeUrl(url)) return (err.textContent = "링크 주소를 확인해 주세요");
    const btn = $("#nSave", bd); btn.disabled = true; err.textContent = "";
    try {
      const imgIds = [];
      for (const p of images) imgIds.push(p.id || (await putMedia(p.data, { kind: "notice" })));
      const fileMeta = [];
      for (const f of files) {
        const id = f.id || (await putMedia(f.data.replace(/^data:[^;]*;/, `data:${f.type && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(f.type) ? f.type : "application/octet-stream"};`), { kind: "file", name: f.name }));
        fileMeta.push({ id, name: f.name, size: f.size, type: f.type || "" });
      }
      const oldIds = [...(n?.images || []), ...(n?.files || []).map((f) => f.id)];
      const keep = new Set([...imgIds, ...fileMeta.map((f) => f.id)]);
      await saveNotice(n?.id, {
        title, content, pinned: $("#nPin", bd).checked, images: imgIds, files: fileMeta,
        link: url ? { label: $("#nLinkLabel", bd).value.trim() || "바로가기", url } : null,
      });
      deleteMedia(oldIds.filter((id) => !keep.has(id)));
      closeSheet(); toast(n ? "수정했어요" : "등록했어요");
    } catch (ex) {
      console.error(ex); err.textContent = "저장하지 못했어요. 파일이 너무 크지 않은지 확인해 주세요"; btn.disabled = false;
    }
  };
}
