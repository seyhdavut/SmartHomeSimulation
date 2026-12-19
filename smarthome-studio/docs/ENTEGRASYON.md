
# Entegrasyon ve geliştirme

| Katman | Sorumluluk |
| --- | --- |
| React ve Three.js | Kat planı, cihazlar, deney ve hesap ekranları, WebGL2 animasyonu |
| Express | İstek doğrulaması, kimlik ve roller, deney orkestrasyonu, müzik ve Java süreçleri |
| Java | Sabit zaman adımı, oda dengeleri, sensörler, kurallar, cihaz komutları, süpürge ve telemetri |
| SQLite | Kimlikler, oturumlar, sabit deney girdileri, checkpoint, ölçümler ve olaylar |
| LWJGL / Vulkan | Hostta kayıtlı odanın 640 × 360 offscreen compute karesi ve doğrulama raporu |

Studio dünya koordinatları `x/y`, Java yerel oda koordinatları `x/z` kullanır. Studio’nun `height` alanı plan derinliği, `ceilingHeight` dikey yüksekliktir. Java adaptörü oda başlangıcını çıkarır ve metre cinsinden konumu motora verir. Çıktı Studio koordinatlarına geri dönüşür. Portallar açıklığa ve genişliğe göre skaler hava alışverişi uygular.

Node varsayılan olarak loopback adresini dinler. Java işçisi özel JSON Lines bağlantısı kullanır. İş kuyruğu Java çağrılarını sıralar. Beklenen simülasyon saniyesi SQLite güncellemesinde karşılaştırılır. Başarılı adımın checkpoint’i, grafik verisi ve olayları tek işlem içinde saklanır.

## Pipeline ve ürün ekleme

`examples/experiment.json` dosyasında örnek kat planı, Virtual X1 modeli, engel, gecikmeli termistör ve zincirleme kurallar bulunur. `examples/pipeline.json` aynı kat planının kimliklerini kullanır. Başka bir plan için `roomId`, `id` ve `deviceId` alanlarını güncelleyin.

- `sensor` örnekleme sıklığı, gürültü ve teslim gecikmesini uygular. Sensör koşulu, son teslim edilmiş geçerli örneği kullanır.
- `algorithm` `manual`, `hysteresis`, `proportional` veya kurulu bir kontrol eklentisini çalıştırır.
- `command` iç içe AND/OR ve oda, sensör veya cihaz koşullarını değerlendirir. Önceliği yüksek kural önce yürür. Eşit öncelikte kural kimliği sırası kullanılır. Sonraki kural önceki kuralın cihazda yaptığı değişikliği görebilir.
- `metrics` zorunlu son aşamadır. Oda, cihaz ve süpürge verileriyle olaylar kaydedilir.
- Bağlantı kesilince uzak komut ve yeni sensör paketleri durur. Açık ve çevrimdışı bir cihazın fiziksel yükü devam edebilir. Arıza ayrı bir durumdur.

**Devices → Model** ekranında cihaz türü, güç, termal kapasite ve sürüm tanımlanabilir. Süpürge JSON’u hücre boyu, hız, pil ve dönüş eşiğini de taşır. Java şarj noktasından ulaşılabilir hücrelerin kapsamasını hesaplar. Süpürge rotası oda içinde modellenir. Süpürge raporundaki Wh pilin hareket enerjisidir. Oda ve cihaz tablosundaki enerji sanal elektrik yükünü temsil eder.

**Automation** ekranı Java kaynak taslağı oluşturur ve ön kontrol yapar. Çalıştırılabilir eklenti için JDK ile derlenmiş JAR kurulur. **Pipeline** ekranındaki algoritma listesi sunucudaki kurulu stratejileri gösterir.

### Java eklentisini kurma

```powershell
node scripts/build-java.mjs
node scripts/build-plugin.mjs examples/vacuum-route data/plugins/example.jar
node scripts/install-plugin.mjs data/plugins/example.jar route column-sweep studio.example.ColumnSweep "Column Sweep"
node scripts/install-plugin.mjs data/plugins/example.jar controller cycling studio.example.CyclingController "Cycling Light"
```

Eklenti kodu işçi süreciyle aynı yetkilerle çalışır. JAR’ı işletici yerel kabuktan kurar. `AutomationAlgorithm.configure` parametreleri alır. `saveState` ve `restoreState` durumlu bir algoritmanın sayısal checkpoint’ini taşır. `VacuumRoute.Grid` konum, engel, kapsama ve rota parametrelerini verir. Rota eklentisi hedef hücreyi seçer, motor hareketi ve pil durumunu uygular. ServiceLoader kayıtları eklentinin `resources/META-INF/services` dizinindedir.

Yeni kurulum aynı kimliğin yeni JAR’ını seçebilir. Eski deney dondurulan sağlayıcı sınıfı ve SHA-256 ile çalıştırılır. Eski deneyler için `data/artifacts` arşivini koruyun. Java motorunun kendisi yükseltilirse, önceki deneyi tekrar işletmek için kayıtlı motor parmak izine karşılık gelen sürümü derleyin. Geçmiş kareler SQLite üzerinden erişilebilir.

## HTTP sözleşmesi

Kimlikli istekler `Authorization: Bearer <token>` başlığını alır. Başarısız çağrı bir `message` alanı ve HTTP durum kodu döndürür.

| Uç nokta | İşlem |
| --- | --- |
| `GET /api/health` | Java bağlantısı, ilk hesap durumu ve host Vulkan sonucu |
| `POST /api/auth/signup` | Boş veritabanında ilk yöneticiyi oluşturur |
| `POST /api/auth/signin`, `GET /api/auth/session`, `POST /api/auth/logout` | Oturum yönetimi |
| `POST /api/auth/password` | Eski parolayı kontrol eder, parolayı değiştirir ve eski oturumları iptal eder |
| `GET/POST /api/users` | Yönetici kullanıcıları listeler ve ekler |
| `GET /api/algorithms` | Kurulu Java kontrol ve rota stratejileri |
| `POST /api/runs` | `examples/experiment.json` biçiminde girdiyle ilk checkpoint |
| `POST /api/runs/:id/step` | `{"fromSecond":0,"ticks":1}` biçimi. Eski saniyede 409. Bir tick beş saniyedir |
| `GET /api/runs`, `GET /api/runs/:id?after=-1&limit=120` | Deney listesi ve sayfalı geçmiş |
| `POST /api/runs/:id/reproduce` | Kayıtlı girdiden yeni bir deney oluşturur |
| `POST /api/benchmarks/run` | `definition`, `scenarioId`, `algorithms` ve `kind` alır |
| `GET /api/render/vulkan/status`, `GET /api/runs/:id/vulkan-preview?room=<id>` | Doğrulama sayımı ve gerçek Java Vulkan PNG görüntüsü |
| `GET /api/music`, `GET /api/music/:id` | Müzik listesi ve WAV içeriği |

Görüntüleyici ekipteki kayıtları okur. Geliştirici deney oluşturabilir ve kendi deneyini ilerletebilir. Yönetici kullanıcı ekler ve tüm deneyleri ilerletebilir. Parolalar scrypt ve benzersiz tuzlarla saklanır. Sunucu oturum anahtarının yalnızca özetini saklar. Oturum 12 saat geçerlidir.

Gemini asistanı isteğe bağlıdır. `studio/.env` dosyasında anahtar yapılandırıldığında Node, API’yi sunucudan çağırır. [Gemini Generate Content API](https://ai.google.dev/api/generate-content)

## SQLite incelemesi

Arşivdeki `SmartHomeSimulation/smarthome.db` bütünlük kontrolünden geçti. Studio, şema yükseltmesinde iki Java kullanıcısını parola özetleri ve rolleriyle içe alır. Eski kullanıcılar kullanıcı adlarıyla giriş yapabilir. `scenes`, `scenario_results` ve `rule_ext` tabloları boştu. Java’nın eski `Store` sınıfı checkpoint alındığında `meta`, `rooms`, `devices`, `rules` ve `events` tablolarını ekliyordu. Bu arşivde taşınacak deney veya checkpoint satırı yoktu.

| İnceleme | Bulgular ve düzenleme |
| --- | --- |
| 1NF | Eski tablolarda değerler atomikti. Studio ölçüm, olay, oda ve cihaz örneklerini ayrı satırlara yazar. Tekrar çalıştırma girdisi ve checkpoint sürümlü belgeler olarak saklanır. |
| 2NF | Eski `scenes(name,dev)` için komut her iki anahtar parçasına bağlıydı. `rule_ext` kural FK’sı taşımıyordu. Yeni örnekler deney, saniye ve varlık kimliği anahtarları ile ilişkilendirilir. |
| 3NF | Oturum tablosu kullanıcı adını veya rolünü kopyalamaz. Cihazın oda ilişkisi deney girdisinde durur. Zamana bağlı ölçüm ve yük ayrı örneklerdedir. |
| BCNF | İlişkisel tablolardaki belirleyiciler aday anahtarlar ve benzersiz kısıtlarla tanımlıdır. Toplamlar Java’nın materialize telemetrisidir. Deney ve checkpoint JSON’ları ilişkisel normalizasyon analizinden ayrı tutulur. |

Dolu bir eski DB’de önce kopya alın. `meta` ortamını, `rooms` planını ve `devices` listesini deney JSON’una eşleyin. `rules` ve `rule_ext` koşullarını pipeline koşul ağacına taşıyın. `events` ve `scenario_results` için CSV arşivi alın. Kaynağın kaydetmediği telemetri ve eklenti durumunu eski sonuçlardan çıkarmak mümkün değildir.

SQLite, yerel tek host kurulumunda yönetim yükünü düşük tutar. WAL ve işlemler eşzamanlı okuma ve adım kaydını destekler. Çok sunuculu kurulum veya yüksek hacimli merkezi yazma için PostgreSQL ayrı bir dağıtım seçeneğidir.

## Kod yapısı

Java kontrol ve rota işlevlerinde Strategy, koşul ağacında Composite, cihaz komutlarında mevcut CommandBuffer kullanılır. StudioWorld ve JavaEngine veri ve taşıma adaptörleridir. Express yönlendirme, deney servisi, SQLite repository, hesap yönetimi, dosya taraması ve JVM iletişimi ayrı modüllerdedir. React tarafında koşu durumu, API istemcisi, veri dönüşümü ve ekran bileşenleri ayrı sorumluluklardadır.
