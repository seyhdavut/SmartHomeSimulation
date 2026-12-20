# smarthome-engine

Java simülasyon çekirdeği ve deneysel Vulkan compute backend. Başka hiçbir proje klasörüne bağımlı değildir.

| Dizin | İçerik |
| --- | --- |
| `src/main/java/smarthome/{core,physics,weather,persistence,render,sdk}` | Simülasyon, fizik, hava verisi, SQLite, CPU render, eklenti SDK'sı |
| `src/main/java/smarthome/web` | Studio'nun Java işçi süreci (JSON Lines). Studio bunu `build/web/classes` olarak çalıştırır |
| `src/vulkan/java`, `shaders/` | LWJGL / Vulkan render ve `room.comp` shader'ı |
| `src/test/java` | `CoreTest` |
| `examples/plugin`, `plugins/` | SDK ile yazılmış örnek kontrol eklentisi |
| `lib/` | Gerekli JAR'lar (LWJGL, SQLite JDBC, Gson, SLF4J) |

## Derleme ve test

```powershell
.\build-core.ps1          # javac + CoreTest (JDK 21+)
gradle coreTest           # Gradle ile aynısı
.\check-env.ps1           # ortam kontrolü
.\run-manual.ps1          # shader + Java + Vulkan smoke test (Vulkan SDK gerekir)
```

## Bu motoru kullanan projeler

- **smarthome-desktop**: Swing masaüstü arayüzü. Önce burada `.\build-core.ps1` çalıştırılır.
- **smarthome-studio**: Web arayüzü. Motorun konumu `STUDIO_ENGINE_DIR` ile verilir.