
-- Index sur phone pour accélérer les lookups d'authentification mobile
CREATE INDEX IF NOT EXISTS idx_users_directory_phone ON public.users_directory (phone);

-- Index sur le firebase_uid (stocké dans auth.users.raw_user_meta_data) n'est pas possible directement,
-- mais l'index phone suffit pour le flux d'authentification
