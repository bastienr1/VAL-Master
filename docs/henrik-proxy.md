# Henrik behind the server

The browser never holds the HenrikDev key: it calls `/api/henrik`, and only that function uses the key.

- **Function:** `api/henrik.ts`, a Vercel Function. `npm run dev` and `npm run preview` serve the same handler
  (`vite.config.ts`).
- **Client:** `src/lib/henrikApi.ts`. Nothing else in `src/` may talk to `api.henrikdev.xyz`.
- **Who may call it:** a signed-in Supabase user. The function checks the token with Supabase Auth on every call.
- **What it can ask:** four fixed operations (`match`, `matches`, `account`, `content`) with checked parameters.
- **`matches` is trimmed** to `metadata`, `players` and `teams`: a full match is over 1 MB and Vercel refuses
  responses above 4.5 MB. A new field for the sync has to be added to `slimMatches`.
- **Limit:** there is no per-user rate limit. Any account that can sign in can use the quota.

## Settings

`HENRIK_API_KEY`, never with a `VITE_` prefix. The function and the replay scripts still accept the old name
until it is removed.

## Replacing the key

Set the new key as `HENRIK_API_KEY` in Vercel (Production, Sensitive) and in `.env.local`, redeploy, press
Load Latest to check, then revoke the old key at HenrikDev.
