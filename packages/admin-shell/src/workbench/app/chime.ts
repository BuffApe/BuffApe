// A short chime when the agent needs the person: a permission card, its questions, the planning
// step's card or a choice made for them. Three soft notes from Web Audio, no sound file; once per
// ask, never for ordinary messages. Browsers start sound only after the person clicks or types on
// the page, so the chime waits for that and stays quiet before it. One switch in settings turns it off.
import type { Chat } from '@buffcore/contracts/workbench';
import { useEffect, useRef } from 'react';
import { stored } from '../../admin-context.ts';
import { chosenKey, waitingKey } from './one-card.ts';

/** E5, G5, C6: a small rising arpeggio, about two thirds of a second in all. */
const NOTES = [659.25, 783.99, 1046.5];
const STEP = 0.12;
const RING = 0.38;
const VOLUME = 0.14;

type Audio = Pick<
  AudioContext,
  'state' | 'currentTime' | 'destination' | 'resume' | 'createGain' | 'createOscillator'
>;
let context: Audio | undefined;

function audioContext(): Audio | undefined {
  const scope = globalThis as {
    AudioContext?: new () => Audio;
    webkitAudioContext?: new () => Audio;
  };
  const Made = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Made) return undefined;
  context ??= new Made();
  return context;
}

/** The person's first click or key on the page lets sound start; the chime is made then, not before. */
export function wakeOnGesture(): () => void {
  const wake = () => {
    stop();
    const audio = audioContext();
    if (audio?.state === 'suspended') void audio.resume().catch(() => undefined);
  };
  const stop = () => {
    globalThis.removeEventListener?.('pointerdown', wake, true);
    globalThis.removeEventListener?.('keydown', wake, true);
  };
  globalThis.addEventListener?.('pointerdown', wake, true);
  globalThis.addEventListener?.('keydown', wake, true);
  return stop;
}

/** Plays the chime when sound may start; true when it played. */
export function playChime(): boolean {
  const audio = context;
  if (audio?.state !== 'running') return false;
  const start = audio.currentTime + 0.02;
  const out = audio.createGain();
  out.gain.value = VOLUME;
  out.connect(audio.destination);
  NOTES.forEach((hertz, index) => {
    const at = start + index * STEP;
    const note = audio.createOscillator();
    note.type = 'sine';
    note.frequency.value = hertz;
    const shape = audio.createGain();
    shape.gain.setValueAtTime(0.0001, at);
    shape.gain.exponentialRampToValueAtTime(1, at + 0.015);
    shape.gain.exponentialRampToValueAtTime(0.0001, at + RING);
    note.connect(shape).connect(out);
    note.start(at);
    note.stop(at + RING + 0.02);
  });
  return true;
}

/** The chime is on unless the person turned it off in settings. */
export const chimeOn = () => stored.get('studio.chime') !== 'off';

/** What in the chat waits for the person now, each by a key that names that one ask. */
export function chimeKeys(chat: Chat): string[] {
  const keys: string[] = [];
  if (chat.asking) keys.push(`ask:${chat.asking.id}`);
  if (chat.state !== 'running' && chat.waiting) keys.push(`wait:${waitingKey(chat.waiting)}`);
  if (chat.chosen && !chat.chosen.kept) keys.push(`chose:${chosenKey(chat.chosen)}`);
  return keys.map((key) => `${chat.id}/${key}`);
}

const heard = new Set<string>();
const opened = new Set<string>();

/** Chimes once for each new ask in the chat; what a chat already held when it opened is not new. */
export function useChime(chat: Chat, play = playChime) {
  const now = chimeKeys(chat).join(' ');
  const chime = useRef(play);
  chime.current = play;
  useEffect(() => wakeOnGesture(), []);
  useEffect(() => {
    const fresh = (now ? now.split(' ') : []).filter((key) => !heard.has(key));
    for (const key of fresh) heard.add(key);
    const first = !opened.has(chat.id);
    opened.add(chat.id);
    if (!first && fresh.length > 0 && chimeOn()) chime.current();
  }, [chat.id, now]);
}

/** Tests start with nothing heard. */
export function forgetChimes() {
  heard.clear();
  opened.clear();
  context = undefined;
}
