// SH14d: the real Sheet, drawn with short and long synthetic review content.
import { Button, Sheet, TextField } from '@buffcore/admin-shell';
import { useLocale, useT } from '@buffcore/i18n/react';

export interface SheetScrollSceneProps {
  long?: boolean;
  focusEnd?: boolean;
  narrowFrame?: boolean;
}

export function SheetScrollScene(props: SheetScrollSceneProps) {
  return props.narrowFrame ? <NarrowFrame /> : <Review {...props} />;
}

// The shared presets have no 800 px frame. This fixture embeds the same saved long-body scene
// at that exact viewport size, carrying the viewer's theme, mode and locale into it.
function NarrowFrame() {
  const t = useT();
  const query = new URLSearchParams(window.location.search);
  query.set('key', 'sheet-long-phone');
  return (
    <iframe
      title={t('sheet.scene.title')}
      src={`${window.location.pathname}?${query}`}
      width={800}
      height={844}
      style={{ display: 'block', border: 0, marginInline: 'auto', maxWidth: '100%' }}
    />
  );
}

function Review({ long, focusEnd }: SheetScrollSceneProps) {
  const t = useT();
  const { locale } = useLocale();
  const number = new Intl.NumberFormat(locale);
  return (
    <Sheet
      title={t('sheet.scene.title')}
      closeLabel={t('sheet.scene.close')}
      onClose={() => {}}
      footer={
        <>
          <Button variant="secondary">{t('sheet.scene.decline')}</Button>
          <Button>{t('sheet.scene.approve')}</Button>
        </>
      }
    >
      {long ? (
        Array.from({ length: 40 }, (_, i) => (
          <p key={number.format(i)} style={{ margin: 0 }}>
            {t('sheet.scene.item', { number: number.format(i + 1) })}
          </p>
        ))
      ) : (
        <p style={{ margin: 0 }}>{t('sheet.scene.short')}</p>
      )}
      {long && <EndField focused={focusEnd} />}
    </Sheet>
  );
}

function EndField({ focused }: { focused?: boolean }) {
  const t = useT();
  return (
    <div
      style={{ display: 'contents' }}
      onBlurCapture={(event) => {
        if (!focused || event.relatedTarget || !(event.target instanceof HTMLInputElement)) return;
        const field = event.target;
        // Capture preparation clears ordinary autofocus. This saved focus state restores it
        // before the next paint; an intentional Tab to another control keeps its new target.
        requestAnimationFrame(() => field.focus({ preventScroll: true }));
      }}
    >
      <TextField label={t('sheet.scene.note')} autoFocus={focused} />
    </div>
  );
}
