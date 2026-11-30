import type { SignInOptions } from '@buffcore/contracts/identity';
import { useRef, useState } from 'react';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { ANSWER_MS, type BotCheck, TURNSTILE_SCRIPT } from './bot-check.ts';

/**
 * Turnstile on a phone: its widget in a small web view at the bottom of sign-up, opened only when
 * it needs the person to tap. The page claims the API's address (`baseUrl`), which the site key
 * lists among its domains.
 */

/** Turnstile's widget is a fixed 65 points tall. */
const WIDGET_HEIGHT = 65;

const page = (siteKey: string) => `<!doctype html><html><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<script src="${TURNSTILE_SCRIPT}&onload=ready" async defer></script></head>
<body style="margin:0;display:flex;justify-content:center"><div id="box"></div><script>
var id;
function say(m){window.ReactNativeWebView.postMessage(JSON.stringify(m))}
function ready(){id=turnstile.render('#box',{sitekey:${JSON.stringify(siteKey)},
appearance:'interaction-only',execution:'execute',
callback:function(a){say({answer:a})},'error-callback':function(){say({answer:null})},
'expired-callback':function(){say({answer:null})},
'before-interactive-callback':function(){say({show:true})},
'after-interactive-callback':function(){say({show:false})}})}
function run(){if(id===undefined){return say({answer:null})}turnstile.reset(id);turnstile.execute(id)}
</script></body></html>`;

export function useBotCheck(check: SignInOptions['botCheck'], baseUrl: string): BotCheck {
  const view = useRef<WebView>(null);
  const waiting = useRef<((answer?: string) => void) | undefined>(undefined);
  const [shown, setShown] = useState(false);

  const onMessage = (event: WebViewMessageEvent) => {
    const said = JSON.parse(event.nativeEvent.data) as { show?: boolean; answer?: string | null };
    if (said.show !== undefined) setShown(said.show);
    if (said.answer !== undefined) {
      waiting.current?.(said.answer ?? undefined);
      waiting.current = undefined;
    }
  };

  const answer = () =>
    new Promise<string | undefined>((resolve) => {
      if (!check) return resolve(undefined);
      const timer = setTimeout(() => done(), ANSWER_MS);
      const done = (value?: string) => {
        clearTimeout(timer);
        resolve(value);
      };
      waiting.current = done;
      view.current?.injectJavaScript('run();true;');
    });

  const element = check ? (
    <WebView
      ref={view}
      originWhitelist={['https://*']}
      source={{ html: page(check.siteKey), baseUrl }}
      onMessage={onMessage}
      style={{ height: shown ? WIDGET_HEIGHT : 0 }}
    />
  ) : null;
  return { element, answer };
}
