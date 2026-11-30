import type { App } from '@buffcore/server';
import { featureConfig } from '../shared/feature-config.ts';

/** What a product sets about the AI gateway over HTTP: `buffcoreModules(product, { aiGateway })`. */
export interface AiGatewayConfig {
  /**
   * The class every gateway call gets, one of the product's `ai` classes: which providers serve
   * it and whether payloads are kept. The gateway can't tell what a caller sends, so this class
   * must clear its providers for anything a key holder may send.
   */
  class: string;
  /** What every gateway call shares, over BuffCore's defaults (`GATEWAY_LIMITS`). */
  limits?: Partial<GatewayLimits>;
}

export interface GatewayLimits {
  /** The most a call writes: a request asking for more, or for nothing, gets this. */
  maxOutputTokens: number;
  /** Each model's time for the whole answer: past it, the call ends `timeout`. */
  timeoutMs: number;
  /**
   * The gateway's daily cost cap, all keys together, in millionths of a US dollar (the UTC day,
   * as for any purpose): reaching it refuses calls until the next day and opens one alert.
   */
  dailyCapMicroUsd?: number;
}

/** BuffCore's defaults: 4,096 tokens and two minutes a call; no daily cap. */
export const GATEWAY_LIMITS: GatewayLimits = { maxOutputTokens: 4096, timeoutMs: 120_000 };

const config = featureConfig<AiGatewayConfig>('gateway');
export const setAiGatewayConfig = config.set;
/** The product's gateway configuration; throws when the `ai-gateway` feature is off. */
export const aiGatewayConfig = config.get;

/** The gateway's limits here: the product's over BuffCore's defaults. */
export const gatewayLimits = (app: App): GatewayLimits => ({
  ...GATEWAY_LIMITS,
  ...aiGatewayConfig(app).limits,
});
