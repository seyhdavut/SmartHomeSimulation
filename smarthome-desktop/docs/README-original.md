# Smart Home Simulation Studio — Java / Vulkan — v0.1

Birleşik paketin ana çalıştırma yolu [Studio web başlatıcısıdır](../README.md). Aşağıdaki belge Java arşivinin masaüstü yapısını ve bağımsız motor komutlarını açıklar.

Bu paket, orijinal SoftwareProject Java projesinin masaüstü simülasyon platformuna dönüşümü için **çalışan ve test edilmiş Java çekirdeği + deneysel Vulkan backend kaynak kodu** içerir. Tamamlanmış, doğrulanmış bir mühendislik CFD ürünü değildir.

## Hızlı başlangıç (Windows)

1. JDK 21 x64 kur, `java -version` ve `javac -version` ile kontrol et. `JAVA_HOME` ve PATH doğru olmalı.
2. ZIP'i bir klasöre aç. **CPU önizlemesini hemen açmak için** `run-cpu.bat` dosyasına çift tıkla. Alternatif: `java -jar dist/smarthome-core.jar --cpu`. Bu modda Vulkan veya Gradle gerekmez. SQLite JDBC yoksa DB işlemleri hata mesajı verir; diğer fonksiyonlar kullanılabilir.
3. Vulkan için mevcut `D:\VULKAN_SDK_1.4.363.1` kurulumunu kullan. GPU sürücüsünün Vulkan 1.3+ desteklediğini kontrol et. `powershell -ExecutionPolicy Bypass -File .\check-env.ps1`.
4. Gradle 8.10.2 veya JDK 21 ile uyumlu bir Gradle sürümü kur ve PATH'e ekle. `run-vulkan.bat` veya `powershell -ExecutionPolicy Bypass -File .\run-vulkan.ps1`. Gradle Maven Central üzerinden Java bağımlılıklarını indirir. SDK glslc ile SPIR-V derlenir; GPU smoke test başarılı olmadan launcher GPU modunu başlatmaz.
5. Gradle istemezsen `lib/README.txt` içindeki JAR'ları manuel indir, `lib/` içine koy. `powershell -ExecutionPolicy Bypass -File .\run-manual.ps1` shader, Java, SQLite test ve Vulkan smoke test adımlarını çalıştırır.

SDK yolu varsayılan olarak `D:\VULKAN_SDK_1.4.363.1`. Başka kurulum için PowerShell'de `$env:VULKAN_SDK = 'D:\VULKAN_SDK_1.4.363.1'` değerini değiştir. SDK ile driver ve LWJGL binding sürümleri aynı kavram değildir. LWJGL 3.3.6 binding Vulkan 1.4.304 seviyesindedir; kod sadece daha eski temel compute özelliklerine dayanır. Tercih edilen instance API 1.4, minimum 1.3; shader 1.3 hedefi / SPIR-V 1.3 kullanır.

### Bağımlılıklar
- JDK: https://adoptium.net/temurin/releases/?version=21
- Gradle: https://gradle.org/releases/
- Vulkan SDK: https://vulkan.lunarg.com/sdk/home
- LWJGL: https://www.lwjgl.org/ (Maven `org.lwjgl:lwjgl:3.3.6` ve `org.lwjgl:lwjgl-vulkan:3.3.6`)
- SQLite JDBC: https://github.com/xerial/sqlite-jdbc (Maven `org.xerial:sqlite-jdbc:3.49.1.0`)
- Maven Central: https://repo.maven.apache.org/maven2/

Windows x64 önceliklidir. Linux CPU modu Java 21 + X11 ile çalışır. Linux Vulkan için SDK `VULKAN_SDK` ortam değişkenini ayarla; Gradle bağımlılıklarında Linux x64 native seçilir. macOS desteklenmemektedir.

## Kullanım

- Üstte Run/Pause/Step/Reset/Checkpoint. Run gerçek zamanlı 1 simülasyon saniyesini bir duvar saniyesinde ilerletir; hız seçimi 10–600 kat hedefler. Gerçek throughput makineye bağlıdır.
- New room ile oda boyutlarını ve ilk sıcaklığı belirle. Oda sekmeleri arasında geçiş yap.
- Sol cihaz kütüphanesinden 3D alana sürükle veya Add to room kullan. Nesne seçimi için tıkla veya sağdaki listeden seç; fare sürükleme kamera, tekerlek zoom, Shift-sürükleme seçili nesneyi zemin üzerinde taşır. Inspector X/Y/Z, power, mode, target, fan ve fault alanlarını düzenleyebilir. Apply ile kaydet. Delete siler.
- HVAC için AC seç, Power kutusunu işaretle, COOL/HEAT/FAN seç, hedef sıcaklığı ve fan yüzdesini ayarla. Apply. Inputs/Automation kısmında Hysteresis veya Proportional seçersen algoritma her adımda güç durumunu günceller. Manual modda hedef yalnızca metadata; otomatik termostat davranışı için algoritma seçilmelidir.
- Airflow ve Thermal modları yatay analitik jet alanını gösterir; gerçek CFD değildir. Sensors modunda sanal sensörler işaretlenir. Görsel akış ve ısı örtüsü Swing tarafından çizilir; ana 3D sahne seçilen backend ile render edilir.
- Environment tab: sıcaklık, nem, güneş, insan sayısı, orijinal Erzurum hava profili; Apply environment ile etkinleşir.
- Automation: seçilen cihaza oda sıcaklığına dayalı IF–THEN kural ekle. Yüksek priority kazanır. Aynı priority'de kural ID sıralaması kullanılır. Kurallar eklenti komutlarından sonra uygulanır. AND/OR birleşik koşullar bu sürümde yoktur.
- Debug & Outputs: canlı sıcaklık/enerji/CO2/nem/lux, log, sensör değerleri, benchmark. Experiments: checkpoint üzerinden 1 saatlik iki algoritma testi, örneklenmiş replay, CSV dışa aktarım. Benchmark RMSE ilk odanın 23 C referansına göre hesaplanır.
- Save DB / Load DB: çalışma klasöründe `smarthome.db` tek checkpoint olarak saklanır. Algorithm plugin state, bütün replay geçmişi ve grafik verisi kalıcı değildir. SQLite sürücüsü gereklidir.
- Import JAR: `plugins/example-controller.jar` örnek eklentisi hazır. Yalnız güvenilir JAR yükle; bu sürüm sandbox uygulamaz. Kaynak ve ServiceLoader tanımı `examples/plugin/` içinde. `build-plugin.ps1` ile tekrar derle.

## CLI ve testler

```powershell
java -jar dist/smarthome-core.jar --headless
powershell -ExecutionPolicy Bypass -File .\build-core.ps1
gradle coreTest
gradle gpuSmoke
gradle runCpu
gradle runVulkan
gradle headless
```

`gpuSmoke` gerçek Vulkan cihazı açar, shader dispatch yapar, `build/vulkan-smoke.png` üretir ve boş olmayan kareyi kontrol eder. `runVulkan` uygulaması GPU initialization/render hatasında görünür CPU fallback mesajı verir. Shader dosyasının varsayılan yolu `build/shaders/room.comp.spv`. `-Dsmarthome.shader=...` ile değiştirilebilir.

## Paket yapısı

- `src/main/java/smarthome`: Java çekirdek, SDK, fizik, Swing GUI, CPU görüntüleyici, SQLite JDBC.
- `src/vulkan/java`: LWJGL Vulkan offscreen compute renderer ve GPU smoke test.
- `shaders/room.comp`: GPU ray-box 3D görüntüleme shader'ı.
- `legacy/src`: gönderilen 38 Java kaynağı (değiştirilmedi). Eski Main.Main ayrı çalıştırılabilir. Yeni çekirdek orijinal WeatherSource/ErzurumJan6Data kodunu doğrudan kullanır; eski global Singleton ve Swing Timer mimarisi yeni çekirdeğin otoritesi değildir.
- `dist/smarthome-core.jar`: önceden derlenmiş Java CPU/Headless sürümü (harici JAR içermez).
- `docs/`: kaynak rapor, kaynak arayüz çizimi, gerçek CPU GUI ekran görüntüsü, mimari ve test çıktısı.
- `examples/plugin`, `plugins`: Java SDK örnek eklentisi (kaynak ve derlenmiş JAR).
- `config`: Vulkan sürüm notları. `VULKAN_SDK` gerçek build ayarıdır.

## Doğrulama durumu / önemli sınırlamalar

Java 21 ile kaynaklar derlendi; 18 çekirdek ve örnek plugin kontrolü geçti. Linux sanal X11 ekranında GUI açıldı ve görüntü alındı. `docs/test-results.txt` gerçek test çıktısıdır. SQLite JDBC ve LWJGL kütüphaneleri ile shader derleyicisi bu çalışma ortamında bulunmadığından SQLite round-trip, Vulkan kaynaklarının bağımlılıklı derlemesi, shader validation ve gerçek GPU testi burada yapılamadı. Windows ilk çalıştırmada bunlar doğrulanmalıdır. 60 FPS veya fiziksel doğruluk iddiası yoktur.

Önceki tasarımdan bilinçli MVP değişikliği: mevcut Java Swing altyapısına uygun, tek pencere içinde Vulkan offscreen compute + CPU readback kullanıldı. GLFW/Nuklear, swapchain, VMA, PBR render graph ve GPU-resident CFD henüz uygulanmadı. Vulkan backend raster grafik pipeline değil, kutu geometrilerine compute ray casting yapar. Java dışındaki tek proje programlama dili GPU shader için GLSL'dir; script ve Gradle dosyaları yalnızca build/launch işlemleri içindir.

Detaylar ve sonraki aşamalar: `docs/ARCHITECTURE.md`.
