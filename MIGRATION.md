# v1 → v2 전환 절차

v1과 v2는 서로 다른 컬렉션을 쓴다(v1: `data/main`, v2: `biz_*`). 그래서 v2를 준비하는 동안 v1은 그대로 운영된다.
순서를 지키면 회원은 **기존 비밀번호 그대로** v2에 로그인할 수 있다.

준비물: Firebase 서비스 계정 키(JSON) — 콘솔 > 프로젝트 설정 > 서비스 계정 > 새 비공개 키. **git에 올리지 말 것.**

## ① Firestore 규칙 배포 (v1은 계속 동작)
`firestore.rules` 에는 v2 규칙 + v1 전환기간 규칙(열림) + 매매주 규칙이 모두 들어 있다.

```bash
npm i -g firebase-tools && firebase login
```

```bash
firebase deploy --only firestore:rules --project church-biz
```

같은 내용을 매매주 저장소(everydaywjesus)의 `firestore.rules` 에도 복사해 둔다.

## ② 데이터 이전 미리보기 → 실행
```bash
pip install firebase-admin pillow
```

```bash
python tools/migrate_v1_to_v2.py --key service-account.json
```

출력되는 회원 수, 약한 비밀번호 수, 사업체 연결/미연결 수, 건너뛴 회원을 확인한 뒤 실행한다.

```bash
python tools/migrate_v1_to_v2.py --key service-account.json --apply
```

v1에서 목록에 보이던 업체 중 회원이 아닌 사장님 업체(목사님·운영자 추천 업소)는 `--recommend "업체명=추천인"` 으로 관리자 계정의 추천 업소로 옮긴다(여러 번 사용 가능). 미리보기와 실행 모두에 같은 옵션을 붙인다.

```bash
python tools/migrate_v1_to_v2.py --key service-account.json --recommend "강릉당 커피콩빵=변승우 목사님" --apply
```

- 여러 번 실행해도 계정·사업체가 중복 생성되지 않는다(전환 직전에 한 번 더 실행해 최신 데이터 반영).
- 여러 번 실행해도 안전하다(이미 옮긴 회원·사진은 중복 생성하지 않고, v2에서 바뀐 비밀번호·찜은 건드리지 않음).
- v2에 이미 있는 업체·구인 글·공지는 다시 쓰지 않는다(앱에서 고친 내용 유지). 옮긴 문서 ID는 실행 폴더의 `v1_migrated_ids.json` 에 기록해, v2에서 지운 글도 되살리지 않는다. 이 파일은 지우지 말 것(개인정보 없음).
- 옮긴 회원은 모두 바로 이용 가능 상태(`approved:true`)가 된다. v2에는 가입 승인이 없고, 가짜 회원은 관리자가 '이용 정지'한다.
- v1 비밀번호가 비어 있던 회원은 임의 비밀번호로 만들어지므로 관리자 > 회원 > ⋯ > 임시 비밀번호 발급이 필요하다(출력의 건너뜀 목록에 표시).
- 실행 폴더에 `v1_backup_날짜.json` 이 생긴다. **평문 비밀번호가 들어 있으니** 안전한 곳에 보관하고, 전환이 끝나면 삭제한다.

## ③ 서버 API 설치 (챗봇·텔레그램·비밀번호 초기화)
```bash
mkdir -p /root/biznet_api && cd /root/biznet_api && python3 -m venv venv
```

server/ 의 파일들을 `/root/biznet_api/` 에 올리고 서비스 계정 키도 같은 폴더에 둔다.

```bash
/root/biznet_api/venv/bin/pip install -r /root/biznet_api/requirements.txt
```

```bash
cp /root/biznet_api/.env.example /root/biznet_api/.env && chmod 600 /root/biznet_api/.env
```

`.env` 에 ANTHROPIC_API_KEY, BIZ_SA_KEY(키 경로), BIZ_TG_TOKEN, BIZ_TG_CHAT_ID 를 채운다.
텔레그램 봇은 매매주 봇을 같이 써도 되고 새로 만들어도 된다.

```bash
cp /root/biznet_api/biznet-api.service /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now biznet-api
```

`nginx_biznet.conf` 의 location 블록을 ssbi.kr server 블록에 추가한 뒤:

```bash
nginx -t && systemctl reload nginx
```

```bash
curl -s https://ssbi.kr/biznet/health
```

```bash
/root/biznet_api/venv/bin/python /root/biznet_api/notify.py
```

매일 가입자 명단(가짜 회원 검수용) 타이머 설치 — 먼저 보내지 않고 내용만 확인:

```bash
cd /root/biznet_api && ./venv/bin/python daily_signups.py --print
```

```bash
cp /root/biznet_api/biznet-daily.service /root/biznet_api/biznet-daily.timer /etc/systemd/system/ && systemctl daemon-reload && systemctl enable --now biznet-daily.timer
```

```bash
systemctl list-timers biznet-daily.timer && systemctl start biznet-daily.service && journalctl -u biznet-daily -n 20 --no-pager
```

매일 09:00(KST)에 최근 24시간 가입자 명단(이름·번호·교회·직분·사업체, ⚠️ 의심 표시)과 CSV 파일이 텔레그램으로 온다.
명단 CSV에는 휴대폰 번호가 들어 있으니, 운영자 텔레그램 대화방에 다른 사람을 초대하지 않는다.

## ④ v2 공개 (main 머지)
`claude/v2-rebuild` 브랜치를 main 에 머지하면 beloved-biz.kr 이 v2로 바뀐다.
설치된 v1 앱은 `church_biz_app.html` 리다이렉트로 v2로 넘어간다.

머지 직전에 ②의 `--apply` 를 한 번 더 실행해 그 사이 v1 변경분을 반영한다.

## ⑤ v1 데이터 잠금 (머지 확인 후) — 2026-12 적용(firestore.rules 에 반영됨)
`firestore.rules` 의 v1 블록 두 개를 다음처럼 바꾸고 다시 배포한다.

```
match /data/{document=**} { allow read, write: if false; }
match /notifications/{document=**} { allow read, write: if false; }
```

```bash
firebase deploy --only firestore:rules --project church-biz
```

## ⑥ v1 평문 비밀번호 삭제
```bash
python tools/migrate_v1_to_v2.py --key service-account.json --purge-v1-passwords --apply
```

그리고 ②에서 만든 `v1_backup_*.json` 을 삭제한다(필요하면 비밀번호 없는 백업을 관리자 > 백업에서 새로 받는다).

## 회원 안내 문구 예시
> Biz-net이 새 버전으로 바뀌었습니다. 기존 휴대폰 번호와 비밀번호로 로그인하세요.
> 비밀번호가 짧거나 숫자만 있으면(예: 1111) 로그인 직후 새 비밀번호로 바꾸는 화면이 나옵니다.
> 비밀번호를 잊으셨다면 오픈채팅으로 문의해 주세요(운영자가 임시 비밀번호를 발급합니다).
