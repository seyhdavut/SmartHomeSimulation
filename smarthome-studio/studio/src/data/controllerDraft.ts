
import { DeviceType, type JavaPlugin } from '../types/studio';

export function createControllerDraft(className: string): JavaPlugin {
  const packageName = 'studio.custom';
  return {
    id: 'draft-' + className.toLowerCase(),
    className, packageName, fileName: className + '.java',
    description: 'Java AutomationAlgorithm source draft.',
    targetDeviceTypes: [DeviceType.HVAC_HEAT_PUMP],
    enabled: false, lastCompiledAt: null, compileStatus: 'dirty',
    compileMessage: '', avgExecTimeUs: 0,
    params: [{ key: 'deadband', label: 'Deadband', value: .5, min: .05, max: 5, step: .05, unit: '°C' }],
    sourceCode: [
      'package ' + packageName + ';',
      '',
      'import java.util.Map;',
      'import smarthome.core.Model.Kind;',
      'import smarthome.core.Model.Snapshot;',
      'import smarthome.sdk.AutomationAlgorithm;',
      'import smarthome.sdk.CommandBuffer;',
      '',
      'public final class ' + className + ' implements AutomationAlgorithm {',
      '    private double deadband = 0.5;',
      '',
      '    @Override public String name() { return "' + className + '"; }',
      '',
      '    @Override public void configure(Map<String, Double> parameters) {',
      '        deadband = parameters.getOrDefault("deadband", 0.5);',
      '    }',
      '',
      '    @Override public void onStep(Snapshot snapshot, CommandBuffer commands) {',
      '        for (var device : snapshot.devices()) {',
      '            if (device.kind() != Kind.AC || device.failed() || !device.online()) continue;',
      '            double error = snapshot.room(device.room()).temperature() - device.target();',
      '            boolean on = error > deadband || device.on() && error > -deadband;',
      '            commands.control(device.id(), on, device.mode(), device.target(), device.fan());',
      '        }',
      '    }',
      '}',
    ].join('\n'),
  };
}
