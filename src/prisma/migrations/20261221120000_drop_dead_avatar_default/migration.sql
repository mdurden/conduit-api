-- The default avatar URL pointed at api.realworld.io, which no longer serves
-- images, so every user without a picture showed a broken image. Store no
-- image instead (the RealWorld spec allows null); the frontend shows its
-- bundled default avatar for users without one.

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "image" DROP DEFAULT;

-- Clear the dead defaults already stored (both hosts the default ever used).
UPDATE "User" SET "image" = NULL
WHERE "image" IN (
  'https://api.realworld.io/images/smiley-cyrus.jpeg',
  'https://realworld-temp-api.herokuapp.com/images/smiley-cyrus.jpeg'
);
