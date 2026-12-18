"""Biz-net v2 API (ssbi 서버, 포트 5783, nginx: /biznet/)

매매주 mmj_chat 구조를 따르되, 모든 요청은 Firebase 로그인 토큰을 확인한다.
(비회원은 챗봇·알림 API를 쓸 수 없음)

엔드포인트
  GET  /biznet/health
  POST /biznet/api/chat              {q}            회원: 업체·공지·구인구직 기반 답변
  POST /biznet/api/later             {q}            회원: "확인 후 답변" 요청 → 관리자 텔레그램 알림
  GET  /biznet/api/answer?id=XXXX                    회원: 요청한 질문의 답변 확인
  POST /biznet/api/notify/signup                     가입 직후 호출 → 관리자 텔레그램 알림
  POST /biznet/api/admin/reset-password {uid}        관리자: 임시 비밀번호 발급
  POST /biznet/api/admin/delete-member  {uid}        관리자: 회원 계정 완전 삭제(Auth + 프로필)

원칙
  - 전화번호 등 개인정보는 AI에 보내지 않는다(업체 대표번호도 제외, 업체명·업종·주소·소개만).
  - 저장하는 질문 텍스트는 mask_private() 로 전화번호를 가린다.
  - 자료에 없으면 지어내지 않고 NO_INFO 로 답한다 → 앱이 [확인 요청] 버튼을 띄운다.
"""
import hashlib
import os
import re
import secrets
import string
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from functools import wraps

from flask import Flask, g, jsonify, request

import notify

KST = timezone(timedelta(hours=9))
MODEL = os.environ.get("BIZ_MODEL", "claude-opus-5-5")
MOCK = os.environ.get("BIZ_MOCK") == "1"
ORIGINS = list(dict.fromkeys(
    ["https://beloved-biz.kr", "https://www.beloved-biz.kr", "https://ndrewc8.github.io"]
    + [o.strip() for o in os.environ.get("BIZ_ALLOW_ORIGINS", "").split(",") if o.strip()]))
RATE_PER_MIN = int(os.environ.get("BIZ_RATE_PER_MIN", "10"))
LATER_PER_HOUR = int(os.environ.get("BIZ_LATER_PER_HOUR", "6"))
READ_TTL = int(os.environ.get("BIZ_READ_TTL", "300"))
CACHE_TTL = int(os.environ.get("BIZ_CACHE_TTL", "3600"))
MAX_Q = 200

NO_INFO = "등록된 정보로는 정확히 답하기 어려워요. 운영자에게 확인해서 알려드릴까요?"
SYSTEM = f"""당신은 '사랑하는교회 Biz-net'(성도 비즈니스 네트워크) 앱의 안내 도우미입니다.
규칙:
- 반드시 [자료]에 있는 내용만 근거로 답합니다. 자료에 없는 업체·날짜·가격·연락처·링크는 절대 만들지 않습니다.
- 자료로 답할 수 없으면 정확히 이 문장만 답합니다: {NO_INFO}
- 업체를 추천할 때는 업체명과 업종, 간단한 이유를 쓰고 "앱 목록에서 업체명을 눌러 연락처를 확인하세요"라고 안내합니다.
- 개인 연락처나 회원 개인정보는 묻더라도 알려주지 않습니다.
- 한국어, 존댓말, 5문장 이내로 간결하게. 마크다운 표나 제목은 쓰지 않습니다."""

app = Flask(__name__)
app.json.ensure_ascii = False


# ───────── Firebase Admin ─────────
_db = None



def church_name(c):
    """서울 → 서울본교회, 그 외 → ○○지교회 (앱 표시와 같게)"""
    if not c or c.endswith("교회"):
        return c or ""
    return "서울본교회" if c == "서울" else c + "지교회"

def db():
    global _db
    if _db is None:
        import firebase_admin
        from firebase_admin import credentials, firestore

        if not firebase_admin._apps:
            firebase_admin.initialize_app(credentials.Certificate(os.environ["BIZ_SA_KEY"]))
        _db = firestore.client()
    return _db


def fb_auth():
    db()
    from firebase_admin import auth

    return auth


def is_admin(uid):
    return db().collection("biz_admins").document(uid).get().exists


# ───────── 공통: CORS / 속도 제한 / 인증 ─────────
@app.after_request
def cors(resp):
    origin = request.headers.get("Origin", "")
    if origin in ORIGINS:
        resp.headers["Access-Control-Allow-Origin"] = origin
        resp.headers["Vary"] = "Origin"
        resp.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization"
        resp.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    resp.headers["Cache-Control"] = "no-store"
    return resp


_hits = defaultdict(deque)


def rate_ok(key, limit, window):
    now = time.time()
    q = _hits[key]
    while q and now - q[0] > window:
        q.popleft()
    if len(q) >= limit:
        return False
    q.append(now)
    return True


def require_user(admin=False):
    def deco(fn):
        @wraps(fn)
        def inner(*a, **kw):
            if request.method == "OPTIONS":
                return ("", 204)
            h = request.headers.get("Authorization", "")
            if not h.startswith("Bearer "):
                return jsonify(error="login_required"), 401
            try:
                tok = fb_auth().verify_id_token(h[7:], check_revoked=True)
            except Exception:
                return jsonify(error="invalid_token"), 401
            g.uid = tok["uid"]
            if admin and not is_admin(g.uid):
                return jsonify(error="forbidden"), 403
            if not admin:
                snap = db().collection("biz_members").document(g.uid).get()
                if not snap.exists and not is_admin(g.uid):
                    return jsonify(error="not_member"), 403
                g.member = snap.to_dict() or {}
            return fn(*a, **kw)

        return inner

    return deco


def mask_private(text):
    """전화번호·이메일은 저장 전에 가린다"""
    text = re.sub(r"0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}", "***", text or "")
    return re.sub(r"[\w.+-]+@[\w-]+\.[\w.]+", "***", text)


def norm_q(q):
    q = re.sub(r"[\s\?\!\.\,~]+", "", (q or "").lower())
    return re.sub(r"(요|이?에요|인가요|나요|알려줘|알려주세요|좀)$", "", q)


def qid(q):
    return hashlib.sha1(norm_q(q).encode("utf-8")).hexdigest()[:10]


def now_iso():
    return datetime.now(KST).isoformat(timespec="seconds")


# ───────── 자료 (5분 캐시) ─────────
_rc = {}


def coll(name):
    hit = _rc.get(name)
    if hit and time.time() - hit[0] < READ_TTL:
        return hit[1]
    data = [dict(d.to_dict() or {}, id=d.id) for d in db().collection(name).stream()]
    _rc[name] = (time.time(), data)
    return data


def tokens(text):
    return [t for t in re.findall(r"[가-힣A-Za-z0-9]{2,}", text or "")]


def grams(text):
    """한글은 조사가 붙어도('법인컨설팅하는') 맞도록 두 글자 조각으로 비교한다"""
    out = set()
    for t in tokens(text):
        t = t.lower()
        out.update(t[i:i + 2] for i in range(len(t) - 1))
    return out


# 거의 모든 질문에 들어가 점수를 흐리는 조각
STOP_GRAMS = {"업체", "성도", "있나", "나요", "있어", "어요", "주세", "세요", "추천", "천해", "해주", "알려", "려주",
              "하는", "있는", "는성", "도가", "가있", "누구", "어디", "좀알", "공고"}


def score(text, qt):
    """qt: grams(질문). 질문 조각 중 자료에 들어 있는 개수"""
    text = (text or "").lower()
    return sum(1 for g in qt if g in text)


CAT_ALIAS = {"비즈니스": "비즈니스/전문서비스"}  # 앱 config.js 의 CAT_ALIAS 와 같게
ALL_BIZ_MAX = 40   # 보이는 업체가 이 수 이하면 점수와 상관없이 모두 보낸다(지금처럼 적을 때 놓치지 않게)
ALL_JOB_MAX = 20   # 구인구직은 최근 60개 안에서 고른다


def job_active(j):
    t = j.get("expiresAt")
    if not t:
        return True
    try:
        return datetime.fromisoformat(str(t).replace("Z", "+00:00")) > datetime.now(timezone.utc)
    except ValueError:
        return True


def build_context(q):
    """질문과 겹치는 자료를 골라 보낸다. 전화번호·소유자 이름은 넣지 않는다(교회·직분도 업체 소개용 교회만)."""
    qt = grams(q) - STOP_GRAMS
    out = []
    visible = [b for b in coll("biz_businesses") if b.get("ownerUid")]  # 미연결(숨김) 업체는 제외
    biz_name = {b["id"]: b.get("name", "") for b in visible}
    ranked = []
    for b in visible:
        blob = " ".join(str(b.get(k, "")) for k in ("name", "cat", "desc", "addr", "ownerChurch", "recommendBy"))
        blob += " " + " ".join(b.get("kw") or [])
        ranked.append((score(blob, qt), b))
    ranked.sort(key=lambda x: -x[0])
    pick = [b for s, b in ranked if s] if len(visible) > ALL_BIZ_MAX else [b for _, b in ranked]
    for b in pick[:ALL_BIZ_MAX]:
        rec = f" | ⭐ {b.get('recommendBy')} 추천" if b.get("recommended") else ""
        kw = ", ".join(b.get("kw") or [])
        out.append(f"[업체] {b.get('name')} | 업종: {CAT_ALIAS.get(b.get('cat'), b.get('cat'))} | 지역: {str(b.get('addr', ''))[:40]}"
                   f" | 교회: {church_name(b.get('ownerChurch', ''))}{rec}{' | 키워드: ' + kw if kw else ''}"
                   f" | 소개: {(b.get('desc') or '')[:200]}")
    if any(w in q for w in ("업종", "몇 개", "몇개", "카테고리", "분야")):
        cats = defaultdict(int)
        for b in visible:
            cats[CAT_ALIAS.get(b.get("cat", "기타"), b.get("cat", "기타"))] += 1
        out.append("[업종별 업체 수] " + ", ".join(f"{k} {v}곳" for k, v in sorted(cats.items())))
    notices = sorted(coll("biz_notices"), key=lambda n: n.get("createdAt", ""), reverse=True)
    for n in notices[:20]:
        blob = f"{n.get('title','')} {n.get('content','')}"
        if score(blob, qt) or any(w in q for w in ("공지", "소식", "행사")):
            out.append(f"[공지 {str(n.get('createdAt',''))[:10]}] {n.get('title')}: {(n.get('content') or '')[:400]}")
    jobs = sorted((j for j in coll("biz_jobs") if job_active(j)), key=lambda j: str(j.get("createdAt", "")), reverse=True)[:ALL_JOB_MAX * 3]
    ask_job = any(w in q for w in ("구인", "구직", "일자리", "채용", "알바", "아르바이트", "직원"))
    for j in jobs:
        blob = " ".join(str(j.get(k, "")) for k in ("title", "duty", "qual", "pref", "cond", "type", "salary", "location"))
        if ask_job or score(blob, qt):
            kind = "구인" if j.get("kind") == "hire" else "구직"
            parts = [f"[{kind}] {j.get('title')}"]
            if j.get("kind") == "hire" and biz_name.get(j.get("bizId")):
                parts.append(f"업체: {biz_name[j['bizId']]}")
            for k, label in (("type", "형태"), ("salary", "급여"), ("location", "장소"), ("deadline", "마감"),
                             ("duty", "하는 일"), ("qual", "자격"), ("pref", "우대"), ("cond", "근무 조건")):
                if j.get(k):
                    parts.append(f"{label}: {str(j[k])[:150]}")
            out.append(" | ".join(parts))
    return "\n".join(out[:60])


def qa_exact(q):
    n = norm_q(q)
    for x in coll("biz_chat_qa"):
        if norm_q(x.get("q", "")) == n and x.get("a"):
            return x["a"]
    return None


_ans_cache = {}


def ask_claude(q, ctx):
    if MOCK:
        return "(모의 응답)\n" + (ctx or NO_INFO)
    if not ctx.strip():
        return NO_INFO
    import anthropic

    client = anthropic.Anthropic()
    try:
        msg = client.beta.messages.create(
            model=MODEL,
            max_tokens=1500,
            system=SYSTEM,
            output_config={"effort": "low"},
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            messages=[{"role": "user", "content": f"오늘: {datetime.now(KST):%Y-%m-%d}\n\n[자료]\n{ctx}\n\n질문: {q}"}],
        )
    except anthropic.RateLimitError:
        return "지금 질문이 많아 잠시 후 다시 시도해 주세요."
    except anthropic.APIStatusError as e:
        app.logger.error("Claude API 오류 %s", e.status_code)
        return NO_INFO
    except anthropic.APIConnectionError:
        return "답변 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요."
    if msg.stop_reason == "refusal":
        return NO_INFO
    text = "".join(b.text for b in msg.content if getattr(b, "type", "") == "text").strip()
    return text or NO_INFO


# ───────── 엔드포인트 ─────────
@app.route("/biznet/health")
def health():
    return jsonify(ok=True, model=MODEL, mock=MOCK)


@app.route("/biznet/api/chat", methods=["POST", "OPTIONS"])
@require_user()
def api_chat():
    if not rate_ok("chat:" + g.uid, RATE_PER_MIN, 60):
        return jsonify(error="rate_limited", answer="잠시 후 다시 질문해 주세요."), 429
    q = ((request.get_json(silent=True) or {}).get("q") or "").strip()[:MAX_Q]
    if not q:
        return jsonify(error="empty"), 400
    ans = qa_exact(q)
    if ans:
        return jsonify(answer=ans, cached=True)
    key = norm_q(q)
    hit = _ans_cache.get(key)
    if hit and time.time() - hit[0] < CACHE_TTL:
        return jsonify(answer=hit[1], cached=True, followup=hit[1] == NO_INFO)
    ans = ask_claude(q, build_context(q))
    _ans_cache[key] = (time.time(), ans)
    return jsonify(answer=ans, cached=False, followup=ans == NO_INFO)


@app.route("/biznet/api/later", methods=["POST", "OPTIONS"])
@require_user()
def api_later():
    if not rate_ok("later:" + g.uid, LATER_PER_HOUR, 3600):
        return jsonify(error="rate_limited"), 429
    q = mask_private(((request.get_json(silent=True) or {}).get("q") or "").strip()[:MAX_Q])
    if not q:
        return jsonify(error="empty"), 400
    i = qid(q)
    ref = db().collection("biz_chat_questions").document(i)
    snap = ref.get()
    asked = (snap.to_dict() or {}).get("askers", []) if snap.exists else []
    if g.uid not in asked:
        asked.append(g.uid)
    ref.set({"q": q, "askers": asked[-50:], "times": len(asked), "status": "open",
             "updatedAt": now_iso(), **({} if snap.exists else {"createdAt": now_iso()})}, merge=True)
    if not snap.exists:
        notify.send(f"💬 Biz-net 확인 요청 질문 #{i}\n{q}\n\n앱 관리자 > 챗봇 답변에서 답해 주세요.")
    return jsonify(id=i)


@app.route("/biznet/api/answer")
@require_user()
def api_answer():
    i = re.sub(r"[^0-9a-f]", "", request.args.get("id", ""))[:10]
    snap = db().collection("biz_chat_questions").document(i).get()
    if not snap.exists:
        return jsonify(status="unknown")
    d = snap.to_dict() or {}
    if g.uid not in d.get("askers", []):
        return jsonify(status="unknown")
    if d.get("status") == "answered" and d.get("answer"):
        return jsonify(status="answered", answer=d["answer"], q=d.get("q"))
    return jsonify(status="open")


@app.route("/biznet/api/notify/signup", methods=["POST", "OPTIONS"])
@require_user()
def api_notify_signup():
    if not rate_ok("signup:" + g.uid, 2, 3600):
        return jsonify(ok=True)
    m = g.member
    # 가입은 승인 없이 바로 이용. 휴대폰 번호 등 자세한 명단은 매일 아침 daily_signups.py 가 보낸다
    notify.send(f"🙋 Biz-net 신규 가입\n{m.get('name','')} {m.get('role','')} · {church_name(m.get('church',''))}\n"
                f"가짜로 보이면 앱 관리자 > 회원에서 '이용 정지'해 주세요.")
    return jsonify(ok=True)


def temp_password():
    alphabet = string.ascii_letters + string.digits
    while True:
        p = "".join(secrets.choice(alphabet) for _ in range(8))
        if any(c.isdigit() for c in p) and any(c.isalpha() for c in p):
            return p


@app.route("/biznet/api/admin/reset-password", methods=["POST", "OPTIONS"])
@require_user(admin=True)
def api_admin_reset():
    uid = ((request.get_json(silent=True) or {}).get("uid") or "").strip()
    if not uid:
        return jsonify(error="uid"), 400
    pw = temp_password()
    auth = fb_auth()
    auth.update_user(uid, password=pw)
    auth.revoke_refresh_tokens(uid)
    db().collection("biz_members").document(uid).set({"mustChangePw": True, "updatedAt": now_iso()}, merge=True)
    return jsonify(tempPassword=pw)


@app.route("/biznet/api/admin/delete-member", methods=["POST", "OPTIONS"])
@require_user(admin=True)
def api_admin_delete():
    uid = ((request.get_json(silent=True) or {}).get("uid") or "").strip()
    if not uid or uid == g.uid:
        return jsonify(error="uid"), 400
    d = db()
    # 탈퇴와 같은 범위로 정리: 사업체(+사진) · 구인구직 글 · 프로필 · 로그인 계정
    for b in d.collection("biz_businesses").where("ownerUid", "==", uid).stream():
        for mid in (b.to_dict() or {}).get("images", []):
            d.collection("biz_media").document(mid).delete()
        b.reference.delete()
    for j in d.collection("biz_jobs").where("ownerUid", "==", uid).stream():
        j.reference.delete()
    d.collection("biz_members").document(uid).delete()
    try:
        fb_auth().delete_user(uid)
    except Exception as e:
        app.logger.warning("auth delete: %s", e)
    _rc.clear()
    return jsonify(ok=True)


if __name__ == "__main__":
    app.run(port=int(os.environ.get("BIZ_PORT", "5783")), debug=False)
