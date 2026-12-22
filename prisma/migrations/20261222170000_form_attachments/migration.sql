-- Standalone forms (#254, part 3b): files given in answers to them are stored files of
-- their own module.
ALTER TYPE "StoredFileModule" ADD VALUE IF NOT EXISTS 'FORM_ATTACHMENT';
