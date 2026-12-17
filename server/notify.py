"""텔레그램 운영자 알림 (설정 없으면 아무것도 안 함) — 매매주 mmj_notify 와 같은 방식

.env
  BIZ_TG_TOKEN=봇토큰
  BIZ_TG_CHAT_ID=관리자채팅ID
  BIZ_TG_DAILY_MAX=30         (하루 최대 발송 수, 폭주 방지)

시험:  python notify.py
"""
import json
import os
import time
import urllib.parse
import urllib.request

_sent = []


def send(text, chat=None):
    tok = os.environ.get("BIZ_TG_TOKEN")
    chat = chat or os.environ.get("BIZ_TG_CHAT_ID")
    if not tok or not chat:
        return False
    now = time.time()
    _sent[:] = [t for t in _sent if now - t < 86400]
    if len(_sent) >= int(os.environ.get("BIZ_TG_DAILY_MAX", "30")):
        return False
    data = urllib.parse.urlencode({"chat_id": chat, "text": text[:4000],
                                   "disable_web_page_preview": "true"}).encode()
    try:
        with urllib.request.urlopen(f"https://api.telegram.org/bot{tok}/sendMessage", data=data, timeout=15) as r:
            ok = json.loads(r.read().decode()).get("ok", False)
            if ok:
                _sent.append(now)
            return ok
    except Exception as e:
        print("텔레그램 알림 실패:", e)
        return False


def send_document(filename, content: bytes, caption="", chat=None):
    """파일 첨부 발송(가입자 명단 CSV 등). 일일 발송 수 제한에 포함하지 않는다."""
    tok = os.environ.get("BIZ_TG_TOKEN")
    chat = chat or os.environ.get("BIZ_TG_CHAT_ID")
    if not tok or not chat:
        return False
    boundary = "----biznet" + str(int(time.time() * 1000))
    parts = []
    for k, v in (("chat_id", str(chat)), ("caption", caption[:1000])):
        parts.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode())
    parts.append((f'--{boundary}\r\nContent-Disposition: form-data; name="document"; filename="{filename}"\r\n'
                  f"Content-Type: text/csv\r\n\r\n").encode() + content + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    req = urllib.request.Request(f"https://api.telegram.org/bot{tok}/sendDocument", data=b"".join(parts),
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode()).get("ok", False)
    except Exception as e:
        print("텔레그램 파일 발송 실패:", e)
        return False


if __name__ == "__main__":
    print("보냄" if send("✅ Biz-net 알림 테스트입니다.") else "실패 (BIZ_TG_TOKEN / BIZ_TG_CHAT_ID 확인)")
