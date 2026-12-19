# Smart Home Simulation Studio — Java / Vulkan — v0.1

> This document was written before the repository was split into four projects, so some paths and commands refer to the old single-folder layout. For current instructions see [the project README](../README.md).

The main way to run the combined package was the Studio web launcher. This document describes the desktop structure of the Java archive and the standalone engine commands.

This package contains a **working, tested Java core plus experimental Vulkan backend source code** for turning the original SoftwareProject Java project into a desktop simulation platform. It is not a finished, validated engineering CFD product.

## Quick start (Windows)

1. Install JDK 21 x64 and check it with `java -version` and `javac -version`. `JAVA_HOME` and PATH must be correct.
2. Extract the ZIP into a folder. **To open the CPU preview right away**, double-click `run-cpu.bat`. Alternative: `java -jar dist/smarthome-core.jar --cpu`. This mode needs neither Vulkan nor Gradle. Without SQLite JDBC, database operations show an error; other features still work.
3. For Vulkan, use the existing `D:\VULKAN_SDK_1.4.363.1` installation. Check that the GPU driver supports Vulkan 1.3+. `powershell -ExecutionPolicy Bypass -File .\check-env.ps1`.
4. Install Gradle 8.10.2, or a Gradle version compatible with JDK 21, and add it to PATH. Run `run-vulkan.bat` or `powershell -ExecutionPolicy Bypass -File .\run-vulkan.ps1`. Gradle downloads the Java dependencies from Maven Central. SPIR-V is compiled with the SDK's glslc; the launcher does not start GPU mode unless the GPU smoke test passes.
5. If you prefer not to use Gradle, download the JARs listed in `lib/README.txt` manually into `lib/`. `powershell -ExecutionPolicy Bypass -File .\run-manual.ps1` runs the shader, Java, SQLite test and Vulkan smoke test steps.

The SDK path defaults to `D:\VULKAN_SDK_1.4.363.1`. For another installation, change the value of `$env:VULKAN_SDK = 'D:\VULKAN_SDK_1.4.363.1'` in PowerShell. SDK, driver and LWJGL binding versions are not the same thing. The LWJGL 3.3.6 binding is at Vulkan 1.4.304; the code relies only on older basic compute features. Preferred instance API is 1.4, minimum 1.3; the shader targets 1.3 / SPIR-V 1.3.

### Dependencies
- JDK: https://adoptium.net/temurin/releases/?version=21
- Gradle: https://gradle.org/releases/
- Vulkan SDK: https://vulkan.lunarg.com/sdk/home
- LWJGL: https://www.lwjgl.org/ (Maven `org.lwjgl:lwjgl:3.3.6` and `org.lwjgl:lwjgl-vulkan:3.3.6`)
- SQLite JDBC: https://github.com/xerial/sqlite-jdbc (Maven `org.xerial:sqlite-jdbc:3.49.1.0`)
- Maven Central: https://repo.maven.apache.org/maven2/

Windows x64 is the primary target. Linux CPU mode works with Java 21 + X11. For Linux Vulkan, set the SDK's `VULKAN_SDK` environment variable; Gradle picks the Linux x64 natives. macOS is not supported.

## Usage

- Run/Pause/Step/Reset/Checkpoint at the top. Run advances 1 simulated second per wall-clock second; the speed selector targets 10–600x. Actual throughput depends on the machine.
- Use New room to set room dimensions and initial temperature. Switch between rooms with the room tabs.
- Drag from the device library on the left into the 3D area, or use Add to room. Click to select an object or pick it from the list on the right; mouse drag moves the camera, the wheel zooms, Shift-drag moves the selected object across the floor. The Inspector edits X/Y/Z, power, mode, target, fan and fault. Save with Apply. Delete removes.
- For HVAC, select the AC, tick Power, choose COOL/HEAT/FAN, set the target temperature and fan percentage, then Apply. If you choose Hysteresis or Proportional under Inputs/Automation, the algorithm updates the power state every step. In Manual mode the target is only metadata; automatic thermostat behaviour requires an algorithm.
- Airflow and Thermal modes show a horizontal analytic jet field; this is not real CFD. Sensors mode marks virtual sensors. The flow and heat overlays are drawn by Swing; the main 3D scene is rendered by the selected backend.
- Environment tab: temperature, humidity, sun, occupancy, the original Erzurum weather profile; enabled with Apply environment.
- Automation: add a room-temperature IF–THEN rule for the selected device. The higher priority wins; equal priorities are ordered by rule ID. Rules are applied after plugin commands. Compound AND/OR conditions are not in this version.
- Debug & Outputs: live temperature/energy/CO2/humidity/lux, log, sensor values, benchmark. Experiments: a 1-hour test of two algorithms from a checkpoint, sampled replay, CSV export. Benchmark RMSE is computed against the first room's 23 C reference.
- Save DB / Load DB: a single checkpoint is stored in `smarthome.db` in the working folder. Algorithm plugin state, the full replay history and chart data are not persisted. Requires the SQLite driver.
- Import JAR: the sample plugin `plugins/example-controller.jar` is ready. Load only trusted JARs; this version has no sandbox. Source and ServiceLoader definition are in `examples/plugin/`. Rebuild with `build-plugin.ps1`.

## CLI and tests

```powershell
java -jar dist/smarthome-core.jar --headless
powershell -ExecutionPolicy Bypass -File .\build-core.ps1
gradle coreTest
gradle gpuSmoke
gradle runCpu
gradle runVulkan
gradle headless
```

`gpuSmoke` opens a real Vulkan device, dispatches the shader, writes `build/vulkan-smoke.png` and checks that the frame is not empty. The `runVulkan` application shows a visible CPU fallback message on GPU initialization or render errors. The default shader path is `build/shaders/room.comp.spv`; change it with `-Dsmarthome.shader=...`.

## Package layout

- `src/main/java/smarthome`: Java core, SDK, physics, Swing GUI, CPU renderer, SQLite JDBC.
- `src/vulkan/java`: LWJGL Vulkan offscreen compute renderer and GPU smoke test.
- `shaders/room.comp`: GPU ray-box 3D rendering shader.
- `legacy/src`: the 38 submitted Java sources (unchanged). The old Main.Main can be run separately. The new core uses the original WeatherSource/ErzurumJan6Data code directly; the old global Singleton and Swing Timer architecture is not the authority of the new core.
- `dist/smarthome-core.jar`: precompiled Java CPU/headless build (contains no external JARs).
- `docs/`: source report, source interface drawing, real CPU GUI screenshot, architecture and test output.
- `examples/plugin`, `plugins`: Java SDK sample plugin (source and compiled JAR).
- `config`: Vulkan version notes. `VULKAN_SDK` is the actual build setting.

## Verification status / important limitations

The sources compiled with Java 21; 18 core and sample plugin checks passed. The GUI opened on a Linux virtual X11 display and a screenshot was taken. `docs/test-results.txt` is real test output. Because the SQLite JDBC and LWJGL libraries and the shader compiler were not available in that environment, the SQLite round-trip, the dependency build of the Vulkan sources, shader validation and the real GPU test could not be performed there. These must be verified on first run on Windows. No claim of 60 FPS or physical accuracy is made.

A deliberate MVP change from the earlier design: to fit the existing Java Swing infrastructure, Vulkan offscreen compute + CPU readback inside a single window is used. GLFW/Nuklear, swapchain, VMA, PBR render graph and GPU-resident CFD are not implemented yet. The Vulkan backend is not a raster graphics pipeline; it does compute ray casting against box geometry. The only programming language besides Java is GLSL for the GPU shader; scripts and Gradle files are only for build and launch.

Details and next stages: `docs/ARCHITECTURE.md`.
