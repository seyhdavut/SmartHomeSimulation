package smarthome.sdk;

import java.net.*;
import java.nio.file.*;
import java.util.*;

public final class PluginLoader implements AutoCloseable {
    private final URLClassLoader loader;

    public PluginLoader(Path jar) throws Exception {
        loader = new URLClassLoader(new URL[] { jar.toUri().toURL() }, AutomationAlgorithm.class.getClassLoader());
    }

    public List<AutomationAlgorithm> algorithms() {
        return ServiceLoader.load(AutomationAlgorithm.class, loader).stream().map(ServiceLoader.Provider::get).toList();
    }

    public void close() throws java.io.IOException {
        loader.close();
    }
}
