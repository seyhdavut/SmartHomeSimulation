# Smart Home Simulation

A smart home simulation. The repository contains four projects.

| Folder | Contents | Depends on |
| --- | --- | --- |
| [smarthome-engine](smarthome-engine) | Java simulation core, physics, SQLite, CPU and Vulkan rendering | Nothing |
| [smarthome-desktop](smarthome-desktop) | Swing desktop interface | smarthome-engine |
| [smarthome-studio](smarthome-studio) | React and Node web interface | smarthome-engine |
| [smarthome-legacy](smarthome-legacy) | The first Swing application, built with design patterns | Nothing |

Desktop and Studio look for the engine in the sibling folder (`../smarthome-engine`). Keep the folder layout as it is.

## Development history

We built the legacy version first; the other projects evolved from it.

1. **smarthome-legacy:** The first version. A Swing application written with design patterns.
2. **smarthome-engine:** Restructured around a simulation core, physics, database and rendering.
3. **smarthome-desktop:** A desktop interface on top of the new engine.
4. **smarthome-studio:** A web interface on top of the same engine.

This is a fall 2026 term project. We settled on the topic in October and started development around the beginning of November.

## Requirements

- JDK 21 or newer
- Node.js 24.14 or newer (Studio only)
- Vulkan SDK and a GPU with Vulkan 1.3 support (Vulkan mode only)

## Running (Windows PowerShell)

Commands are run from the repository root.

Build the engine and run its tests:

```powershell
.\smarthome-engine\build-core.ps1
```

Desktop interface (CPU mode):

```powershell
.\smarthome-desktop\run-cpu.ps1
```

Web interface:

```powershell
.\smarthome-studio\start.bat
```

First application:

```powershell
.\smarthome-legacy\run.ps1
```

If PowerShell blocks scripts, prefix the command with `powershell -ExecutionPolicy Bypass -File`.

## Team

| Member | Main area |
| --- | --- |
| [alialperenocakdan](https://github.com/alialperenocakdan) | Interface |
| [seyhdavut](https://github.com/seyhdavut) | Simulation core, physics, plugin SDK, web server, desktop sign-in |
| [ugur-baki](https://github.com/ugur-baki) | Database, rule engine, tests, assistant, experiment data model |
| [BirMuhendis](https://github.com/BirMuhendis) | Rendering |

See the README in each project folder for details.
