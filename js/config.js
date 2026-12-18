// Biz-net v2 설정값 (비밀값 아님: Firebase 웹 설정은 공개용이며, 보안은 firestore.rules 가 담당)
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBwbzl-zkuv1cH5c3Lu6ucrnYQuoJ97c8Q",
  authDomain: "church-biz.firebaseapp.com",
  projectId: "church-biz",
  storageBucket: "church-biz.firebasestorage.app",
  messagingSenderId: "913903248333",
  appId: "1:913903248333:web:92e694cbf45c5358221a84",
};

// 챗봇·알림·관리자 API (ssbi 서버의 server/biznet_api.py)
export const API_BASE = "https://ssbi.kr/biznet";

// 전화번호 → 로그인용 내부 이메일 (사용자에게는 보이지 않음)
export const LOGIN_DOMAIN = "member.beloved-biz.kr";

export const SITE_URL = "https://beloved-biz.kr/";
export const KAKAO_OPENCHAT = "https://open.kakao.com/o/sf0Mu1si";
export const APP_VERSION = "2.0.0";
export const PRIVACY_VERSION = "2026-12";

export const CHURCHES = ['강릉','경주','광주','구미','남양주','대구','대전','목포','부산','부천','서산','서울','수원','순천','안동','안산','안양','양산','용인','울산','원주','의정부','익산','인천','일산','전주','제주','제천','창원','천안','청주','춘천','통영','평택','포항','화성'];
// 화면 표시용 교회 이름: 서울 → 서울본교회, 그 외 → ○○지교회 (저장 값은 '서울', '안양' 그대로)
export const churchName = (c) => (!c ? "" : /교회$/.test(c) ? c : c === "서울" ? "서울본교회" : c + "지교회");
export const ROLES = ['성도','집사','안수집사','권사','장로','전도사','목사'];

// 업종 대분류 13개 (v1 에서 지교회 뺌 — 예전 '지교회' 업체는 '기타'로 보인다. 휴양관은 독립 업종)
export const CATS = [
  { key: '식음료',      emoji: '🍽️', color: '#C27A52' },
  { key: '쇼핑/유통',   emoji: '🛍️', color: '#B5677F' },
  { key: '의료/건강',   emoji: '🏥', color: '#5A84A6' },
  { key: '교육',        emoji: '🎓', color: '#7C6FAA' },
  { key: '비즈니스/전문서비스', emoji: '💼', color: '#596A99' }, // 법률·세무·보험·컨설팅 포함
  { key: '생활/서비스', emoji: '🏠', color: '#5B9381' },
  { key: '자동차/운수', emoji: '🚗', color: '#6A7177' },
  { key: '건설/시설',   emoji: '🏗️', color: '#C29550' },
  { key: 'IT/정보통신', emoji: '💻', color: '#4F8F9C' },
  { key: '농수산',      emoji: '🌾', color: '#7A9152' },
  { key: '여가/숙박',   emoji: '🏨', color: '#9469A3' },
  { key: '휴양관',      emoji: '🏖️', color: '#4F878B' },
  { key: '기타',        emoji: '📦', color: '#8B9095' },
];
// 예전 이름으로 저장된 업체도 같은 업종으로 보이게(수정하면 새 이름으로 저장됨)
export const CAT_ALIAS = { '비즈니스': '비즈니스/전문서비스' };
export const CAT_MAP = Object.fromEntries(CATS.map(c => [c.key, c]));
for (const [old, now] of Object.entries(CAT_ALIAS)) CAT_MAP[old] = CAT_MAP[now];

// 제휴 쇼핑(공지 탭 아래 2열) 기본값. 관리자가 관리 > 🛍️ 쇼핑에서 저장하면 biz_config/shop 값이 우선한다.
export const SHOP_LINKS = [
  { name: "쿠팡", icon: "🚀", url: "https://link.coupang.com/a/jyvtuljTUa", color: "#E8F0FB" },
  { name: "네이버쇼핑", icon: "🟢", url: "https://naver.me/xiL4orWs", color: "#E6F6EC" },
  { name: "오늘의집", icon: "🏠", url: "https://ozip.me/R4KBGyC?af", color: "#E5F4FA" },
  { name: "컬리", icon: "🥬", url: "https://lounge.kurly.com/link/eZuw-tnlb", color: "#F1EAF7" },
  { name: "올리브영", icon: "💄", url: "https://oy.run/vmR9YNjBc74Toe", color: "#F0F6E4" },
  { name: "무신사", icon: "👕", url: "https://www.musinsa.com/curator/goods/ZWNjkRba", color: "#EFEFEF" },
  { name: "알리익스프레스", icon: "🛒", url: "https://s.click.aliexpress.com/e/_c4CVdpxT", color: "#FDECE6" },
  { name: "아마존", icon: "📦", url: "https://amzn.to/4ldtz1m", color: "#FDF3E2" },
];
export const SHOP_NOTICE = "이 영역의 링크는 쿠팡 파트너스, 네이버 쇼핑 커넥트, 오늘의집·컬리·올리브영·무신사 큐레이터, 알리익스프레스·아마존 제휴 활동의 일환으로, 구매가 발생하면 일정액의 수수료를 제공받습니다. As an Amazon Associate I earn from qualifying purchases.";

export const JOB_TYPES = ['정규직','계약직','아르바이트','프리랜서'];
export const JOB_DAYS = 10; // 게시 기간

export const TERMS = {
  use: {
    title: '이용약관',
    required: true,
    content: '제1조 (목적)\n본 약관은 사랑하는교회 성도 비즈니스 네트워크(이하 "서비스")의 이용 조건 및 절차, 이용자와 운영자의 권리·의무 및 책임사항을 규정함을 목적으로 합니다.\n\n제2조 (서비스 이용)\n본 서비스는 사랑하는교회 성도를 대상으로 하며, 성도 간 사업체 정보를 공유하고 소개하는 플랫폼입니다. 가입한 회원은 바로 사업체 등록과 구인·구직 글쓰기를 할 수 있습니다. 운영자는 가입 정보를 확인하여 성도가 아니거나 허위로 가입한 회원의 이용을 정지할 수 있습니다.\n\n제3조 (회원의 의무)\n회원은 허위 정보를 등록하거나 타인의 정보를 도용해서는 안 됩니다. 서비스에서 알게 된 다른 회원의 연락처를 영업 외 목적(스팸, 무단 수집·재배포 등)으로 사용해서는 안 됩니다.\n\n제4조 (서비스 제한)\n운영자는 서비스의 원활한 운영을 위해 사전 고지 없이 서비스 내용을 변경하거나 중단할 수 있으며, 약관을 위반한 회원의 이용을 제한할 수 있습니다.\n\n제5조 (면책)\n서비스를 통해 이루어진 성도 간 거래에 대해 교회 및 운영자는 책임을 지지 않습니다.',
  },
  privacy: {
    title: '개인정보 수집·이용 동의',
    required: true,
    content: '수집 항목\n· 필수: 이름, 휴대폰 번호, 소속 교회, 직분, 비밀번호\n· 선택: 교번, 사업체 정보(업체명·주소·연락처·사진 등)\n\n수집 목적\n· 성도 확인 및 회원 관리(허위 가입 확인·이용 정지)\n· 사업체 정보 표시 및 회원 간 연락\n· 문의 응대\n\n보관 방법\n· 비밀번호는 복호화할 수 없는 방식(해시)으로만 저장되며 운영자도 볼 수 없습니다.\n· 휴대폰 번호 등 회원 정보는 본인과 운영자만 열람할 수 있습니다.\n· 사업체 정보는 로그인한 회원에게만 공개됩니다. 사업체에 등록한 휴대폰 번호는 "회원에게 공개"를 선택한 경우에만 보입니다.\n· 구직 글에는 이름 일부(예: 김○○)만 표시하고 휴대폰 번호는 공개하지 않습니다. 사업체 회원이 "연락 요청"을 보내면 요청자의 이름·직분·교회·사업체명·휴대폰 번호가 해당 구직자에게만 전달됩니다.\n\n보유 기간\n· 회원 탈퇴 시 즉시 삭제합니다. 단, 관련 법령에 따라 보관이 필요한 경우 해당 기간 동안 보관합니다.\n\n처리 위탁 및 국외 이전\n· Google LLC(미국): Firebase 회원 인증·데이터 저장\n· Anthropic PBC(미국): AI 안내 도우미 답변 생성 — 질문 내용과 공개된 업체·공지 정보만 전달하며, 회원 전화번호는 전달하지 않습니다.\n· 텔레그램(Telegram FZ-LLC): 운영자 알림 — 신규 가입·문의 발생 시(이름, 교회, 직분, 문의 내용), 매일 1회 가입자 확인 명단(이름, 휴대폰 번호, 교회, 직분, 교번, 등록한 사업체명). 허위 가입 확인 목적으로만 사용합니다.\n\n제3자 제공\n위 처리 위탁 외에 개인정보를 외부에 제공하지 않습니다.\n\n동의를 거부할 권리\n동의를 거부할 수 있으나, 이 경우 회원 가입이 제한됩니다.',
  },
  age: {
    title: '만 14세 이상입니다',
    required: true,
    content: '본 서비스는 만 14세 이상만 가입할 수 있습니다.',
  },
  marketing: {
    title: '마케팅·알림 수신 동의',
    required: false,
    content: '수신 동의 항목\n· 새로운 성도 사업체 등록 알림\n· 교회 행사 및 공지사항\n· 서비스 업데이트 안내\n\n동의 철회\n선택 사항이며 동의하지 않아도 서비스 이용에 불이익이 없습니다. 마이페이지에서 언제든 철회할 수 있습니다.',
  },
};
