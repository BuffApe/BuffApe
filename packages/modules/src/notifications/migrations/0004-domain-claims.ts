import { defineMigration } from '@buffcore/db';

export default defineMigration({
  name: '0004-domain-claims',
  up: `create table "notification_domain_claims" ("domain" text not null, "account_id" uuid not null, "created_at" timestamptz not null, primary key ("domain"));`,
  down: `drop table if exists "notification_domain_claims" cascade;`,
});
