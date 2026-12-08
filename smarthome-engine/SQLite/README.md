# SQLite 3.54.1 (resmî Windows x64 dağıtımı) — 2026-11-27

Kaynak: https://www.sqlite.org/download.html (kullanıcı isteğiyle indirildi). SHA3-256 doğrulandı (sqlite.org'daki değerlerle aynı).

| Klasör | İçerik |
|---|---|
| `tools-win-x64\` | `sqlite3.exe` (CLI), `sqldiff.exe`, `sqlite3_analyzer.exe`, `sqlite3_rsync.exe` |
| `dll-win-x64\` | `sqlite3.dll` + `sqlite3.def` (native kütüphane) |
| `amalgamation\` | `sqlite3.c` / `sqlite3.h` kaynak (gerekirse özel derleme) |
| `_downloads\` | orijinal zip'ler |

Lisans: SQLite kamu malıdır (public domain).
Oyun içi C# erişimi: `Microsoft.Data.Sqlite` + `SQLitePCLRaw` (NuGet). Bu klasördeki `sqlite3.dll` sürüm sabitleme / araç kullanımı için. Veritabanı tasarımı: `research\pipeline\mailbox\to_main\SKYRIM_DB_DESIGN.md`.

## Proje içi kopya (2026-11-28)
`godotproject\resources\db\native\sqlite3.dll` bu klasördeki `dll-win-x64\sqlite3.dll` ile AYNI dosyadır (SHA eşit). `HeroesDestiny.Domain.csproj` derlemede proje içi kopyayı kullanır; böylece `engine_work\hero_manual` gibi kopyalar da derlenir (eskiden `../../../SQLite/...` göreli yolu godotproject dışına çıkıyor, MSB3030 veriyordu). SQLite sürümü yükseltilirse İKİ kopya da güncellenmelidir.
