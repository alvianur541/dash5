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

/** Referensi gambar manual (public.manual_figures). Hanya data stabil — tanpa URL bertanda tangan / base64. */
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
  /** kotak sorotan relatif [x, y, w, h] (0..1) — digambar UI sebagai overlay, gambar aslinya tidak diubah */
  focus?: number[][];
  /** legenda callout ("1- Spring; 2- Sleeve A") supaya nomor di gambar bisa dibaca tanpa membuka manual */
  legend?: string;
}
