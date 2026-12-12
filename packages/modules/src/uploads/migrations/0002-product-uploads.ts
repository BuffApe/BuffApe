import { defineMigration } from '@buffcore/db';

// The processed file's size, and kinds the product owns: their rows belong to no account and name
// who uploaded them. `down` refuses while the product's own uploads remain, naming the fix:
// dropping them would leave their files with nothing to count or remove them. Delete them first,
// their files with them, then go down.
export default defineMigration({
  name: '0002-product-uploads',
  up: `alter table "uploads" add "bytes" bigint null, add "uploaded_by" text null;
alter table "uploads" alter column "account_id" drop not null;`,
  // One line: statements split at a semicolon that ends a line.
  down: `do $$ begin if exists (select 1 from "uploads" where "account_id" is null) then raise exception 'Delete the uploads the product owns (account_id null) and their files first, then go down'; end if; end $$;
alter table "uploads" alter column "account_id" set not null;
alter table "uploads" drop column "bytes", drop column "uploaded_by";`,
});
