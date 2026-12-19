# Smart Home Simulation

Akıllı ev simülasyonu. Depo dört proje içerir.

| Klasör | İçerik | Bağımlılık |
| --- | --- | --- |
| [smarthome-engine](smarthome-engine) | Java simülasyon çekirdeği, fizik, SQLite, CPU ve Vulkan render | Yok |
| [smarthome-desktop](smarthome-desktop) | Swing masaüstü arayüzü | smarthome-engine |
| [smarthome-studio](smarthome-studio) | React ve Node web arayüzü | smarthome-engine |
| [smarthome-legacy](smarthome-legacy) | Tasarım desenleriyle yazılmış ilk Swing uygulaması | Yok |

Desktop ve Studio, motoru yan klasörde (`../smarthome-engine`) arar. Klasör düzenini değiştirmeyin.

## Gelişim süreci

İlk olarak legacy sürümü yaptık, diğer projeler ondan gelişti.

1. **smarthome-legacy:** İlk sürüm. Tasarım desenleriyle yazılmış Swing uygulaması.
2. **smarthome-engine:** Simülasyon çekirdeği, fizik, veritabanı ve render ile yeniden yapılandırıldı.
3. **smarthome-desktop:** Yeni motoru kullanan masaüstü arayüzü.
4. **smarthome-studio:** Aynı motoru kullanan web arayüzü.

## Gereksinimler

- JDK 21 veya üzeri
- Node.js 24.14 veya üzeri (yalnız Studio)
- Vulkan SDK ve Vulkan 1.3 destekli ekran kartı (yalnız Vulkan modu)

## Çalıştırma (Windows PowerShell)

Komutlar depo kökünden başlar.

Motoru derleme ve testler:

```powershell
.\smarthome-engine\build-core.ps1
```

Masaüstü arayüzü (CPU modu):

```powershell
.\smarthome-desktop\run-cpu.ps1
```

Web arayüzü:

```powershell
.\smarthome-studio\start.bat
```

İlk uygulama:

```powershell
.\smarthome-legacy\run.ps1
```

PowerShell betik çalıştırmayı engellerse komutun başına `powershell -ExecutionPolicy Bypass -File` ekleyin.

## Ekip

| Üye | Ana alan |
| --- | --- |
| [alialperenocakdan](https://github.com/alialperenocakdan) | Arayüz |
| [seyhdavut](https://github.com/seyhdavut) | Motor |
| [ugur-baki](https://github.com/ugur-baki) | Motor |
| [BirMuhendis](https://github.com/BirMuhendis) | Render |

Her projenin ayrıntıları kendi klasöründeki README dosyasındadır.
