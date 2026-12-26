export { UNIT_MODELS } from '@/cloudrun/src/types';
export type { UnitModel, AgentEvent, ManualFigureRef } from '@/cloudrun/src/types';

import type { UnitModel, Message as BaseMessage } from '@/cloudrun/src/types';

export interface Message extends BaseMessage {
  source?: 'voice';
}

export interface SessionMeta {
  id: string;
  title: string;
  model: UnitModel;
  updatedAt: number;
}

export interface ChatSession {
  id: string;
  model: UnitModel;
  messages: Message[];
  synced?: boolean;
}
