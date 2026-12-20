package smarthome;

import smarthome.core.*;
import smarthome.core.Model.*;
import smarthome.sdk.*;
import smarthome.physics.*;
import smarthome.render.*;
import java.nio.file.*;
import java.util.*;

public final class CoreTest {
    private static int passed;

    private static void check(boolean b, String message) {
        if (!b)
            throw new AssertionError(message);
        System.out.println("PASS: " + message);
        passed++;
    }

    public static void main(String[] args) throws Exception {
        Simulation a = Simulation.demo(), b = Simulation.demo();
        check(a.snapshot().rooms().size() == 3, "demo has three rooms");
        check(a.snapshot().devices().size() == 5, "demo device registry");
        a.controller(Controllers.threshold());
        b.controller(Controllers.threshold());
        for (int i = 0; i < 600; i++) {
            a.step();
            b.step();
        }
        check(a.snapshot().equals(b.snapshot()), "deterministic independent sessions");
        check(a.snapshot().second() == 600, "fixed simulation clock");
        check(a.snapshot().room("room-1").temperature() < 30, "active cooling lowers temperature");
        check(a.snapshot().energyWh() > 0, "energy accumulation");
        Snapshot s = a.snapshot();
        a.step();
        a.restore(s);
        check(a.snapshot().rooms().equals(s.rooms()) && a.snapshot().devices().equals(s.devices())
                && a.snapshot().second() == s.second(), "checkpoint state restored");
        Device ac = s.devices().stream().filter(d -> d.kind() == Kind.AC).findFirst().orElseThrow();
        a.update(ac.fault(true));
        a.step();
        check(a.snapshot().device(ac.id()).failed(), "device fault survives step");
        check(Thermal.electric(a.snapshot().device(ac.id())) == 0, "failed device uses no modeled power");
        a.controller(null);
        a.update(ac.fault(false).control(true, Mode.COOL, 23, .7));
        check(Airflow.sample(a.snapshot().room(ac.room()), a.snapshot().devices(), ac.x(), ac.z() + 1).speed() > 0,
                "analytic jet responds to active fan");
        String id = a.addDevice("room-2", Kind.BULB, 1, 1);
        a.rule(new Rule("low", "room-2", id, 0, true, false, 1, true));
        a.rule(new Rule("high", "room-2", id, 0, true, true, 10, true));
        a.step();
        check(a.snapshot().device(id).on(), "higher priority rule wins");
        a.remove(id);
        check(a.snapshot().rules().stream().noneMatch(r -> r.device().equals(id)), "remove cascades rules");
        a.environment(new Environment(0, 50, 0, 0, true));
        a.step();
        check(a.snapshot().environment().outdoor() == -8 && a.snapshot().environment().sunlight() == 0,
                "original weather provider integrated");
        var v = Scene.view(a.snapshot(), "room-1", .7f, .48f, 1, "Standard");
        var im = new CpuRenderer().render(v, 640, 360);
        check(Arrays.stream(im.getRGB(0, 0, 640, 360, null, 0, 640)).distinct().count() > 3,
                "CPU perspective render nonblank");
        var bench = Benchmark.run(Simulation.demo().snapshot(), Controllers.threshold(), 3600);
        check(bench.kWh() > 0 && Double.isFinite(bench.rmse()), "headless benchmark metrics");
        Simulation load = Simulation.demo();
        for (int i = 0; i < 50; i++) {
            String d = load.addDevice("room-1", Kind.BULB, 1, 1);
            load.rule(new Rule("r" + i, "room-1", d, 0, true, true, 10, true));
            load.rule(new Rule("s" + i, "room-1", d, 100, true, false, 1, true));
        }
        for (int i = 0; i < 100; i++)
            load.step();
        check(load.snapshot().devices().size() == 55 && load.snapshot().rules().size() == 100,
                "55 devices / 100 rules stress smoke");
        try {
            Class.forName("org.sqlite.JDBC");
            Path pp = Files.createTempFile("smart-home-plat-", ".db");
            try {
                var pl = new smarthome.persistence.Platform(pp);
                pl.register("u", "secret1".toCharArray());
                check(pl.verify("u", "secret1".toCharArray()) && !pl.verify("u", "wrong12".toCharArray()),
                        "password hash login");
                pl.seedDefaults();
                pl.saveExtras(java.util.Map.of("r", new Simulation.Cond("CO2", 5, true, false)));
                check("admin".equals(pl.login("admin", "admin123".toCharArray()))
                        && "user".equals(pl.login("user", "user123".toCharArray()))
                        && pl.login("admin", "bad".toCharArray()) == null && pl.extras().get("r").metric().equals("CO2")
                        && !pl.extras().get("r").and(), "seeded roles + AND/OR persistence");
            } finally {
                Files.deleteIfExists(pp);
            }
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
        {
            Simulation q = Simulation.demo();
            String qc = q.snapshot().devices().stream().filter(d -> d.kind() == Kind.AC).findFirst().get().id();
            q.rule(new Rule("and", "room-1", qc, -50, true, true, 5, true));
            q.extraCond("and", new Simulation.Cond("CO2", 99999, true, true));
            q.step();
            boolean andOff = !q.snapshot().device(qc).on();
            q.extraCond("and", new Simulation.Cond("CO2", 99999, true, false));
            q.step();
            check(andOff && q.snapshot().device(qc).on(), "AND/OR compound rule");
        }
        try {
            Class.forName("org.sqlite.JDBC");
            Path path = Files.createTempFile("smart-home-test-", ".db");
            try {
                var store = new smarthome.persistence.Store(path);
                store.save(s);
                var restored = store.load();
                check(restored.rooms().equals(s.rooms()) && restored.devices().equals(s.devices())
                        && restored.second() == s.second(), "SQLite round trip");
            } finally {
                Files.deleteIfExists(path);
            }
        } catch (ClassNotFoundException e) {
            System.out.println("SKIP SQLite JDBC (dependency not installed)");
        }
        if (args.length > 0) {
            try (var plugin = new PluginLoader(Path.of(args[0]))) {
                check(!plugin.algorithms().isEmpty(), "sample plugin ServiceLoader discovery");
                var r = Benchmark.run(Simulation.demo().snapshot(), plugin.algorithms().getFirst(), 30);
                check(Double.isFinite(r.rmse()), "sample plugin execution");
            }
        }
        System.out.println("TOTAL PASSED: " + passed);
    }
}
