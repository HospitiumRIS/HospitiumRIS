-- Ethics committee accounts (#217): Ethics Reviewer and Head of Ethics.
-- users.accountType references account_types.name, so both rows must exist before an
-- institution admin can create these accounts. Existing rows are left as they are.
-- permissions is stored as a JSON string, like the rows seed-account-types.js writes
-- (JSON.stringify), because the account-types API reads it back with JSON.parse.

INSERT INTO "account_types" ("id", "name", "displayName", "description", "permissions", "isActive", "isSystem", "createdAt", "updatedAt")
VALUES
  (
    'acct_type_ethics_reviewer',
    'ETHICS_REVIEWER',
    'Ethics Reviewer',
    'Ethics committee member who reviews the protocols assigned to them',
    to_jsonb('["view_own_profile", "edit_own_profile", "view_assigned_ethics_protocols", "submit_ethics_reviews"]'::text),
    true,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    'acct_type_ethics_chair',
    'ETHICS_CHAIR',
    'Head of Ethics',
    'Chair of the Ethics Board: sees the institution''s ethics protocols, assigns reviewers and records the board verdict',
    to_jsonb('["view_own_profile", "edit_own_profile", "view_institution_ethics_protocols", "assign_ethics_reviewers", "submit_ethics_reviews", "record_ethics_board_verdict"]'::text),
    true,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("name") DO NOTHING;
