
# Smart Home Simulation Studio

Studio’nun React kat planı düzenleyicisi, cihaz kontrolleri ve Three.js görünümü, ayrı **smarthome-engine** projesindeki Java simülasyon çekirdeğini kullanır. Studio, hesapları ve deney geçmişini yerel SQLite dosyasına kaydeder. Host Vulkan testi geçtiğinde aynı Java motoru kayıtlı bir odanın yerel Vulkan karesini üretebilir.

## Windows’ta başlatma

JDK 21 veya üzeri ve Node.js 24.14 veya üzeri gerekir. Proje kökündeki **start.bat** dosyasına çift tıklayın. Başlatıcı Java’yı derler, Studio’yu hazırlar, mevcut Vulkan SDK’yı kullanır ve web arayüzünü tarayıcıda açar. Birden fazla JDK varsa tercih ettiğiniz sürümü PowerShell üzerinden seçebilirsiniz.

```powershell
$env:STUDIO_JAVA_HOME = 'C:\Program Files\Java\jdk-21'
.\start-studio.ps1
```

[http://127.0.0.1:3000](http://127.0.0.1:3000) adresini açın. Java veritabanındaki hesabınızla kullanıcı adınızı ve mevcut parolanızı kullanarak, Studio hesabınızla ise e-posta adresinizle giriş yapın. Hiç hesap yoksa giriş ekranından ilk yöneticiyi oluşturun. Sonraki hesapları **Account / Hesap** ekranından ekleyin.

**Önemli:** `smarthome-engine` klasörü bu klasörün yanında durmalıdır (`../smarthome-engine`). Başka yerdeyse `STUDIO_ENGINE_DIR` ortam değişkeniyle gösterin.

Başlatıcısız kurulum ve çalıştırma için aşağıdaki komutları kullanın.

```powershell
node scripts/build-java.mjs
npm --prefix studio ci
npm --prefix studio run build
npm --prefix studio start
```

Arayüzü düzenlerken Java çekirdeğini derledikten sonra `npm --prefix studio run dev` komutunu kullanabilirsiniz. Java bağımlılıkları `smarthome-engine/lib` dizinindedir. Hesap ve deney verisi `data/studio.sqlite`, kurulu eklenti JAR’ları `data/artifacts` dizinindedir. Yedek alırken sunucuyu kapatıp `data` dizininin tamamını kopyalayın.

## İlk deney

1. **Blueprint** ekranında **Draw Room** ile en az 2 × 2 metrelik bir oda çizin. Paletten cihaz seçip odaya yerleştirin veya cihazın yanındaki `+` düğmesini kullanın.
2. **Devices** ekranında güç, bağlantı, arıza ve sensör gecikmesini düzenleyin. Robot süpürge ve akıllı hoparlör paletten eklenebilir. Ses cihazını seçip `virtual musics` klasöründeki örnek WAV’ı oynatabilirsiniz.
3. **Run Simulation** ile çalıştırın. **Step** Java saatini beş saniye ilerletir. **3D & Physics** görünümünde cihaz durumlarını ve animasyonu izleyin.
4. **Experiments** ekranından toplam, oda veya cihaz enerji grafiğini açın. Kayıtlı kareyi 3B’de açın, son checkpoint’ten devam edin ya da aynı girdilerle yeni bir çalıştırma oluşturun.
5. Süpürge örneği için **Experiments → Import experiment JSON** altında `examples/experiment.json` dosyasını seçin. Deneyi **Resume checkpoint** ile açın. **Benchmarks → Vacuum route** altında iki rota seçip aynı kat planında karşılaştırın. Ürün modeli ve pipeline örnekler dizininde ayrıca JSON olarak bulunur.

## Vulkan

Hostta Vulkan 1.3+ ve Vulkan SDK varsa aşağıdaki komut shader’ı derler, SPIR-V doğrulamasını çalıştırır ve gerçek GPU testini kaydeder.

```powershell
$env:VULKAN_SDK = 'D:\VULKAN_SDK_1.4.363.1'
node scripts/build-java.mjs --test --vulkan
```

Studio’yu aynı ortamdan başlatın. Bir simülasyon adımı çalıştırın. **3D & Physics → Java Vulkan Pipeline** altında test sonucunu kontrol edin ve kayıtlı bir oda için **Render native Vulkan frame** düğmesini kullanın. Normal 3B görünümünü Three.js ve WebGL2 oluşturur.

## Belgeler

- [Entegrasyon, API, eklentiler ve veritabanı](docs/ENTEGRASYON.md)
- [Doğrulama ve kalan işler](docs/DOGRULAMA.md)
- Java motor belgeleri: `smarthome-engine/docs/ARCHITECTURE.md`
