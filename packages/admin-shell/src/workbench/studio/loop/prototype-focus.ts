import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef } from 'react';

export type PrototypePanel = 'journeys' | 'options' | 'signin' | 'compare';
export const prototypeHeadingId = 'studio-prototype-heading';
export const prototypePanelId = (name: PrototypePanel) => `studio-prototype-panel-${name}`;
const prototypeTrigger = (name: PrototypePanel) => `[data-prototype-trigger~="${name}"]`;

const controls = 'button, select, input, textarea, a[href], summary';
const within = (container: HTMLElement, target: EventTarget | null) =>
  target instanceof Node && container.contains(target);
const reachable = (element: HTMLElement) =>
  element.isConnected &&
  !element.matches(':disabled') &&
  !element.closest('[hidden], [inert]') &&
  (element.checkVisibility?.({ visibilityProperty: true }) ?? true);
const live = (element: HTMLElement) => reachable(element) && element.tabIndex >= 0;

interface OpenPanel {
  content: HTMLElement;
  opener?: HTMLElement;
  triggers: readonly HTMLElement[];
  close: () => void;
}

const inside = (panel: OpenPanel, target: EventTarget | null) =>
  within(panel.content, target) || panel.triggers.some((trigger) => within(trigger, target));

function restoreOpener({ opener, triggers }: OpenPanel) {
  const destination =
    (opener && reachable(opener) ? opener : triggers.find(live)) ??
    document.getElementById(prototypeHeadingId);
  destination?.focus({ preventScroll: true });
}

function following(element: HTMLElement): HTMLElement[] {
  const group = element.closest('[data-prototype-focus-group], [id^="studio-prototype-panel-"]');
  const buttons = Array.from(group?.querySelectorAll<HTMLElement>(controls) ?? []);
  const at = buttons.indexOf(element);
  return at < 0 ? buttons : [...buttons.slice(at + 1), ...buttons.slice(0, at)];
}

export function usePrototypeFocus(narrow: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<OpenPanel>(null);
  const activation = useRef<HTMLElement>(undefined);
  const dismiss = useCallback((restore: boolean) => {
    const opened = panel.current;
    if (!opened) return false;
    panel.current = null;
    if (restore) restoreOpener(opened);
    opened.close();
    return true;
  }, []);

  const previousLayout = useRef(narrow);
  useLayoutEffect(() => {
    if (previousLayout.current === narrow) return;
    previousLayout.current = narrow;
    const opened = panel.current;
    const active = document.activeElement;
    if (opened) dismiss(active === document.body || inside(opened, active));
  }, [narrow, dismiss]);

  const register = useCallback((name: PrototypePanel, close: () => void) => {
    const content = document.getElementById(prototypePanelId(name));
    const scope = content?.closest('[data-prototype-simple]');
    if (!content || !scope) return;
    const triggers = Array.from(scope.querySelectorAll<HTMLElement>(prototypeTrigger(name)));
    const activated = activation.current;
    activation.current = undefined;
    const opener =
      triggers.find((trigger) => trigger === activated) ??
      triggers.find((trigger) => trigger === document.activeElement);
    const opened = { content, opener: opener ?? triggers[0], triggers, close };
    panel.current = opened;
    // Only an activated panel takes focus. A scene can also be drawn already open.
    if (opener) content.focus({ preventScroll: true });
    return () => {
      if (panel.current === opened) panel.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const step = root.current;
    if (!step) return;
    let previous: { element: HTMLElement; next: HTMLElement[] } | undefined;
    let focusOutTimer: ReturnType<typeof setTimeout> | undefined;
    let pointerPanel: OpenPanel | undefined;
    let pointerTimer: ReturnType<typeof setTimeout> | undefined;
    const captureActivation = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const opened = panel.current;
      // An action inside a panel can open another panel with the same opener.
      activation.current =
        event.target.closest<HTMLElement>('[data-prototype-trigger]') ??
        (opened && within(opened.content, event.target) ? opened.opener : undefined);
    };
    const focusIn = (event: FocusEvent) => {
      const { target } = event;
      previous =
        target instanceof HTMLElement && within(step, target)
          ? { element: target, next: following(target) }
          : undefined;
      if (panel.current && !inside(panel.current, target)) dismiss(false);
    };
    const focusOut = (event: FocusEvent) => {
      const opened = panel.current;
      if (!opened || event.relatedTarget || !inside(opened, event.target)) return;
      // The parent has no related target when Tab enters a cross-origin app frame.
      const target = event.target;
      clearTimeout(focusOutTimer);
      focusOutTimer = setTimeout(() => {
        if (
          panel.current === opened &&
          target instanceof HTMLElement &&
          reachable(target) &&
          !inside(opened, document.activeElement)
        ) {
          previous = undefined;
          dismiss(false);
        }
      }, 0);
    };
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && panel.current && inside(panel.current, event.target)) {
        event.preventDefault();
        event.stopPropagation();
        dismiss(true);
      }
    };
    const outsidePress = (event: PointerEvent) => {
      clearTimeout(pointerTimer);
      pointerPanel = undefined;
      const opened = panel.current;
      if (!opened || inside(opened, event.target)) return;
      previous = undefined;
      pointerPanel = opened;
      dismiss(false);
    };
    const outsideRelease = () => {
      const opened = pointerPanel;
      pointerPanel = undefined;
      if (opened) {
        pointerTimer = setTimeout(() => {
          if (!panel.current && document.activeElement === document.body) restoreOpener(opened);
        }, 0);
      }
    };
    const mutations = new MutationObserver(() => {
      if (!previous || reachable(previous.element)) return;
      const active = document.activeElement;
      if (active !== document.body && active !== previous.element) return;
      const toolbar = step.querySelector('[data-prototype-focus-group="toolbar"]');
      const destination =
        previous.next.find(live) ??
        Array.from(toolbar?.querySelectorAll<HTMLElement>(controls) ?? []).find(
          (candidate) => live(candidate) && candidate.getAttribute('aria-disabled') !== 'true',
        ) ??
        document.getElementById(prototypeHeadingId);
      destination?.focus({ preventScroll: true });
    });
    mutations.observe(step, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'inert', 'style'],
    });
    document.addEventListener('focusin', focusIn);
    step.addEventListener('click', captureActivation, true);
    step.addEventListener('focusout', focusOut);
    step.addEventListener('keydown', dismissOnEscape, true);
    document.addEventListener('pointerdown', outsidePress, true);
    document.addEventListener('pointerup', outsideRelease, true);
    document.addEventListener('pointercancel', outsideRelease, true);
    return () => {
      mutations.disconnect();
      clearTimeout(focusOutTimer);
      clearTimeout(pointerTimer);
      step.removeEventListener('click', captureActivation, true);
      document.removeEventListener('focusin', focusIn);
      step.removeEventListener('focusout', focusOut);
      step.removeEventListener('keydown', dismissOnEscape, true);
      document.removeEventListener('pointerdown', outsidePress, true);
      document.removeEventListener('pointerup', outsideRelease, true);
      document.removeEventListener('pointercancel', outsideRelease, true);
    };
  }, [dismiss]);

  return useMemo(() => ({ root, register, dismiss }), [register, dismiss]);
}

export const PrototypeFocus = createContext<ReturnType<typeof usePrototypeFocus> | null>(null);

export function usePrototypePanel(name: PrototypePanel | undefined, onClose: () => void) {
  const focus = useContext(PrototypeFocus);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    if (name) return focus?.register(name, () => close.current());
  }, [focus, name]);
  return () => {
    if (!focus?.dismiss(true)) close.current();
  };
}
