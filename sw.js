// Biz-net v2 서비스워커
// - 앱 화면(HTML/JS/CSS): 네트워크 우선, 실패하면 캐시 (오프라인에서도 앱 틀은 열림)
// - 이미지·아이콘: 캐시 우선
// - Firebase·API 요청은 건드리지 않음 (회원 데이터는 기기에 캐시하지 않음)
const VERSION = "v2.0.11";
const SHELL = `biznet-shell-${VERSION}`;
const STATIC = "biznet-static-v2";
const SHELL_FILES = [
  "./", "index.html", "css/app.css", "manifest.json", "icon-192.png", "icon-512.png", "비즈넷로고3.png", "fonts/pretendard/pretendardvariable-dynamic-subset.css",
  "js/app.js", "js/config.js", "js/fb.js", "js/util.js", "js/store.js", "js/auth.js", "js/router.js", "js/chat.js",
  "js/views/biz.js", "js/views/notices.js", "js/views/jobs.js", "js/views/my.js", "js/views/admin.js",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== STATIC).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (/\.(png|jpe?g|webp|svg|ico|woff2)$/i.test(url.pathname)) { // 이미지·글꼴 조각: 한 번 받으면 캐시 우선
    e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(STATIC).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // 앱 파일은 브라우저 HTTP 캐시를 거치지 않고 서버에 매번 확인(바뀌지 않았으면 304라 가볍다).
  // 그래야 업데이트 뒤 일부 파일만 옛것으로 남아 화면이 섞이는 일이 없다. navigate 요청은 옵션을 줄 수 없음
  const net = req.mode === "navigate" ? fetch(req) : fetch(req, { cache: "no-cache" });
  e.respondWith(
    net.then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === "navigate" ? caches.match("index.html") : undefined)))
  );
});
