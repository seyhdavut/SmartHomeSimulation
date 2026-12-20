package smarthome.sdk;

import smarthome.core.Model.*;

public final class Controllers {
    private Controllers() {
    }

    public static AutomationAlgorithm threshold() {
        return new AutomationAlgorithm() {
            public String name() {
                return "Hysteresis";
            }

            public void onStep(Snapshot s, CommandBuffer c) {
                for (Device d : s.devices())
                    if (d.kind() == Kind.AC && !d.failed()) {
                        double t = s.room(d.room()).temperature();
                        boolean on = t > d.target() + .5 || (d.on() && t > d.target() - .5);
                        c.control(d.id(), on, Mode.COOL, d.target(), d.fan());
                    }
            }
        };
    }

    public static AutomationAlgorithm proportional() {
        return new AutomationAlgorithm() {
            public String name() {
                return "Proportional";
            }

            public void onStep(Snapshot s, CommandBuffer c) {
                for (Device d : s.devices())
                    if (d.kind() == Kind.AC && !d.failed()) {
                        double e = s.room(d.room()).temperature() - d.target();
                        c.control(d.id(), e > .1, Mode.COOL, d.target(), Math.max(.15, Math.min(1, e / 3)));
                    }
            }
        };
    }
}
