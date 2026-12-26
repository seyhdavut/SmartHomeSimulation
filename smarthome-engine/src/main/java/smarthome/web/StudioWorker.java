
package smarthome.web;

import static java.nio.charset.StandardCharsets.UTF_8;
import static smarthome.web.Experiment.*;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.nio.file.Path;
import java.util.ServiceConfigurationError;

/** JSON Lines transport. This process has no network listener. */
public final class StudioWorker {
    private record Job(String id, String operation, Definition definition, Definition previous,
                       Checkpoint checkpoint, int seconds, int interval) {}

    private final Gson gson = new GsonBuilder().disableHtmlEscaping().create();
    private final Path artifacts;

    private StudioWorker(Path artifacts) {
        this.artifacts = artifacts;
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Usage: StudioWorker <artifact directory>");
        var worker = new StudioWorker(Path.of(args[0]));
        try (var input = new BufferedReader(new InputStreamReader(System.in, UTF_8));
             var output = new PrintStream(System.out, true, UTF_8)) {
            System.setOut(System.err);
            for (String line; (line = input.readLine()) != null; ) output.println(worker.handle(line));
        }
    }

    private String handle(String line) {
        var response = new JsonObject();
        try {
            Job job = gson.fromJson(line, Job.class);
            response.addProperty("id", job.id());
            switch (job.operation()) {
                case "health" -> response.addProperty("engine", "SmartHomeSimulation (Java " + Runtime.version().feature() + ")");
                case "step" -> {
                    if (job.seconds() < 0 || job.seconds() > 86400 || job.interval() < 1 || job.interval() > 3600) {
                        throw new IllegalArgumentException("Invalid time interval");
                    }
                    try (var algorithms = new EngineAlgorithms(artifacts)) {
                        var runner = new ExperimentRunner(job.definition(), job.checkpoint(), algorithms);
                        response.add("result", gson.toJsonTree(runner.advance(job.seconds(), job.interval())));
                    }
                }
                case "patch" -> {
                    try (var algorithms = new EngineAlgorithms(artifacts)) {
                        var patched = ExperimentRunner.patch(job.previous(), job.definition(), job.checkpoint());
                        var runner = new ExperimentRunner(job.definition(), patched, algorithms);
                        response.add("result", gson.toJsonTree(runner.advance(0, 1)));
                    }
                }
                default -> throw new IllegalArgumentException("Unsupported worker operation");
            }
        } catch (Exception | ServiceConfigurationError error) {
            response.addProperty("error", error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
        }
        return gson.toJson(response);
    }
}
