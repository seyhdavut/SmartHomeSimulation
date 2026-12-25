
package smarthome.physics;

import java.util.List;
import java.util.Map;
import smarthome.core.Model.Device;
import smarthome.core.Model.Environment;
import smarthome.core.Model.Room;

/** Reduced-order single-zone energy and scalar balance. */
public final class Thermal {
    /** Each source adds a known exchange rate in m³/s. */
    public record Exchange(double flow, double temperature, double humidity, double co2) {}

    public record Boundary(int occupants, double insulation, double outsideCo2, List<Exchange> exchanges) {
        public Boundary {
            exchanges = List.copyOf(exchanges);
        }
    }

    private Thermal() {}

    public static double electric(Device device) {
        if (device.failed()) return 0;
        return switch (device.kind()) {
            case TEMPERATURE_SENSOR, HUMIDITY_SENSOR, CO2_SENSOR, SENSOR, THERMOSTAT -> device.watts();
            case AC -> device.on() ? device.watts() * (.2 + .8 * device.fan()) : 0;
            case FAN, EXHAUST -> device.on() ? device.watts() * device.fan() : 0;
            default -> device.on() ? device.watts() : 0;
        };
    }

    public static Room advance(Room room, List<Device> devices, Environment environment, double dt, int occupants) {
        return advance(room, devices, environment, dt, new Boundary(occupants, 1 / .55, 420, List.of()));
    }

    public static Room advance(Room room, List<Device> devices, Environment environment, double dt, Boundary boundary) {
        return advance(room, devices, environment, dt, boundary, Map.of());
    }

    public static Room advance(Room room, List<Device> devices, Environment environment, double dt,
                               Boundary boundary, Map<String, Double> electricLoads) {
        double area = 2 * (room.width() + room.depth()) * room.height() + 2 * room.width() * room.depth();
        double capacity = 1.2 * 1005 * room.volume() * 8;
        double airChanges = .35;
        double heat = boundary.occupants() * 75 + environment.sunlight() * room.width() * 35;
        double watts = 0;
        double lux = 50 + environment.sunlight() * 350;
        for (Device device : devices) {
            if (!device.room().equals(room.id()) || device.failed()) continue;
            double power = electricLoads.containsKey(device.id()) ? electricLoads.get(device.id()) : electric(device);
            watts += power;
            if (device.on()) {
                switch (device.kind()) {
                    case WINDOW -> airChanges += 2.5;
                    case EXHAUST -> airChanges += 1.5 * device.fan();
                    case BULB -> lux += 480 / (room.width() * room.depth());
                    default -> { }
                }
            }
            if (device.on() && device.kind() == smarthome.core.Model.Kind.AC) {
                double output = device.capacity() * (.2 + .8 * device.fan());
                heat += switch (device.mode()) {
                    // The built-in thermostat stops the compressor 1 °C past the setpoint.
                    case COOL -> room.temperature() > device.target() - 1 ? -output : 0;
                    case HEAT -> room.temperature() < device.target() + 1 ? output : 0;
                    case FAN -> power;
                };
            } else {
                heat += power;
            }
        }

        double flow = airChanges * room.volume() / 3600;
        double outdoorConductance = area / boundary.insulation();
        double sourceHeat = heat + outdoorConductance * environment.outdoor() + flow * 1206 * environment.outdoor();
        double mixedHumidity = environment.humidity() * flow;
        double mixedCo2 = boundary.outsideCo2() * flow + boundary.occupants() * 5;
        for (Exchange exchange : boundary.exchanges()) {
            flow += exchange.flow();
            sourceHeat += exchange.flow() * 1206 * exchange.temperature();
            mixedHumidity += exchange.flow() * exchange.humidity();
            mixedCo2 += exchange.flow() * exchange.co2();
        }
        double conductance = outdoorConductance + flow * 1206;
        double temperature = relax(room.temperature(), sourceHeat / conductance, conductance * dt / capacity);
        double mixing = flow * dt / room.volume();
        double co2 = relax(room.co2(), mixedCo2 / flow, mixing);
        double humidity = relax(room.humidity(), mixedHumidity / flow, mixing);
        return new Room(room.id(), room.name(), room.width(), room.depth(), room.height(), temperature,
                humidity, co2, lux, room.energyWh() + watts * dt / 3600);
    }

    private static double relax(double current, double equilibrium, double exponent) {
        return equilibrium + (current - equilibrium) * Math.exp(-exponent);
    }
}
