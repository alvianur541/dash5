
import type { UnitModel } from '../types';

export function getGreeting({ name }: { name: string }): string {
  return `Halo ${name}, ada yang mau dicek?`;
}

export const welcomeGuide: Record<UnitModel, string> = {
  'ZX48U-5A': 'cek jadwal servis, kapasitas oli mesin, atau debit main pump.',
  'ZX65USB-5A': 'cek daya engine, kapasitas tangki hidrolik, atau arti fault code.',
  'ZX138MF-5G': 'cek bobot unit, swing torque, atau arti fault code.',
  'ZX200-5G': 'cari part number, telusuri gangguan swing, atau cek fault code.',
  'KCM 60ZV': 'cari part number, cek kecepatan tiap gigi, atau lihat ukuran ban standar.',
  'ZW140': 'cari part number, cek sudut kemudi, atau telusuri fault code.',
};
