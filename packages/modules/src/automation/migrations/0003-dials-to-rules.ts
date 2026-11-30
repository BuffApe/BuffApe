import { defineMigration } from '@buffcore/db';

// Dials became rules (F2.4): each changed dial is its action's rule for machines and agents in the
// `rules` package's table (which `automation` requires, so it exists by now), and the dials' own
// table goes. Down brings the dials back from those rules.
export default defineMigration({
  name: '0003-dials-to-rules',
  up: `insert into "rules" ("action", "rules", "changed_at", "changed_by")
select "action", jsonb_build_array(case "dial"
    when 'off' then '{"who": ["machines", "agents"], "do": "refuse"}'::jsonb
    when 'draft' then '{"who": ["machines", "agents"], "do": "approve", "edit": true}'::jsonb
    else '{"who": ["machines", "agents"], "do": "approve"}'::jsonb end),
  "changed_at", "changed_by"
from "automation_dials"
on conflict ("action") do nothing;
drop table if exists "automation_dials" cascade;`,
  down: `create table "automation_dials" ("action" text not null, "dial" text not null, "changed_at" timestamptz not null, "changed_by" text not null, primary key ("action"));
alter table "automation_dials" add constraint "automation_dials_dial_check" check ("dial" in ('off', 'draft', 'ask_first'));
insert into "automation_dials" ("action", "dial", "changed_at", "changed_by")
select "action", case when r->>'do' = 'refuse' then 'off' when r->>'edit' = 'true' then 'draft' else 'ask_first' end,
  "changed_at", "changed_by"
from "rules", jsonb_array_elements("rules") r
where r->>'do' in ('refuse', 'approve') and r->'when' is null
  and r->'who' = '["machines", "agents"]'::jsonb
on conflict ("action") do nothing;`,
});
