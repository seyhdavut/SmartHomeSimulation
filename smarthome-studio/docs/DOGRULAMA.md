
# Doğrulama ve kalan işler

## Yapılacaklar kapsamı

| Madde | Teslim |
| --- | --- |
| 1. Java ve Studio | Swing arşivindeki Java çekirdeği normal web girişinden çalışır. Studio kat planını ve etkileşimleri yönetir. WebGL2 canlı sahne ile Java Vulkan PNG önizlemesi ayrı görüntü yollarıdır. |
| 2. Pipeline ve ürün | Dört aşama, Java ServiceLoader iki SPI, sürümlü ürün JSON’u ve Virtual X1 örnek deneyi. İki yerleşik rota ve üçüncü örnek JAR rotası aynı plana uygulanabilir. |
| 3. Veritabanı | Özgün SQLite dosyasının bütünlüğü ve satır sayıları incelendi. Yeni şema ve eski dosya için geçiş eşlemesi entegrasyon belgesindedir. |
| 4. Sensör gecikmesi | Gürültü, ölçüm saati ve teslim saati saklanır. Kural yalnızca teslim edilmiş geçerli örneği tüketir. |
| 5. FR-08 | Bağlantı, güç ve arıza ayrı alanlardır. Çevrimdışı cihaza uzak komut uygulanmaz. |
| 6. Replay | Orijinal koşullar, ürün, algoritma parametreleri, tohum ve JAR SHA-256 deneyle birlikte saklanır. Kayıtlı girdilerle yeniden çalıştırma doğru sonucu tekrar üretir. |
| 7. FR-26 | Çoklu checkpoint, olaylar, telemetri, sensör kuyruğu ve kontrol eklentisi durumu saklanır. Sunucu yeniden başlatılınca geçmiş ve devam adımı kullanılabilir. |
| 8. Kullanıcı yönetimi | İlk yönetici oluşturma, parola değiştirme, kullanıcı ekleme ve üç sunucu rolü gerçek API ve SQLite ile işler. |
| 9. Kural motoru | Birleşik ve iç içe AND/OR, oda ve sensör karşılaştırmaları, cihaz on/online/failed koşulları, zincirleme aksiyonlar. Aç/kapat, setpoint, fan, şarja dön ve çal/duraklat desteklenir. |
| 10. FR-21–22 | Toplam, oda ve cihaz bazında güç ve enerji telemetrisi. Deney ekranında kWh grafiği ve görüntülenen karelerin CSV’si. |
| 11. CFD | Java ısıl denge, skaler portal alışverişi ve analitik jet modeli kullanır. CFD için kalan iş aşağıda yer alır. |
| 12. Müzik | Sanal hoparlör ve müzik sistemi, diskten yenilenen WAV/WAW listesi, cihaz/parça seçimi, oynatma ve ses düzeyi. |
| 13. Doğrulama | Java çekirdek testleri, Studio strict TypeScript ve üretim derlemesi, örnek fiziksel model, HTTP entegrasyonu, yerel Vulkan ve tarayıcı testleri. |

## Doğrulama ortamı ve sınırlar

- Java çekirdeğindeki 22 kontrol ve Studio’daki 26 test geçti. Studio strict TypeScript kontrolü, npm kurulumu ve Vite üretim derlemesi uyarısız tamamlandı.
- Chrome 158.0.8127.89, Edge 158.0.4370.45 ve Playwright Firefox 159.0 üzerinde giriş, oda çizimi, cihaz ekleme, sensör gecikmesi, WAV oynatma, ses düzeyi, Java simülasyonu, canlı Three.js animasyonu, Vulkan PNG ve kayıtlı kareye dönme geçti. Chrome ve Edge’in başsız grafik sürücüsü dört ReadPixels performans mesajı verdi. Bunlar test çıktısında ayrı olarak kaydedildi.
- HTTP entegrasyon testi bağlantı ve arıza ayrımını, iki saniye gecikmeli sensörü, AND/OR ve zincirleme kuralı, rol yetkisini, parola yenilemeyi, SQLite bütünlüğünü, yeniden başlama sonrası devamı, JAR sürüm sabitlemesini, durumlu bir Java eklentisini, WAV/WAW yanıtlarını ve Vulkan PNG yanıtını kontrol etti.
- Windows x64, Node.js 24.20 ve JDK 26 üzerinden Java 21 hedefi.
- Java Vulkan testi NVIDIA GeForce RTX 3060 Laptop GPU’da 640 × 360 piksel kare ve 25 farklı renk üretti. Vulkan API aygıt sürümü 1.4. Uygulamanın istediği sürüm 1.3. Khronos doğrulamasında **0 ERROR, 0 WARNING**. Host yükleyicisi OBS katmanının iki kaydı için bir uyarı verdi. JDK 26 da arşivdeki LWJGL 3.3.6’nın Unsafe çağrısı için bir uyumluluk uyarısı verdi.
- Örnek süpürge ve kontrolcüler sanal modellerdir. Xiaomi veya başka bir markanın fiziksel cihazı bağlanmadı. Navigasyon oda bazlı bir ızgaradır. Donanım doğrulaması için gerçek SDK adaptörü, gecikme ölçümleri ve bir cihazdan karşılaştırılabilir görev kayıtları gerekir.
- CFD çözücüsü açık iştir. Mevcut analitik jetin aktif fana tepki verdiği ve oda modelinin soğuma ve enerji toplama testleri doğrulandı. Kabul için basınç ve hız çözücüsü, sınır koşulları, ağ ve zaman adımı yakınsaması, kütle korunumu ve ölçülmüş oda akışı karşılaştırması gerekir.
- Java arşivindeki eski Swing uygulaması yardımcı kaynak olarak bulunur. Üretim tarayıcı testlerinin kapsamı web girişidir. Gemini canlı hizmeti, harici donanım ve geliştirici makinesi dışındaki GPU’lar bu doğrulamanın kapsamına alınmadı.

## Virtual X1 örnek karşılaştırması

Aynı 5 × 4 m odada, bir engelle ve 250 saniyelik bütçeyle Java motoru şu sonuçları kaydetti. Kapsama ilk şarj konumundan ulaşılabilen hücreler üzerinden ölçüldü.

| Java rota stratejisi | Kapsama | Temizlik süresi | Pil enerjisi | Çarpışma | Şarja dönüş |
| --- | ---: | ---: | ---: | ---: | ---: |
| Row Sweep | %100 / 17,64 m² | 136 sn | 1,8875 Wh | 0 | 1 |
| Nearest Cell | %100 / 17,64 m² | 116 sn | 1,6375 Wh | 0 | 1 |
| Column Sweep, kurulu örnek JAR | %100 / 17,64 m² | 125 sn | 1,6750 Wh | 0 | 1 |
