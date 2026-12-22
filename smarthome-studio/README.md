# Smart Home Simulation Studio

Studio's React floor plan editor, device controls and Three.js view use the Java simulation core from the separate **smarthome-engine** project. Studio stores accounts and experiment history in a local SQLite file. When the host Vulkan test passes, the same Java engine can produce a native Vulkan frame of a recorded room.

## Starting on Windows

You need JDK 21 or newer and Node.js 24.14 or newer. Double-click **start.bat** in the project root. The launcher compiles the Java code, prepares Studio, uses the installed Vulkan SDK and opens the web interface in the browser. If you have more than one JDK, you can choose one from PowerShell.

```powershell
$env:STUDIO_JAVA_HOME = 'C:\Program Files\Java\jdk-21'
.\start-studio.ps1
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Sign in with your username and existing password for an account from the Java database, or with your email address for a Studio account. If there is no account yet, create the first administrator on the sign-in screen. Add further accounts from the **Account / Hesap** screen.

**Important:** the `smarthome-engine` folder must sit next to this folder (`../smarthome-engine`). If it is elsewhere, point to it with the `STUDIO_ENGINE_DIR` environment variable.

To set up and run without the launcher, use these commands.

```powershell
node scripts/build-java.mjs
npm --prefix studio ci
npm --prefix studio run build
npm --prefix studio start
```

While editing the interface, you can use `npm --prefix studio run dev` after compiling the Java core. Java dependencies are in `smarthome-engine/lib`. Account and experiment data is in `data/studio.sqlite`, installed plugin JARs in `data/artifacts`. To back up, stop the server and copy the whole `data` directory.

For the Gemini assistant, put your key in `studio/.env` as `GEMINI_API_KEY=...`. `.env.example` is only a sample and is not loaded by the server. Restart Studio, sign in, and use the Gemini connection test in the settings. Leave your local `studio/.env` out when sharing the package.

## First experiment

1. On the **Blueprint** screen, use **Draw Room** to draw a room of at least 2 × 2 metres. Pick a device from the palette and place it in the room, or use the `+` button next to the device.
2. On the **Devices** screen, edit power, connection, fault and sensor delay. A robot vacuum and a smart speaker can be added from the palette. Select the audio device to play the sample WAV in the `virtual musics` folder.
3. Run with **Run Simulation**. **Step** advances the Java clock by five seconds. Watch device states and animation in the **3D & Physics** view.
4. On the **Experiments** screen, open the total, room or device energy chart. Open a recorded frame in 3D, continue from the last checkpoint, or create a new run with the same inputs.
5. For the vacuum example, choose `examples/experiment.json` under **Experiments → Import experiment JSON**. Open the experiment with **Resume checkpoint**. Under **Benchmarks → Vacuum route**, pick two routes and compare them on the same floor plan. The product model and pipeline are also available as JSON in the examples directory.

## Vulkan

If the host has Vulkan 1.3+ and the Vulkan SDK, the command below compiles the shader, runs SPIR-V validation and records the real GPU test.

```powershell
$env:VULKAN_SDK = 'D:\VULKAN_SDK_1.4.363.1'
node scripts/build-java.mjs --test --vulkan
```

Start Studio from the same environment. Run one simulation step. Check the test result under **3D & Physics → Java Vulkan Pipeline** and use the **Render native Vulkan frame** button for a recorded room. The normal 3D view is produced by Three.js and WebGL2.

## Documents

The two documents below are in Turkish.

- [Integration, API, plugins and database](docs/ENTEGRASYON.md)
- [Verification and remaining work](docs/DOGRULAMA.md)
- [Technical presentation notes](docs/TEKNIK_ANALIZ.md) (Turkish)
- Java engine documentation: `smarthome-engine/docs/ARCHITECTURE.md`
