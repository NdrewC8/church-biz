"""매일 1회 가입자 명단을 텔레그램으로 보낸다 (승인 대신 '가짜 가입 검수'용)

  보내는 것: 최근 24시간(또는 --hours) 동안 가입한 회원의 이름·휴대폰·교회·직분·교번·가입 시각·등록한 사업체,
            의심 표시(⚠️), 그리고 같은 내용의 CSV 파일.
            + 공지 탭 쇼핑 링크 점검 결과(shop_check.py). 결과는 biz_config/shop_status 에도 남겨 관리 화면에 보인다.
  가짜로 보이면: 앱 관리자 > 회원 > '이용 정지' (같은 번호로 재가입도 막힘)

실행
  python daily_signups.py            # 텔레그램으로 발송 (.env 의 BIZ_SA_KEY, BIZ_TG_TOKEN, BIZ_TG_CHAT_ID 사용)
  python daily_signups.py --print    # 보내지 않고 화면에만 출력(시험용)
  python daily_signups.py --hours 72 # 기간 바꾸기
  python daily_signups.py --print --no-shop  # 쇼핑 링크 점검 빼기
매일 실행은 biznet-daily.timer (매일 09:00 KST) 가 맡는다.
"""
import argparse
import csv
import io
import os
import re
from collections import Counter
from datetime import datetime, timedelta, timezone

import notify
import shop_check

KST = timezone(timedelta(hours=9))



def church_name(c):
    """서울 → 서울본교회, 그 외 → ○○지교회 (앱 표시와 같게)"""
    if not c or c.endswith("교회"):
        return c or ""
    return "서울본교회" if c == "서울" else c + "지교회"

def load_env(path=".env"):
    # systemd 는 EnvironmentFile 로 넣어 주지만, 손으로 실행할 때도 같은 설정을 쓰도록
    if not os.path.exists(path):
        return
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def parse_time(v):
    """앱은 UTC(…Z), 이전 스크립트는 KST(+09:00)로 저장 → 문자열 비교 대신 실제 시각으로 비교"""
    if not v:
        return None
    try:
        t = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        return t if t.tzinfo else t.replace(tzinfo=KST)
    except ValueError:
        return None


def fmt_phone(d):
    d = re.sub(r"\D", "", d or "")
    return f"{d[:3]}-{d[3:-4]}-{d[-4:]}" if len(d) in (10, 11) else d


def flags(m, name_count, biz_names):
    """가짜일 수 있는 신호. 확정이 아니라 '한 번 더 보세요' 표시"""
    f = []
    name = (m.get("name") or "").strip()
    if not re.fullmatch(r"[가-힣]{2,5}", name):
        f.append("이름이 한글 2~5자가 아님")
    if name_count.get(name, 0) > 1:
        f.append("같은 이름 회원 있음")
    digits = re.sub(r"\D", "", m.get("phone") or "")
    if re.search(r"(\d)\1{5,}", digits[3:]) or digits[3:] in ("12345678", "87654321"):
        f.append("번호 패턴이 이상함")
    if len(biz_names) >= 3:
        f.append(f"가입 직후 사업체 {len(biz_names)}개 등록")
    return f


def build(db, hours):
    now = datetime.now(KST)
    since = now - timedelta(hours=hours)
    members = [{"id": d.id, **d.to_dict()} for d in db.collection("biz_members").stream()]
    biz_by_owner = {}
    for d in db.collection("biz_businesses").stream():
        b = d.to_dict()
        if b.get("ownerUid"):
            biz_by_owner.setdefault(b["ownerUid"], []).append(b.get("name", ""))
    name_count = Counter((m.get("name") or "").strip() for m in members)

    new = [m for m in members if (parse_time(m.get("createdAt")) or since - timedelta(1)) >= since]
    new.sort(key=lambda m: parse_time(m.get("createdAt")))
    blocked = sum(1 for m in members if m.get("approved") is False)

    head = (f"📋 Biz-net 가입자 확인 ({since:%m/%d %H:%M} ~ {now:%m/%d %H:%M})\n"
            f"새 가입 {len(new)}명 · 전체 {len(members)}명 · 이용 정지 {blocked}명")
    if not new:
        return head + "\n\n새로 가입한 회원이 없어요.", None, 0

    lines, rows, warn = [], [], 0
    for i, m in enumerate(new, 1):
        bz = biz_by_owner.get(m["id"], [])
        fl = flags(m, name_count, bz)
        warn += bool(fl)
        t = parse_time(m.get("createdAt")).astimezone(KST)
        lines.append(
            f"{'⚠️' if fl else '·'} {i}. {m.get('name','')} {m.get('role','')} · {church_name(m.get('church',''))}"
            f"{' · 교번 ' + str(m['no']) if m.get('no') else ''}\n"
            f"   {fmt_phone(m.get('phone'))} · {t:%m/%d %H:%M} 가입"
            f"{' · 사업체: ' + ', '.join(bz) if bz else ''}"
            f"{chr(10) + '   ⚠️ ' + ' / '.join(fl) if fl else ''}")
        rows.append([m.get("name", ""), fmt_phone(m.get("phone")), m.get("church", ""), m.get("role", ""),
                     m.get("no", ""), f"{t:%Y-%m-%d %H:%M}", ", ".join(bz), " / ".join(fl)])

    tail = ("\n\n가짜로 보이면: 앱 관리자 > 회원 > '이용 정지'\n(글쓰기가 막히고 같은 번호로 재가입할 수 없어요)")
    text = head + (f" · ⚠️ 확인 필요 {warn}명" if warn else "") + "\n\n" + "\n".join(lines[:25])
    if len(lines) > 25:
        text += f"\n… 외 {len(lines) - 25}명은 첨부 파일을 확인해 주세요."
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["이름", "휴대폰", "교회", "직분", "교번", "가입 시각(KST)", "등록 사업체", "확인 필요"])
    w.writerows(rows)
    # 엑셀에서 한글이 깨지지 않도록 BOM 포함
    return text + tail, ("\ufeff" + buf.getvalue()).encode("utf-8"), len(new)


def shop_report(db):
    """쇼핑 링크 점검 → 보고서 몇 줄. 결과는 관리 화면용으로 biz_config/shop_status 에 저장"""
    try:
        snap = db.collection("biz_config").document("shop").get()
        links = (snap.to_dict() or {}).get("links", []) if snap.exists else []
        logo_note = ""
        if links:
            # 로고 없는 칸은 쇼핑몰 홈 아이콘을 받아 채운다(관리자가 올린 로고는 그대로)
            new_links, filled = shop_check.fill_logos(links)
            if filled:
                db.collection("biz_config").document("shop").update({"links": new_links})
                logo_note = "\n   🖼️ 로고 채움: " + ", ".join(filled)
        # 지도 앱 로고(길찾기 화면)도 비어 있으면 채운다
        app_ref = db.collection("biz_config").document("app_logos")
        app_snap = app_ref.get()
        upd, app_notes = shop_check.fill_app_logos((app_snap.to_dict() or {}) if app_snap.exists else {})
        if upd:
            upd["updatedAt"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            app_ref.set(upd, merge=True)
            logo_note += "\n   🗺️ 지도 앱 로고 채움: " + ", ".join(app_notes)
        results = shop_check.check_links(links)
        if links:
            db.collection("biz_config").document("shop_status").set(
                {"at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"), "results": results})
        return shop_check.summary(results) + logo_note
    except Exception as e:  # noqa: BLE001 - 점검이 실패해도 가입자 보고서는 보낸다
        return f"🛍️ 쇼핑 링크 점검 실패({type(e).__name__})"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--print", action="store_true", help="텔레그램으로 보내지 않고 출력만")
    ap.add_argument("--hours", type=int, default=24)
    ap.add_argument("--no-shop", action="store_true", help="쇼핑 링크 점검 빼기")
    a = ap.parse_args()
    load_env(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))

    import firebase_admin
    from firebase_admin import credentials, firestore
    if not firebase_admin._apps:
        firebase_admin.initialize_app(credentials.Certificate(os.environ["BIZ_SA_KEY"]))
    db = firestore.client()
    text, csv_bytes, n = build(db, a.hours)
    if not a.no_shop:
        text += "\n\n" + shop_report(db)

    if a.print:
        print(text)
        if csv_bytes:
            print("\n[첨부 CSV]\n" + csv_bytes.decode("utf-8-sig"))
        return
    ok = notify.send(text)
    if csv_bytes:
        notify.send_document(f"biznet_signups_{datetime.now(KST):%Y%m%d}.csv", csv_bytes, caption=f"가입자 {n}명 명단")
    print("보냄" if ok else "발송 실패 (BIZ_TG_TOKEN / BIZ_TG_CHAT_ID 확인)")


if __name__ == "__main__":
    main()
