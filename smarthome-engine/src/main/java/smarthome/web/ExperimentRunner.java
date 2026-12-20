
package smarthome.web;

import static smarthome.web.Experiment.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import smarthome.core.Model;
import smarthome.core.Simulation;
import smarthome.physics.EnvironmentField;
import smarthome.physics.Thermal;
import smarthome.sdk.AutomationAlgorithm;
import smarthome.sdk.CommandBuffer;
import smarthome.sdk.VacuumRoute;

final class ExperimentRunner {
    private final Simulation simulation = new Simulation();
    private final Definition definition;
    private final StudioWorld world;
    private final SensorSampler sampler;
    private final RuleEngine rules;
    private final AutomationAlgorithm controller;
    private final VacuumRoute route;
    private final Map<String, SensorState> sensors = new LinkedHashMap<>();
    private final Map<String, VacuumMotion> vacuums = new LinkedHashMap<>();
    private final Map<String, Double> energy = new LinkedHashMap<>();
    private final Map<String, String> audioCommands = new LinkedHashMap<>();

    ExperimentRunner(Definition definition, Checkpoint previous, EngineAlgorithms algorithms) throws Exception {
        this.definition = definition;
        world = new StudioWorld(definition);
        sampler = new SensorSampler(world, definition.seed());
        rules = new RuleEngine(definition.pipeline().rules());
        controller = definition.pipeline().stages().contains("algorithm") ? algorithms.controller(definition.pipeline().controller()) : null;
        route = algorithms.route(definition.pipeline().route());
        simulation.restore(previous == null ? world.initial() : previous.world(), false);
        if (controller != null) {
            controller.configure(Map.copyOf(definition.pipeline().controller().parameters()));
            controller.reset();
            if (previous != null) controller.restoreState(previous.pluginState());
        }
        if (previous != null) {
            sensors.putAll(previous.sensors());
            energy.putAll(previous.deviceEnergyWh());
            audioCommands.putAll(previous.audioCommands());
        }
        for (Model.Device device : simulation.snapshot().devices()) {
            if (device.kind() != Model.Kind.VACUUM) continue;
            vacuums.put(device.id(), new VacuumMotion(world.room(device.room()), world.spec(device.id()),
                    world.vacuum(device.id()), definition.pipeline().obstacles(),
                    previous == null ? null : previous.vacuums().get(device.id())));
        }
    }

    Step advance(int seconds, int interval) {
        var frames = new ArrayList<Frame>();
        var events = new ArrayList<Model.Event>();
        if (seconds == 0) frames.add(frame(List.of()));
        for (int elapsed = 1; elapsed <= seconds; elapsed++) {
            advanceOneSecond();
            events.addAll(simulation.drainEvents());
            if (elapsed % interval == 0 || elapsed == seconds) {
                frames.add(frame(List.copyOf(events)));
                events.clear();
            }
        }
        var motions = new LinkedHashMap<String, VacuumState>();
        vacuums.forEach((id, vacuum) -> motions.put(id, vacuum.save()));
        var state = new Checkpoint(simulation.snapshot(), sensors, motions, energy,
                controller == null ? Map.of() : Map.copyOf(controller.saveState()), audioCommands);
        return new Step(state, frames);
    }

    private void advanceOneSecond() {
        var snapshot = simulation.snapshot();
        var boundaries = world.boundaries(snapshot);
        if (definition.pipeline().stages().contains("sensor")) sampler.advance(snapshot, boundaries, sensors);
        if (controller != null) runController(snapshot);
        Map<String, String> previousMotion = new LinkedHashMap<>();
        vacuums.forEach((id, vacuum) -> previousMotion.put(id, vacuum.status()));
        if (definition.pipeline().stages().contains("command")) rules.apply(simulation, sensors, vacuums, audioCommands);
        var loads = new LinkedHashMap<String, Double>();
        for (Model.Device device : simulation.snapshot().devices()) {
            VacuumMotion vacuum = vacuums.get(device.id());
            if (vacuum != null) {
                vacuum.step(device, route, definition.pipeline().route().parameters());
                simulation.position(device.id(), vacuum.x(), vacuum.z());
                if (!vacuum.status().equals(previousMotion.get(device.id()))) {
                    simulation.note("VACUUM", device.id() + " " + vacuum.status());
                }
            }
            double watts = deviceWatts(device, vacuum);
            loads.put(device.id(), watts);
            energy.merge(device.id(), watts / 3600, Double::sum);
        }
        simulation.step(boundaries, loads);
        simulation.environment(world.environment(snapshot.second() + 1), false);
    }

    private void runController(Model.Snapshot snapshot) {
        var readings = new ArrayList<Model.Reading>();
        sensors.forEach((id, sensor) -> {
            Measurement sample = sensor.delivered();
            if (sample != null) readings.add(new Model.Reading(id, world.spec(id).roomId(),
                    sample.unit(), sample.value(), sample.valid(), sample.measuredAt(), sample.arrivedAt()));
        });
        var view = new Model.Snapshot(snapshot.second(), snapshot.environment(), snapshot.rooms(),
                snapshot.devices(), snapshot.rules(), readings, List.of());
        var commands = new CommandBuffer();
        controller.onStep(view, commands);
        commands.commands().forEach(simulation::command);
    }

    private Frame frame(List<Model.Event> events) {
        var snapshot = simulation.snapshot();
        var boundaries = world.boundaries(snapshot);
        var byRoom = new LinkedHashMap<String, Double>();
        var devices = new ArrayList<DeviceSample>();
        for (Model.Device device : snapshot.devices()) {
            VacuumMotion vacuum = vacuums.get(device.id());
            double watts = deviceWatts(device, vacuum);
            byRoom.merge(device.room(), watts, Double::sum);
            var room = world.room(device.room());
            var sensor = sensors.get(device.id());
            devices.add(new DeviceSample(device.id(), device.on(), device.online(), device.failed(),
                    room.x() + device.x(), room.y() + device.z(), device.target(), watts,
                    energy.getOrDefault(device.id(), 0.0), sensor == null ? null : sensor.delivered(),
                    audioCommands.get(device.id())));
        }
        var rooms = snapshot.rooms().stream().map(room -> new RoomSample(room.id(), room.temperature(), room.humidity(),
                room.co2(), room.lux(), StudioWorld.airChanges(room, snapshot.devices(), boundaries.get(room.id())),
                room.energyWh(), byRoom.getOrDefault(room.id(), 0.0))).toList();
        var vacuumReports = vacuums.entrySet().stream().map(entry -> entry.getValue().report(entry.getKey())).toList();
        double ambientLux = 50 + snapshot.environment().sunlight() * 350;
        var fields = snapshot.rooms().stream().map(room -> {
            var grid = EnvironmentField.sample(room, snapshot.devices(), ambientLux);
            var cells = grid.cells().stream()
                    .map(cell -> new FieldSample(cell.tempC(), cell.humidityPct(), cell.lux(), cell.vx(), cell.vz()))
                    .toList();
            return new RoomField(grid.roomId(), grid.cols(), grid.rows(), grid.cellMeters(), cells);
        }).toList();
        return new Frame(snapshot.second(), snapshot.environment().outdoor(), rooms, devices, vacuumReports, snapshot.energyWh(),
                byRoom.values().stream().mapToDouble(Double::doubleValue).sum(), events, fields);
    }

    private double deviceWatts(Model.Device device, VacuumMotion vacuum) {
        if (vacuum != null) return vacuum.electricalWatts(device);
        if (!device.on() && world.spec(device.id()).category().equals("sensor")) return 0;
        return Thermal.electric(device);
    }
}
