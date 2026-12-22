# Smart Home Simulation Studio — Teknik analiz ve sunum çalışma notu

## 1. Açılışta söyleyebileceğim özet

Bu proje, akıllı ev cihazı ve otomasyon algoritmalarını sanal bir kat planında çalıştırıp karşılaştıran bir deney platformu. Kullanıcı planı React arayüzünde çiziyor. Java motoru oda, cihaz ve sensör durumunu simülasyon zamanında hesaplıyor. Express bu motoru web arayüzüne bağlıyor. SQLite deney girdisini, sonuçları ve devam etmek için gereken durumu saklıyor. Böylece aynı plan üzerinde algoritma değiştirip kapsama, enerji, süre ve çarpışma gibi ölçümleri karşılaştırabiliyorum.

## 2. Bileşenler ve sınırları

| Bileşen | Ne yapıyor? | Kodda nereye bakılır? |
| --- | --- | --- |
| React | Planı ve cihazları düzenler, deney komutlarını gönderir, telemetriyi gösterir. | [App](../studio/src/App.tsx), [simülasyon oturumu](../studio/src/hooks/useSimulationSession.ts) |
| Express | İstek gövdesini ve rolü doğrular, deney adımını yönetir. | [API rotaları](../studio/server/studioRoutes.ts), [RunService](../studio/server/runService.ts) |
| Java | Fizik, sensör, kural ve hareket hesaplarını yapar. | [StudioWorker](../SmartHomeSimulation/src/main/java/smarthome/web/StudioWorker.java), [ExperimentRunner](../SmartHomeSimulation/src/main/java/smarthome/web/ExperimentRunner.java) |
| SQLite | Deney tanımını, durum kayıtlarını, örnekleri ve hesapları saklar. | [Şema](../studio/server/database.ts), [deney deposu](../studio/server/runRepository.ts) |
| Three.js / WebGL2 | Canlı sahneyi tarayıcıda çizer ve Java’dan dönen konumları gösterir. | [ThreeRenderPipeline](../studio/src/components/ThreeRenderPipeline.tsx) |
| LWJGL / Vulkan | Kayıtlı bir odanın sunucu taraflı PNG önizlemesini compute shader ile üretir. | [GpuPreview](../SmartHomeSimulation/src/vulkan/java/smarthome/render/GpuPreview.java), [room.comp](../SmartHomeSimulation/shaders/room.comp) |

**Başlatma sırası.** `start.bat` PowerShell başlatıcısını çağırır. Başlatıcı JDK’yı bulur, Java motorunu ve gerektiğinde Vulkan shader’ını derler, Studio bağımlılıklarını kontrol eder ve web sunucusunu açar. Varsayılan adres `127.0.0.1:3000`. İlk sağlık isteğinde Express Java işçisini başlatır.

## 3. Tek bir «Step» düğmesinin uçtan uca akışı

1. Studio, deney tanımına kat planını, cihaz konfigürasyonunu, ortamı, pipeline’ı ve algoritma seçimini koyar. Sunucu bunları doğrular, eklenti sürümünü sabitler ve sıfırıncı saniyede ilk checkpoint’i oluşturur.
2. Bir adım isteği deney kimliğini, istemcinin beklediği son saniyeyi ve tick sayısını taşır. Express rolü ve deneyin sahibini kontrol eder. Bir Studio tick’i beş Java simülasyon saniyesidir. Java iç döngüsü her seferinde bir saniye ilerler.
3. Node, Java işçisiyle standart girdi ve çıktı üzerinden satır başına bir JSON mesajıyla haberleşir. İstek kimliği yanıtı eşler. Java iş kuyruğu çağrıları sıraya alır. İstek, kayıtlı dünya durumu ve gereken deney tanımını taşır.
4. Java adımda teslim edilecek sensör örneklerini işler. Etkinse kontrol algoritması ve kurallar komut üretir. Cihazlar, süpürge ve oda dengeleri güncellenir. Kare örnekleri, olaylar ve güncel checkpoint Node’a döner.
5. SQLite kaydında beklenen saniye yeniden kontrol edilir. Yeni kareler, olaylar ve checkpoint tek transaction içinde yazılır. Aynı kaydı iki istemci ilerletmeye çalışırsa eski saniyeyi kullanan istek **HTTP 409** alır. Arayüz ancak başarılı yanıtla yeni telemetriyi ve cihaz konumunu işler.

**Zaman ayrımı.** Simülasyon saati modelin zaman eksenidir. Gerçek çalışma süresi ise işlemcinin işi bitirme süresidir. 250 simülasyon saniyesi, kullanıcının 250 saniye bekleyeceği anlamına gelmez.

## 4. Fizik modeli ve birimler

- **Isı.** Her odada tek bir ortalama sıcaklık hesaplanır. Duvar iletimi, hava değişimi, insanlar, güneş ve cihazlar denge sıcaklığını etkiler. Java, sabit sınır koşulları altındaki bir adımda `T_yeni = T_denge + (T_eski - T_denge) × exp(-G × Δt / C)` kullanır. `G` eşdeğer ısı iletkenliği, `C` eşdeğer ısı kapasitesidir. Sıcaklığın dengeye yaklaşma hızını `G/C` belirler.
- **Hava ve sensörler.** Portallar oda veya dış ortamla skaler hava alışverişi sağlar. Nem ve CO₂ odada karışmış kabul edilir. Hava akışı probunda analitik jet tahmini de kullanılır. Örneğin bir oda için ortalama sıcaklık üretilebilir, fakat pencerenin yanındaki karmaşık türbülans alanı çözülmez.
- **Enerji.** Güç W, enerji Wh veya kWh ile gösterilir. Formül `ΔE(Wh) = P(W) × Δt(s) / 3600`. Örneğin 120 W çeken bir cihaz beş saniyede yaklaşık 0,1667 Wh tüketir. Anlık yük ile geçmişten biriken enerji farklı metriklerdir.
- **Koordinatlar.** Kat planı metre cinsindendir. Studio dünya koordinatı `x/y` kullanır. Java odanın başlangıcı çıkarılmış yerel `x/z` koordinatını kullanır. Dikey boyut `ceilingHeight` alanından gelir.
- **Geçmiş hava kodu.** Erzurum veri sağlayıcısı Java çekirdeğinin tarihsel ortam yolunda ve çekirdek testlerinde kullanılır. Mevcut web deneyleri kendi dondurulmuş ortam girdilerini ve benchmark profilini Java’ya gönderir.

**Modelin kapsamı.** Oda dengeleri indirgenmiş bir fizik modelidir. Gerçek CFD için hız ve basınç denklemlerinin çözüldüğü bir ağ, sınır koşulları, ağ/zaman adımı yakınsaması ve deneysel karşılaştırma gerekir. Vulkan önizlemesinin GPU’da çalışması bu gereksinimleri karşılamaz.

## 5. Sensör, cihaz durumu ve kurallar

Sensörlerde frekans, Gauss gürültüsü ve teslim gecikmesi ayrı parametrelerdir. `arrivedAt = measuredAt + delay`. Örneğin 2. saniyede ölçülen veri ve 2 saniye gecikme, 4. saniyeden itibaren kurallara görünür. Gürültü tohum, sensör kimliği ve örnek sırasından üretildiği için aynı koşu girdileriyle tekrar üretilebilir. Checkpoint son teslim edilen örneği ve bekleyen kuyruğu da taşır.

Cihazın **gücü**, **bağlantısı** ve **arızası** üç ayrı durumdur. Çevrimdışı ve açık bir cihaz fiziksel yük üretmeye devam edebilir, fakat yeni uzak komutları kabul etmez. Arıza modelde cihazın işlevini ve ölçümün geçerliliğini etkiler. Kuralda bir sensör karşılaştırması geçerli ve teslim edilmiş son örneği kullanır.

Kural motoru odadan, sensörden veya cihazdan değer okur. Koşullar iç içe AND/OR ağacı olabilir. Daha yüksek öncelik önce çalışır. Eşitlikte kural kimliği sırası kullanılır. Sonraki bir kural önceki kuralın değiştirdiği cihazı görebilir. Aynı hedefte çakışma olursa o turda öncelikli kuralın komutu uygulanır.

## 6. Eklentiler ve Virtual X1 karşılaştırması

**Strategy** fikri, kontrol algoritmasını veya robot rotasını değiştirirken fizik motorunu sabit tutmak. Java `AutomationAlgorithm` ve `VacuumRoute` arayüzlerini sağlar. Yerel işletici JAR’ı kurar ve ServiceLoader sağlayıcıyı bulur. JAR özeti ve sınıf adı deney girdisine yazılır. Durumlu kontrolcü, devam edebilmek için kendi durumunu checkpoint’e ekler.

Süpürgede rota eklentisi hedef hücreyi seçer. Motor, ulaşılabilir alanı, engeli, hareketi, pil seviyesini ve docking durumunu yönetir. Kapsama, dock’tan erişilebilen hücreler içindeki temizlenen paydır. Aşağıdaki değerler aynı örnek oda ve engel düzeninde, 250 simülasyon saniyelik karşılaştırmadan alınmıştır.

| Rota | Kapsama | Temizlik süresi | Pil enerjisi |
| --- | ---: | ---: | ---: |
| Row Sweep | %100 / 17,64 m² | 136 sn | 1,8875 Wh |
| Nearest Cell | %100 / 17,64 m² | 116 sn | 1,6375 Wh |
| Column Sweep, örnek JAR | %100 / 17,64 m² | 125 sn | 1,6750 Wh |

Her üç koşuda 0 çarpışma ve 1 şarja dönüş görüldü. **Yorum.** Bu senaryoda Nearest Cell aynı kapsama daha az süre ve pil enerjisiyle ulaştı. Farklı oda geometrisi, engel dağılımı ve başlangıç konumu sonucu değiştirebilir. Tablo fiziksel bir süpürge üzerinde yapılmış ölçüm içermez.

## 7. Veri modeli, tekrar çalıştırma ve kimlik

- **Deney tanımı** dünya ve algoritma girdilerini donduran belgedir. **Kare** belirli saniyedeki görüntülenebilir sonuçtur. **Checkpoint** Java’nın aynı noktadan devam etmesi için gerekli detaylı durumdur.
- **Geçmişi oynat** SQLite’taki kareleri okur. **Son kayıttan devam et** checkpoint’ten zamanı ileri alır. **Aynı girdilerle yeniden çalıştır** sıfırıncı saniyeden bir alt deney başlatır. Yeniden çalıştırma için uyumlu motor sürümü ve eski eklenti artefaktları gerekir.
- SQLite tek bilgisayardaki kurulum için seçildi. Ölçümler ve olaylar ilişkisel tablolarla sorgulanır. Deney ve checkpoint belgeleri farklı bir sürümleme ihtiyacı nedeniyle JSON olarak saklanır. WAL okuma ve yazmanın eşzamanlı yürütülmesine yardımcı olur.
- Studio hesabıyla e-posta, Java’dan aktarılan hesapla kullanıcı adı kullanılır. Java kayıtlarının parola özetleri korunur. Yeni veya güncellenmiş parolalar scrypt ile saklanır. Yönetici, geliştirici ve görüntüleyici yetkileri sunucuda kontrol edilir. Parola değişince eski oturumlar iptal edilir.

## 8. Gösterim ve soru provası

**Gösterim sırası.** Giriş → plan ve iki cihaz → sensör gecikmesi → Step → 3B görünüm → deney geçmişi → iki süpürge rotasının sonuçları. Vulkan hazırsa bir adım aldıktan sonra Java Vulkan Pipeline sayfasından sunucu karesini aç. Zaman kısıtlıysa örnek deney tanımı `examples/experiment.json` ile başla.

**Neden Java ve TypeScript ayrı?** Java sabit zaman adımı ve model davranışını, TypeScript HTTP doğrulamasını ve kullanıcı akışını üstleniyor. Aradaki JSON sözleşmesi iki tarafın ayrı test edilmesini sağlıyor.

**Vulkan hata sayısı neyi ispatlıyor?** Test edilen cihazda örnek shader ve render çağrıları doğrulama katmanından 0 ERROR ile geçti. Bu sayı termal modelin veya rota algoritmasının fiziksel doğruluğunu ölçmüyor.

**Replay aynı sonucu nasıl verebilir?** Girdi, rastgelelik tohumu, eklenti özeti ve motor sürümü kaydediliyor. Parçalı devamda bekleyen sensör ölçümleri ve eklenti durumu da geri yükleniyor.

**En önemli iyileştirme ne olur?** Önce doğrulama kapsamını büyütürüm. Farklı planlar ve engel düzenleriyle algoritmaları ölçerim. Isı ve hava modelini fiziksel ölçümle karşılaştırıp hata paylarını raporlarım.

Ayrıntılar ve önceki tarayıcı/GPU ölçümleri [doğrulama raporunda](DOGRULAMA.md), API ve eklenti adımları [entegrasyon belgesindedir](ENTEGRASYON.md).
