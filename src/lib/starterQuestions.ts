import { Bolt, CircleDot, Cog, Droplet, FileWarning, Gauge, RotateCw, Stethoscope, Weight, Wrench, type LucideIcon } from 'lucide-react';
import type { UnitModel } from '../types';

interface StarterQuestion {
  label: string;
  icon: LucideIcon;
  question: string;
}

export const STARTERS_BY_MODEL: Record<UnitModel, readonly StarterQuestion[]> = {
  'ZX48U-5A': [
    { label: 'Perawatan', icon: Wrench, question: 'Apa saja part yang diganti saat servis 500 jam?' },
    { label: 'Kapasitas', icon: Droplet, question: 'Berapa liter kapasitas oli mesin?' },
    { label: 'Hidrolik', icon: Gauge, question: 'Berapa max oil flow main pump?' },
  ],
  'ZX65USB-5A': [
    { label: 'Engine', icon: Cog, question: 'Berapa rated power engine menurut brosur?' },
    { label: 'Kapasitas', icon: Droplet, question: 'Berapa liter kapasitas hydraulic oil tank?' },
    { label: 'Fault code', icon: FileWarning, question: 'Apa arti fault code 00276-02 pada ECU?' },
  ],
  'ZX138MF-5G': [
    { label: 'Bobot unit', icon: Weight, question: 'Berapa rentang operating weight ZX138MF-5G?' },
    { label: 'Swing', icon: RotateCw, question: 'Berapa swing torque unit ini?' },
    { label: 'Fault code', icon: FileWarning, question: 'Apa arti fault code 11003-3?' },
  ],
  'ZX200-5G': [
    { label: 'Part number', icon: Bolt, question: 'Berapa part number element air cleaner?' },
    { label: 'Diagnosa', icon: Stethoscope, question: 'Unit tidak bisa swing, apa yang harus dicek?' },
    { label: 'Fault code', icon: FileWarning, question: 'Bagaimana prosedur pengecekan fault code 20109-02?' },
  ],
  'KCM 60ZV': [
    { label: 'Part number', icon: Bolt, question: 'Berapa part number element oil filter engine?' },
    { label: 'Kecepatan', icon: Gauge, question: 'Berapa travel speed tiap gigi?' },
    { label: 'Ban standar', icon: CircleDot, question: 'Apa ukuran ban standar KCM 60ZV?' },
  ],
  'ZW140': [
    { label: 'Part number', icon: Bolt, question: 'Berapa part number fuel filter pada fuel piping?' },
    { label: 'Kemudi', icon: RotateCw, question: 'Berapa steering angle tiap arah?' },
    { label: 'Fault code', icon: FileWarning, question: 'Apa arti fault code 11004-2 pada ZW140?' },
  ],
};
