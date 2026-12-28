package smarthome.render;

import com.google.gson.Gson;
import com.google.gson.JsonObject;
import java.awt.image.BufferedImage;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import smarthome.core.Model.Device;
import smarthome.core.Model.Kind;

/**
 * Long-lived renderer. Reads one JSON request per line; answers each "frame" or "pick" with
 * a 4 byte big-endian length, a type byte (1 JPEG, 2 PNG, 3 JSON) and the payload.
 */
public final class RenderWorker {
    private static final int JPEG = 1, PNG = 2, JSON = 3;

    private record Request(String type, String key, HouseBuilder.Input scene, int width, int height,
                           float yaw, float pitch, float zoom, double time, String room, String selected,
                           boolean heatmap, boolean airflow, String floor, boolean waves,
                           float u, float v, String format) {}

    /** Straight-line motion between the last two positions the engine reported. */
    private static final class Motion {
        double fromX, fromZ, toX, toZ, start, duration, heading, changedAt;

        HouseBuilder.Pose at(double time) {
            double k = duration <= 0 ? 1 : Math.clamp((time - start) / duration, 0, 1);
            return new HouseBuilder.Pose(fromX + (toX - fromX) * k, fromZ + (toZ - fromZ) * k, heading);
        }

        void target(double x, double z, double time) {
            if (Math.abs(x - toX) < 1e-6 && Math.abs(z - toZ) < 1e-6) return;
            var now = at(time);
            fromX = now.x();
            fromZ = now.z();
            toX = x;
            toZ = z;
            start = time;
            duration = Math.clamp(time - changedAt, .3, 4);
            changedAt = time;
            if (Math.hypot(x - fromX, z - fromZ) > .02) heading = Math.atan2(x - fromX, z - fromZ);
        }
    }

    private final Gson gson = new Gson();
    private final Map<String, Motion> motions = new HashMap<>();
    private final Map<String, HouseBuilder.Input> scenes = new LinkedHashMap<>(8, .75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, HouseBuilder.Input> eldest) {
            return size() > 6;
        }
    };
    private final ImageWriter jpeg = ImageIO.getImageWritersByFormatName("jpg").next();

    public static void main(String[] args) throws Exception {
        var output = new DataOutputStream(new BufferedOutputStream(System.out, 1 << 16));
        System.setOut(new PrintStream(System.err, true, StandardCharsets.UTF_8));
        ImageIO.setUseCache(false);
        var worker = new RenderWorker();
        try (var renderer = new HouseVulkanRenderer();
             var input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
            System.err.println(renderer.name() + " | render worker ready");
            for (String line; (line = input.readLine()) != null; ) worker.handle(renderer, line, output);
        }
    }

    private void handle(HouseVulkanRenderer renderer, String line, DataOutputStream output) throws IOException {
        byte[] payload;
        int type;
        try {
            Request request = gson.fromJson(line, Request.class);
            if (request.type().equals("scene")) {
                scenes.put(request.key(), request.scene());
                return;
            }
            var input = scenes.get(request.key());
            if (input == null) throw new IllegalStateException("Unknown scene");
            int width = Math.clamp(request.width(), 160, 1920), height = Math.clamp(request.height(), 90, 1080);
            var options = new HouseBuilder.Options(request.yaw(), Math.clamp(request.pitch(), .12f, 1.5f),
                    Math.clamp(request.zoom(), .4f, 4), (float) width / height, request.time(), request.room(),
                    request.selected(), request.heatmap(), request.airflow(), request.floor(), request.waves(),
                    poses(input, request));
            DollScene scene = HouseBuilder.build(input, options);
            if (request.type().equals("pick")) {
                var answer = new JsonObject();
                answer.addProperty("deviceId", scene.pick(request.u(), request.v(), options.aspect()));
                payload = gson.toJson(answer).getBytes(StandardCharsets.UTF_8);
                type = JSON;
            } else {
                BufferedImage image = renderer.render(scene, width, height, width * height <= 1280 * 720 ? 2 : 1);
                if (renderer.validationErrors() > 0) throw new IllegalStateException("Vulkan validation failed");
                type = "png".equals(request.format()) ? PNG : JPEG;
                payload = encode(image, type);
            }
        } catch (RuntimeException error) {
            error.printStackTrace();
            var answer = new JsonObject();
            answer.addProperty("error", String.valueOf(error.getMessage()));
            payload = gson.toJson(answer).getBytes(StandardCharsets.UTF_8);
            type = JSON;
        }
        output.writeInt(payload.length + 1);
        output.writeByte(type);
        output.write(payload);
        output.flush();
    }

    private Map<String, HouseBuilder.Pose> poses(HouseBuilder.Input input, Request request) {
        var result = new HashMap<String, HouseBuilder.Pose>();
        for (Device device : input.snapshot().devices()) {
            if (device.kind() != Kind.VACUUM) continue;
            double[] offset = input.offsets() == null ? null : input.offsets().get(device.room());
            if (offset == null) continue;
            double x = offset[0] + device.x(), z = offset[1] + device.z();
            var motion = motions.computeIfAbsent(request.key().split("@")[0] + "/" + device.id(), ignored -> {
                var fresh = new Motion();
                fresh.fromX = fresh.toX = x;
                fresh.fromZ = fresh.toZ = z;
                fresh.changedAt = request.time();
                return fresh;
            });
            motion.target(x, z, request.time());
            result.put(device.id(), motion.at(request.time()));
        }
        return result;
    }

    private byte[] encode(BufferedImage image, int type) throws IOException {
        var bytes = new ByteArrayOutputStream(1 << 18);
        if (type == PNG) {
            ImageIO.write(image, "png", bytes);
        } else {
            ImageWriteParam param = jpeg.getDefaultWriteParam();
            param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            param.setCompressionQuality(.86f);
            try (var stream = new MemoryCacheImageOutputStream(bytes)) {
                jpeg.setOutput(stream);
                jpeg.write(null, new IIOImage(image, null, null), param);
            }
        }
        return bytes.toByteArray();
    }
}
