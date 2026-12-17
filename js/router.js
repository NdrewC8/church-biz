// 해시 라우터: #notice, #list, #jobs, #my, #admin, #biz/<id>, #jobs/<id>  (v1의 #biz=<id> 링크도 지원)
const handlers = new Set();
export const onRoute = (fn) => handlers.add(fn);

export function parse(hash = location.hash) {
  const h = hash.replace(/^#\/?/, "");
  const m = h.match(/^biz[=/](.+)$/);
  if (m) return { name: "biz", id: decodeURIComponent(m[1]) };
  const j = h.match(/^jobs\/(.+)$/);
  if (j) return { name: "jobs", id: decodeURIComponent(j[1]) };
  return { name: ["notice", "list", "jobs", "my", "admin"].includes(h) ? h : "list" };
}

export function go(path, { replace = false } = {}) {
  const target = "#" + path;
  if (location.hash === target) return handlers.forEach((fn) => fn(parse()));
  if (replace) history.replaceState(history.state, "", target);
  else history.pushState(null, "", target);
  handlers.forEach((fn) => fn(parse()));
}

window.addEventListener("hashchange", () => handlers.forEach((fn) => fn(parse())));
