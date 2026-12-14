
package smarthome.render;

import com.google.gson.Gson;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import javax.imageio.ImageIO;
import smarthome.core.Model.Snapshot;

public final class GpuPreview {
    private GpuPreview() {
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 1)
            throw new IllegalArgumentException("Expected a room ID");
        Snapshot snapshot = new Gson().fromJson(new InputStreamReader(System.in, StandardCharsets.UTF_8),
                Snapshot.class);
        var renderer = new VulkanRenderer();
        java.awt.image.BufferedImage image;
        try (renderer) {
            image = renderer.render(Scene.view(snapshot, args[0], .7f, .48f, 1, "Standard"), 640, 360);
        }
        if (renderer.validationErrors() > 0)
            throw new IllegalStateException("Native preview failed Vulkan validation");
        if (!ImageIO.write(image, "png", System.out))
            throw new IllegalStateException("No PNG writer");
    }
}
