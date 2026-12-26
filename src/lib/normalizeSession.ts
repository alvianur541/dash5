import { UNIT_MODELS, type Message, type UnitModel } from '../types';

export const DEFAULT_MODEL: UnitModel = 'ZX200-5G';

export function isUnitModel(raw: unknown): raw is UnitModel {
  return (UNIT_MODELS as readonly unknown[]).includes(raw);
}

export function normalizeModel(raw: unknown): UnitModel {
  return isUnitModel(raw) ? raw : DEFAULT_MODEL;
}

const optionalArray = (v: unknown) => v === undefined || Array.isArray(v);

function isMessage(m: Record<string, unknown>): boolean {
  return typeof m.id === 'string' && m.id !== '' && (m.role === 'user' || m.role === 'assistant')
    && typeof m.content === 'string' && typeof m.timestamp === 'number'
    && optionalArray(m.figures) && optionalArray(m.figureSuggestions)
    && (m.attachments === undefined || (Array.isArray(m.attachments) && m.attachments.every(a => typeof a === 'string')));
}

export function normalizeMessages(raw: unknown): Message[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((m, i): Message[] => {
    if (!m || typeof m !== 'object') return [];
    if (isMessage(m)) return [m as Message];
    return [{
      id: typeof m.id === 'string' && m.id ? m.id : `pesan-${i}`,
      role: m.role === 'user' ? 'user' : 'assistant',
      content: typeof m.content === 'string' ? m.content : '',
      timestamp: typeof m.timestamp === 'number' ? m.timestamp : 0,
      ...(Array.isArray(m.attachments) ? { attachments: m.attachments.filter((a: unknown) => typeof a === 'string') } : {}),
      ...(Array.isArray(m.figures) ? { figures: m.figures } : {}),
      ...(Array.isArray(m.figureSuggestions) ? { figureSuggestions: m.figureSuggestions } : {}),
      ...(m.source === 'voice' ? { source: 'voice' as const } : {}),
    }];
  });
}
