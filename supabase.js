import { createClient } from "@supabase/supabase-js";

// Это публичный publishable-ключ. Секретные ключи Supabase в проект не включаются.
// Доступ к данным ограничен RLS и защищёнными SQL-функциями из supabase/schema.sql.
export const supabase = createClient(
  "https://qrpwtychncutznvkxblz.supabase.co",
  "sb_publishable_mlRy0JnemLxu6C9_cnWYng_ycRc4Nui",
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  },
);
