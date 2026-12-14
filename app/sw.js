/* macro-cycle-pwa / app/sw.js
   정적 자산만 캐시하는 최소 서비스워커. 네트워크·서버 통신은 하지 않는다.
   앱 파일(app.js·styles.css 등)을 고쳐 배포할 때는 CACHE 이름의 버전을 올린다(v3 → v4).
   그래야 이미 설치된 폰에서도 예전 캐시가 아니라 새 화면이 뜬다. */
const CACHE = 'macro-cycle-v14';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './engine.bundle.js', './fixtures.js', './backtest-data.js', './cycle-data.js', './manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then(
      (hit) =>
        hit ||
        fetch(event.request)
          .then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(event.request, copy)).catch(() => {});
            return res;
          })
          .catch(() => caches.match('./index.html')),
    ),
  );
});
