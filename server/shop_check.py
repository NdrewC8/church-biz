"""제휴 쇼핑 링크 점검 (daily_signups.py 가 매일 09시에 불러 쓴다)

각 링크를 실제로 열어 보고 세 가지로 나눈다.
  ok      : 정상으로 열림
  broken  : 교체 필요 (404/410, '판매 종료' 같은 문구가 보임. 일시품절은 다시 풀리므로 보지 않음)
  unknown : 자동 확인 불가 (사이트가 자동 접속을 막음·시간 초과 등) → 직접 한 번 눌러 보면 됨
주의: 무신사·컬리처럼 화면을 브라우저에서 그리는 사이트는 '판매 종료' 문구를 못 볼 수 있다.
"""
import socket
import urllib.error
import urllib.request

UA = ("Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36")
DEAD_WORDS = ["판매종료", "판매 종료", "판매가 종료", "판매 중지",
              "존재하지 않는 상품", "상품이 존재하지 않", "삭제된 상품", "종료된 기획전", "기획전이 종료",
              "종료된 이벤트", "페이지를 찾을 수 없", "page not found"]
MAX_READ = 800_000


def check_one(url, timeout=15):
    """→ (state, reason)"""
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read(MAX_READ).decode("utf-8", "ignore").lower()
    except urllib.error.HTTPError as e:
        if e.code in (404, 410):
            return "broken", f"페이지 없음({e.code})"
        return "unknown", f"자동 확인 차단({e.code})"
    except (urllib.error.URLError, socket.timeout, TimeoutError, ConnectionError) as e:
        return "unknown", "연결 안 됨"
    except Exception as e:  # noqa: BLE001 - 한 링크 오류로 보고서 전체가 멈추지 않도록
        return "unknown", f"확인 중 오류({type(e).__name__})"
    hit = next((w for w in DEAD_WORDS if w.lower() in body), None)
    if hit:
        return "broken", f"'{hit}' 문구가 보임"
    return "ok", ""


def check_links(links):
    out = []
    for l in links:
        state, reason = check_one(l.get("url", ""))
        out.append({"name": l.get("name", ""), "url": l.get("url", ""), "state": state, "reason": reason})
    return out


def summary(results):
    """텔레그램 보고서에 붙일 몇 줄"""
    if not results:
        return ("🛍️ 쇼핑 링크: 아직 저장된 링크가 없어요.\n"
                "   앱 관리 > 🛍️ 쇼핑에서 [저장]을 한 번 눌러 주면 다음 날부터 점검해요.")
    bad = [r for r in results if r["state"] == "broken"]
    unk = [r for r in results if r["state"] == "unknown"]
    if not bad and not unk:
        return f"🛍️ 쇼핑 링크 {len(results)}개 모두 정상"
    lines = [f"🛍️ 쇼핑 링크 {len(results)}개 중 교체 필요 {len(bad)} · 확인 불가 {len(unk)}"]
    lines += [f"   ❌ {r['name']}: {r['reason']}" for r in bad]
    if unk:
        lines.append("   ❔ 직접 눌러 보세요: " + ", ".join(f"{r['name']}({r['reason']})" for r in unk))
    if bad:
        lines.append("   새 링크를 받아 앱 관리 > 🛍️ 쇼핑에 붙여넣고 [저장]")
    return "\n".join(lines)


# ───────── 로고 자동 채우기 ─────────
# 앱은 보안 정책(CSP)상 외부 이미지를 못 쓰므로, 서버가 각 쇼핑몰 홈의 아이콘(apple-touch-icon 등)을 받아
# data URL 로 biz_config/shop 의 links[].logo 에 넣는다. 관리자가 직접 올린 로고가 있으면 건드리지 않는다.
import base64
import re
from urllib.parse import urljoin, urlparse

# 수익 링크는 단축 주소라 그 주소의 아이콘이 아니라 쇼핑몰 홈의 아이콘을 받아야 한다.
# 홈이 자동 접속을 막는 곳이 있어 후보를 여러 개 둔다(앞에서부터 시도)
BRAND_HOME = {
    "coupang.com": ["https://www.coupang.com/", "https://m.coupang.com/"],
    "naver.me": ["https://shopping.naver.com/", "https://www.naver.com/"],
    "naver.com": ["https://shopping.naver.com/", "https://www.naver.com/"],
    "ozip.me": ["https://ohou.se/"],
    "ohou.se": ["https://ohou.se/"],
    "kurly.com": ["https://www.kurly.com/"],
    "oy.run": ["https://www.oliveyoung.co.kr/", "https://m.oliveyoung.co.kr/"],
    "oliveyoung.co.kr": ["https://www.oliveyoung.co.kr/", "https://m.oliveyoung.co.kr/"],
    "musinsa.com": ["https://www.musinsa.com/"],
    "aliexpress.com": ["https://www.aliexpress.com/"],
    "amzn.to": ["https://www.amazon.com/"],
    "amazon.com": ["https://www.amazon.com/"],
}
LOGO_MAX = 40_000  # 받은 이미지 최대 크기(바이트). 문서 1MB 제한 안에 12칸이 들어가도록
LINK_TAG = re.compile(r"<link\b[^>]*>", re.I)
ATTR = re.compile(r'([a-z-]+)\s*=\s*["\']([^"\']*)["\']', re.I)


def homes_of(url):
    host = (urlparse(url).hostname or "").lower()
    for dom, homes in BRAND_HOME.items():
        if host == dom or host.endswith("." + dom):
            return homes
    return [f"https://{host}/"] if host else []


def sniff(data):
    """파일 앞부분으로 진짜 이미지인지 확인 → MIME 또는 None.
    (서버가 image/png 라고 하면서 차단 페이지를 주는 경우가 있어 Content-Type 은 믿지 않는다)"""
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:4] == b"GIF8":
        return "image/gif"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:4] == b"\x00\x00\x01\x00":
        return "image/x-icon"
    head = data[:600].lstrip().lower()
    if (head.startswith(b"<svg") or head.startswith(b"<?xml")) and b"<svg" in head:
        return "image/svg+xml"
    return None


def logo_ok(data_url):
    """이미 저장된 로고가 실제 이미지인지(깨진 로고는 다시 받는다)"""
    m = re.match(r"data:image/[a-z0-9.+-]+;base64,(.+)$", str(data_url or ""), re.I)
    if not m:
        return False
    try:
        return sniff(base64.b64decode(m.group(1))[:600]) is not None
    except Exception:  # noqa: BLE001
        return False


def _get(url, limit, timeout=15):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ko-KR,ko;q=0.9"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(limit + 1), r.geturl()


def icon_candidates(html, base):
    """홈 HTML 의 <link rel=...icon> 을 좋은 순서로: apple-touch-icon > 큰 icon > 나머지, 마지막에 기본 경로"""
    found = []
    for tag in LINK_TAG.findall(html):
        a = {k.lower(): v for k, v in ATTR.findall(tag)}
        rel, href = a.get("rel", "").lower(), a.get("href", "")
        if "icon" not in rel or not href or "mask-icon" in rel:
            continue
        size = max([int(n) for n in re.findall(r"(\d+)x\d+", a.get("sizes", ""))] or [0])
        score = (2 if "apple-touch-icon" in rel else 1, size if size <= 256 else 0)
        found.append((score, urljoin(base, href)))
    found.sort(key=lambda x: x[0], reverse=True)
    out = [u for _, u in found]
    out += [urljoin(base, "/apple-touch-icon.png"), urljoin(base, "/favicon.ico")]
    return list(dict.fromkeys(out))


def fetch_logo(url, log=None, homes=None):
    """→ data URL 또는 None (사이트가 막거나 아이콘을 못 찾으면 None → 앱은 이모지 표시)"""
    say = log or (lambda *_: None)
    for home in homes or homes_of(url):
        try:
            body, final = _get(home, MAX_READ)
            html = body.decode("utf-8", "ignore")
            say("홈", home, "→", final, len(body), "바이트")
        except Exception as e:  # noqa: BLE001
            html, final = "", home
            say("홈", home, "실패", type(e).__name__, getattr(e, "code", ""))
        for cand in icon_candidates(html, final)[:6]:
            try:
                data, _ = _get(cand, LOGO_MAX)
            except Exception as e:  # noqa: BLE001
                say("  아이콘", cand, "실패", type(e).__name__, getattr(e, "code", ""))
                continue
            mime = sniff(data)
            say("  아이콘", cand, len(data), "바이트", mime or "이미지 아님")
            if mime and 100 < len(data) <= LOGO_MAX:
                return f"data:{mime};base64,{base64.b64encode(data).decode()}"
    return None


def fill_logos(links):
    """로고가 없거나 깨진 칸만 채운다(관리자가 올린 정상 로고는 그대로)
    → (새 links, 바뀐 내용 목록). 목록이 비어 있지 않을 때만 저장하면 된다"""
    out, notes = [], []
    for l in links:
        l = dict(l)
        if not logo_ok(l.get("logo")):
            broken = bool(l.pop("logo", None))
            logo = fetch_logo(l.get("url", ""))
            if logo:
                l["logo"] = logo
                notes.append(l.get("name", ""))
            elif broken:
                notes.append(l.get("name", "") + "(깨진 로고 지움)")
        out.append(l)
    return out, notes


# 업체 상세 '길찾기'의 지도 앱 로고 → biz_config/app_logos {naver, kakao, tmap}
APP_HOMES = {
    "naver": ["https://map.naver.com/", "https://m.map.naver.com/"],
    "kakao": ["https://map.kakao.com/", "https://m.map.kakao.com/"],
    "tmap": ["https://www.tmap.co.kr/", "https://www.tmapmobility.com/"],
}
APP_NAMES = {"naver": "네이버 지도", "kakao": "카카오맵", "tmap": "티맵"}


def fill_app_logos(cur):
    """cur: 지금 문서 값(dict). 없거나 깨진 것만 받는다 → (바꿀 값 dict, 바뀐 이름 목록)"""
    upd, notes = {}, []
    for key, homes in APP_HOMES.items():
        if logo_ok(cur.get(key)):
            continue
        logo = fetch_logo("", homes=homes)
        if logo:
            upd[key] = logo
            notes.append(APP_NAMES[key])
    return upd, notes


if __name__ == "__main__":
    # 로고가 안 받아질 때 원인 보기:  venv/bin/python shop_check.py https://naver.me/xiL4orWs
    import sys
    if sys.argv[1:] == ["apps"]:  # 지도 앱 로고 받기 시험:  venv/bin/python shop_check.py apps
        for k, h in APP_HOMES.items():
            print("==", k)
            r = fetch_logo("", log=print, homes=h)
            print("결과:", (r[:40] + "…") if r else "못 받음")
        sys.exit()
    for u in sys.argv[1:]:
        print("==", u)
        r = fetch_logo(u, log=print)
        print("결과:", (r[:40] + "…") if r else "못 받음")
