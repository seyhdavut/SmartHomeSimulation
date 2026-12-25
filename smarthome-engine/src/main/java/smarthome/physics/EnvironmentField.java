
package smarthome.physics;

import java.util.ArrayList;
import java.util.List;
import smarthome.core.Model.Device;
import smarthome.core.Model.Kind;
import smarthome.core.Model.Room;

/**
 * Bounded-grid spatial sample of the single-zone room state, for visualization only.
 * Temperature and velocity reuse {@link Airflow#sample}; humidity stays uniform per the
 * well-mixed-air assumption already used by {@link Thermal}; lux gets a real 1/d^2 falloff
 * from each powered bulb on top of the ambient base, since Thermal only tracks a flat total.
 */
public final class EnvironmentField {
    public record Cell(double tempC, double humidityPct, double lux, double vx, double vz) {}

    public record Grid(String roomId, int cols, int rows, double cellMeters, List<Cell> cells) {}

    private static final double TARGET_CELL_METERS = .5;
    private static final int MAX_CELLS_PER_AXIS = 20;

    private EnvironmentField() {}

    public static Grid sample(Room room, List<Device> devices, double ambientLux) {
        return sample(room, devices, ambientLux, room.temperature());
    }

    public static Grid sample(Room room, List<Device> devices, double ambientLux, double outdoorC) {
        int cols = clampCells(room.width());
        int rows = clampCells(room.depth());
        double cellWidth = room.width() / cols;
        double cellDepth = room.depth() / rows;
        List<Cell> cells = new ArrayList<>(cols * rows);
        for (int row = 0; row < rows; row++) {
            for (int col = 0; col < cols; col++) {
                double x = (col + .5) * cellWidth;
                double z = (row + .5) * cellDepth;
                Airflow.Sample jet = Airflow.sample(room, devices, x, z);
                cells.add(new Cell(jet.temperature() + local(room, devices, x, z, outdoorC), room.humidity(), lux(room, devices, x, z, ambientLux),
                        jet.vx(), jet.vz()));
            }
        }
        return new Grid(room.id(), cols, rows, Math.max(cellWidth, cellDepth), cells);
    }

    /** Warm patch around a running heater, outdoor-tinted patch in front of an open window. */
    private static double local(Room room, List<Device> devices, double x, double z, double outdoorC) {
        double offset = 0;
        for (Device device : devices) {
            if (!device.room().equals(room.id()) || !device.on() || device.failed()) continue;
            double dx = x - device.x(), dz = z - device.z(), squared = dx * dx + dz * dz;
            if (device.kind() == Kind.HEATER && room.temperature() < device.target() + 1) {
                offset += 5 * Math.exp(-squared / 1.6);
            }
            if (device.kind() == Kind.WINDOW) offset += .4 * (outdoorC - room.temperature()) * Math.exp(-squared / 2);
        }
        return offset;
    }

    private static double lux(Room room, List<Device> devices, double x, double z, double ambientLux) {
        double lux = ambientLux;
        for (Device device : devices) {
            if (!device.room().equals(room.id()) || device.kind() != Kind.BULB || !device.on() || device.failed()) continue;
            double dx = x - device.x(), dz = z - device.z();
            lux += 1400 / Math.max(.25, dx * dx + dz * dz);
        }
        return lux;
    }

    private static int clampCells(double meters) {
        return Math.max(1, Math.min(MAX_CELLS_PER_AXIS, (int) Math.ceil(meters / TARGET_CELL_METERS)));
    }
}
