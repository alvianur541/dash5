export const UNIT_MODELS = [
  'ZX48U-5A', 'ZX65USB-5A', 'ZX138MF-5G', 'ZX200-5G', 'KCM 60ZV', 'ZW140',
] as const;

export type UnitModel = typeof UNIT_MODELS[number];

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  attachments?: string[];
  figures?: ManualFigureRef[];
  figureSuggestions?: ManualFigureRef[];
}

export interface InlineImage { mimeType: string; data: string }

export interface AgentEvent {
  type: 'thinking' | 'tool_call' | 'tool_result';
  tool?: string;
  found?: boolean;
  message?: string;
}

export interface ManualFigureRef {
  id: string;
  title: string;
  kind: 'sheet' | 'component' | 'connector' | 'tile' | 'exploded' | 'photo';
  figCode?: string;
  docName: string;
  kategori: string;
  pageNum: number;
  storagePath: string;
  partNumbers?: string[];
  width: number;
  height: number;
  focus?: number[][];
  legend?: string;
}
