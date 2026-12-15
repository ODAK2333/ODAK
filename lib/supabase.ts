
import { createClient } from "@supabase/supabase-js";

function createSupabaseClient(storageKey?: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error("Supabase environment variables are missing.");
  }

  return createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      ...(storageKey ? { storageKey } : {}),
    },
  });
}

// Yönetici panelinin mevcut oturum yapısı korunur.
export function supabase() {
  return createSupabaseClient();
}

// Genel uygulama için cihaz/tarayıcı başına ayrı anonim oturum.
export function supabaseForDevice() {
  if (typeof window === "undefined") {
    return createSupabaseClient();
  }

  const deviceKey = "odak-device-id";
  let deviceId = localStorage.getItem(deviceKey);

  if (!deviceId) {
    deviceId = crypto.randomUUID();
    localStorage.setItem(deviceKey, deviceId);
  }

  return createSupabaseClient(`odak-device-${deviceId}`);
} {
  const deviceKey = "odak-device-id";
  let deviceId = localStorage.getItem(deviceKey);

  if (!deviceId) {
    deviceId = crypto.randomUUID();
    localStorage.setItem(deviceKey, deviceId);
  }

  return createSupabaseClient(`odak-device-${deviceId}`);
}
