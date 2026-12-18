"""Biz-net v1(data/main) → v2(biz_* 컬렉션) 이전 스크립트

  기본은 '미리보기'(아무것도 쓰지 않음). 실제 이전은 --apply.

  pip install firebase-admin pillow
  python migrate_v1_to_v2.py --key service-account.json             # 미리보기
  python migrate_v1_to_v2.py --key service-account.json --apply     # 이전 실행 (여러 번 실행해도 중복 생성 안 됨)
  python migrate_v1_to_v2.py --key service-account.json --purge-v1-passwords   # 전환 완료 후: v1 평문 비밀번호 삭제

하는 일
  - 회원: Firebase Auth 계정 생성(비밀번호는 Firebase 가 해시로 보관). 회원은 기존 비밀번호로 로그인 가능.
          6자 미만(Firebase 최소 길이 미만) 비밀번호는 고정 접두어를 붙여 만들고, 앱이 로그인 때 자동으로 붙인다.
          8자 미만이거나 영문+숫자가 아닌 비밀번호(예: 1111)는 첫 로그인 때 변경을 강제(mustChangePw).
          평문 비밀번호는 v2 어디에도 저장하지 않는다.
  - 관리자: v1 관리자 번호의 계정을 biz_admins 에 등록.
  - 사업체: biz → 소유자 연결, bizDB 에만 있는 업체 → 미연결(claimPhone) 상태로 등록. 사진은 축소해 biz_media 로.
  - 구인: 기간(10일) 안 지난 글만. 공지: 첨부 이미지·파일을 biz_media 로.
  - 찜: 회원의 likes 로. 후기(reviews)는 v2에서 삭제된 기능이라 옮기지 않는다(백업 JSON 에는 남음).
  - 실행 전 data/main, data/notices 전체를 로컬 JSON 으로 백업한다.
"""
import argparse
import base64
import io
import json
import re
import sys
import uuid
from datetime import datetime, timedelta, timezone

ADMIN_PHONE = "01083880848"
LOGIN_DOMAIN = "member.beloved-biz.kr"
LEGACY_PREFIX = "v1-legacy:"  # js/auth.js 의 LEGACY_PREFIX 와 같아야 함
JOB_DAYS = 10
CATS = ["식음료", "쇼핑/유통", "의료/건강", "교육", "생활/서비스", "자동차/운수", "건설/시설", "비즈니스/전문서비스",
        "IT/정보통신", "농수산", "여가/숙박", "휴양관", "기타"]  # 지교회는 v2 에서 뺌 → 기타
CAT_MIGRATE = {
    "비즈니스": "비즈니스/전문서비스",
    "식품/음식점": "식음료", "카페": "식음료",
    "판매": "쇼핑/유통", "유통": "쇼핑/유통", "온라인판매": "쇼핑/유통", "귀금속/예물": "쇼핑/유통", "꽃집": "쇼핑/유통",
    "병원/의료": "의료/건강", "요양시설": "의료/건강",
    "서비스": "생활/서비스", "이미용": "생활/서비스", "인테리어": "생활/서비스", "간판/광고": "생활/서비스",
    "자동차": "자동차/운수", "운수": "자동차/운수", "렌탈": "자동차/운수",
    "건축/건설": "건설/시설", "설비": "건설/시설", "제조": "건설/시설",
    "보험": "비즈니스", "법률/세무": "비즈니스", "부동산": "비즈니스",
    "정보통신/컴퓨터": "IT/정보통신", "농업/임업/축산업": "농수산",
    "숙박": "여가/숙박", "스포츠": "여가/숙박",
    "그 외": "기타",
}
KST = timezone(timedelta(hours=9))


def digits(v):
    return re.sub(r"\D", "", str(v or ""))


def is_mobile(v):
    return bool(re.fullmatch(r"01[016789]\d{7,8}", digits(v)))


def weak(pw):
    pw = str(pw or "")
    return len(pw) < 8 or not re.search(r"[A-Za-z]", pw) or not re.search(r"\d", pw)


def ts_iso(ms):
    try:
        return datetime.fromtimestamp(float(ms) / 1000, KST).isoformat(timespec="seconds")
    except Exception:
        return datetime.now(KST).isoformat(timespec="seconds")


def cat_of(c):
    c = (c or "").strip()
    if c in CATS:
        return c
    return CAT_MIGRATE.get(c, "기타")


def safe_id(prefix, v):
    return prefix + re.sub(r"[^0-9A-Za-z_-]", "_", str(v))[:60]


def shrink(data_url, side=1280, q=78):
    """사진 축소 (Pillow 없으면 원본 유지)"""
    try:
        from PIL import Image
    except ImportError:
        return data_url
    m = re.match(r"data:image/[\w.+-]+;base64,(.*)$", data_url or "", re.S)
    if not m:
        return data_url
    try:
        im = Image.open(io.BytesIO(base64.b64decode(m.group(1)))).convert("RGB")
        im.thumbnail((side, side))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=q, optimize=True)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return data_url


def thumb(data_url):
    try:
        from PIL import Image, ImageOps
    except ImportError:
        return ""
    m = re.match(r"data:image/[\w.+-]+;base64,(.*)$", data_url or "", re.S)
    if not m:
        return ""
    try:
        im = Image.open(io.BytesIO(base64.b64decode(m.group(1)))).convert("RGB")
        im = ImageOps.fit(im, (160, 160))
        buf = io.BytesIO()
        im.save(buf, "JPEG", quality=70)
        return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return ""


JOB_SECTIONS = {"담당업무": "duty", "지원자격": "qual", "우대사항": "pref", "근무조건": "cond"}


def split_job_desc(desc):
    out, cur = {}, "duty"
    for line in str(desc or "").splitlines():
        m = re.match(r"\s*\[(.+?)\]\s*(.*)$", line)
        if m and m.group(1) in JOB_SECTIONS:
            cur = JOB_SECTIONS[m.group(1)]
            line = m.group(2)
        out[cur] = (out.get(cur, "") + "\n" + line).strip()
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--key", required=True, help="Firebase 서비스 계정 키(JSON) 경로")
    ap.add_argument("--apply", action="store_true", help="실제로 쓰기")
    ap.add_argument("--recommend", action="append", default=[], metavar="업체명=추천인",
                    help="회원이 아닌 사장님 업체를 관리자 계정의 '추천 업소'로 옮김. 예: --recommend \"강릉당 커피콩빵=변승우 목사님\" (여러 번 사용 가능)")
    ap.add_argument("--purge-v1-passwords", action="store_true", help="v1 data/main 의 평문 비밀번호 삭제 (전환 완료 후)")
    a = ap.parse_args()

    import firebase_admin
    from firebase_admin import auth, credentials, firestore

    firebase_admin.initialize_app(credentials.Certificate(a.key))
    db = firestore.client()

    main_doc = db.collection("data").document("main").get().to_dict() or {}
    notices_doc = db.collection("data").document("notices").get().to_dict() or {}

    if a.purge_v1_passwords:
        members = main_doc.get("members", [])
        n = sum(1 for m in members if "pw" in m)
        for m in members:
            m.pop("pw", None)
        if a.apply:
            db.collection("data").document("main").update({"members": members})
            print(f"v1 평문 비밀번호 {n}개 삭제 완료")
        else:
            print(f"[미리보기] v1 평문 비밀번호 {n}개를 삭제합니다. --apply 와 함께 실행하세요.")
        return

    stamp = datetime.now(KST).strftime("%Y%m%d_%H%M%S")
    backup = f"v1_backup_{stamp}.json"
    with open(backup, "w", encoding="utf-8") as f:
        json.dump({"main": main_doc, "notices": notices_doc}, f, ensure_ascii=False, default=str)
    print(f"v1 백업 저장: {backup}  (평문 비밀번호가 들어 있으니 안전하게 보관 후 삭제하세요)")

    W = a.apply
    report = {"members": 0, "members_weak_pw": 0, "members_skipped": [], "biz_linked": 0, "biz_unclaimed": 0,
              "jobs": 0, "jobs_expired": 0, "notices": 0, "media": 0, "biz_recommended": [],
              "kept_v2": {"biz": 0, "jobs": 0, "notices": 0}}

    # 다시 실행해도 v2에서 고친 내용을 덮어쓰지 않는다:
    # 이미 v2에 있는 문서는 건너뛰고, 한 번 옮긴 뒤 v2에서 지운 문서도 되살리지 않는다(옮긴 ID를 파일에 기록)
    LEDGER = "v1_migrated_ids.json"
    try:
        with open(LEDGER, encoding="utf-8") as f:
            ledger = set(json.load(f))
    except FileNotFoundError:
        ledger = set()
    copied = set()

    def in_v2(col, did):
        """v2에 이미 있거나(수정됐을 수 있음) 예전에 옮겼다가 v2에서 지운 문서면 True"""
        key = f"{col}/{did}"
        if key in ledger:
            return True
        if db.collection(col).document(did).get().exists:
            copied.add(key)
            return True
        return False
    recommend = {}
    for r in a.recommend:
        name, _, by = r.partition("=")
        if not name.strip() or not by.strip():
            sys.exit(f"--recommend 형식 오류: {r!r} (업체명=추천인)")
        recommend[name.strip()] = by.strip()[:60]

    def put_media(mid, owner_uid, data_url, kind, name=None):
        """문서 ID 를 고정해서 여러 번 실행해도 중복 생성되지 않게 한다"""
        if W:
            db.collection("biz_media").document(mid).set({
                "ownerUid": owner_uid, "data": data_url, "kind": kind, **({"name": name} if name else {}),
                "createdAt": datetime.now(KST).isoformat(timespec="seconds")})
        report["media"] += 1
        return mid

    # ── 회원 ──
    phone_to_uid = {}
    new_uids = set()
    admin_uid = None
    seen = set()
    members = sorted(main_doc.get("members", []), key=lambda m: not m.get("approved"))
    for m in members:
        d = digits(m.get("phone"))
        if not is_mobile(d):
            report["members_skipped"].append(f"{m.get('name')} (휴대폰 아님)")
            continue
        if d in seen:
            report["members_skipped"].append(f"{m.get('name')} (중복 번호)")
            continue
        seen.add(d)
        email = f"{d}@{LOGIN_DOMAIN}"
        try:
            uid = auth.get_user_by_email(email).uid
            exists = True
        except auth.UserNotFoundError:
            uid, exists = uuid.uuid4().hex[:28], False
        phone_to_uid[d] = uid
        pw = str(m.get("pw") or "")
        is_weak = weak(pw)
        report["members"] += 1
        report["members_weak_pw"] += int(is_weak)
        if d == ADMIN_PHONE:
            admin_uid = uid
        if not exists and W:
            # Firebase 는 6자 미만 비밀번호를 만들 수 없다 → 앱과 약속한 접두어를 붙여 저장(앱이 로그인 때 자동으로 붙임).
            # 어느 쪽이든 Firebase 가 해시로 보관하며, 이런 회원은 첫 로그인 때 변경을 강제한다.
            fb_pw = pw if len(pw) >= 6 else LEGACY_PREFIX + pw
            if not pw:
                fb_pw = uuid.uuid4().hex  # v1 비밀번호가 없던 회원 → 관리자가 임시 비밀번호를 발급해야 함
                report["members_skipped"].append(f"{m.get('name')} (비밀번호 없음: 관리자 초기화 필요)")
            auth.create_user(uid=uid, email=email, password=fb_pw, display_name=m.get("name") or None)
        ref = db.collection("biz_members").document(uid)
        if not W:
            continue
        if ref.get().exists:
            # 이미 옮긴 회원: v2에서 바뀐 것(비밀번호 변경 여부, 찜, 동의)은 건드리지 않고 기본 정보만 맞춘다
            ref.update({"name": m.get("name", ""), "church": m.get("church", ""), "role": m.get("role", ""),
                        "no": str(m.get("no") or ""),
                        "approved": True})  # v2는 승인 없이 이용(가짜는 매일 가입자 명단으로 확인 후 정지)
        else:
            new_uids.add(uid)
            ref.set({
                "name": m.get("name", ""), "phone": d, "church": m.get("church", ""), "role": m.get("role", ""),
                "no": str(m.get("no") or ""), "approved": True,
                "likes": [], "mustChangePw": is_weak,
                "consent": {"privacy": "v1", "migratedFromV1": True, "marketing": False},
                "createdAt": datetime.now(KST).isoformat(timespec="seconds"),
                "updatedAt": datetime.now(KST).isoformat(timespec="seconds"),
            })
    if W and admin_uid:
        db.collection("biz_admins").document(admin_uid).set({"phone": ADMIN_PHONE, "since": datetime.now(KST).isoformat()})

    member_by_phone = {digits(m.get("phone")): m for m in main_doc.get("members", [])}

    # ── 사업체 ──
    old_to_new = {}
    biz_all = {}
    for b in main_doc.get("bizDB", []):
        biz_all[str(b.get("id"))] = (b, False)
    for b in main_doc.get("biz", []):
        biz_all[str(b.get("id"))] = (b, True)  # biz(공개 목록)에 있으면 우선
    for old_id, (b, visible) in biz_all.items():
        new_id = safe_id("v1_", old_id)
        old_to_new[old_id] = new_id
        if in_v2("biz_businesses", new_id):
            cur = db.collection("biz_businesses").document(new_id).get()
            cur_d = cur.to_dict() if cur.exists else None
            # 예외: 아직 주인 없는 업체를 이번에 추천 업소로 지정하는 경우만 다시 쓴다
            if not (cur_d and not cur_d.get("ownerUid") and recommend.get((b.get("name") or "").strip())):
                report["kept_v2"]["biz"] += 1
                continue
        mobile = digits(b.get("phone") or b.get("ownerPhone"))
        owner_uid = phone_to_uid.get(mobile) if visible or mobile in phone_to_uid else None
        if not owner_uid and visible and digits(b.get("ownerPhone")) in phone_to_uid:
            owner_uid = phone_to_uid[digits(b.get("ownerPhone"))]
        rec_by = recommend.get((b.get("name") or "").strip()) if not owner_uid else None
        if rec_by:
            if not admin_uid:
                sys.exit("추천 업소로 옮기려면 관리자 계정이 필요합니다(관리자 번호 회원이 v1에 있어야 함)")
            owner_uid = admin_uid
            mobile = ""  # 회원이 아닌 사장님 휴대폰은 저장하지 않음(매장 전화만 공개)
        om = member_by_phone.get(mobile, {})
        photos = [p for p in (b.get("photos") or []) if isinstance(p, str) and p.startswith("data:image")][:5]
        shrunk = [shrink(p) for p in photos]
        imgs = [put_media(f"{new_id}_p{i}", owner_uid, p, "biz") for i, p in enumerate(shrunk)]
        kw = b.get("kw") or []
        if isinstance(kw, str):
            kw = [k.strip().lstrip("#") for k in kw.split(",") if k.strip()]
        doc = {
            "name": b.get("name", "")[:60], "cat": cat_of(b.get("cat")),
            "desc": (b.get("desc") or b.get("biz_desc") or "")[:2000], "addr": (b.get("addr") or "")[:200],
            "mobile": mobile if is_mobile(mobile) else "", "mobilePublic": True,
            "bizPhone": digits(b.get("bizPhone"))[:20], "regNo": str(b.get("regNo") or "")[:20],
            "web": (b.get("web") or "")[:300], "kw": kw[:10], "images": imgs,
            "thumb": thumb(shrunk[0]) if shrunk else "",
            "ownerUid": owner_uid,
            "ownerName": om.get("name") or b.get("ownerName") or b.get("owner") or "",
            "ownerChurch": om.get("church") or b.get("ownerChurch") or b.get("church") or "",
            "ownerRole": om.get("role") or b.get("ownerRole") or "",
            "claimPhone": None if owner_uid else (mobile if is_mobile(mobile) else None),
            "createdAt": ts_iso(b.get("id")), "updatedAt": datetime.now(KST).isoformat(timespec="seconds"),
            "migratedFrom": "v1",
        }
        if rec_by:
            doc.update({"recommended": True, "recommendBy": rec_by, "mobilePublic": False, "claimPhone": None,
                        "ownerName": "", "ownerChurch": "", "ownerRole": ""})
            report["biz_recommended"].append(f"{doc['name']} ({rec_by} 추천)")
        if not rec_by:
            report["biz_linked" if owner_uid else "biz_unclaimed"] += 1
        if W:
            db.collection("biz_businesses").document(new_id).set(doc)
            copied.add(f"biz_businesses/{new_id}")

    found = {x.rsplit(" (", 1)[0] for x in report["biz_recommended"]}
    for name in recommend:
        if name not in found:
            report["biz_recommended"].append(f"⚠️ '{name}' 을(를) 찾지 못했거나 이미 회원과 연결된 업체예요")

    # ── 찜 ──
    likes_by_uid = {}
    for lk in main_doc.get("likes", []):
        phone, _, bid = str(lk).partition("_")
        uid = phone_to_uid.get(digits(phone))
        if uid and bid in old_to_new:
            likes_by_uid.setdefault(uid, []).append(old_to_new[bid])
    if W:
        for uid, lst in likes_by_uid.items():
            if uid not in new_uids:
                continue  # 이미 옮긴 회원의 찜은 v2 쪽 값을 유지
            db.collection("biz_members").document(uid).set({"likes": lst[:500]}, merge=True)

    # ── 구인 ──
    now_ms = datetime.now(KST).timestamp() * 1000
    for j in main_doc.get("jobs", []):
        try:
            created = float(j.get("id"))
        except Exception:
            created = now_ms
        if now_ms - created > JOB_DAYS * 86400000:
            report["jobs_expired"] += 1
            continue
        if in_v2("biz_jobs", safe_id("v1_", j.get("id"))):
            report["kept_v2"]["jobs"] += 1
            continue
        owner = phone_to_uid.get(digits(j.get("authorPhone")))
        doc = {"kind": "hire", "title": (j.get("title") or "")[:80], "type": j.get("type") or "",
               "salary": j.get("salary") or "", "location": j.get("location") or "", "deadline": j.get("deadline") or "",
               "bizId": old_to_new.get(str(j.get("bizId")), ""), "ownerUid": owner,
               "authorName": j.get("authorName") or "", "authorChurch": member_by_phone.get(digits(j.get("authorPhone")), {}).get("church", ""),
               "createdAt": ts_iso(created), "expiresAt": ts_iso(created + JOB_DAYS * 86400000), **split_job_desc(j.get("desc"))}
        report["jobs"] += 1
        if W:
            db.collection("biz_jobs").document(safe_id("v1_", j.get("id"))).set(doc)
            copied.add(f"biz_jobs/{safe_id('v1_', j.get('id'))}")

    # ── 공지 ──
    for n in notices_doc.get("list", []):
        images, files = [], []
        nid = safe_id("v1_", n.get("id"))
        if in_v2("biz_notices", nid):
            report["kept_v2"]["notices"] += 1
            continue
        for i, f in enumerate(n.get("files") or []):
            data = f.get("data") or ""
            if (f.get("type") or "").startswith("image/") and data.startswith("data:image"):
                images.append(put_media(f"{nid}_i{i}", admin_uid, shrink(data, 1600), "notice"))
            elif data.startswith("data:"):
                files.append({"id": put_media(f"{nid}_f{i}", admin_uid, data, "file", f.get("name")), "name": f.get("name") or "첨부파일",
                              "size": int(f.get("size") or 0), "type": f.get("type") or ""})
        report["notices"] += 1
        if W:
            db.collection("biz_notices").document(safe_id("v1_", n.get("id"))).set({
                "title": n.get("title") or "", "content": n.get("content") or "", "pinned": bool(n.get("pinned")),
                "author": n.get("author") or "관리자", "images": images, "files": files, "link": None,
                "createdAt": ts_iso(n.get("id"))})
            copied.add(f"biz_notices/{nid}")

    if W:
        with open(LEDGER, "w", encoding="utf-8") as f:
            json.dump(sorted(ledger | copied), f, ensure_ascii=False)

    print(json.dumps(report, ensure_ascii=False, indent=1))
    if not admin_uid:
        print(f"⚠️ 관리자 번호({ADMIN_PHONE}) 회원이 없어 biz_admins 를 만들지 못했습니다. 콘솔에서 직접 추가하세요.")
    print("완료" if W else "[미리보기] 아무것도 쓰지 않았습니다. 실제 이전은 --apply")


if __name__ == "__main__":
    sys.exit(main())
