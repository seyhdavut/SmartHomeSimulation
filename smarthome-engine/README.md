# smarthome-engine

Java simulation core and experimental Vulkan compute backend. It does not depend on any other project folder.

| Directory | Contents |
| --- | --- |
| `src/main/java/smarthome/{core,physics,persistence,render,sdk}` | Simulation, physics, weather data, SQLite, CPU rendering, plugin SDK |
| `src/main/java/smarthome/web` | Studio's Java worker process (JSON Lines). Studio runs it from `build/web/classes` |
| `legacy/src/Simulation/Weather` | Historical weather data used by the core |
| `src/vulkan/java`, `shaders/` | LWJGL / Vulkan rendering and the shaders: `room.comp` (desktop room view), `house.comp` (Studio live house view) |
| `src/test/java` | `CoreTest` |
| `examples/plugin`, `plugins/` | Sample control plugin written with the SDK |
| `lib/` | Required JARs (LWJGL, SQLite JDBC, Gson, SLF4J) |

## Build and test

```powershell
.\build-core.ps1          # javac + CoreTest (JDK 21+)
gradle coreTest           # the same with Gradle
.\check-env.ps1           # environment check
.\run-manual.ps1          # shader + Java + Vulkan smoke test (needs the Vulkan SDK)
```

## Projects that use this engine

- **smarthome-desktop**: Swing desktop interface. Run `.\build-core.ps1` here first.
- **smarthome-studio**: Web interface. The engine location is set with `STUDIO_ENGINE_DIR`.
