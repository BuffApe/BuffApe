import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { type RouteInput, type RouteRequest, route } from './route.ts';

const requiredBody = route({
  method: 'POST',
  path: '/v1/things/:thingId',
  params: z.object({ thingId: z.string() }),
  body: z.object({ note: z.string() }),
  response: z.object({ ok: z.literal(true) }),
  name: 'update_thing',
});
const params = { thingId: 'thing-1' };

describe('RouteInput body', () => {
  it('requires a body when its input excludes undefined', () => {
    const call = (input: RouteInput<typeof requiredBody>) => input;
    expect(call({ params, body: { note: 'x' } }).body).toEqual({ note: 'x' });
    expectTypeOf<RouteInput<typeof requiredBody>['body']>().toEqualTypeOf<{ note: string }>();
    // @ts-expect-error A required body cannot be omitted.
    call({ params });
    // @ts-expect-error A required body cannot be undefined.
    call({ params, body: undefined });
  });

  it('allows an optional body to be omitted, supplied or explicitly undefined', () => {
    const optionalBody = route({
      ...requiredBody,
      body: z.object({ note: z.string().optional() }).optional(),
    });
    const call = (input: RouteInput<typeof optionalBody>) => input;
    expect(call({ params })).toEqual({ params });
    expect(call({ params, body: { note: 'x' } }).body).toEqual({ note: 'x' });
    expect(call({ params, body: undefined }).body).toBeUndefined();
    expectTypeOf<RouteInput<typeof optionalBody>['body']>().toEqualTypeOf<
      { note?: string | undefined } | undefined
    >();
    expectTypeOf<RouteRequest<typeof optionalBody>['body']>().toEqualTypeOf<
      { note?: string | undefined } | undefined
    >();
  });

  it('uses the schema input when a default makes only its input optional', () => {
    const defaultBody = route({ ...requiredBody, body: requiredBody.body.default({ note: 'x' }) });
    const call = (input: RouteInput<typeof defaultBody>) => input;
    expect(call({ params })).toEqual({ params });
    expect(defaultBody.body.parse(undefined)).toEqual({ note: 'x' });
    expectTypeOf<RouteRequest<typeof defaultBody>['body']>().toEqualTypeOf<{ note: string }>();
  });

  it('still requires an object whose fields are all optional', () => {
    const optionalFields = route({
      ...requiredBody,
      body: z.object({ note: z.string().optional() }),
    });
    const call = (input: RouteInput<typeof optionalFields>) => input;
    expect(call({ params, body: {} }).body).toEqual({});
    // @ts-expect-error Optional fields do not make the body itself optional.
    call({ params });
  });

  it('allows no body for routes without a body schema', () => {
    const noBody = route({
      method: 'GET',
      path: '/v1/things',
      response: requiredBody.response,
      name: 'list_things',
    });
    const call = (input: RouteInput<typeof noBody>) => input;
    expect(call({})).toEqual({});
    expect(call({ body: undefined }).body).toBeUndefined();
    // @ts-expect-error A route without a body schema cannot receive an object body.
    call({ body: {} });

    const withParams = route({ ...noBody, path: requiredBody.path, params: requiredBody.params });
    const callWithParams = (input: RouteInput<typeof withParams>) => input;
    expect(callWithParams({ params })).toEqual({ params });
    // @ts-expect-error Path parameters do not enable a body.
    callWithParams({ params, body: {} });
  });
});
