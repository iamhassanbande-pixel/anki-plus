/** Identifiant unique, généré sur l'appareil : deux appareils ne risquent jamais de créer le même. */
export const newId = (): string => crypto.randomUUID();
