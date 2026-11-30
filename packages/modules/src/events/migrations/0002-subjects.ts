import { defineMigration } from '@buffcore/db';

/**
 * Events about a subject (the kernel contract, §6): a profile an event named becomes its subject,
 * and a device its prop `deviceId`; both columns go. Back down, a subject of another type than
 * `profile` is lost.
 */
export default defineMigration({
  name: '0002-subjects',
  up: `alter table "events" add column "subject_type" text null, add column "subject_id" text null;
update "events" set "subject_type" = 'profile', "subject_id" = "profile_id"::text where "profile_id" is not null;
update "events" set "props" = "props" || jsonb_build_object('deviceId', "device_id"::text) where "device_id" is not null;
alter table "events" drop column "profile_id", drop column "device_id";`,
  down: `alter table "events" add column "profile_id" uuid null, add column "device_id" uuid null;
update "events" set "profile_id" = "subject_id"::uuid where "subject_type" = 'profile';
update "events" set "device_id" = ("props"->>'deviceId')::uuid, "props" = "props" - 'deviceId' where "props"->>'deviceId' is not null;
alter table "events" drop column "subject_type", drop column "subject_id";`,
});
