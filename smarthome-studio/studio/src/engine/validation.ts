import { formatMessage, getTranslations, LanguageCode } from '../i18n';
import { JavaPlugin, PluginParam, Room, VirtualDevice } from '../types/studio';

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateSignInInput(
  email: string,
  password: string,
  language: LanguageCode = 'en',
  allowUsername = false
): ValidationResult {
  const v = getTranslations(language).auth.validation;
  const errors: Record<string, string> = {};
  const trimmedEmail = email.trim();
  if (!trimmedEmail) {
    errors.email = v.emailRequired;
  } else if ((!allowUsername || trimmedEmail.includes('@')) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
    errors.email = v.emailInvalid;
  }
  if (!password) {
    errors.password = v.passwordRequired;
  } else if (password.length < 6) {
    errors.password = v.passwordMin;
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateSignUpInput(
  name: string,
  email: string,
  password: string,
  confirmPassword: string,
  language: LanguageCode = 'en'
): ValidationResult {
  const v = getTranslations(language).auth.validation;
  const base = validateSignInInput(email, password, language);
  const errors: Record<string, string> = { ...base.errors };
  if (!name.trim() || name.trim().length < 2) {
    errors.name = v.nameMin;
  }
  if (password !== confirmPassword) {
    errors.confirmPassword = v.passwordMismatch;
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function computeRoomArea(room: Pick<Room, 'width' | 'height'>): number {
  return Math.round(room.width * room.height * 100) / 100;
}

export function computeRoomVolume(room: Pick<Room, 'width' | 'height' | 'ceilingHeight'>): number {
  return Math.round(room.width * room.height * room.ceilingHeight * 100) / 100;
}

export function roomsOverlap(
  a: Pick<Room, 'x' | 'y' | 'width' | 'height'>,
  b: Pick<Room, 'x' | 'y' | 'width' | 'height'>,
  epsilon = 0.01
): boolean {
  const noOverlap =
    a.x + a.width <= b.x + epsilon ||
    b.x + b.width <= a.x + epsilon ||
    a.y + a.height <= b.y + epsilon ||
    b.y + b.height <= a.y + epsilon;
  return !noOverlap;
}

export function clampDeviceToRoom(
  x: number,
  y: number,
  room: Pick<Room, 'x' | 'y' | 'width' | 'height'>,
  margin = 0.35
): { x: number; y: number } {
  const minX = room.x + margin;
  const maxX = Math.max(minX, room.x + room.width - margin);
  const minY = room.y + margin;
  const maxY = Math.max(minY, room.y + room.height - margin);
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, x)) * 100) / 100,
    y: Math.round(Math.min(maxY, Math.max(minY, y)) * 100) / 100,
  };
}

export function findContainingRoom(x: number, y: number, rooms: Room[]): Room | undefined {
  return rooms.find(
    (r) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height
  );
}

export function validateJavaPluginSource(
  sourceCode: string,
  className: string,
  language: LanguageCode = 'en'
): {
  valid: boolean;
  message: string;
} {
  const ve = getTranslations(language).automation.validationErrors;
  const trimmed = sourceCode.trim();
  if (!trimmed) {
    return { valid: false, message: ve.emptySource };
  }
  if (!trimmed.includes(`class ${className}`)) {
    return {
      valid: false,
      message: formatMessage(ve.classMismatch, { className }),
    };
  }
  const engineController = /\bAutomationAlgorithm\b/.test(trimmed) && /\bonStep\s*\(/.test(trimmed);
  const route = /\bVacuumRoute\b/.test(trimmed) && /\btarget\s*\(/.test(trimmed);
  if (!engineController && !route && !trimmed.includes('onTick(')) {
    return {
      valid: false,
      message: ve.missingOnTick,
    };
  }
  const openBraces = (trimmed.match(/\{/g) || []).length;
  const closeBraces = (trimmed.match(/\}/g) || []).length;
  if (openBraces !== closeBraces) {
    return {
      valid: false,
      message: formatMessage(ve.unbalancedBraces, { open: openBraces, close: closeBraces }),
    };
  }
  return {
    valid: true,
    message: formatMessage(ve.verified, { className }),
  };
}

export function clampPluginParam(param: PluginParam, nextValue: number): number {
  const clamped = Math.min(param.max, Math.max(param.min, nextValue));
  const decimals = param.step < 1 ? Math.ceil(-Math.log10(param.step)) : 0;
  return Number(clamped.toFixed(decimals));
}

export function getParamValue(plugin: JavaPlugin | undefined, key: string, fallback: number): number {
  if (!plugin) return fallback;
  return plugin.params.find((p) => p.key === key)?.value ?? fallback;
}

export function formatSimTime(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600) % 24;
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function deviceSupportsRoom(device: VirtualDevice, rooms: Room[]): boolean {
  return rooms.some((r) => r.id === device.roomId);
}
