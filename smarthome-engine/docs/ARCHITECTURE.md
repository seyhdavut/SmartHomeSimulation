# Architecture and implementation status — v0.1

## Source baseline and decisions
The uploaded scope describes one virtual home, multiple rooms, virtual devices, IF–THEN automation, environmental simulation, scenarios, energy analytics, persistence, authentication and a web interface. The new user direction replaces the web interface with a Java desktop developer environment. Original sources and report are preserved. No physical devices are connected. Original `WeatherData` already divides sunlight percentages by 100; the historical provider is used unchanged. Historical data is the original project's fixed dataset, not verified weather observations.

## Runtime dataflow
```
Swing editor (EDT) -> validated commands / Simulation synchronized methods
Simulation clock (scheduled worker) -> algorithm -> prioritized rules
      -> thermal balance -> readings and immutable snapshot
Snapshot -> asynchronous viewport worker -> Vulkan compute OR Java2D perspective
Snapshot -> Swing telemetry and analytic field overlays
Snapshot -> SQLite I/O worker -> transaction checkpoint
Snapshot -> isolated headless benchmark sessions
```
World data is immutable records; stable IDs connect room/device/rule entities. `Simulation` owns mutable maps and synchronized access. Snapshots are defensive copies. Simulation step is one simulated second. Event log is bounded at 500, UI replay at 1200 sampled snapshots, graph at 250 values. The current simple lock design can stall the EDT if a trusted plugin blocks in `onStep`; move plugin execution outside session monitor, use per-step deadlines and process isolation before untrusted use. No cross-machine bitwise GPU guarantees.

## Model and physics
`Thermal` solves C*dT/dt = UA*(Tout-T)+Q, where envelope/ventilation coefficient and internal/HVAC/solar loads are constant for a step. Exact exponential integration avoids explicit Euler stiffness. C uses illustrative effective thermal mass, ACH = 0.35 + 2.5 per open window, U = 0.55 W/m²K, air density 1.2 kg/m³, cp 1005 J/kgK. Device energy integrates electrical W * dt/3600. Cooling/heat capacity and fan fraction are simple linear models. CO2 uses one-zone mixing, RH uses empirical relaxation to outdoor RH, lux uses estimated flux and sunlight. Occupants assigned to first room. These are educational approximations: no calibrated envelope, psychrometrics, latent heat, compressor dynamics, humidity transport or inter-room conservation. 

`Airflow.sample` is an analytic jet profile with downstream attenuation and width growth. Temperature offsets are display estimates, not coupled to the thermodynamic solver. It is NOT a Navier–Stokes CFD model; no obstacle, turbulence or mass conservation. Current render overlays sample it on a horizontal plane. Future progression: multizone mass/energy network, staggered MAC grid pressure projection, semi-Lagrangian advection, diffusion/buoyancy, temperature scalar transport, explicit HVAC inlet and return boundaries, CFL and residual control, grid convergence and reference CFD validation. Then port compute stages to Vulkan and share device-local buffers with graphics; use reductions for sensor sampling.

## Vulkan backend
Offscreen ray-box rendering via LWJGL. Camera and up to 2048 boxes serialized into a storage buffer, shader dispatch (8×8 threads) writes ARGB pixels into host-visible coherent storage buffer. Explicit compute-to-host memory barrier and queue idle before readback. CPU fallback uses projected mesh faces (painter sort, not depth-buffered) and the same scene model. Vulkan does not require a window surface because Swing composites the image. Geometry currently procedural boxes; cutaway two walls, floor and simple device meshes. No imported GLB, shadows, textures or photorealism. Vulkan renderer is unverified in this environment. No separate graphics/compute queues, persistent device-local storage, asynchronous fences, GPU timestamp profiler or swapchain yet. These should be added only after correctness and measurement. Binding pinned to LWJGL 3.3.6 (release notes: https://github.com/LWJGL/lwjgl3/blob/master/doc/notes/3.3.6.md). API and SDK versions are separate. Vulkan spec pipeline: https://docs.vulkan.org/spec/latest/chapters/pipelines.html.

## SDK contract
`AutomationAlgorithm.name/reset/onStep`; `Model.Snapshot` immutable input; `CommandBuffer.control` validated before application. `ServiceLoader` discovers provider through META-INF/services. Only trusted plugins; classloader is not security. Independent benchmark instances must use fresh plugin objects. Rule precedence: command buffer then rules sorted descending priority, ID tiebreak. Simple threshold rule only. `Snapshot` does not serialize plugin state; reset calls reset, not a complete deterministic plugin checkpoint. A controller can use true room state directly for now; a fault-aware algorithm should use readings.valid and avoid oracle access. Future: separate public sensor observation API, sandbox worker JVM with resource limits and versioned protocol, seedable sensor noise, latency, actuator feedback, configurable custom device types.

## Persistence
`Store` uses prepared statements, SQLite foreign keys, transaction replace of one checkpoint. Tables meta, rooms, devices, rules, events. No external SQL server. Future schema migrations/versioning, multiple named scenarios, durable event timeline, user authentication only if needed, telemetry batch writer and project packaging. Current file can be copied/renamed to retain multiple checkpoints; UI does not yet offer multiple projects.

## Implementation / backlog
| Capability | v0.1 status |
|---|---|
| Java core, legacy weather, fixed clock, headless, device/sensor CRUD | implemented; core tests passed |
| Room create, room tabs, inspector, drag/drop, camera, move/delete | implemented; GUI launch verified, not exhaustive interaction test |
| Vulkan 3D renderer and shader | source implemented; Windows build/GPU not verified |
| Thermal/energy/simple CO2/RH/lux | implemented; simplified, not calibrated |
| Airflow | analytic preview; full CFD and GPU fluid solver not implemented |
| Rule engine and Java plugins | basic threshold and priority; example plugin tested |
| Scenario compare, checkpoint, sampled replay and CSV | implemented basic version; replay in-memory |
| SQLite | JDBC code implemented; dependency and runtime not verified here |
| User authentication / web frontend | deferred by desktop scope; no authentication in local prototype |
| Full-house editor, wall/door geometry, obstacle grid, material library, docking, undo, rotation | deferred |
| PBR, Vulkan graphics pipeline, GPU profiler, performance certification | deferred |

## Next acceptance gates
1. Windows JDK/Gradle/SDK validation; `gradle coreTest` must pass SQLite, `gradle gpuSmoke` must output a real nonblank GPU frame. Inspect validation log and test both NVIDIA and integrated GPU profiles.
2. Verify all GUI controls and drag/drop on Windows, add undo/redo, room edits/deletion, whole-home geometry, correct wall snapping, model import, selectable quality.
3. Separate physics zones and sensor access, add explicit noise/fault/network timelines, named scenarios and replay metadata; validate thermal equations against known analytic cases and measured data.
4. Add CPU CFD reference solver + validated test cases (closed box, driven cavity, inlet/outlet, conservation); then GPU compute with same tests and residual tolerances. Do not infer engineering validity from visible particles.
5. Implement modern Vulkan graphics pipeline and device-local resource management if performance warrants. Measure render/compute separately. Target 60 FPS at 1080p and 50 devices/100 rules as baseline, not claims. Current tests cover 55 devices / 100 rules for 100 simulated seconds but are not a latency benchmark.
