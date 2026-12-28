package smarthome.render;

import java.io.File;
import java.util.Arrays;
import javax.imageio.ImageIO;
import smarthome.core.Simulation;

public final class HouseGpuSmoke {
    private HouseGpuSmoke() {}

    public static void main(String[] args) throws Exception {
        var renderer = new HouseVulkanRenderer();
        long colors;
        try (renderer) {
            var input = new HouseBuilder.Input(Simulation.demo().snapshot(), null, null, null, null, null);
            var options = new HouseBuilder.Options(.6f, .72f, 1, 16f / 9, 1, null, null, true, true, "temp", true, null);
            var image = renderer.render(HouseBuilder.build(input, options), 640, 360, 1);
            ImageIO.write(image, "png", new File("build/vulkan-house-smoke.png"));
            colors = Arrays.stream(image.getRGB(0, 0, 640, 360, null, 0, 640)).distinct().count();
        }
        if (colors < 3) throw new AssertionError("Unexpected blank frame");
        System.out.println(renderer.name() + " | smoke PASS | " + colors + " colors");
        boolean enabled = Boolean.getBoolean("smarthome.validation");
        if (enabled) {
            System.out.println("Validation ERROR=" + renderer.validationErrors()
                    + " WARNING=" + renderer.validationWarnings() + " · loader warnings=" + renderer.loaderWarnings());
            if (renderer.validationErrors() != 0) throw new AssertionError("Vulkan validation errors");
        } else {
            System.out.println("Validation layer not enabled");
        }
    }
}
