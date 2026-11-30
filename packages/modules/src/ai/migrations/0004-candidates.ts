import { defineMigration } from '@buffcore/db';

// A profile's `provider`, `model` and `fallback` become its candidates: the model first, then the
// fallback's model, chosen `listed`. The fallback's own runtime, instructions and limits go: a
// profile's candidates share them. Down turns the first candidate back into `provider` and `model`
// and the second into a fallback with the profile's settings; a third candidate and `choose` go.
// It also indexes calls by their `run` reference, for a generation run's cost and provenance.
export default defineMigration({
  name: '0004-candidates',
  up: `alter table "ai_profiles" add "candidates" jsonb null, add "choose" text not null default 'listed';
update "ai_profiles" set "candidates" = jsonb_build_array(jsonb_build_object('provider', "provider", 'model', "model")) || case when jsonb_typeof("fallback") = 'object' then jsonb_build_array(jsonb_build_object('provider', "fallback"->>'provider', 'model', "fallback"->>'model')) else '[]'::jsonb end;
alter table "ai_profiles" alter column "candidates" set not null, alter column "choose" drop default;
alter table "ai_profiles" add constraint "ai_profiles_choose_check" check ("choose" in ('listed', 'cheapest', 'fastest'));
alter table "ai_profiles" drop column "provider", drop column "model", drop column "fallback";
create index "ai_calls_run_index" on "ai_calls" (("refs"->>'run'));`,
  down: `drop index "ai_calls_run_index";
alter table "ai_profiles" drop constraint "ai_profiles_choose_check";
alter table "ai_profiles" add "provider" text null, add "model" text null, add "fallback" jsonb null;
update "ai_profiles" set "provider" = "candidates"->0->>'provider', "model" = "candidates"->0->>'model', "fallback" = case when jsonb_array_length("candidates") > 1 then jsonb_build_object('runtime', "runtime", 'provider', "candidates"->1->>'provider', 'model', "candidates"->1->>'model', 'instructions', "instructions", 'limits', "limits") end;
alter table "ai_profiles" alter column "provider" set not null, alter column "model" set not null;
alter table "ai_profiles" drop column "candidates", drop column "choose";`,
});
