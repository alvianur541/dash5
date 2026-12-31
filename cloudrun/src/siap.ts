import type { UnitModel } from './types';
import { deps } from './deps';
import { hangatkanIsi } from './rag/retrieve';
import { siapkanGejala } from './rag/symptom';
import { katalogGambar } from './figure-links';
import { siapkanPetikan } from './rag/petikan';

export async function siapkanUnit(model: UnitModel, gambar = true): Promise<void> {
  if (deps().audience !== 'technician' || !deps().supabase) return;
  await hangatkanIsi(model);
  await siapkanGejala(model);
  await siapkanPetikan(deps().manual?.(model));
  if (gambar) await katalogGambar(model);
}
