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
