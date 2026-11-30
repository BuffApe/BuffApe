/** Made-up profiles and a pairing code for the devices scenes. */
export const profiles = [
  { id: 'p_mila', name: 'Mila' },
  { id: 'p_tomas', name: 'Tomás' },
  { id: 'p_ines', name: 'Inés' },
];

export const deviceName = 'Kitchen tablet';
export const pairingCode = '482917';
export const pairing = { digits: 6, minutes: 10 };
export const gate = { digits: 4, waitSeconds: 30 };

/** A code's end, as the route answers it: `minutes` from when the scene loads. */
export const expiresIn = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
