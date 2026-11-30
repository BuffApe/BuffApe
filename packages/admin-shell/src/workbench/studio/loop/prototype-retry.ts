import { useEffect, useRef } from 'react';
import type { FrameFailure } from './prototype-document.ts';

/**
 * When a switched address times out without a reply or heartbeat, retry once at the given
 * address. An expired frame otherwise stays mounted: its private port accepts a late proof.
 */
export function useAddressRetry(
  failure: FrameFailure | undefined,
  navigation: string,
  retry: (switchAddress: boolean) => void,
  switchAddress: boolean,
) {
  const state = useRef({ navigation, used: false });
  if (state.current.navigation !== navigation) state.current = { navigation, used: false };
  useEffect(() => {
    const now = state.current;
    if ((failure !== 'failed' && failure !== 'silent') || !switchAddress || now.used) return;
    const again = () => {
      if (document.hidden) return;
      now.used = true;
      retry(switchAddress);
    };
    again();
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [failure, retry, switchAddress]);
}

/** One fresh document per show if a confirmed running app stays silent. Give a live port time
 * to answer first. An unpainted pane may report visible forever: its initial allowance expires
 * after 30 s of failure even without a visibility event. Protocol refusals never enter here. */
export function useExpiredRetry(
  expired: boolean,
  navigation: string,
  running: boolean | undefined,
  retry: (switchAddress: boolean) => void,
) {
  const used = useRef({ navigation, value: false });
  if (used.current.navigation !== navigation) used.current = { navigation, value: false };
  const allowance = used.current;
  useEffect(() => {
    let hidden = document.hidden;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (delay: number) => {
      clearTimeout(timer);
      if (!expired || running !== true || document.hidden || allowance.value) return;
      timer = setTimeout(() => {
        allowance.value = true;
        retry(false);
      }, delay);
    };
    const visibility = () => {
      if (document.hidden) clearTimeout(timer);
      else if (hidden) {
        allowance.value = false;
        schedule(3_000);
      }
      hidden = document.hidden;
    };
    document.addEventListener('visibilitychange', visibility);
    schedule(30_000);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [allowance, expired, retry, running]);
}
