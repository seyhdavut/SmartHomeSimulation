
package smarthome.render;

import java.io.File;
import java.util.Arrays;
import javax.imageio.ImageIO;
import smarthome.core.Simulation;

public final class GpuSmoke {
    private GpuSmoke() {
    }

    public static void main(String[] args) throws Exception {
        var renderer = new VulkanRenderer();
        long colors;
        try (renderer) {
            var image = renderer.render(Scene.view(Simulation.demo().snapshot(),
                    "room-1", .7f, .48f, 1, "Standard"), 640, 360);
            ImageIO.write(image, "png", new File("build/vulkan-smoke.png"));
            colors = Arrays.stream(image.getRGB(0, 0, 640, 360, null, 0, 640)).distinct().count();
        }
        if (colors < 3)
            throw new AssertionError("Unexpected blank frame");
        System.out.println(renderer.name() + " | smoke PASS | " + colors + " colors");
        boolean enabled = Boolean.getBoolean("smarthome.validation");
        if (enabled) {
            System.out.println("Validation ERROR=" + renderer.validationErrors()
                    + " WARNING=" + renderer.validationWarnings() + " · loader warnings=" + renderer.loaderWarnings());
            if (renderer.validationErrors() != 0)
                throw new AssertionError("Vulkan validation errors");
        } else {
            System.out.println("Validation layer not enabled");
        }
    }
}
