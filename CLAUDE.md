# 사랑하는교회 Biz-net v2 — Claude Code 작업 가이드

성도 비즈니스 네트워크 PWA. 2026-12 v2 리빌딩 기준 문서. 작업 전 실제 코드를 먼저 확인할 것.
v1(단일 HTML+JS, `data/main` 한 문서 저장)에서 v2로의 전환 절차는 `MIGRATION.md`.

## 기본 정보
- 운영 URL: https://beloved-biz.kr (GitHub Pages, repo: NdrewC8/church-biz)
- 스택: 빌드 없는 HTML + ES 모듈 JS + Firebase 모듈 SDK v10.12.0(CDN) + Firestore + Firebase Auth
- 같은 Firebase 프로젝트(church-biz)를 매매주(everydaywjesus.com, `ewj_*`)도 사용
  → **Firestore 규칙은 프로젝트에 하나뿐.** `firestore.rules` 에 매매주 규칙도 함께 들어 있다.
    매매주 저장소의 firestore.rules 로 배포하면 Biz-net 규칙이 사라지므로 두 파일을 같게 유지할 것.
- 서버 API(챗봇·텔레그램·관리자 기능): `server/` → ssbi 서버 `https://ssbi.kr/biznet/` (포트 5783, 매매주 mmj_chat 과 같은 서버)

## 파일 구조
| 경로 | 역할 |
|------|------|
| index.html | 앱 껍데기(헤더·탭바·CSP) |
| css/app.css | 디자인 토큰(로즈 핑크 + 더스티 하늘색, 라이트/다크, 큰 글씨 `html.fs-lg`) |
| fonts/pretendard/ | Pretendard 글꼴 직접 제공(외부 CDN 안 씀). 화면에 쓰인 글자 조각만 내려받음. SIL OFL 라이선스 동봉 |
| js/config.js | Firebase 웹 설정, API 주소, 교회 36곳, 직분, 업종 14개, 약관 문구 |
| js/fb.js | Firebase 초기화, 컬렉션 이름(`C`). localhost `?emu=1` 이면 에뮬레이터 연결 |
| js/store.js | 상태 `S`, 실시간 구독, 문서 단위 CRUD |
| js/auth.js | 로그인/가입/비밀번호/탈퇴, 서버 API 호출(`api()`) |
| js/router.js | 해시 라우터 `#notice #list #jobs #my #admin #biz/<id>` (v1 `#biz=<id>` 호환) |
| js/app.js | 탭바, 화면 전환, 스와이프, 설치, 공유, 글자 크기, SW 등록 |
| js/chat.js | AI 안내 도우미 위젯(확인 요청 티켓, 60초마다 답변 확인) |
| js/views/*.js | biz(목록·상세·등록) / notices / jobs / my / admin |
| sw.js | 앱 껍데기 네트워크 우선 + 이미지·글꼴 조각 캐시 우선. Firebase·API 응답은 캐시하지 않음 |
| church_biz_app.html | v1 주소 → `./` 로 넘기는 리다이렉트 (설치된 v1 PWA 대비, 지우지 말 것) |
| firestore.rules | 전체 규칙 (Biz-net v2 + v1 전환기간 + 매매주) |
| server/ | biznet_api.py(Flask), notify.py(텔레그램), daily_signups.py(매일 가입자 명단 + 쇼핑 링크 점검), shop_check.py(링크 점검), systemd·nginx 설정, .env.example |
| tools/migrate_v1_to_v2.py | v1 → v2 데이터 이전 (기본 미리보기, `--apply` 로 실행) |

## 로그인·보안 구조
- 화면은 "휴대폰 번호 + 비밀번호". 내부적으로 Firebase Auth 이메일 계정 `{숫자번호}@member.beloved-biz.kr`.
  → 비밀번호는 Firebase 가 해시로 보관. 앱·DB 어디에도 평문 없음. 운영자도 볼 수 없음(초기화만 가능).
- 비밀번호 규칙: 8자 이상, 영문+숫자. v1에서 옮긴 약한 비밀번호는 `mustChangePw:true` → 로그인 시 변경 강제.
- v1의 6자 미만 비밀번호(Firebase 최소 길이 미만)는 `v1-legacy:` 접두어를 붙여 계정을 만들었고, js/auth.js 가 로그인·재인증 실패 시 접두어를 붙여 한 번 더 시도한다.
  이전 스크립트의 `LEGACY_PREFIX` 와 auth.js 의 값은 반드시 같아야 함. 이전 회원이 모두 비번을 바꾼 뒤엔 이 재시도 코드를 지워도 된다.
- 관리자 = `biz_admins/{uid}` 문서 존재. 콘솔 또는 이전 스크립트로만 생성(클라이언트 쓰기 불가).
  (v1의 "전화번호 하드코딩 비교"는 프로필 번호만 바꾸면 관리자가 되는 구멍이 있었음)
- 화면에 넣는 모든 사용자 입력은 `esc()` 를 거친다. 링크는 `safeUrl()`, 이미지는 `safeImg()`(data:image 만).
- CSP: index.html `<meta>`. 스크립트는 self + gstatic 만. 새 외부 도메인 쓰면 CSP 에 추가해야 동작함.
- Firestore 오프라인 영구 캐시는 일부러 안 씀(공용 기기에 연락처 남지 않게).

## Firestore 구조 (문서 단위, 규칙으로 접근 제어)
| 컬렉션 | 내용 | 읽기 | 쓰기 |
|---|---|---|---|
| biz_members/{uid} | name, phone(숫자), church, role, no, approved(가입 시 true, false=이용 정지), likes[], consent{}, mustChangePw | 본인·관리자 | 본인(approved·번호 제외)·관리자 |
| biz_blocked/{phone} | 이용 정지 번호 (이 번호로는 재가입 불가) | 관리자 | 관리자 |
| biz_admins/{uid} | 관리자 표시 | 본인 | 없음(콘솔) |
| biz_businesses/{id} | name, cat, ownerUid, ownerName/Church/Role, mobile, mobilePublic, bizPhone, addr, desc, web, regNo, kw[], images[mediaId], thumb, claimPhone, recommended, recommendBy | 회원(연결된 업체만), 미연결 업체는 관리자·같은 번호 본인만 | 활성 회원(본인 것)·관리자 |
| biz_jobs/{id} | kind(hire/seek), title, duty, qual, pref, cond, type, salary, location, deadline, bizId, ownerUid, expiresAt | 회원 | 활성 회원·관리자. hire 는 본인 사업체만. contactPhone 금지, seek 글 authorName 은 가린 이름(김○○)만. hire 의 allowCall(bool)=true 일 때만 카드에 전화하기. seek 는 gender(남/여)·age(int 14~99) |
| biz_notices/{id} | title, content, pinned, images[], files[{id,name,size,type}], link{label,url} | 회원 | 관리자 |
| biz_media/{id} | data(data URL, <1MB), ownerUid, kind | 회원(ID로 단건만, 목록은 관리자) | 활성 회원 생성, 본인·관리자 삭제 |
| biz_contact_requests/{jobId}_{fromUid} | jobId, jobTitle, seekerUid, bizId, bizName, fromUid, fromName, fromRole, fromChurch, fromPhone, message, read, createdAt | 받은 구직자·보낸 사람·관리자 | 사업체(추천 업소 제외)를 가진 활성 회원이 seek 글에 생성(이름·번호는 본인 값), 구직자는 read 만 수정, 양쪽 삭제 |
| biz_applications/{jobId}_{fromUid} | jobId, jobTitle, ownerUid(받는 사장님), bizId, bizName, fromUid, fromName, fromRole, fromChurch, fromPhone, intro(필수), career, avail, seekJobId?, seekJobTitle?, read, createdAt | 받은 사장님·지원자·관리자 | 활성 회원이 남의 hire 글에 생성(이름·번호는 본인 값, 첨부 구직 글은 본인 것), 사장님은 read 만 수정, 양쪽 삭제 |
| biz_config/shop · shop_status · app_logos | shop: links[{name, icon, url, color?, logo?(data URL)}] ≤12, updatedAt, updatedBy / shop_status: at, results[{name,url,state,reason}] | shop 은 누구나(매매주 앱 하단에서도 사용), 나머지는 회원·관리자 | shop·app_logos{naver,kakao,tmap} 는 관리자 저장(서버도 빈 로고를 채움), shop_status 는 서버(관리자 SDK)만 |
| biz_notifications | 신규 가입 알림 (전화번호 없음) | 관리자 | 가입자 본인 생성 |
| biz_chat_questions / biz_chat_qa | 챗봇 확인요청 질문 / 운영자 답변(FAQ) | 관리자 | 서버 / 관리자 |
| data/*, notifications | **v1 데이터 (전환 기간만 열려 있음)** | | |

- **가입 승인 없음**: 가입하면 바로 이용(`approved:true`). 가짜 회원은 관리자 > 회원 > '이용 정지'
  → `approved:false` + `biz_blocked/{번호}` 생성(`store.setBlocked`). 규칙의 `isActive()` 가 글쓰기를 막고, 같은 번호 재가입도 막힘.
- 업종: config.js `CATS` 13개(지교회 뺌). 이름을 바꾸면 `CAT_ALIAS`(앱)·biznet_api.py `CAT_ALIAS`·migrate 스크립트에 옛 이름을 남긴다(예: 비즈니스 → 비즈니스/전문서비스).
- 지도 앱 로고(업체 상세 길찾기): biz_config/app_logos. 서버가 매일 비어 있는 로고를 받고, 관리 > 🛍️ 쇼핑 아래에서 직접 올릴 수 있다.
- 제휴 쇼핑: 공지 탭 아래 2열 쇼핑 칸. 링크는 관리 > 🛍️ 쇼핑에서 바꾸고(biz_config/shop, 없으면 config.js `SHOP_LINKS`), 매일 09시 보고서에 점검 결과(❌ 교체 필요 / ❔ 자동 확인 불가)가 붙는다. 제휴 표기 문구 `SHOP_NOTICE` 는 빼지 말 것(쿠팡·네이버 등 필수). 로고: CSP 상 외부 이미지 불가 → 서버(shop_check.fill_logos)가 매일 로고 없는 칸에 쇼핑몰 홈 아이콘을 data URL 로 채우고, 관리자는 직접 올리거나 지울 수 있다.
- 매매주 앱(www.everydaywjesus.com) 맨 아래에도 같은 쇼핑 칸이 있다. biz_config/shop 을 읽어 쓰므로 여기서 바꾸면 양쪽에 반영된다(못 읽으면 매매주 index.html 의 SHOP_DEFAULT).
- 가입자 검수: `server/daily_signups.py` 가 매일 09:00(KST) 최근 24시간 가입자 명단(번호 포함 CSV)을 운영자 텔레그램으로 보냄.
  이상한 이름·번호 패턴·동명이인·사업체 과다 등록은 ⚠️ 표시. systemd 타이머 `biznet-daily.timer`.
- 미연결 업체에는 v1 명단·CSV의 사장님 이름·번호가 들어 있다. 회원 앱은 `where("ownerUid","!=",null)` 로만 구독하고,
  규칙도 미연결 문서는 관리자와 `claimPhone == 내 번호` 인 회원만 읽게 막는다. 회원용 사업체 조회에 이 조건을 빼면 규칙에 막힌다.
- **추천 업소**: 회원이 아닌 사장님 업소를 관리자(목사님 등)가 추천해 올리는 것. 관리자 계정 소유 + `recommended:true`, `recommendBy`(추천인 자유 입력).
  카드에 "⭐ ○○ 추천"으로 표시하고 개인 휴대폰은 저장하지 않음(매장 전화만). 회원은 추천 표시를 달 수 없음(규칙).
  `myBiz()` 에서 빠지므로 관리자 탈퇴·구인 글 대상이 아님. 사장님이 가입하면 관리자 > 사업체 > '소유자 넘기기'(`store.transferBiz`).
- 사업체 연결: 관리자 CSV 업로드나 v1 이전으로 생긴 "미연결" 업체(`ownerUid:null, claimPhone`)는
  같은 번호로 가입한 회원이 마이페이지에서 연결 (규칙이 번호 일치를 확인).
- 사업체 삭제 시 사진(biz_media)과 그 업체 구인글도 함께 삭제 (`store.deleteBiz`).
- 구직 글은 이름을 가려(김○○) 저장하고 번호를 싣지 않는다. 사업체 회원이 '📩 연락 요청'을 보내면 요청자 연락처가 구직자에게만 전달되고, 구직자는 마이페이지에서 확인(탭 배지)·전화 여부를 정한다. 이력서는 받지 않는다.
- 구인구직 게시 기간 10일(`expiresAt`). 만료 글은 화면에서 숨기고, 관리자 > 통계에서 일괄 정리.

## 업종 대분류 (14개, js/config.js `CATS`)
식음료 / 쇼핑/유통 / 의료/건강 / 교육 / 생활/서비스 / 자동차/운수 / 건설/시설 / 비즈니스 / IT/정보통신 / 농수산 / 여가/숙박 / 휴양관 / 지교회 / 기타
- 표기는 슬래시(`/`). 휴양관은 독립 업종(v1은 로드 때마다 여가/숙박으로 바뀌던 버그가 있었음).
- v1 세부업종 → 대분류 변환표는 tools/migrate_v1_to_v2.py `CAT_MIGRATE` 에만 있음(앱에는 없음).

## 브랜드
- 색상은 원색을 피한 차분한 톤. 글자·링크·탭 강조 `#B4566E`(`--p`), 메인 버튼 `#D9798F`(`--btn`: 등록·매장 전화·채팅·선택 칩),
  보조 버튼 `#6F95AD`(`--btn2`: 휴대폰 전화), 연핑크 바탕 `#F9E4E9`(`--pl`). 색은 css/app.css 변수로만 바꾸고 직접 색 코드를 쓰지 않는다.
- 글자: 기본 17px(큰 글씨 20px), 가장 작은 글씨도 .76rem(약 13px) 이상으로 유지. 전화번호 등 숫자는 고정폭(`tabular-nums`).
- 업체 카드: 업종 배지는 이름 위, 키워드 태그는 상세 화면에만.
- 업종 색(js/config.js `CATS`)도 채도를 낮춘 색. 다크 모드는 `prefers-color-scheme` 자동.

## 배포 / 캐시
1. 수정 후 `sw.js` 의 `VERSION` 과 index.html 의 `?v=` 를 올린다(같은 값 권장).
   SW 가 앱 파일을 네트워크 우선으로 받으므로 대부분 바로 반영되지만, 버전을 올려야 옛 캐시가 정리됨.
2. 새 JS 파일을 추가하면 `sw.js` 의 `SHELL_FILES` 에도 추가(오프라인 실행용).
3. 규칙 변경: `firebase deploy --only firestore:rules` (이 저장소 루트에서. 매매주 규칙 포함 여부 확인!)
4. 서버 변경: server/ 파일을 ssbi 서버 `/root/biznet_api/` 에 올리고 `systemctl restart biznet-api`.
   (daily_signups.py 는 타이머가 매번 새로 실행하므로 재시작 불필요)
5. 흐름: 브랜치에서 작업 → 에뮬레이터 테스트 → main 머지 → beloved-biz.kr 반영.

## 로컬 테스트 (운영 데이터 안 건드림)
- `firebase emulators:start --only firestore,auth --project church-biz` + `python3 -m http.server 8000`
  → http://127.0.0.1:8000/?emu=1
- 관리자 만들기(에뮬레이터): Firestore 에뮬레이터 REST 에 `Authorization: Bearer owner` 로 `biz_admins/{uid}` 생성.
- 규칙 테스트: @firebase/rules-unit-testing 으로 회원/이용 정지/관리자/비회원 케이스 확인(2026-12 기준 120개 통과).
- 일일 명단 미리보기: `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 python3 server/daily_signups.py --print` (텔레그램 발송 안 함).
- 시트(`openSheet`)는 history 로 닫힌다. 시트를 닫고 화면을 옮길 땐 `closeSheet().then(() => go(...))` 처럼 닫힘을 기다릴 것.

## 남은 일 / 주의
- v1 → v2 전환 절차(규칙 배포 → 이전 스크립트 → main 머지 → v1 data 잠금 → 평문 비번 삭제)는 MIGRATION.md.
- 매매주 저장소 firestore.rules 를 이 파일과 같게 맞춰야 함(안 그러면 매매주 배포 시 Biz-net 규칙이 지워짐).
- 사용안내 pptx / 메뉴얼 docx(저장소 밖)는 v2 화면 기준으로 갱신 필요.
- 개인정보 처리 안내 문구(js/config.js `TERMS.privacy`)는 국외 이전(Google·Anthropic) 항목을 포함. 법률 검토 권장.

## 작업 스타일 (사용자 선호)
- 답변은 간결하게, 한국어
- 코드 수정 후 무엇을 왜 바꿨는지 짧게 요약
- 배포/서버 안내는 ①②③ 단계별 + 단계마다 bash 블록
