
package smarthome.web;

import static smarthome.web.Experiment.*;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import smarthome.core.Model.Kind;
import smarthome.core.Model.Mode;
import smarthome.core.Model;
import smarthome.physics.Thermal;

final class StudioWorld {
    static final VacuumSpec DEFAULT_VACUUM = new VacuumSpec(.35, .45, 35, 18);
    private final Definition definition;
    private final Map<String, RoomSpec> rooms = new LinkedHashMap<>();
    private final Map<String, DeviceSpec> devices = new LinkedHashMap<>();

    StudioWorld(Definition definition) {
        this.definition = definition;
        definition.rooms().forEach(room -> rooms.put(room.id(), room));
        definition.devices().forEach(device -> devices.put(device.id(), device));
    }

    DeviceSpec spec(String id) {
        return devices.get(id);
    }

    RoomSpec room(String id) {
        return rooms.get(id);
    }

    Model.Snapshot initial() {
        var initialRooms = rooms.values().stream().map(room -> new Model.Room(room.id(), room.name(), room.width(),
                room.height(), room.ceilingHeight(), room.currentTempC(), room.humidityPct(), room.co2Ppm(), 0, 0)).toList();
        var initialDevices = devices.values().stream().map(this::createDevice).toList();
        return new Model.Snapshot(0, environment(0), initialRooms, initialDevices, List.of(), List.of(), List.of());
    }

    Model.Environment environment(long second) {
        Environment environment = definition.environment();
        double temperature = environment.outdoorTempC();
        WeatherProfile profile = definition.profile();
        if (profile != null) {
            double fraction = (double) second / Math.max(1, profile.seconds());
            temperature = profile.fromC() + (profile.toC() - profile.fromC()) * Math.sin(Math.PI * Math.min(1, fraction));
        }
        return new Model.Environment(temperature, environment.outdoorHumidityPct(),
                Math.min(1, environment.solarIrradianceWm2() / 1000), 0, false);
    }

    int occupants(String roomId) {
        if (definition.profile() == null) return room(roomId).occupantCount();
        return definition.rooms().getFirst().id().equals(roomId) ? definition.profile().occupants() : 0;
    }

    boolean sensorFault(long second) {
        return definition.profile() != null && definition.profile().injectSensorFault()
                && second >= definition.profile().seconds() / 3;
    }

    VacuumSpec vacuum(String id) {
        ModelSpec model = spec(id).model();
        return model != null && model.vacuum() != null ? model.vacuum() : DEFAULT_VACUUM;
    }

    Map<String, Thermal.Boundary> boundaries(Model.Snapshot snapshot) {
        var exchanges = new LinkedHashMap<String, List<Thermal.Exchange>>();
        for (Portal portal : definition.portals()) {
            if (portal.openFraction() <= 0) continue;
            double flow = portalFlow(portal);
            if (portal.targetRoomId() == null) {
                addExchange(exchanges, portal.roomId(), new Thermal.Exchange(flow, snapshot.environment().outdoor(),
                        snapshot.environment().humidity(), definition.environment().ambientCo2Ppm()));
            } else {
                Model.Room a = snapshot.room(portal.roomId());
                Model.Room b = snapshot.room(portal.targetRoomId());
                addExchange(exchanges, a.id(), new Thermal.Exchange(flow, b.temperature(), b.humidity(), b.co2()));
                addExchange(exchanges, b.id(), new Thermal.Exchange(flow, a.temperature(), a.humidity(), a.co2()));
            }
        }
        var boundaries = new LinkedHashMap<String, Thermal.Boundary>();
        for (RoomSpec room : rooms.values()) {
            boundaries.put(room.id(), new Thermal.Boundary(occupants(room.id()), room.insulationRValue(),
                    definition.environment().ambientCo2Ppm(), exchanges.getOrDefault(room.id(), List.of())));
        }
        return boundaries;
    }

    private double portalFlow(Portal portal) {
        return portal.openFraction() * portal.widthMeters() * (.025 + .008 * definition.environment().windSpeedMs());
    }

    private static void addExchange(Map<String, List<Thermal.Exchange>> exchanges, String room, Thermal.Exchange exchange) {
        exchanges.computeIfAbsent(room, ignored -> new ArrayList<>()).add(exchange);
    }

    static double airChanges(Model.Room room, List<Model.Device> devices, Thermal.Boundary boundary) {
        double rate = .35;
        for (var exchange : boundary.exchanges()) rate += exchange.flow() * 3600 / room.volume();
        for (var device : devices) {
            if (!device.room().equals(room.id()) || device.failed() || !device.on()) continue;
            if (device.kind() == Kind.WINDOW) rate += 2.5;
            if (device.kind() == Kind.EXHAUST) rate += 1.5 * device.fan();
        }
        return rate;
    }

    Model.Device createDevice(DeviceSpec device) {
        RoomSpec room = rooms.get(device.roomId());
        Kind kind = device.model() != null ? device.model().kind() : kind(device.type());
        double watts = device.model() != null ? device.model().watts() : device.maxPowerWatts();
        double capacity = device.model() != null ? device.model().thermalCapacityWatts() : kind == Kind.AC ? watts * 2.9 : 0;
        double target = device.setpoint() != null ? device.setpoint() : room.targetTempC();
        boolean failed = device.failed() || "stuck_valve".equals(device.faultInjected());
        double elevation = kind == Kind.AC ? room.ceilingHeight() - .45 : kind == Kind.VACUUM ? .12 : .45;
        Mode mode = kind == Kind.HEATER ? Mode.HEAT
                : device.isAutoMode() ? (room.currentTempC() < target ? Mode.HEAT : Mode.COOL)
                : Mode.valueOf(device.mode().toUpperCase(java.util.Locale.ROOT));
        double fan = device.fan() == null ? .75 : Math.clamp(device.fan(), 0, 1);
        return new Model.Device(device.id(), room.id(), kind, device.x() - room.x(), elevation, device.y() - room.y(),
                device.enabled(), mode, target, fan, watts, capacity, failed, device.online());
    }

    private static Kind kind(String type) {
        return switch (type) {
            case "hvac_heat_pump" -> Kind.AC;
            case "radiant_heater" -> Kind.HEATER;
            case "motorized_vent", "smart_window" -> Kind.WINDOW;
            case "exhaust_fan" -> Kind.EXHAUST;
            case "led_array" -> Kind.BULB;
            case "thermistor" -> Kind.TEMPERATURE_SENSOR;
            case "hygrometer" -> Kind.HUMIDITY_SENSOR;
            case "co2_sensor" -> Kind.CO2_SENSOR;
            case "robot_vacuum" -> Kind.VACUUM;
            case "smart_speaker" -> Kind.SMART_SPEAKER;
            case "music_system" -> Kind.MUSIC_SYSTEM;
            case "wifi_router" -> Kind.WIFI_ROUTER;
            case "sound_meter" -> Kind.SOUND_METER;
            default -> Kind.SENSOR;
        };
    }
}
