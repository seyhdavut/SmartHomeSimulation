
package smarthome.core;

import java.util.List;
import java.util.Objects;

public final class Model {
    private Model() {}

    public enum Kind {
        AC, THERMOSTAT, BULB, TEMPERATURE_SENSOR, HUMIDITY_SENSOR, FAN, WINDOW,
        SOFA, TABLE, CO2_SENSOR, HEATER, EXHAUST, SENSOR, VACUUM, SMART_SPEAKER, MUSIC_SYSTEM,
        WIFI_ROUTER, SOUND_METER
    }

    public enum Mode { COOL, HEAT, FAN }

    public record Room(String id, String name, double width, double depth, double height,
                       double temperature, double humidity, double co2, double lux, double energyWh) {
        public Room {
            Objects.requireNonNull(id);
            Objects.requireNonNull(name);
            if (!finite(width, depth, height, temperature, humidity, co2, lux, energyWh)
                    || width < 2 || width > 30 || depth < 2 || depth > 30 || height < 2 || height > 8
                    || humidity < 0 || humidity > 100 || energyWh < 0) {
                throw new IllegalArgumentException("Invalid room");
            }
        }

        public double volume() {
            return width * depth * height;
        }
    }

    public record Device(String id, String room, Kind kind, double x, double y, double z,
                         boolean on, Mode mode, double target, double fan, double watts,
                         double capacity, boolean failed, boolean online) {
        public Device {
            Objects.requireNonNull(id);
            Objects.requireNonNull(room);
            Objects.requireNonNull(kind);
            Objects.requireNonNull(mode);
            if (!finite(x, y, z, target, fan, watts, capacity) || fan < 0 || fan > 1 || watts < 0
                    || capacity < 0 || target < 5 || target > 45) {
                throw new IllegalArgumentException("Invalid device parameters");
            }
        }

        public Device(String id, String room, Kind kind, double x, double y, double z, boolean on,
                      Mode mode, double target, double fan, double watts, double capacity, boolean failed) {
            this(id, room, kind, x, y, z, on, mode, target, fan, watts, capacity, failed, true);
        }

        public Device control(boolean on, Mode mode, double target, double fan) {
            return new Device(id, room, kind, x, y, z, on, mode, target, fan, watts, capacity, failed, online);
        }

        public Device position(double x, double y, double z) {
            return new Device(id, room, kind, x, y, z, on, mode, target, fan, watts, capacity, failed, online);
        }

        public Device fault(boolean failed) {
            return new Device(id, room, kind, x, y, z, on, mode, target, fan, watts, capacity, failed, online);
        }
    }

    public record Environment(double outdoor, double humidity, double sunlight, int occupants, boolean historical) {
        public Environment {
            if (!finite(outdoor, humidity, sunlight) || outdoor < -60 || outdoor > 65 || humidity < 0
                    || humidity > 100 || sunlight < 0 || sunlight > 1 || occupants < 0 || occupants > 50) {
                throw new IllegalArgumentException("Invalid environment");
            }
        }
    }

    public record Reading(String device, String room, String unit, double value, boolean valid,
                          double measuredAt, double arrivedAt) {
        public Reading(String device, String room, String unit, double value, boolean valid) {
            this(device, room, unit, value, valid, 0, 0);
        }
    }
    public record Rule(String id, String room, String device, double threshold, boolean above,
                       boolean power, int priority, boolean enabled) {}
    public record Event(long second, String category, String message) {}

    public record Snapshot(long second, Environment environment, List<Room> rooms, List<Device> devices,
                           List<Rule> rules, List<Reading> readings, List<Event> events) {
        public Snapshot {
            rooms = List.copyOf(rooms);
            devices = List.copyOf(devices);
            rules = List.copyOf(rules);
            readings = List.copyOf(readings);
            events = List.copyOf(events);
        }

        public Room room(String id) {
            return rooms.stream().filter(room -> room.id().equals(id)).findFirst().orElseThrow();
        }

        public Device device(String id) {
            return devices.stream().filter(device -> device.id().equals(id)).findFirst().orElseThrow();
        }

        public double energyWh() {
            return rooms.stream().mapToDouble(Room::energyWh).sum();
        }
    }

    public static boolean finite(double... values) {
        for (double value : values) {
            if (!Double.isFinite(value)) return false;
        }
        return true;
    }

    public static Device create(String id, Room room, Kind kind, double x, double z) {
        double y = switch (kind) {
            case AC -> room.height() - .45;
            case BULB -> room.height() - .15;
            case THERMOSTAT, TEMPERATURE_SENSOR, HUMIDITY_SENSOR, CO2_SENSOR, WINDOW -> 1.4;
            default -> .45;
        };
        double watts = switch (kind) {
            case AC -> 1200;
            case BULB -> 12;
            case FAN -> 50;
            case THERMOSTAT, TEMPERATURE_SENSOR, HUMIDITY_SENSOR, CO2_SENSOR -> .2;
            default -> 0;
        };
        return new Device(id, room.id(), kind, x, y, z, false, Mode.COOL, 23, .7, watts,
                kind == Kind.AC ? 3500 : 0, false);
    }
}
