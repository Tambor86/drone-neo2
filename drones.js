/* Catalogue des drones grand public. Sources : fiches constructeur / déclarations de classe. Vérifié le 2026-12-05. */
/*
 * Sources principales :
 *  - Fiches techniques DJI (dji.com/fr/<modèle>/specs) : masse au décollage et « Classe C0/C1/C2 (UE) ».
 *  - Registre EASA « Drones for EU operations » (easa.europa.eu) : marquages C0/C1/C2 déclarés.
 *  - Antigravity (antigravity.tech), HoverAir (déclaration UE de conformité X1 Pro/ProMax),
 *    Potensic (potensic.com + registre EASA), Autel (avis officiel C0/C1 sur demande), Holy Stone (holystone.com).
 * Règle : cls 'none' = aucun marquage de classe UE confirmé par le constructeur ou l'EASA.
 * Masses : masse au décollage standard (batterie standard) en grammes.
 */
window.DRONES = [
  { id: 'dji-neo-2', brand: 'DJI', name: 'Neo 2', mass_g: 151, cls: 'C0', note: '160 g avec l’émetteur-récepteur numérique' },
  { id: 'dji-air-2s', brand: 'DJI', name: 'Air 2S', mass_g: 595, cls: 'C1', note: 'C1 seulement si l’étiquette C1 est apposée (sinon sans classe)' },
  { id: 'dji-air-2s-sans-c1', brand: 'DJI', name: 'Air 2S (sans étiquette C1)', mass_g: 595, cls: 'none', note: 'Sans le kit d’étiquette C1 : aucun marquage de classe' },
  { id: 'dji-air-3', brand: 'DJI', name: 'Air 3', mass_g: 720, cls: 'C1' },
  { id: 'dji-air-3s', brand: 'DJI', name: 'Air 3S', mass_g: 724, cls: 'C1' },
  { id: 'dji-avata-2', brand: 'DJI', name: 'Avata 2', mass_g: 377, cls: 'C1' },
  { id: 'dji-avata-360', brand: 'DJI', name: 'Avata 360', mass_g: 455, cls: 'C1' },
  { id: 'dji-flip', brand: 'DJI', name: 'Flip', mass_g: 249, cls: 'C0' },
  { id: 'dji-lito-1', brand: 'DJI', name: 'Lito 1', mass_g: 249, cls: 'C0', note: 'Batterie Plus non prise en charge dans l’UE selon DJI' },
  { id: 'dji-lito-x1', brand: 'DJI', name: 'Lito X1', mass_g: 249, cls: 'C0' },
  { id: 'dji-lito-x1-plus', brand: 'DJI', name: 'Lito X1 (batterie Plus)', mass_g: 340, cls: 'C1', note: 'Pack Fly More Plus (DJI RC 2) ; 340 g = masse max. annoncée' },
  { id: 'dji-mavic-3-classic', brand: 'DJI', name: 'Mavic 3 Classic', mass_g: 895, cls: 'C1' },
  { id: 'dji-mavic-3-pro', brand: 'DJI', name: 'Mavic 3 Pro', mass_g: 958, cls: 'C2' },
  { id: 'dji-mavic-3-pro-cine', brand: 'DJI', name: 'Mavic 3 Pro Cine', mass_g: 963, cls: 'C2' },
  { id: 'dji-mavic-4-pro', brand: 'DJI', name: 'Mavic 4 Pro', mass_g: 1063, cls: 'C2' },
  { id: 'dji-mini-2', brand: 'DJI', name: 'Mini 2', mass_g: 249, cls: 'none', note: 'Pas de marquage de classe UE' },
  { id: 'dji-mini-2-se', brand: 'DJI', name: 'Mini 2 SE', mass_g: 246, cls: 'C0' },
  { id: 'dji-mini-3', brand: 'DJI', name: 'Mini 3', mass_g: 248, cls: 'C0', note: 'Passage en C1 possible sur demande via DJI Fly' },
  { id: 'dji-mini-3-plus', brand: 'DJI', name: 'Mini 3 (batterie Plus)', mass_g: 290, cls: 'none', note: 'Plus de 250 g : ne vole plus en C0 ; classe non confirmée' },
  { id: 'dji-mini-3-pro', brand: 'DJI', name: 'Mini 3 Pro', mass_g: 249, cls: 'C0', note: 'Batterie Plus non vendue en Europe' },
  { id: 'dji-mini-4-pro', brand: 'DJI', name: 'Mini 4 Pro', mass_g: 249, cls: 'C0', note: 'Passage en C1 possible sur demande via DJI Fly' },
  { id: 'dji-mini-4-pro-plus', brand: 'DJI', name: 'Mini 4 Pro (batterie Plus)', mass_g: 292, cls: 'none', note: 'Masse estimée (> 249 g selon DJI) ; batterie non vendue en Europe ; ne vole plus en C0' },
  { id: 'dji-mini-4k', brand: 'DJI', name: 'Mini 4K', mass_g: 249, cls: 'C0' },
  { id: 'dji-mini-5-pro', brand: 'DJI', name: 'Mini 5 Pro', mass_g: 249, cls: 'C0', note: 'Environ 249,9 g (± 4 g) ; batterie standard' },
  { id: 'dji-mini-5-pro-plus', brand: 'DJI', name: 'Mini 5 Pro (batterie Plus)', mass_g: 296, cls: 'C1', note: 'Pack Fly More Plus étiqueté C1 ; masse estimée (batterie Plus 117 g)' },
  { id: 'dji-neo', brand: 'DJI', name: 'Neo', mass_g: 135, cls: 'C0' },

  { id: 'antigravity-a1', brand: 'Antigravity', name: 'A1', mass_g: 249, cls: 'C0', note: 'Avec batterie standard' },
  { id: 'antigravity-a1-haute-capacite', brand: 'Antigravity', name: 'A1 (batterie haute capacité)', mass_g: 291, cls: 'C1', note: 'Pack Infinity' },

  { id: 'autel-evo-lite-plus', brand: 'Autel', name: 'EVO Lite+', mass_g: 835, cls: 'none', note: 'C1 seulement après mise à jour et demande d’étiquette à Autel' },
  { id: 'autel-evo-nano-plus', brand: 'Autel', name: 'EVO Nano+', mass_g: 249, cls: 'none', note: 'C0 seulement après mise à jour et demande d’étiquette à Autel' },

  { id: 'bwine-f7-mini', brand: 'Bwine', name: 'F7 Mini', mass_g: 249, cls: 'none', note: 'classe non confirmée' },

  { id: 'fimi-mini-3', brand: 'FIMI', name: 'Mini 3', mass_g: 245, cls: 'none', note: 'classe non confirmée ; batterie standard' },
  { id: 'fimi-mini-3-plus', brand: 'FIMI', name: 'Mini 3 (batterie Plus)', mass_g: 265, cls: 'none', note: 'classe non confirmée ; plus de 250 g' },
  { id: 'fimi-x8-mini-standard', brand: 'FIMI', name: 'X8 Mini (batterie standard)', mass_g: 258, cls: 'none', note: 'classe non confirmée ; X8 Mini V1 avec batterie 2400 mAh' },
  { id: 'fimi-x8-mini-pro', brand: 'FIMI', name: 'X8 Mini Pro', mass_g: 245, cls: 'none', note: 'classe non confirmée ; X8 Mini V1 avec batterie Pro' },
  { id: 'fimi-x8-mini-v2', brand: 'FIMI', name: 'X8 Mini V2', mass_g: 245, cls: 'none', note: 'classe non confirmée ; batterie standard' },
  { id: 'fimi-x8-mini-v2-plus', brand: 'FIMI', name: 'X8 Mini V2 (batterie Plus)', mass_g: 266, cls: 'none', note: 'classe non confirmée ; plus de 250 g' },
  { id: 'fimi-x8-pro-2025', brand: 'FIMI', name: 'X8 Pro 2025', mass_g: 760, cls: 'none', note: 'classe non confirmée ; batterie standard' },
  { id: 'fimi-x8-pro-2025-plus', brand: 'FIMI', name: 'X8 Pro 2025 (batterie Plus)', mass_g: 832, cls: 'none', note: 'classe non confirmée' },
  { id: 'fimi-x8-se', brand: 'FIMI', name: 'X8 SE', mass_g: 790, cls: 'none', note: 'Pas de marquage de classe UE ; premier modèle (2018)' },
  { id: 'fimi-x8-se-2020', brand: 'FIMI', name: 'X8 SE 2020', mass_g: 765, cls: 'none', note: 'Pas de marquage de classe UE' },
  { id: 'fimi-x8-se-2022', brand: 'FIMI', name: 'X8 SE 2022', mass_g: 768, cls: 'none', note: 'Pas de marquage de classe UE ; première version (V1)' },
  { id: 'fimi-x8-se-2022-v2', brand: 'FIMI', name: 'X8 SE 2022 V2', mass_g: 768, cls: 'none', note: 'classe non confirmée' },

  { id: 'holy-stone-hs175d', brand: 'Holy Stone', name: 'HS175D', mass_g: 215, cls: 'none', note: 'classe non confirmée' },
  { id: 'holy-stone-hs360e', brand: 'Holy Stone', name: 'HS360E', mass_g: 249, cls: 'none', note: 'classe non confirmée' },
  { id: 'holy-stone-hs360s', brand: 'Holy Stone', name: 'HS360S', mass_g: 249, cls: 'none', note: 'classe non confirmée' },

  { id: 'hoverair-x1', brand: 'HoverAir', name: 'X1', mass_g: 125, cls: 'none', note: 'classe non confirmée' },
  { id: 'hoverair-x1-pro', brand: 'HoverAir', name: 'X1 Pro', mass_g: 192, cls: 'C0' },
  { id: 'hoverair-x1-promax', brand: 'HoverAir', name: 'X1 ProMax', mass_g: 192, cls: 'C0' },

  { id: 'hubsan-zino-mini-pro', brand: 'Hubsan', name: 'Zino Mini Pro', mass_g: 249, cls: 'none', note: 'classe non confirmée' },
  { id: 'hubsan-zino-mini-se', brand: 'Hubsan', name: 'Zino Mini SE', mass_g: 249, cls: 'none', note: 'classe non confirmée' },

  { id: 'parrot-anafi', brand: 'Parrot', name: 'Anafi', mass_g: 320, cls: 'none', note: 'Pas de marquage de classe UE ; plus commercialisé' },

  { id: 'potensic-atom', brand: 'Potensic', name: 'ATOM', mass_g: 249, cls: 'C0' },
  { id: 'potensic-atom-2', brand: 'Potensic', name: 'ATOM 2', mass_g: 249, cls: 'C0' },
  { id: 'potensic-atom-3', brand: 'Potensic', name: 'ATOM 3', mass_g: 249, cls: 'C0' },
  { id: 'potensic-atom-lt', brand: 'Potensic', name: 'ATOM LT', mass_g: 249, cls: 'C0' },
  { id: 'potensic-atom-se', brand: 'Potensic', name: 'ATOM SE', mass_g: 249, cls: 'C0' },

  { id: 'ryze-tello', brand: 'Ryze', name: 'Tello', mass_g: 80, cls: 'none', note: 'Pas de marquage de classe UE confirmé' },

  { id: 'snaptain-p30', brand: 'Snaptain', name: 'P30', mass_g: 249, cls: 'none', note: 'classe non confirmée' }
];
