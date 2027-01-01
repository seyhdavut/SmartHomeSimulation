# Smart Home Simulation Studio

Studio's React floor plan editor, device controls and Three.js view use the Java simulation core from the separate **smarthome-engine** project. Studio stores accounts and experiment history in a local SQLite file. When the host Vulkan test passes, the house can also be watched live through the Java Vulkan renderer.

## Starting on Windows

You need JDK 21 or newer and Node.js 24.14 or newer. Double-click **start.bat** in the project root. The launcher compiles the Java code, prepares Studio, uses the installed Vulkan SDK and opens the web interface in the browser. If you have more than one JDK, you can choose one from PowerShell.

```powershell
$env:STUDIO_JAVA_HOME = 'C:\Program Files\Java\jdk-21'
.\start-studio.ps1
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Sign in with your username and existing password for an account from the Java database, or with your email address for a Studio account. Register with **Create Account** on the sign-in screen: the first account becomes the administrator, later ones are engineers. An administrator can also add accounts with other roles from the **Account / Hesap** screen.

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
2. On the **Devices** screen, edit power, connection, fault and sensor delay. A robot vacuum and a smart speaker can be added from the palette. Play/pause is available on music systems; if the folder has no track, a short chime is played.
3. Run with the **Continue** button at the top and pause with the same button. **1x** is real time; **5x** and **20x** are faster. In the **3D View** screen click a device to change its settings while the simulation is running; the clock is not reset.
4. On the **Experiments** screen, open the total, room or device energy chart. Open a recorded frame in 3D, continue from the last checkpoint, or create a new run with the same inputs.
5. For the vacuum example, choose `examples/experiment.json` under **Experiments → Import experiment JSON**. Open the experiment with **Resume checkpoint**. Under **Benchmarks → Vacuum route**, pick two routes and compare them on the same floor plan. The product model and pipeline are also available as JSON in the examples directory.

Stages, algorithm parameters, the vacuum route, IF/THEN rules and obstacles are edited with forms in the **Pipeline** window.

## New devices, algorithms and the robot vacuum

Create a device under the palette on the **Blueprint** screen by choosing its type, name, power and algorithm. Air conditioners and heaters offer **heuristic**, **hysteresis** and **proportional**; robot vacuums offer **heuristic**, **row by row** and **nearest cell**. The same choice is shown in the device panel. With the general setting, the algorithm from the Pipeline window applies.

Click a robot vacuum in the 3D view to tick the rooms it should visit. It cleans them in order, enters another room only through an open door and drives around obstacles and devices on the floor.

## Moving things, sound and Wi-Fi

- **Blueprint:** double-click an empty spot in a room to move the room with its devices. Drag empty space, use the wheel or the arrow keys to pan; Ctrl+wheel zooms.
- **3D view:** double-click a device, move it and click to drop it. The floor buttons switch between temperature, sound (dB) and Wi-Fi (dBm) maps; the waves button toggles the rings. Every device has a clickable label.
- **Music:** click a speaker or music system, pick a track and press play. The listener is in the room the camera looks at; on the Blueprint screen, choose that room by hand. Volume drops with distance, walls, doors and sound insulation. Tracks are the audio files in `virtual musics`.
- **Speakers:** a speaker only outputs what its linked music system plays. Pick another system or none under the linked system list.
- **Sound insulation:** select a room on the Blueprint screen and choose its level. It affects the music heard and the dB readings, not Wi-Fi.
- **Measuring:** add a **sound level meter** (dB) or a **Wi-Fi router** from the palette. A room's sound level can be used in rules.

The sound and Wi-Fi model is simple: distance and wall loss only, without reflections or frequency bands.

## Saved floor plans

The floor plan, devices and pipeline are saved automatically for each account and restored at sign-in; the simulation clock starts from zero. **Reset** returns to the sample project. Viewer accounts cannot save.

## Vulkan

If the host has Vulkan 1.3+ and the Vulkan SDK, the command below compiles the shader, runs SPIR-V validation and records the real GPU test.

```powershell
$env:VULKAN_SDK = 'D:\VULKAN_SDK_1.4.363.1'
node scripts/build-java.mjs --test --vulkan
```

Start Studio from the same environment, choose Vulkan or Three.js under **Settings → Render engine**, then close and start Studio again. With Vulkan selected, the 3D view shows the house live: drag to rotate and click a device to adjust it. Otherwise Three.js and WebGL2 draw the view.

## Documents

The two documents below are in Turkish.

- [Integration, API, plugins and database](docs/ENTEGRASYON.md)
- [Verification and remaining work](docs/DOGRULAMA.md)
- [Technical presentation notes](docs/TEKNIK_ANALIZ.md) (Turkish)
- Java engine documentation: `smarthome-engine/docs/ARCHITECTURE.md`
