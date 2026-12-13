# Postiz with Supabase

This fork can use Supabase Postgres, Auth and Storage. Postiz keeps its workspace memberships and Temporal uses its own workflow database.

## Database

Use a dedicated PostgreSQL login that owns the Postiz schemas. On a shared Supabase project, keep the Postiz schemas out of the Data API and grant schema access only to the Postiz database login. Restore the Postiz app tables into `postiz`. For an AladinContent import, restore its archive to `postiz_aladincontent_import`.

Use the Supabase session pooler with certificate verification. Set `POSTIZ_SUPABASE_DATABASE_URL` to the Prisma URL with `schema=postiz` and `POSTIZ_MASTRA_DATABASE_URL` to a node-postgres URL with `search_path=postiz`. The Compose override mounts the Supabase CA certificate from `supabase-ca.crt` at `/config/supabase-ca.crt`. Prisma reads it through `sslcert`. Node-postgres reads it through `sslrootcert`.

The Compose override starts the app against the prepared database schema. Apply schema changes deliberately before deploying a new app version.

## Auth

Set `POSTIZ_SUPABASE_URL` and `POSTIZ_SUPABASE_PUBLISHABLE_KEY` for the project. Set `providerId` on each approved Postiz user with the UUID of its confirmed Supabase Auth account and keep `providerName` as `LOCAL`. Supabase checks the password and Postiz checks the binding and grants its own one-hour session.

This integration supports password sign-in for linked Supabase accounts. A verified MFA factor requires an MFA login flow. Manage password recovery through the shared Supabase account. Reset the old Postiz session secret during a cutover to require a fresh sign-in.

## Storage

Create a private `postiz-private` bucket. Give the dedicated confirmed storage account access to this bucket with Storage policies scoped to its UUID and the bucket ID. Put its credentials in `POSTIZ_SUPABASE_STORAGE_EMAIL` and `POSTIZ_SUPABASE_STORAGE_PASSWORD` on the server.

Postiz stores media paths as signed capabilities. Opening one redirects to a Supabase URL valid for five minutes. Publishing uses a freshly signed URL for the selected media. Keep the Postiz signing secret stable across restarts so existing media links continue to operate.

## Start

Set the app secrets in local env files outside Git. Build the image from the fork and start it with the Compose override.

```sh
podman build -f Dockerfile.dev -t localhost/postiz-aladinapps:local .
podman compose --env-file .env --env-file .env.supabase \
  -f docker-compose.yaml -f compose.supabase.yaml up -d
```
