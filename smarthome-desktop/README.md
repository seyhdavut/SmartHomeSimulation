# smarthome-desktop

Swing desktop interface (`smarthome.Main`, `smarthome.ui.*`). The simulation, physics, SQLite and rendering code lives in the **smarthome-engine** project; this project uses it as a library.

## Requirements

- JDK 21+
- The `smarthome-engine` folder must sit **next to** this folder (if it is elsewhere, set the `SMARTHOME_ENGINE_DIR` environment variable)

## Running

```powershell
.\run-cpu.ps1       # CPU preview (no Vulkan needed)
.\run-vulkan.ps1    # needs the Vulkan SDK and a GPU
```

If the engine has not been built yet, the script runs `smarthome-engine/build-core.ps1` first. Accounts are stored in `smarthome.db` in the working directory (not committed to the repository).

Original document: `docs/README-original.md`.
