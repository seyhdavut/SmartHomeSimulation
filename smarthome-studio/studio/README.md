
# Smart Home Simulation Studio web kaynakları

Ortak [kurulum ve kullanım belgesi](../README.md), Java motorunun derlenmesini ve Studio’nun çalıştırılmasını gösterir. Geliştirme sunucusu Express API, Vite, React ve Three.js kullanır. Üretim derlemesi aynı Express API üzerinden sunulur.

```powershell
npm ci
npm run lint
npm test
npm run build
npm start
```

Önce ortak kök dizinde Java motorunu derleyin. Chrome ve Edge sistem tarayıcılarıyla, Firefox Playwright dağıtımıyla test edilir. `npx playwright install firefox` ve `npm run test:browser` tarayıcı testlerini çalıştırır. Gemini anahtarı yerel simülasyon için isteğe bağlıdır.
