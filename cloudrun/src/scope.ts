export const outOfScope = (model: string): { id: string; en: string } => {
  const brand = model.startsWith('KCM') ? 'Hitachi/KCM' : 'Hitachi';
  return {
    id: `Maaf, pertanyaan itu di luar bidang saya. Saya khusus membantu pertanyaan teknis seputar unit ${brand}, seperti troubleshooting, fault code, spesifikasi, prosedur perawatan, dan part.`,
    en: `Sorry, that question is outside my field. I only help with technical questions about ${brand} machines, such as troubleshooting, fault codes, specifications, maintenance procedures, and parts.`,
  };
};
