import { type InferEntity, uuidv7 } from '@buffcore/db';
import { insertEvents } from '@buffcore/modules/events';
import type { Ctx, EventDef } from '@buffcore/server';
import type { PaymentLineEntity } from './entity.ts';

const currencies = Intl.supportedValuesOf('currency').map((currency) => currency.toLowerCase());

/** Only configured type values and ISO currencies, never provider descriptions or customer text. */
export const DEFAULT_LINE_TYPES = ['plan'];
export const lineEvent = (types?: readonly string[]): EventDef => ({
  subject: 'payments_line',
  props: {
    ...(types ? { lineType: types, accountId: 'id' as const } : {}),
    amount: 'number',
    currency: currencies,
    lineId: 'id',
  },
});

export async function emitLine(
  ctx: Ctx,
  name: 'payments.line_paid' | 'payments.line_refunded',
  line: InferEntity<typeof PaymentLineEntity>,
  amount: number,
) {
  const result = await insertEvents({ ...ctx, actor: { kind: 'system', id: 'system' } }, [
    {
      id: uuidv7(),
      name,
      at: new Date(),
      accountId: line.accountId,
      subject: { type: 'payments_line', id: line.id },
      props: {
        ...(name === 'payments.line_paid'
          ? { lineType: line.lineType, accountId: line.accountId }
          : {}),
        amount,
        currency: line.currency,
        lineId: line.id,
      },
      surface: 'api',
      appVersion: ctx.app.env.APE_RELEASE,
      platform: 'api',
      locale: ctx.locale,
    },
  ]);
  if (result.rejected) throw new Error(`Event "${name}" does not match its declaration`);
}
