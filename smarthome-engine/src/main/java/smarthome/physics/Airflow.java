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

    public static Sample sample(Room room, List<Device> devices, double x, double z) {
        double vx = 0, vz = 0, temp = room.temperature();
        for (Device d : devices) {
            if (!d.room().equals(room.id()) || !d.on() || d.failed() || (d.kind() != Kind.AC && d.kind() != Kind.FAN))
                continue;
            double dx = x - d.x(), dz = z - d.z();
            if (dz < 0)
                continue;
            double spread = .22 + .28 * dz;
            double w = Math.exp(-dx * dx / (2 * spread * spread)) / (1 + .65 * dz);
            vz += d.fan() * 3 * w;
            vx += d.fan() * .25 * dx * w;
            if (d.kind() == Kind.AC)
                temp += (d.mode() == Mode.COOL ? -1 : d.mode() == Mode.HEAT ? 1 : 0) * 5 * d.fan() * w;
        }
        return new Sample(vx, vz, temp);
    }

    private Airflow() {
    }
}
