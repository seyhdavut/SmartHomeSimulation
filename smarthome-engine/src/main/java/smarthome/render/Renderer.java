package smarthome.render;

import java.awt.image.BufferedImage;

public interface Renderer extends AutoCloseable {
    BufferedImage render(Scene.View scene, int width, int height) throws Exception;

    String name();

    default void close() {
    }
}
