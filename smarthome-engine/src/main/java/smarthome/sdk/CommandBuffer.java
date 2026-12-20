package smarthome.sdk;

import smarthome.core.Model.Mode;
import java.util.*;

public final class CommandBuffer {
    public record Command(String id, boolean on, Mode mode, double target, double fan) {
    }

    private final List<Command> commands = new ArrayList<>();

    public void control(String id, boolean on, Mode mode, double target, double fan) {
        if (commands.size() >= 1000)
            throw new IllegalStateException("Command limit");
        commands.add(new Command(id, on, mode, target, fan));
    }

    public List<Command> commands() {
        return List.copyOf(commands);
    }
}
