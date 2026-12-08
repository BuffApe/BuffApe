// The console follows the member's stored locale until the person chooses one in this browser.
import { QueryClient } from '@buffcore/sdk/react';
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stored } from '../admin-context.ts';
import { useMemberLanguage } from './member-language.ts';

const meKey = ['GET', '/v1/me'];
const me = (locale: string | null) => ({ user: { id: 'u', name: 'A', locale } });

afterEach(() => globalThis.localStorage?.clear());

describe('useMemberLanguage', () => {
  it('shows the member locale, matched to the nine, once the person is known', () => {
    const client = new QueryClient();
    const show = vi.fn();
    renderHook(() => useMemberLanguage(client, meKey, show));
    expect(show).not.toHaveBeenCalled();
    client.setQueryData(meKey, me('pt-BR'));
    expect(show).toHaveBeenCalledWith('pt');
    client.setQueryData(meKey, me('pt-BR'));
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('follows the newest read of the person when several are kept (one per language)', () => {
    const client = new QueryClient();
    const show = vi.fn();
    client.setQueryData([...meKey, {}, 'en'], me('ja'), { updatedAt: 1000 });
    client.setQueryData([...meKey, {}, 'ja'], me('ko'), { updatedAt: 2000 });
    renderHook(() => useMemberLanguage(client, meKey, show));
    expect(show).toHaveBeenCalledWith('ko');
  });

  it('leaves a choice saved in this browser, and a member with no locale, alone', () => {
    const client = new QueryClient();
    const show = vi.fn();
    client.setQueryData(meKey, me(null));
    renderHook(() => useMemberLanguage(client, meKey, show));
    stored.set('locale', 'ja');
    client.setQueryData(meKey, me('fr'));
    expect(show).not.toHaveBeenCalled();
  });
});
