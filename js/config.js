// Conexão com o Supabase (projeto clarus-posobra, São Paulo).
// A chave "publishable" é pública por natureza: os dados só são liberados para quem faz login.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

export const SUPABASE_URL = 'https://wojhqdehbwkpjhlxtmbw.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_Kvfx586qSD50LZSuC2_CGA_NJas5VrZ';

export const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});
