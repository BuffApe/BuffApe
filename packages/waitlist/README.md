# @buffcore/waitlist

An extension (docs/EXTENSIONS.md): a public launch page where people join a waitlist by email, each with a referral link that moves them up, and invitations the Owner sends in batches from the console. BuffApe's own waitlist is its first user.

- **Install:** `pnpm ape add @buffcore/waitlist` shows what it asks for (it holds `contact`, people's email addresses; it calls no outside host) and writes its grant. **Remove:** `pnpm ape remove waitlist` (`--drop-tables` drops its table first).
- **Its table:** `waitlist_entries`, one row per address (lowercased): its referral code, who referred it, its source, its language, its referral count, and when it joined, confirmed and was invited.

## How it works

1. **Joining** (`waitlist.join`, `POST /v1/ext/waitlist/join`, public): `{ email, ref?, src?, website? }`. The answer is always `{ ok: true }`: for a new address, one already on the list (which gets its link again) and a bot alike, so the form tells nobody who is on the list. The person is emailed a link to their status.
2. **Bot protection,** with no third party: `website` is a honeypot the page hides from people, and a sign-up that fills it is answered and never kept; the route allows 10 sign-ups per client address in 10 minutes (`limit` on the route, then 429); the address must be a valid email (`z.email()`), and it only counts once its owner opens the emailed link. A bot with made-up addresses never holds a place, is never invited and never moves anyone up.
3. **The status page** (`waitlist.get_status`, `GET /v1/ext/waitlist/status/:token`, public) is reached by the emailed link, `<APE_APP_URL>/waitlist?status=<token>`. The token is the entry's ID and a check made from it with the app's secret, so nothing is stored for it. Opening it confirms the address, once. It answers the place, how many wait, the referral count, code and link, and whether they are invited. **Leaving** (`waitlist.leave`, `DELETE` on the same path) deletes the entry.
4. **The source:** `?src=` is kept only when it is a short word (lowercase letters, digits, `-` and `_`, up to 32), else dropped; it is never free text.
5. **Inviting** (`waitlist.invite_next`, `POST /v1/admin/ext/waitlist/invites { count }`, the Owner): marks the next `count` people invited, in rank order, and emails each an invitation linking to the app (`APE_APP_URL`). It is an action, high risk and always human: audited, and a machine's or an agent's call never runs it (its default rule makes one wait for the Owner's approval). Two batches at once never invite anyone twice.
6. **The console's reads:** `waitlist.list_entries` (`GET /v1/admin/ext/waitlist/entries`, newest first, an audited sensitive read) and `waitlist.get_summary` (`GET /v1/admin/ext/waitlist/summary`: waiting, not confirmed, invited, and sign-ups by source).

## The rank rule

Those waiting are the people who confirmed and aren't invited yet. They go by **referrals, most first, then by when they joined, earliest first**. A referral counts once the friend who joined with the link confirms their address. So each referral moves a person ahead of everyone with fewer. A place is 1 for the next to be invited.

## Its parts

- **Its events:** `waitlist.joined` (props: `referred`) and `waitlist.invited`, about the entry (`waitlist_entry`). No address and no source in them.
- **Its emails:** "you're on the list" with the status link (`waitlist.send_link`) and the invitation (`waitlist.send_invite`), jobs on the worker queued by the entry's ID, in the language the person joined in, through the one send path (`sendMail`: the email service that's on).
- **Privacy:** an entry belongs to an address, not an account. The person sees it on their status page and deletes it by leaving. Once they are a member, their account's export holds it (`waitlist/entries.json`) and deleting the account deletes it, matched by the members' addresses.
- **For a product that lets in only the invited** (BuffApe): `isInvited(em, email)` from `@buffcore/waitlist`, in its own sign-up step.
- **Its screens** (approved, BC-D29): the app's `WaitlistScreen` is the launch page and its join form (with the hidden honeypot; `?ref=` and `?src=` from the address), or, from the emailed link (`?status=`), "you're on the list" with the place and the referral link (`referralLink` in the status answer: the launch page on `APE_APP_URL` with their code). The console's Waitlist section (the Owner) shows the counts, the batch to invite (asked first), the sources and the list. The views (`WaitlistLaunchView`, `WaitlistStatusView`, `WaitlistView`) are exported for the prototype.
- **The product's route** (`app/src/app/waitlist.tsx`), shown without sign-in by `<AppShell open={pathname === '/waitlist'}>` in its layout:

  ```tsx
  import { WaitlistScreen } from '@buffcore/waitlist/app';
  import product from '../../../buffcore.config.ts';
  export default function Waitlist() {
    return <WaitlistScreen productName={product.name} />;
  }
  ```

## License

Apache-2.0. Copyright © 2026 BuffApe. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
