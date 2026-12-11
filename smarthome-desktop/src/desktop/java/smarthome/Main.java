package smarthome;

import smarthome.core.*;
import smarthome.sdk.*;
import smarthome.ui.Desktop;
import javax.swing.*;
import javax.swing.plaf.ColorUIResource;

import java.util.Arrays;

public final class Main {
    public static void main(String[] args) {
        if (Arrays.asList(args).contains("--headless")) {
            var s = Simulation.demo().snapshot();
            System.out.println(Benchmark.run(s, Controllers.threshold(), 3600));
            System.out.println(Benchmark.run(s, Controllers.proportional(), 3600));
            return;
        }
        boolean gpu = !Arrays.asList(args).contains("--cpu");
        SwingUtilities.invokeLater(() -> {
            try {
                UIManager.setLookAndFeel(UIManager.getCrossPlatformLookAndFeelClassName());
                UIManager.put("Button.gradient", null);
                UIManager.put("ToggleButton.gradient", null);
                UIManager.put("TabbedPane.selected", new ColorUIResource(175, 199, 224));
                UIManager.put("TabbedPane.contentAreaColor", new ColorUIResource(45, 53, 65));
                UIManager.put("TabbedPane.focus", new ColorUIResource(95, 130, 160));
                UIManager.put("Button.select", new ColorUIResource(65, 85, 110));
                UIManager.put("SplitPane.background", new ColorUIResource(38, 45, 55));
                for (String key : new String[] { "Panel.background", "Button.background", "TabbedPane.background",
                        "ComboBox.background", "Label.background", "List.background", "TextArea.background",
                        "CheckBox.background", "Viewport.background", "ScrollPane.background" })
                    UIManager.put(key, new ColorUIResource(45, 53, 65));
                for (String key : new String[] { "Label.foreground", "Button.foreground", "TabbedPane.foreground",
                        "ComboBox.foreground", "List.foreground", "TextArea.foreground", "CheckBox.foreground",
                        "TitledBorder.titleColor" })
                    UIManager.put(key, new ColorUIResource(225, 232, 240));
                UIManager.put("TabbedPane.foreground", new ColorUIResource(25, 35, 47));
            } catch (Exception ignored) {
            }
            String role = smarthome.ui.PlatformDialog
                    .login(new smarthome.persistence.Platform(java.nio.file.Path.of("smarthome.db")));
            if (role == null)
                System.exit(0);
            Desktop.admin = role.equals("admin");
            new Desktop(gpu).setVisible(true);
        });
    }
}
