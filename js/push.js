// Pushmeldingen aan- en uitzetten op dit apparaat
import { sb, q } from './sb.js';

const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// 'aan' | 'uit' | 'geblokkeerd' | 'installeren' (iPhone: eerst op beginscherm) | 'niet'
export async function pushState() {
  if (ios && !standalone()) return 'installeren';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'niet';
  if (Notification.permission === 'denied') return 'geblokkeerd';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'aan' : 'uit';
}

function keyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function publicKey() {
  const row = await q(sb.from('settings').select('value').eq('key', 'vapid_public').maybeSingle());
  if (row?.value) return row.value;
  const { data, error } = await sb.functions.invoke('push', { body: { type: 'init' } });
  if (error || !data?.publicKey) throw new Error('Meldingen zijn nog niet ingesteld door de beheerder.');
  return data.publicKey;
}

// Moet vanuit een tik op een knop worden aangeroepen (anders vraagt de browser geen toestemming)
export async function enablePush(userId) {
  const state = await pushState();
  if (state === 'installeren') throw new Error('Zet de app eerst op je beginscherm (deelknop → Zet op beginscherm) en open hem van daaruit.');
  if (state === 'niet') throw new Error('Deze browser ondersteunt geen meldingen.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Meldingen zijn geblokkeerd. Zet ze aan in de instellingen van je telefoon.');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await publicKey()) });
  const j = sub.toJSON();
  await q(sb.from('push_subs').upsert({ endpoint: j.endpoint, user_id: userId, p256dh: j.keys.p256dh, auth: j.keys.auth }));
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await sb.from('push_subs').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}

export async function testPush() {
  const { data, error } = await sb.functions.invoke('push', { body: { type: 'test' } });
  if (error) throw new Error('Testmelding lukte niet.');
  if (!data?.sent) throw new Error('Geen apparaat gevonden. Zet meldingen eerst aan.');
}
