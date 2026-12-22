-- Custom forms (#255): answers to fields marked sensitive are shown and exported only
-- to account types with the view_sensitive_form_data permission (Global Admin always).
-- Institution Admin gets it; it can be given to other account types on the Account
-- types page. account_types.permissions holds a JSON array, stored either as a JSON
-- string (to_jsonb('[...]'::text), what the API reads) or as an array.
UPDATE "account_types"
SET "permissions" = to_jsonb((("permissions" #>> '{}')::jsonb || '["view_sensitive_form_data"]'::jsonb)::text),
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'INSTITUTION_ADMIN'
  AND jsonb_typeof("permissions") = 'string'
  AND NOT ((("permissions" #>> '{}')::jsonb) ? 'view_sensitive_form_data');

UPDATE "account_types"
SET "permissions" = "permissions" || '["view_sensitive_form_data"]'::jsonb,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" = 'INSTITUTION_ADMIN'
  AND jsonb_typeof("permissions") = 'array'
  AND NOT ("permissions" ? 'view_sensitive_form_data');
