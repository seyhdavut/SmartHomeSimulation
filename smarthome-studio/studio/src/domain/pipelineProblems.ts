import { DeviceCategory, DeviceType, type Room, type VirtualDevice } from '../types/studio';
import { PipelineSchema, type Expression, type Pipeline } from './experiment';

export type RuleAction = Pipeline['rules'][number]['actions'][number];
export type RuleCommand = NonNullable<RuleAction['command']>;

/** Device commands a rule may send to this device (mirrors the server check). */
export function commandsFor(device: VirtualDevice | undefined): RuleCommand[] {
  if (!device) return [];
  const kind = device.model?.kind;
  if (kind ? kind === 'VACUUM' : device.type === DeviceType.ROBOT_VACUUM) return ['return_to_dock'];
  const audio = kind ? kind === 'SMART_SPEAKER' || kind === 'MUSIC_SYSTEM'
    : device.type === DeviceType.SMART_SPEAKER || device.type === DeviceType.MUSIC_SYSTEM;
  return audio ? ['play', 'pause'] : [];
}

/** Field by field validation with messages a user can act on. Empty result means the pipeline can be applied. */
export function pipelineProblems(pipeline: Pipeline, rooms: Room[], devices: VirtualDevice[], tr: boolean): string[] {
  const problems: string[] = [];
  const say = (where: string, turkish: string, english: string) => problems.push(where + ': ' + (tr ? turkish : english));
  const range = (where: string, value: number, min: number, max: number) => {
    if (!Number.isFinite(value)) say(where, 'bir sayı girin.', 'enter a number.');
    else if (value < min || value > max) say(where, `${min} ile ${max} arasında olmalı.`, `must be between ${min} and ${max}.`);
  };
  const device = (id: string) => devices.find(item => item.id === id);

  for (const [name, selection] of [
    [tr ? 'Kontrol algoritması' : 'Controller', pipeline.controller], [tr ? 'Süpürge rotası' : 'Vacuum route', pipeline.route],
  ] as const) {
    for (const [key, value] of Object.entries(selection.parameters)) {
      if (!Number.isFinite(value)) say(name + ' · ' + key, 'bir sayı girin.', 'enter a number.');
    }
  }

  const condition = (where: string, node: Expression) => {
    if (node.op !== 'test') {
      if (!node.items.length || node.items.length > 12) say(where, 'grupta 1 ile 12 arasında koşul olmalı.', 'a group needs 1 to 12 conditions.');
      node.items.forEach((item, index) => condition(`${where}.${index + 1}`, item));
      return;
    }
    const known = node.source === 'room' ? rooms.some(room => room.id === node.id)
      : node.source === 'sensor' ? device(node.id)?.category === DeviceCategory.SENSOR : Boolean(device(node.id));
    if (!known) say(where, 'geçerli bir oda veya cihaz seçin.', 'select an existing room or device.');
    if (node.source !== 'device' && !Number.isFinite(node.value)) say(where, 'karşılaştırma değeri girin.', 'enter a comparison value.');
  };

  if (pipeline.rules.length > 48) say(tr ? 'Kurallar' : 'Rules', 'en fazla 48 kural olabilir.', 'at most 48 rules are allowed.');
  pipeline.rules.forEach((rule, index) => {
    const where = (tr ? 'Kural ' : 'Rule ') + (index + 1);
    if (!/^[\w.-]{1,100}$/.test(rule.id)) {
      say(where, 'ad yalnız İngilizce harf, rakam, nokta, alt çizgi ve tire içerebilir (boşluksuz).',
        'the name may only use letters, digits, dot, underscore and hyphen (no spaces).');
    } else if (pipeline.rules.findIndex(other => other.id === rule.id) !== index) {
      say(where, 'bu ad başka bir kuralda kullanılıyor.', 'this name is already used by another rule.');
    }
    range(where + (tr ? ' · öncelik' : ' · priority'), rule.priority, 0, 10_000);
    if (Number.isFinite(rule.priority) && !Number.isInteger(rule.priority)) say(where, 'öncelik tam sayı olmalı.', 'priority must be a whole number.');
    condition(where + (tr ? ' · koşul ' : ' · condition ') + '1', rule.when);
    if (!rule.actions.length || rule.actions.length > 12) say(where, '1 ile 12 arasında eylem olmalı.', '1 to 12 actions are required.');
    rule.actions.forEach((action, position) => {
      const label = where + (tr ? ' · eylem ' : ' · action ') + (position + 1);
      const target = device(action.deviceId);
      if (!target) say(label, 'geçerli bir cihaz seçin.', 'select an existing device.');
      if (action.power === undefined && action.setpoint === undefined && action.fan === undefined && action.command === undefined) {
        say(label, 'en az bir işlem seçin (güç, hedef, fan veya komut).', 'choose at least one of power, setpoint, fan or command.');
      }
      if (action.setpoint !== undefined) range(label + (tr ? ' · hedef sıcaklık' : ' · setpoint'), action.setpoint, 5, 45);
      if (action.fan !== undefined) range(label + ' · fan (0-1)', action.fan, 0, 1);
      if (target && action.command && !commandsFor(target).includes(action.command)) {
        say(label, 'bu komut seçilen cihazda kullanılamaz.', 'this command is not available for the selected device.');
      }
    });
  });

  if (pipeline.obstacles.length > 64) say(tr ? 'Engeller' : 'Obstacles', 'en fazla 64 engel olabilir.', 'at most 64 obstacles are allowed.');
  pipeline.obstacles.forEach((obstacle, index) => {
    const where = (tr ? 'Engel ' : 'Obstacle ') + (index + 1);
    const room = rooms.find(item => item.id === obstacle.roomId);
    if (!room) { say(where, 'geçerli bir oda seçin.', 'select an existing room.'); return; }
    if (![obstacle.x, obstacle.z, obstacle.width, obstacle.depth].every(Number.isFinite)) {
      say(where, 'tüm ölçüleri girin.', 'enter all dimensions.');
    } else if (obstacle.x < 0 || obstacle.z < 0 || obstacle.width <= 0 || obstacle.depth <= 0 ||
        obstacle.x + obstacle.width > room.width || obstacle.z + obstacle.depth > room.height) {
      say(where, `${room.name} odasının içine sığmalı (${room.width} × ${room.height} m).`,
        `must fit inside ${room.name} (${room.width} × ${room.height} m).`);
    }
  });

  if (!problems.length) {
    const result = PipelineSchema.safeParse(pipeline);
    if (!result.success) problems.push(...result.error.issues.map(issue => (issue.path.join('.') || 'pipeline') + ': ' + issue.message));
  }
  return problems;
}
