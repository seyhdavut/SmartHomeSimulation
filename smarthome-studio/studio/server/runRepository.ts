
import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type {
  DeviceSample, EngineFrame, ExperimentDefinition, RoomField, RoomSample, RunEvent, RunHistory, RunSummary, VacuumReport,
} from '../src/domain/experiment';
import { transaction } from './database';
import { ApiError } from './errors';
import type { EngineStep } from './javaEngine';

type Row = Record<string, SQLOutputValue>;

interface StoredRun extends RunSummary {
  ownerId: string;
  definition: ExperimentDefinition;
}

function storedRun(row: Row): StoredRun {
  const definition = JSON.parse(String(row.definition)) as ExperimentDefinition;
  return {
    id: String(row.id), ownerId: String(row.owner_id), name: definition.name, definition,
    engineVersion: String(row.engine_version), createdAt: String(row.created_at),
    currentSecond: Number(row.current_second), parentId: row.parent_id === null ? null : String(row.parent_id),
  };
}

function summary({ ownerId: _owner, definition: _definition, ...run }: StoredRun): RunSummary {
  return run;
}

export class RunRepository {
  constructor(private readonly db: DatabaseSync) {}

  list() {
    return this.db.prepare('SELECT * FROM runs ORDER BY created_at DESC, rowid DESC LIMIT 100')
      .all().map(row => summary(storedRun(row)));
  }

  get(id: string) {
    const row = this.db.prepare('SELECT * FROM runs WHERE id=?').get(id);
    if (!row) throw new ApiError(404, 'Experiment was not found.');
    return storedRun(row);
  }

  history(id: string, after: number | undefined, count: number): RunHistory {
    const run = this.get(id);
    const rows = after === undefined
      ? this.db.prepare('SELECT * FROM frames WHERE run_id=? ORDER BY second DESC LIMIT ?')
        .all(id, count).reverse()
      : this.db.prepare('SELECT * FROM frames WHERE run_id=? AND second>? ORDER BY second LIMIT ?')
        .all(id, after, count);
    return { run: summary(run), definition: run.definition, frames: rows.map(row => this.frame(row)) };
  }

  checkpoint(id: string, second: number): unknown {
    const result = this.db.prepare('SELECT data FROM checkpoints WHERE run_id=? AND second=?').get(id, second);
    if (!result) throw new ApiError(409, 'The requested checkpoint is unavailable.');
    return JSON.parse(String(result.data));
  }

  create(ownerId: string, definition: ExperimentDefinition, version: string, parent: string | null, steps: EngineStep[]) {
    const id = randomUUID();
    return transaction(this.db, () => {
      const second = steps.at(-1)!.frames.at(-1)!.second;
      this.db.prepare('INSERT INTO runs (id,owner_id,parent_id,engine_version,created_at,definition,current_second) VALUES (?,?,?,?,?,?,?)')
        .run(id, ownerId, parent, version, new Date().toISOString(), JSON.stringify(definition), second);
      for (const step of steps) this.record(id, step);
      return summary(this.get(id));
    });
  }

  append(id: string, expected: number, step: EngineStep) {
    const second = step.frames.at(-1)!.second;
    return transaction(this.db, () => {
      const result = this.db.prepare('UPDATE runs SET current_second=? WHERE id=? AND current_second=?')
        .run(second, id, expected);
      if (result.changes !== 1) throw new ApiError(409, 'Experiment advanced in another session. Reload its latest checkpoint.');
      this.record(id, step);
      return summary(this.get(id));
    });
  }

  patches(id: string) {
    return this.db.prepare('SELECT second,previous,definition FROM run_patches WHERE run_id=? ORDER BY id').all(id)
      .map(row => ({
        second: Number(row.second),
        previous: JSON.parse(String(row.previous)) as ExperimentDefinition,
        definition: JSON.parse(String(row.definition)) as ExperimentDefinition,
      }));
  }

  /** Replaces the latest frame and checkpoint with the patched state; the clock does not move. */
  amend(id: string, expected: number, previous: ExperimentDefinition, definition: ExperimentDefinition, step: EngineStep) {
    return transaction(this.db, () => {
      const result = this.db.prepare('UPDATE runs SET definition=? WHERE id=? AND current_second=?')
        .run(JSON.stringify(definition), id, expected);
      if (result.changes !== 1) throw new ApiError(409, 'Experiment advanced in another session. Reload its latest checkpoint.');
      this.db.prepare('INSERT INTO run_patches(run_id,second,previous,definition) VALUES (?,?,?,?)')
        .run(id, expected, JSON.stringify(previous), JSON.stringify(definition));
      // Events already logged for this second must survive the frame being rewritten.
      const events = this.db.prepare('SELECT event_second,category,message FROM run_events WHERE run_id=? AND frame_second=? ORDER BY id')
        .all(id, expected);
      this.db.prepare('DELETE FROM frames WHERE run_id=? AND second=?').run(id, expected);
      this.record(id, step);
      const insert = this.db.prepare('INSERT INTO run_events (run_id,frame_second,event_second,category,message) VALUES (?,?,?,?,?)');
      for (const event of events) insert.run(id, expected, event.event_second, event.category, event.message);
      return summary(this.get(id));
    });
  }

  private record(id: string, step: EngineStep) {
    const insertFrame = this.db.prepare('INSERT INTO frames VALUES (?,?,?,?,?)');
    const insertRoom = this.db.prepare('INSERT INTO room_samples VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    const insertDevice = this.db.prepare('INSERT INTO device_samples VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const insertMeasurement = this.db.prepare('INSERT INTO measurements VALUES (?,?,?,?,?,?,?,?)');
    const insertVacuum = this.db.prepare('INSERT INTO vacuum_samples VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    const insertEvent = this.db.prepare('INSERT INTO run_events (run_id,frame_second,event_second,category,message) VALUES (?,?,?,?,?)');
    const insertFields = this.db.prepare('INSERT INTO field_samples VALUES (?,?,?)');

    for (const frame of step.frames) {
      const { second } = frame;
      insertFrame.run(id, second, frame.outdoorC, frame.totalEnergyWh, frame.totalPowerWatts);
      for (const room of frame.rooms) {
        insertRoom.run(id, second, room.id, room.temperatureC, room.humidityPct, room.co2Ppm, room.lux,
          room.airflowAch, room.energyWh, room.powerWatts, room.noiseDb ?? null);
      }
      for (const device of frame.devices) {
        insertDevice.run(id, second, device.id, Number(device.on), Number(device.online), Number(device.failed),
          device.x, device.y, device.setpoint, device.powerWatts, device.energyWh, device.command ?? null,
          device.mode ?? null, device.fan ?? null, device.soundDb ?? null, device.rssiDbm ?? null);
        const measurement = device.measurement;
        if (measurement) {
          insertMeasurement.run(id, second, device.id, measurement.measuredAt, measurement.arrivedAt,
            measurement.value, measurement.unit, Number(measurement.valid));
        }
      }
      for (const vacuum of frame.vacuum) {
        insertVacuum.run(id, second, vacuum.deviceId, vacuum.coveragePct, vacuum.areaM2, vacuum.cleaningSeconds,
          vacuum.energyWh, vacuum.collisions, vacuum.dockReturns, vacuum.batteryPct, vacuum.status);
      }
      for (const event of frame.events) insertEvent.run(id, second, event.second, event.category, event.message);
      insertFields.run(id, second, JSON.stringify(frame.fields));
    }
    this.db.prepare('INSERT INTO checkpoints VALUES (?,?,?)')
      .run(id, step.frames.at(-1)!.second, JSON.stringify(step.checkpoint));
  }

  private frame(row: Row): EngineFrame {
    const id = String(row.run_id);
    const second = Number(row.second);
    const rooms = this.db.prepare([
      'SELECT room_id AS id, temperature_c AS temperatureC, humidity_pct AS humidityPct, co2_ppm AS co2Ppm, lux,',
      'airflow_ach AS airflowAch, energy_wh AS energyWh, power_w AS powerWatts, noise_db AS noiseDb FROM room_samples WHERE run_id=? AND second=? ORDER BY rowid',
    ].join(' ')).all(id, second) as unknown as RoomSample[];
    const devices = this.db.prepare([
      'SELECT d.*, m.measured_at, m.arrived_at, m.value, m.unit, m.valid',
      'FROM device_samples d LEFT JOIN measurements m USING(run_id,second,device_id) WHERE d.run_id=? AND d.second=? ORDER BY d.rowid',
    ].join(' ')).all(id, second).map((item): DeviceSample => ({
      id: String(item.device_id), on: Boolean(item.on_flag), online: Boolean(item.online), failed: Boolean(item.failed),
      x: Number(item.world_x), y: Number(item.world_y), setpoint: Number(item.setpoint),
      powerWatts: Number(item.power_w), energyWh: Number(item.energy_wh),
      ...(item.command === null ? {} : { command: item.command as DeviceSample['command'] }),
      ...(item.mode === null ? {} : { mode: item.mode as DeviceSample['mode'] }),
      ...(item.fan === null ? {} : { fan: Number(item.fan) }),
      ...(item.sound_db === null ? {} : { soundDb: Number(item.sound_db) }),
      ...(item.rssi_dbm === null ? {} : { rssiDbm: Number(item.rssi_dbm) }),
      ...(item.measured_at === null ? {} : {
        measurement: {
          value: Number(item.value), unit: String(item.unit), valid: Boolean(item.valid),
          measuredAt: Number(item.measured_at), arrivedAt: Number(item.arrived_at),
        },
      }),
    }));
    const vacuum = this.db.prepare([
      'SELECT device_id AS deviceId, coverage_pct AS coveragePct, area_m2 AS areaM2, cleaning_seconds AS cleaningSeconds,',
      'energy_wh AS energyWh, collisions, dock_returns AS dockReturns, battery_pct AS batteryPct, status',
      'FROM vacuum_samples WHERE run_id=? AND second=? ORDER BY rowid',
    ].join(' ')).all(id, second) as unknown as VacuumReport[];
    const events = this.db.prepare('SELECT event_second AS second,category,message FROM run_events WHERE run_id=? AND frame_second=? ORDER BY id')
      .all(id, second) as unknown as RunEvent[];
    const fieldsRow = this.db.prepare('SELECT data FROM field_samples WHERE run_id=? AND second=?').get(id, second);
    const fields = fieldsRow ? JSON.parse(String(fieldsRow.data)) as RoomField[] : [];
    return { second, outdoorC: Number(row.outdoor_c), totalEnergyWh: Number(row.total_energy_wh),
      totalPowerWatts: Number(row.total_power_w), rooms, devices, vacuum, events, fields };
  }
}
