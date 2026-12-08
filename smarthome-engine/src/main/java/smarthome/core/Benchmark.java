package smarthome.core;

import smarthome.sdk.*;
import smarthome.core.Model.*;


public final class Benchmark {
    public record Result(String algorithm, int seconds, double kWh, double rmse, double outsideComfortPercent,
            long wallMs) {
    }

    public static Result run(Snapshot base, AutomationAlgorithm algorithm, int seconds) {
        if (seconds < 1 || seconds > 864000)
            throw new IllegalArgumentException("duration");
        Simulation s = new Simulation();
        s.restore(base);
        s.controller(algorithm);
        String id = base.rooms().getFirst().id();
        double sq = 0;
        int out = 0;
        long start = System.nanoTime();
        for (int i = 0; i < seconds; i++) {
            s.step();
            Snapshot p = s.snapshot();
            double error = p.room(id).temperature() - 23;
            sq += error * error;
            if (Math.abs(error) > 1)
                out++;
        }
        return new Result(algorithm == null ? "Manual" : algorithm.name(), seconds,
                (s.snapshot().energyWh() - base.energyWh()) / 1000, Math.sqrt(sq / seconds), 100.0 * out / seconds,
                (System.nanoTime() - start) / 1000000);
    }
}
