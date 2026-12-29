# Supabase setup

## 1. Create the project
1. Open [Supabase](https://supabase.com/dashboard) and sign in.
2. Create a new project named `scratch-the-city`.
3. Choose a region close to your users (Canada is a sensible starting point for the initial project owner).
4. Save the database password in a password manager. Do not send it in chat or commit it to GitHub.

## 2. Create the database schema
1. Open the new project's **SQL Editor**.
2. Open `supabase/migrations/202612280001_initial_schema.sql` in this repository.
3. Copy the complete SQL into a new SQL query and run it.
4. Confirm that the profiles, cities, activities, user_lists, list_activities, and completions tables appear in Table Editor.

The migration enables Row Level Security. The city/activity catalogue is publicly readable; profiles and personal lists/completions are protected by ownership policies.

## 3. Get the app connection values
In the Supabase project, open **Connect** (or **Project Settings → API Keys**):
- Project URL
- Publishable key (safe for a mobile client when RLS is enabled)

Never use a secret key or service-role key in the app.

## 4. Configure the local app
In the project root, create a local file named `.env` (it is ignored by Git) with:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Then run:

```bash
npm install
npm run setup:supabase
npx expo start
```

Restart Expo after changing environment variables.

## 5. Next implementation
Once the project is created and the schema is applied, we'll connect the sign-up/sign-in screens, profile reads, saved lists, and completion tracking.

Do not share your database password or any secret/service-role key. The project URL and publishable key are designed for client configuration, but you can enter them locally rather than posting them publicly.
