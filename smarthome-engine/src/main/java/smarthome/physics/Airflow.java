package smarthome.physics;

import smarthome.core.Model.*;
import java.util.*;

/**
 * Analytic horizontal jet preview. No pressure projection, no CFD validation.
 */
public final class Airflow {
    public record Sample(double vx, double vz, double temperature) {
        public double speed() {
            return Math.hypot(vx, vz);
        }
    }

    /** Units mounted against a wall blow into the room: the inward normal of the nearest wall. */
    public static double[] facing(Room room, Device d) {
        double west = d.x(), east = room.width() - d.x(), north = d.z(), south = room.depth() - d.z();
        double min = Math.min(Math.min(west, east), Math.min(north, south));
        if (min == north)
            return new double[] {0, 1};
        if (min == south)
            return new double[] {0, -1};
        if (min == west)
            return new double[] {1, 0};
        return new double[] {-1, 0};
    }

    public static Sample sample(Room room, List<Device> devices, double x, double z) {
        double vx = 0, vz = 0, temp = room.temperature();
        for (Device d : devices) {
            if (!d.room().equals(room.id()) || !d.on() || d.failed() || (d.kind() != Kind.AC && d.kind() != Kind.FAN))
                continue;
            double[] n = facing(room, d);
            double dx = x - d.x(), dz = z - d.z();
            double along = dx * n[0] + dz * n[1], across = dx * n[1] - dz * n[0];
            if (along < 0)
                continue;
            double spread = .22 + .28 * along;
            double w = Math.exp(-across * across / (2 * spread * spread)) / (1 + .65 * along);
            double forward = d.fan() * 3 * w, side = d.fan() * .25 * across * w;
            vx += forward * n[0] + side * n[1];
            vz += forward * n[1] - side * n[0];
            if (d.kind() == Kind.AC)
                temp += (d.mode() == Mode.COOL ? -1 : d.mode() == Mode.HEAT ? 1 : 0) * 5 * d.fan() * w;
        }
        return new Sample(vx, vz, temp);
    }

    private Airflow() {
    }
}
