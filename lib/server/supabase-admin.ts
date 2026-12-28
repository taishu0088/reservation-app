import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * サーバー専用: service_roleキーを使うSupabaseクライアント。
 * RLSをバイパスするため、API Route側で必ず本人確認・条件付けを行うこと。
 * このモジュールはAPI Routeからのみimportすること（クライアントに含めない）。
 */

let cached: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  if (cached) return cached;
  const url =
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  cached = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cached;
}

export const RESERVATION_COLUMNS =
  "id, user, car, start_time, end_time, created_at";
