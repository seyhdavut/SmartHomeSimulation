# smarthome-desktop

Swing masaüstü arayüzü (`smarthome.Main`, `smarthome.ui.*`). Simülasyon, fizik, SQLite ve render kodu **smarthome-engine** projesindedir. Bu proje onu kütüphane olarak kullanır.

## Gereksinim

- JDK 21+
- `smarthome-engine` klasörü bu klasörün **yanında** durmalı (başka yerdeyse `SMARTHOME_ENGINE_DIR` ortam değişkenini ayarlayın)

## Çalıştırma

```powershell
.\run-cpu.ps1       # CPU önizleme (Vulkan gerekmez)
.\run-vulkan.ps1    # Vulkan SDK + GPU gerekir
```

Betik, motor derlenmemişse önce `smarthome-engine/build-core.ps1` çalıştırır. Hesaplar çalışma dizinindeki `smarthome.db` dosyasında tutulur (repoya girmez).

Orijinal belge: `docs/README-original.md`.