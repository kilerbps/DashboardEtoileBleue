/**
 * Jeton d’accès public Mapbox (préfixe pk.).
 * Définir dans `.env` : VITE_MAPBOX_ACCESS_TOKEN=pk....
 * https://account.mapbox.com/access-tokens/
 */
export function getMapboxAccessToken(): string {
  const t = import.meta.env.VITE_MAPBOX_ACCESS_TOKEN;
  return typeof t === "string" ? t.trim() : "";
}
